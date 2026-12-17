// Trees from the LiDAR HD point cloud: the highest vegetation point (class 5) in each 4 m cell is a crown top.
// The crowns are instanced cones (conifers) and domes (broadleaves), tall as the points say.
'use strict';
const Trees = (() => {
  const CELL = 4, MAXN = 220000;
  let range = 1600;                                   // metres kept around him; the light mode shortens it
  const cells = new Map();                          // cell -> [x, top, z]
  let gl, C, prog, uni, vao, inst, count = 0, dirty = false, last = 0, mesh;

  const VS = `#version 300 es
layout(location=0) in vec4 v;                       // unit shape: xz round, y 0..1, w = lit from below
layout(location=1) in vec3 n;
layout(location=2) in vec4 t;                       // x, base y, z, height
layout(location=3) in float seed;
uniform mat4 m; uniform vec3 eye;
out vec3 vn; out vec3 vc; out float fog; out vec3 wp; out float near;
float valleyMist(float y0, float y1, float dist) {   // optical depth of a mist that thins exponentially with height (Ridge's marine layer, here a valley one)
  float a = max(y0 - 560.0, 0.0) / 240.0, b = max(y1 - 560.0, 0.0) / 240.0;
  float k = abs(b - a) < 0.02 ? exp(-a) : (exp(-a) - exp(-b)) / (b - a);
  return 0.00042 * dist * k;
}
void main() {
  float h = t.w, r = clamp(0.2 * h + 0.7, 1.0, 5.5);
  bool dome = seed > 0.5;
  float y = dome ? 0.35 + v.y * 0.65 : 0.12 + v.y * 0.88;
  float lump = dome ? 1.0 + 0.18 * sin(atan(v.z, v.x) * 5.0 + seed * 61.0 + v.y * 8.0) * (1.0 - v.y * 0.5) : 1.0;     // crowns are not round
  vec3 p = vec3(t.x + v.x * r * lump * (dome ? 1.15 : 0.8), t.y + y * h, t.z + v.z * r * lump * (dome ? 1.15 : 0.8));
  gl_Position = m * vec4(p, 1.0);
  vn = n; wp = p; near = 1.0 - smoothstep(60.0, 220.0, length(p - eye));
  float k = fract(seed * 7.13);
  vec3 spruce = vec3(.03, .075, .04) * (0.8 + 0.5 * k), beech = vec3(.075, .14, .04) * (0.8 + 0.6 * k);
  vc = (dome ? beech : spruce) * (0.55 + 0.45 * v.y);
  fog = 1.0 - exp(-length(p - eye) * 0.00004 - valleyMist(eye.y, p.y, length(p - eye)));
}`;
  const FS = `#version 300 es
precision highp float; in vec3 vn; in vec3 vc; in float fog; in vec3 wp; in float near; uniform highp sampler2DArray dtex; uniform vec3 sun; uniform float day; out vec4 o;
void main() {
  vec3 n = normalize(vn);
  // close up: needles and bark grain from machin-texgen, and the darker cores between the tiers
  vec3 tex = vec3(1.0);
  if (near > 0.0) {
    float g = dot(texture(dtex, vec3(vec2(wp.x + wp.z * 0.6, wp.y) * 0.9, 2.0)).rgb, vec3(.3, .6, .1)) / 0.1;
    float g2 = dot(texture(dtex, vec3(vec2(wp.z - wp.x * 0.6, wp.y * 1.3) * 0.35 + 0.4, 2.0)).rgb, vec3(.3, .6, .1)) / 0.1;
    tex = vec3(mix(1.0, clamp(0.45 + 0.5 * g + 0.4 * g2, 0.3, 2.2), near));
  }
  vec3 c = vc * tex * (vec3(.5, .56, .68) * (0.7 + 0.3 * n.y) * (0.16 + 0.84 * day) + mix(vec3(1.0, .52, .26), vec3(1.0, .92, .82), smoothstep(0.02, 0.4, sun.y)) * max(dot(n, sun), 0.0) * day);
  o = vec4(pow(mix(c, vec3(.60, .69, .78) * (0.3 + 0.7 * day), min(fog, 0.9)), vec3(1.0 / 2.2)), 1.0);
}`;

  // one conifer (cone) and one broadleaf (dome), 8 sides, as triangles; separate draws
  function shape(dome) {
    const out = [], S = 8, R = 4;
    const at = (i, r) => {
      const a = i / S * 2 * Math.PI, f = r / R, rad = dome ? Math.sin(f * Math.PI / 2 + 0.0) : 1 - f, y = dome ? 1 - Math.cos(f * Math.PI / 2) * 0 : f;
      return dome ? [Math.cos(a) * Math.cos(f * Math.PI / 2), Math.sin(f * Math.PI / 2), Math.sin(a) * Math.cos(f * Math.PI / 2)] : [Math.cos(a) * (1 - f), f, Math.sin(a) * (1 - f)];
    };
    if (!dome) {                                      // a spruce: four overlapping skirts, each with a ragged hem
      const tiers = [[0.0, 1.0], [0.26, 0.8], [0.5, 0.58], [0.72, 0.36]], N = 8, nrm = (a, y) => [Math.cos(a) * 0.8, 0.55, Math.sin(a) * 0.8];
      for (const [y0, r0] of tiers) {
        const apex = Math.min(1, y0 + 0.44);
        for (let i = 0; i < N; i++) {
          const a0 = i / N * 2 * Math.PI, a1 = (i + 1) / N * 2 * Math.PI, am = (a0 + a1) / 2;
          const rr = k => r0 * (k % 2 ? 0.78 : 1.0);
          const p0 = [Math.cos(a0) * rr(i), y0, Math.sin(a0) * rr(i)], p1 = [Math.cos(a1) * rr(i + 1), y0, Math.sin(a1) * rr(i + 1)];
          const top = [0, apex, 0], dip = [Math.cos(am) * r0 * 0.5, y0 - 0.05, Math.sin(am) * r0 * 0.5];
          for (const [p, nn] of [[p0, nrm(a0)], [p1, nrm(a1)], [top, [0, 1, 0]]]) out.push(p[0], p[1], p[2], 0, nn[0], nn[1], nn[2]);
        }
      }
      return new Float32Array(out);
    }
    const rings = dome ? 3 : 1;
    for (let r = 0; r < rings; r++) for (let i = 0; i < S; i++) {
      const a = at(i, r * R / rings), b = at(i + 1, r * R / rings), c = at(i, (r + 1) * R / rings), d = at(i + 1, (r + 1) * R / rings);
      for (const p of [a, b, c, b, d, c]) out.push(p[0], p[1], p[2], 0, ...[p[0], dome ? p[1] : 0.5, p[2]]);
    }
    return new Float32Array(out);
  }

  function init(context, core, program) {
    gl = context; C = core; prog = program(VS, FS);
    uni = {}; for (const k of ['m', 'eye', 'sun', 'day', 'dtex']) uni[k] = gl.getUniformLocation(prog, k);
    gl.useProgram(prog); gl.uniform1i(uni.dtex, 10);
    vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    mesh = [shape(false), shape(true)].map(d => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW); return { b, n: d.length / 7 }; });
    inst = gl.createBuffer();
    window.treeStats = () => ({ cells: cells.size, drawn: count });
  }

  // LiDAR points (x, y, z, class) in map coordinates
  function ingest(p, n) {
    for (let i = 0; i < n; i++) {
      if (p[i * 4 + 3] !== 5) continue;
      const x = p[i * 4], y = p[i * 4 + 1], z = p[i * 4 + 2], k = Math.floor(x / CELL) * 65536 + Math.floor(z / CELL);
      const c = cells.get(k);
      if (!c) cells.set(k, [x, y, z]); else if (y > c[1]) { c[0] = x; c[1] = y; c[2] = z; }
    }
    dirty = true;
  }

  function rebuild(px, pz) {
    const data = new Float32Array(Math.min(cells.size, MAXN) * 5);
    let k = 0;
    for (const [key, c] of cells) {
      const dx = c[0] - px, dz = c[2] - pz;
      if (dx * dx + dz * dz > range * range) { cells.delete(key); continue; }
      if (k >= MAXN) break;
      const g = C.ground(c[0], c[2]), h = c[1] - g;
      if (h < 2.5 || h > 50) continue;
      const hash = Math.abs(Math.sin(c[0] * 12.9898 + c[2] * 78.233) * 43758.5453) % 1;
      // spruce high up, beech and mixed forest lower down
      const dome = g < 1100 ? hash > 0.35 : g < 1450 ? hash > 0.8 : false;
      data.set([c[0], g - 0.3, c[2], h, (dome ? 0.6 : 0.1) + hash * 0.3], k * 5); k++;
    }
    // conifers first, then broadleaves: two draws from one buffer
    const sorted = []; for (let i = 0; i < k; i++) sorted.push(i);
    sorted.sort((a, b) => data[a * 5 + 4] - data[b * 5 + 4]);
    const out = new Float32Array(k * 5); let split = 0;
    sorted.forEach((s, i) => { out.set(data.subarray(s * 5, s * 5 + 5), i * 5); if (data[s * 5 + 4] <= 0.5) split = i + 1; });
    gl.bindBuffer(gl.ARRAY_BUFFER, inst); gl.bufferData(gl.ARRAY_BUFFER, out, gl.DYNAMIC_DRAW);
    count = k; Trees.split = split; dirty = false;
  }

  function draw(m, eye, sun, day, px, pz) {
    const now = performance.now();
    if (dirty && now - last > 1500) { rebuild(px, pz); last = now; }
    if (!count) return;
    gl.useProgram(prog); gl.bindVertexArray(vao);
    gl.uniformMatrix4fv(uni.m, false, m); gl.uniform3fv(uni.eye, eye); gl.uniform3fv(uni.sun, sun); gl.uniform1f(uni.day, day);
    gl.bindBuffer(gl.ARRAY_BUFFER, inst);
    gl.enableVertexAttribArray(2); gl.enableVertexAttribArray(3);
    gl.vertexAttribDivisor(2, 1); gl.vertexAttribDivisor(3, 1);
    gl.disable(gl.CULL_FACE);
    [[0, 0, Trees.split], [1, Trees.split, count - Trees.split]].forEach(([kind, from, n]) => {
      if (n <= 0) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh[kind].b);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 28, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 28, 16);
      gl.bindBuffer(gl.ARRAY_BUFFER, inst);
      gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 20, from * 20); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 20, from * 20 + 16);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, mesh[kind].n, n);
    });
    gl.vertexAttribDivisor(2, 0); gl.vertexAttribDivisor(3, 0);
    gl.disableVertexAttribArray(2); gl.disableVertexAttribArray(3);
    gl.enable(gl.CULL_FACE);
  }
  return { init, ingest, draw, split: 0, set range(v) { range = v; dirty = true; }, get count() { return count; } };
})();
