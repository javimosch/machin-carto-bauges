// Buildings from IGN BD TOPO (data/houses.bin: footprint rectangle, height, use) drawn as instanced houses.
// Near the camera: the pignon archetypes (data/arch.bin, textured from data/atlas.png, made by machin-texgen);
// farther: a plain box with a gable roof. One draw per archetype.
'use strict';
const Houses = (() => {
  let NEAR = 800, FAR = 5000;
  let gl, C, prog, uni, vao, inst, atlas, arch = [], tiles = 1, boxes, all = [], ready = false, last = 0, lx = 1e9, lz = 1e9;
  const counts = [];                                   // per archetype + the far box: [first, n] in the instance buffer

  const VS = `#version 300 es
layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec2 uv; layout(location=3) in vec4 col;
layout(location=4) in vec4 a;                       // x, y, z, yaw
layout(location=5) in vec4 b;                       // scale x y z, seed
uniform mat4 m; uniform vec3 eye; uniform vec3 mid;   // mid: local centre x, z of the archetype, and 0
out vec3 vn; out vec2 vuv; out vec4 vcol; out float fog; out float seed;
float valleyMist(float y0, float y1, float dist) {   // a mist that thins exponentially with height (after Ridge's marine layer), as an optical depth
  float a = max(y0 - 560.0, 0.0) / 240.0, b = max(y1 - 560.0, 0.0) / 240.0;
  float k = abs(b - a) < 0.02 ? exp(-a) : (exp(-a) - exp(-b)) / (b - a);
  return 0.00042 * dist * k;
}
void main() {
  vec3 q = (p - vec3(mid.x, 0.0, mid.y)) * b.xyz;
  float c = cos(a.w), s = sin(a.w);
  vec3 w = vec3(q.x * c + q.z * s, q.y, -q.x * s + q.z * c) + a.xyz;
  gl_Position = m * vec4(w, 1.0);
  vn = vec3(n.x * c + n.z * s, n.y, -n.x * s + n.z * c);
  vuv = uv; vcol = col; seed = b.w;
  fog = 1.0 - exp(-length(w - eye) * 0.00004 - valleyMist(eye.y, w.y, length(w - eye)));
}`;
  const FS = `#version 300 es
precision highp float; in vec3 vn; in vec2 vuv; in vec4 vcol; in float fog; in float seed;
uniform sampler2D atlas; uniform float tiles; uniform vec3 sun; uniform float day; out vec4 o;
void main() {
  vec3 n = normalize(vn);
  vec3 base = vcol.rgb;
  if (vcol.a > -0.5) {
    vec2 f = fract(vuv), dx = dFdx(vuv) * vec2(0.96 / tiles, 0.96), dy = dFdy(vuv) * vec2(0.96 / tiles, 0.96);
    base = textureGrad(atlas, vec2((vcol.a + 0.02 + f.x * 0.96) / tiles, 0.02 + f.y * 0.96), dx, dy).rgb;
  }
  float k = 0.9 + 0.2 * fract(seed * 7.13), w = fract(seed * 3.77);
  vec3 tint = w > 0.78 ? vec3(1.06, 0.93, 0.78) : w > 0.6 ? vec3(0.96, 0.98, 1.06) : vec3(1.0);   // some ochre, some cooler grey
  base = pow(base * k * tint, vec3(2.2));
  vec3 c = base * (vec3(.5, .56, .68) * (0.7 + 0.3 * n.y) * (0.16 + 0.84 * day) + mix(vec3(1.0, .52, .26), vec3(1.0, .92, .82), smoothstep(0.02, 0.4, sun.y)) * max(dot(n, sun), 0.0) * day);
  o = vec4(pow(mix(c, vec3(.60, .69, .78) * (0.3 + 0.7 * day), min(fog, 0.9)), vec3(1.0 / 2.2)), 1.0);
}`;

  // the far shape: a box with a gable roof, 1 x 1 footprint, wall height 0.6 of 1, ridge along x; flat colours
  function box() {
    const v = [], tri = (A, B, Cc, nrm, col) => { for (const P of [A, B, Cc]) v.push(P[0], P[1], P[2], nrm[0], nrm[1], nrm[2], 0, 0, col[0], col[1], col[2], -1); };
    const quad = (A, B, Cc, D, nrm, col) => { tri(A, B, Cc, nrm, col); tri(A, Cc, D, nrm, col); };
    const wall = [.82, .77, .66], roof = [.42, .40, .36], x0 = -.5, x1 = .5, z0 = -.5, z1 = .5, e = .6;
    quad([x0, 0, z1], [x1, 0, z1], [x1, e, z1], [x0, e, z1], [0, 0, 1], wall);
    quad([x1, 0, z0], [x0, 0, z0], [x0, e, z0], [x1, e, z0], [0, 0, -1], wall);
    tri([x1, 0, z1], [x1, 0, z0], [x1, e, z0], [1, 0, 0], wall); tri([x1, 0, z1], [x1, e, z0], [x1, e, z1], [1, 0, 0], wall);
    tri([x0, 0, z0], [x0, 0, z1], [x0, e, z1], [-1, 0, 0], wall); tri([x0, 0, z0], [x0, e, z1], [x0, e, z0], [-1, 0, 0], wall);
    tri([x1, e, z1], [x1, e, z0], [x1, 1, 0], [1, 0, 0], wall); tri([x0, e, z0], [x0, e, z1], [x0, 1, 0], [-1, 0, 0], wall);
    const r = Math.hypot(1 - e, .5), ny = .5 / r, nz = (1 - e) / r;
    quad([x0, e, z1], [x1, e, z1], [x1, 1, 0], [x0, 1, 0], [0, ny, nz], roof);
    quad([x1, e, z0], [x0, e, z0], [x0, 1, 0], [x1, 1, 0], [0, ny, -nz], roof);
    return new Float32Array(v);
  }

  // the variant whose footprint and storeys are closest, with a little noise so a street is not a row of clones
  function pick(x, z, w, d, floors, use, ground) {
    const hash = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1, area = w * d;
    let fam;
    if (use === 1) fam = area >= 60 ? 'farm' : 'shed';                                   // agricultural
    else if (use === 6 || area < 40) fam = 'shed';                                       // annexes and little buildings
    else if (w >= 18 && w / d > 1.6 && use !== 0 && use !== 2) fam = 'farm';             // long unlabelled buildings are barns
    else if (use === 3 || use === 5) fam = 'village';
    else fam = hash > (ground > 900 ? 0.35 : 0.8) ? 'chalet' : 'village';                 // chalets mostly up high
    let best = -1, bs = 1e9;
    arch.forEach((A, i) => {
      if (A.family !== fam) return;
      const sc = Math.abs(Math.log(w / A.w)) + Math.abs(Math.log(d / A.d)) + 0.3 * Math.abs(Math.min(floors, 4) - A.floors)
        + 0.45 * ((hash * 977 * (i + 3)) % 1);
      if (sc < bs) { bs = sc; best = i; }
    });
    return best;
  }

  async function init(context, core, program) {
    gl = context; C = core; prog = program(VS, FS);
    uni = {}; for (const k of ['m', 'eye', 'sun', 'day', 'mid', 'atlas', 'tiles']) uni[k] = gl.getUniformLocation(prog, k);
    const get = u => fetch(u).then(r => { if (!r.ok) throw new Error(u); return r; });
    try {
      const [meta, bin, hb, img] = await Promise.all([get('data/arch.json').then(r => r.json()), get('data/arch.bin.gz').then(r => new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()),
        get('data/houses.bin').then(r => r.arrayBuffer()), get('data/atlas.png').then(r => r.blob()).then(createImageBitmap)]);
      tiles = meta.tiles;
      vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
      const far = box(), v = new Float32Array(bin);
      const data = new Float32Array(v.length + far.length); data.set(v); data.set(far, v.length);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      [[0, 3, 0], [1, 3, 12], [2, 2, 24], [3, 4, 32]].forEach(([l, n, o]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 48, o); });
      arch = meta.arch.map(a => ({ ...a, cx: (a.x0 + a.x1) / 2, cz: (a.z0 + a.z1) / 2 }));
      boxes = { start: v.length / 12, count: far.length / 12 };
      inst = gl.createBuffer();
      atlas = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, atlas);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      const h = new Float32Array(hb), n = h.length / 12;
      for (let i = 0; i < n; i++) {
        const r = h.subarray(i * 12, i * 12 + 12), g = C.ground(r[0], r[1]);
        all.push({ x: r[0], z: r[1], w: r[2], d: r[3], yaw: -r[4], g: g - 0.15, h: Math.max(4, r[6]), a: pick(r[0], r[1], r[2], r[3], r[7], r[8], g), s: Math.abs(Math.sin(r[0] * 3.1 + r[1] * 5.7)) % 1 });
      }
      ready = true;
      window.houseStats = () => ({ all: all.length, near: counts.slice(0, arch.length).map(c => c[1]), far: counts[arch.length] });
    } catch (e) { console.warn('houses:', e.message); }
  }

  function rebuild(px, pz) {
    const near = arch.map(() => []), far = [];
    for (const b of all) {
      const dx = b.x - px, dz = b.z - pz, d2 = dx * dx + dz * dz;
      if (d2 > FAR * FAR) continue;
      if (d2 < NEAR * NEAR) {
        const A = arch[b.a], cl = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
        const sx = cl(b.w / A.w, 0.7, 1.6), sz = cl(b.d / A.d, 0.7, 1.6), sy = cl(b.h / A.h, 0.8, 1.3);
        near[b.a].push(b.x, b.g, b.z, b.yaw, sx, sy, sz, b.s);
      } else far.push(b.x, b.g, b.z, b.yaw, b.w, b.h, b.d, b.s);
    }
    const all8 = [...near, far], total = all8.reduce((s, a) => s + a.length, 0);
    const buf = new Float32Array(total); let o = 0;
    all8.forEach((a, i) => { buf.set(a, o); counts[i] = [o / 8, a.length / 8]; o += a.length; });
    gl.bindBuffer(gl.ARRAY_BUFFER, inst); gl.bufferData(gl.ARRAY_BUFFER, buf, gl.DYNAMIC_DRAW);
    lx = px; lz = pz;
  }

  function draw(m, eye, sun, day, px, pz) {
    if (!ready) return;
    const now = performance.now();
    if (now - last > 800 && Math.hypot(px - lx, pz - lz) > 120) { rebuild(px, pz); last = now; }
    if (!counts.length) return;
    gl.useProgram(prog); gl.bindVertexArray(vao);
    gl.uniformMatrix4fv(uni.m, false, m); gl.uniform3fv(uni.eye, eye); gl.uniform3fv(uni.sun, sun); gl.uniform1f(uni.day, day);
    gl.uniform1f(uni.tiles, tiles); gl.activeTexture(gl.TEXTURE14); gl.bindTexture(gl.TEXTURE_2D, atlas); gl.uniform1i(uni.atlas, 14);
    gl.bindBuffer(gl.ARRAY_BUFFER, inst);
    for (const l of [4, 5]) { gl.enableVertexAttribArray(l); gl.vertexAttribDivisor(l, 1); }
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
    const shapes = [...arch.map(a => ({ s: a.start, n: a.count, mid: [a.cx, a.cz, 0] })), { s: boxes.start, n: boxes.count, mid: [0, 0, 0] }];
    shapes.forEach((sh, i) => {
      const [first, n] = counts[i]; if (!n) return;
      gl.uniform3fv(uni.mid, sh.mid);
      gl.bindBuffer(gl.ARRAY_BUFFER, inst);
      gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 32, first * 32); gl.vertexAttribPointer(5, 4, gl.FLOAT, false, 32, first * 32 + 16);
      gl.drawArraysInstanced(gl.TRIANGLES, sh.s, sh.n, n);
    });
    for (const l of [4, 5]) { gl.vertexAttribDivisor(l, 0); gl.disableVertexAttribArray(l); }
    gl.activeTexture(gl.TEXTURE0);
  }
  return { init, draw, set far(v) { FAR = v; NEAR = Math.min(800, v * 0.2); }, get ready() { return ready; } };
})();
