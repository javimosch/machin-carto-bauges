// LiDAR view: IGN's point clouds (LiDAR HD, EPT octrees in Lambert 93), streamed for what is looked at.
'use strict';
const Lidar = (() => {
  const BASE = 'https://data.geopf.fr/chunk/telechargement/download/lidarhd_fxx_ept/';
  const BLOCKS = ['PL_EPT', 'QL_EPT'];             // the two 50 km blocks under the 14 communes
  const BUDGET = 2500000, KEEP = 4000000, FROM = 4000;
  const nodes = new Map();                          // key -> node
  let gl, C, meta, roots = null, workers, turn = 0, prog, uni, edl, edlUni, target, wake, selected = [], loading = 0;
  const state = { points: 0, wanted: 0, have: 0, error: '' };

  const VS = `#version 300 es
layout(location=0) in vec4 p; uniform mat4 m; uniform vec2 size; uniform float scale; uniform int colour;
uniform sampler2D photo0, photo1, photo2, photo3; out vec3 c;
void main() {
  gl_Position = m * vec4(p.xyz, 1.0);
  gl_PointSize = clamp(scale / gl_Position.w, 2.0, 7.0);
  if (colour == 0) {
    vec2 uv = p.xz / size + 0.5, f = clamp(fract(min(uv * 2.0, vec2(1.99999))), 0.0004, 0.9996);
    vec3 a = textureLod(photo0, f, 0.0).rgb, b = textureLod(photo1, f, 0.0).rgb, d = textureLod(photo2, f, 0.0).rgb, e = textureLod(photo3, f, 0.0).rgb;
    c = pow(uv.y < 0.5 ? (uv.x < 0.5 ? a : b) : (uv.x < 0.5 ? d : e), vec3(0.8)) * 1.12;
  } else {
    int k = int(p.w);
    c = k == 2 ? vec3(.70,.58,.45) : k == 3 ? vec3(.66,.78,.36) : k == 4 ? vec3(.44,.68,.28) : k == 5 ? vec3(.24,.54,.28)
      : k == 6 ? vec3(.91,.43,.31) : k == 9 ? vec3(.28,.56,.90) : k == 17 ? vec3(.93,.83,.25) : vec3(.66,.66,.68);
  }
}`;
  const FS = `#version 300 es
precision highp float; in vec3 c; out vec4 o;
void main() { if (length(gl_PointCoord - 0.5) > 0.55) discard; o = vec4(c, 1.0); }`;
  // eye-dome lighting: darken what lies behind its neighbours, so shape reads without normals
  const EVS = `#version 300 es
void main() { gl_Position = vec4((gl_VertexID & 1) * 4 - 1, (gl_VertexID & 2) * 2 - 1, 0.0, 1.0); }`;
  const EFS = `#version 300 es
precision highp float; uniform sampler2D colour, depth; out vec4 o;
float z(ivec2 p) { float d = texelFetch(depth, p, 0).r; return d >= 1.0 ? 0.0 : log2(3600000.0 / (90020.0 - (2.0 * d - 1.0) * 89980.0)); }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy); float here = z(p), sum = 0.0;
  for (int k = 0; k < 4; k++) {
    float there = z(p + ivec2[4](ivec2(2,0), ivec2(-2,0), ivec2(0,2), ivec2(0,-2))[k]);
    if (here > 0.0 && there > 0.0) sum += min(0.05, max(0.0, here - there));
  }
  o = vec4(texelFetch(colour, p, 0).rgb * exp(-sum * 14.0), 1.0);
}`;

  function init(context, core, data, program, redraw) {
    gl = context; C = core; meta = data; wake = redraw;
    prog = program(VS, FS); edl = program(EVS, EFS);
    uni = {}; for (const n of ['m', 'size', 'scale', 'colour', 'photo0', 'photo1', 'photo2', 'photo3']) uni[n] = gl.getUniformLocation(prog, n);
    edlUni = {}; for (const n of ['colour', 'depth']) edlUni[n] = gl.getUniformLocation(edl, n);
  }

  async function start() {
    roots = [];
    workers = [0, 1, 2].map(() => { const w = new Worker('laz-worker.js'); w.onmessage = arrived; return w; });
    try {
      for (const block of BLOCKS) {
        const r = await fetch(BASE + block + '/ept.json');
        if (!r.ok) throw new Error('IGN ' + r.status);
        const e = await r.json();
        const n = make(block, 0, 0, 0, 0, e.bounds, e.span);
        roots.push(n);
        await hierarchy(n);
      }
    } catch (e) { state.error = 'IGN injoignable : ' + e.message; }
    wake();
  }
  // a node: its cube in map coordinates
  function make(block, d, x, y, z, bounds, span) {
    const key = `${block}/${d}-${x}-${y}-${z}`;
    let n = nodes.get(key);
    if (n) return n;
    const s = (bounds[3] - bounds[0]) / 2 ** d, e = bounds[0] + x * s, north = bounds[1] + y * s;
    const x0 = e - (meta.origin[0] + meta.width / 2), z1 = (meta.origin[1] - meta.depth / 2) - north;
    n = { key, block, d, x, y, z, bounds, span, size: s, min: [x0, bounds[2] + z * s, z1 - s], max: [x0 + s, bounds[2] + (z + 1) * s, z1], count: 0, state: 'none', used: 0 };
    nodes.set(key, n);
    return n;
  }
  async function hierarchy(n) {
    if (n.asked) return;
    n.asked = true;
    const r = await fetch(`${BASE}${n.block}/ept-hierarchy/${n.d}-${n.x}-${n.y}-${n.z}.json`);
    if (!r.ok) return;
    n.table = await r.json();
    n.count = n.table[`${n.d}-${n.x}-${n.y}-${n.z}`];
    wake();
  }
  function children(n) {
    const out = [];
    for (let k = 0; k < 8; k++) {
      const x = n.x * 2 + (k & 1), y = n.y * 2 + (k >> 1 & 1), z = n.z * 2 + (k >> 2 & 1), id = `${n.d + 1}-${x}-${y}-${z}`;
      const table = n.table || n.from;
      if (!table || table[id] === undefined) continue;
      const c = make(n.block, n.d + 1, x, y, z, n.bounds, n.span);
      if (table[id] === -1) { if (!c.table) { hierarchy(c); continue; } }
      else { c.count = table[id]; c.from = table; }
      out.push(c);
    }
    return out;
  }
  // inside the view, by the camera's matrix (column major)
  function seen(n, m) {
    for (let p = 0; p < 6; p++) {
      const a = p >> 1, sign = p & 1 ? -1 : 1;
      const q = [0, 1, 2, 3].map(k => m[k * 4 + 3] + sign * m[k * 4 + a]);
      if (q[0] * (q[0] > 0 ? n.max[0] : n.min[0]) + q[1] * (q[1] > 0 ? n.max[1] : n.min[1]) + q[2] * (q[2] > 0 ? n.max[2] : n.min[2]) + q[3] < 0) return false;
    }
    return true;
  }
  // best first: the node whose points are furthest apart on screen is taken, then its children compete
  function select(m, eye, cam, height) {
    const pixels = height / (2 * Math.tan(Math.PI / 8)), reach = Math.max(350, cam.dist * 1.5);
    const gap = n => {
      const d = Math.hypot(...[0, 1, 2].map(i => Math.max(n.min[i] - eye[i], 0, eye[i] - n.max[i])));
      return n.size / n.span * pixels / Math.max(d, 30);
    };
    const near = n => Math.hypot(Math.max(n.min[0] - cam.x, 0, cam.x - n.max[0]), Math.max(n.min[2] - cam.z, 0, cam.z - n.max[2])) < reach && seen(n, m);
    const queue = roots.filter(near).map(n => [gap(n), n]), out = [];
    let points = 0;
    while (queue.length && points < BUDGET) {
      let best = 0;
      for (let i = 1; i < queue.length; i++) if (queue[i][0] > queue[best][0]) best = i;
      const [g, n] = queue.splice(best, 1)[0];
      if (n.count > 0) { out.push(n); points += n.count; }
      if (g > 1.4) for (const c of children(n)) if (near(c)) queue.push([gap(c), c]);
    }
    return out;
  }

  function fetchNode(n) {
    n.state = 'loading'; loading++;
    workers[turn++ % workers.length].postMessage({ id: n.key, url: `${new URL(BASE + n.block)}/ept-data/${n.d}-${n.x}-${n.y}-${n.z}.laz` });
  }
  function arrived({ data }) {
    const n = nodes.get(data.id);
    loading--;
    if (data.error) { console.error(data.error); n.state = 'failed'; wake(); return; }
    const raw = Number(C.buffer(BigInt(data.raw.byteLength))), out = Number(C.buffer(BigInt(data.n * 16)));
    new Uint8Array(C.memory.buffer).set(new Uint8Array(data.raw), raw);
    const { scale: s, offset: o } = data;
    n.n = Number(C.points(BigInt(data.n), BigInt(raw), BigInt(data.len),
      s[0], o[0] - (meta.origin[0] + meta.width / 2), -s[1], (meta.origin[1] - meta.depth / 2) - o[1], s[2], o[2], BigInt(out)));
    n.vao = gl.createVertexArray(); n.buffer = gl.createBuffer();
    gl.bindVertexArray(n.vao); gl.bindBuffer(gl.ARRAY_BUFFER, n.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(C.memory.buffer, out, n.n * 4), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
    if (Lidar.sink) Lidar.sink(new Float32Array(C.memory.buffer, out, n.n * 4), n.n);
    C.release(BigInt(raw)); C.release(BigInt(out));
    n.state = 'ready'; state.points += n.n;
    wake();
  }
  function evict(now) {
    if (state.points <= KEEP) return;
    for (const n of [...nodes.values()].filter(n => n.state === 'ready' && n.used < now).sort((a, b) => a.used - b.used)) {
      gl.deleteVertexArray(n.vao); gl.deleteBuffer(n.buffer); n.state = 'none'; state.points -= n.n;
      if (state.points <= KEEP * 0.8) break;
    }
  }

  // choose, ask for what is missing; returns the radius within which the terrain makes way for the points
  let stamp = 0;
  function update(m, eye, cam, height) {
    if (!roots) { start(); return 0; }
    if (cam.dist > FROM) { selected = []; state.wanted = state.have = 0; return 0; }
    selected = select(m, eye, cam, height);
    stamp++;
    for (const n of selected) { n.used = stamp; if (n.state === 'none' && loading < 9) fetchNode(n); }
    evict(stamp);
    state.wanted = selected.length; state.have = selected.filter(n => n.state === 'ready').length;
    return state.wanted && state.have >= state.wanted * 0.85 ? Math.max(250, cam.dist * 0.9) : 0;
  }
  function draw(m, size, height, colour) {
    gl.useProgram(prog);
    gl.uniformMatrix4fv(uni.m, false, m); gl.uniform2f(uni.size, ...size); gl.uniform1i(uni.colour, colour);
    gl.uniform1f(uni.scale, 0.8 * height / (2 * Math.tan(Math.PI / 8)));
    for (let k = 0; k < 4; k++) gl.uniform1i(uni['photo' + k], k);
    for (const n of selected) if (n.state === 'ready') { gl.bindVertexArray(n.vao); gl.drawArrays(gl.POINTS, 0, n.n); }
  }
  // the scene goes to textures, then to the screen through the eye-dome pass
  function begin(w, h) {
    if (!target || target.w !== w || target.h !== h) {
      if (target) { gl.deleteFramebuffer(target.fb); gl.deleteTexture(target.colour); gl.deleteTexture(target.depth); }
      const tex = (unit, format) => {
        const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        return t;
      };
      target = { w, h, fb: gl.createFramebuffer(), colour: tex(6, gl.RGBA8), depth: tex(7, gl.DEPTH_COMPONENT24) };
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.colour, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, target.depth, 0);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb);
  }
  function end() {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(edl); gl.disable(gl.DEPTH_TEST);
    gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, target.colour);
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, target.depth);
    gl.uniform1i(edlUni.colour, 6); gl.uniform1i(edlUni.depth, 7);
    gl.bindVertexArray(null); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);
  }
  function label(dist) {
    if (state.error) return state.error;
    if (dist > FROM) return 'LiDAR : zoomez davantage';
    const drawn = selected.reduce((s, n) => s + (n.state === 'ready' ? n.n : 0), 0);
    return `LiDAR ${(drawn / 1e6).toFixed(1).replace('.', ',')} M points` + (state.have < state.wanted ? ` · chargement ${state.have}/${state.wanted}` : '');
  }
  return { init, update, draw, begin, end, label, state, FROM };
})();
