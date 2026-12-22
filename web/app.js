'use strict';
// The page: WebGL, input and DOM. Geography and maths are in core.wasm (src/core.src).
const $ = s => document.querySelector(s);
const canvas = $('#map');
// Quality: "light" for phones and weak GPUs (no volumetric clouds, no grass, trees and houses nearer, no cast shadows, a lower render scale, no MSAA).
// Auto picks it on a touch screen, a small screen or little memory; it is also reached live when the game runs too slowly.
const Q = (() => {
  let saved = 'auto'; try { saved = localStorage.getItem('bauges-quality') || 'auto'; } catch (e) { /* private window */ }
  const weak = (matchMedia('(pointer: coarse)').matches && Math.min(innerWidth, innerHeight) < 900) || innerWidth < 700 || (navigator.deviceMemory && navigator.deviceMemory <= 4) || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  const q = { mode: saved, light: saved === 'light' || (saved === 'auto' && weak) };
  return q;
})();
const gl = canvas.getContext('webgl2', { antialias: !Q.light });
let C, meta, W, D, prog, uni, count, shadowTex, overlayTex, labelIn, labelOut, labelEls, dirty = true, sunDirty = true, shadowTimer = 0;
const cam = { x: 0, z: 0, yaw: 0.35, pitch: 0.55, dist: 17000 };
const ui = { colour: 0, view: 0, analysis: 0, names: true, borders: true, shade: true, trails: true };
const LIMITS = { minDist: 150, maxDist: 45000, minPitch: 0.08, maxPitch: 1.55 };

const VS = `#version 300 es
layout(location=0) in vec3 p; layout(location=1) in vec3 n;
uniform mat4 m; uniform vec3 hole; out vec3 vp; out vec3 vn;
void main() {
  vp = p; vn = n;
  // under the point cloud the ground sinks a little: it fills the gaps between points without hiding any
  float sink = hole.z > 0.0 ? 3.0 * (1.0 - smoothstep(hole.z * 0.9, hole.z * 1.1, distance(p.xz, hole.xy))) : 0.0;
  gl_Position = m * vec4(p.x, p.y - sink, p.z, 1.0);
}`;
const FS = `#version 300 es
precision highp float;
in vec3 vp; in vec3 vn; out vec4 o;
uniform sampler2D photo0, photo1, photo2, photo3, shadows, overlay;
uniform sampler2D sharp0, sharp1; uniform vec3 box0, box1;
uniform highp sampler2DArray dtex; uniform vec2 size; uniform vec3 sun, eye; uniform int view, analysis; uniform float shade, borders;
vec3 photo(vec2 uv) {
  vec2 q = uv * 2.0, f = clamp(fract(min(q, vec2(1.99999))), 0.0004, 0.9996);
  vec3 a = texture(photo0, f).rgb, b = texture(photo1, f).rgb, c = texture(photo2, f).rgb, d = texture(photo3, f).rgb;
  return uv.y < 0.5 ? (uv.x < 0.5 ? a : b) : (uv.x < 0.5 ? c : d);
}
// a patch of sharp photo over the base one, faded in from its edges
vec3 patched(vec3 c, sampler2D s, vec3 box, vec2 at) {
  vec2 q = box.z > 0.0 ? (at - box.xy) / box.z : vec2(-1.0);
  vec3 t = texture(s, q).rgb;                        // sampled always: mipmaps need it
  float edge = min(min(q.x, q.y), min(1.0 - q.x, 1.0 - q.y));
  return mix(c, t, smoothstep(0.0, 0.08, edge));
}
vec3 relief(float h) {
  vec3 c = mix(vec3(.33,.45,.27), vec3(.55,.62,.36), smoothstep(300.0, 800.0, h));
  c = mix(c, vec3(.66,.58,.42), smoothstep(800.0, 1400.0, h));
  c = mix(c, vec3(.62,.58,.55), smoothstep(1400.0, 1800.0, h));
  return mix(c, vec3(.92,.93,.94), smoothstep(1850.0, 2200.0, h));
}
float hash(ivec2 c) {
  uvec2 u = uvec2(c);
  uint h = u.x * 374761393u + u.y * 668265263u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  return float((h ^ (h >> 16u)) & 1023u) / 1023.0;
}
float speck(vec2 q) {
  ivec2 i = ivec2(floor(q)); vec2 f = fract(q); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + ivec2(1, 0)), f.x), mix(hash(i + ivec2(0, 1)), hash(i + ivec2(1, 1)), f.x), f.y);
}
vec3 sky(float day) { return mix(vec3(.04,.05,.10), vec3(.70,.78,.85), day); }
float valleyMist(float y0, float y1, float dist) {   // a mist that thins exponentially with height (after Ridge's marine layer), as an optical depth
  float a = max(y0 - 560.0, 0.0) / 240.0, b = max(y1 - 560.0, 0.0) / 240.0;
  float k = abs(b - a) < 0.02 ? exp(-a) : (exp(-a) - exp(-b)) / (b - a);
  return 0.00042 * dist * k;
}
void main() {
  vec3 n = normalize(vn);
  vec2 uv = vp.xz / size + 0.5;
  float day = smoothstep(-0.05, 0.12, sun.y);
  float lit = mix(1.0, texture(shadows, uv).r, shade);
  float diff = max(dot(n, sun), 0.0) * lit * day;
  vec3 base = view == 0 ? pow(patched(patched(photo(uv), sharp1, box1, vp.xz), sharp0, box0, vp.xz), vec3(0.9)) * 1.02 : relief(vp.y);
  // the photos are metres per pixel: from a few metres up, grain gives the ground something to be
  float close = 1.0 - smoothstep(40.0, 260.0, length(vp - eye));
  if (close > 0.0) {
    float g = speck(vp.xz * 2.5) * 0.4 + speck(mat2(.8, .6, -.6, .8) * vp.xz * 0.7) * 0.35 + speck(mat2(.6, -.8, .8, .6) * vp.xz * 0.13) * 0.25;
    base *= mix(1.0, 0.85 + 0.3 * g, close);      // only a little: the sharp patch carries the detail
  }
  // textures from machin-texgen, near the eye: turf grain on the grass, scree and rock on the steep ground (three projections, no stretching)
  float dcl = 1.0 - smoothstep(30.0, 420.0, length(vp - eye));
  if (dcl > 0.0 && view == 0) {
    float sl = degrees(acos(clamp(n.y, 0.0, 1.0)));
    vec3 t1 = texture(dtex, vec3(vp.xz * 0.42, 1.0)).rgb, t2 = texture(dtex, vec3(vp.xz * 0.077 + 0.31, 1.0)).rgb;
    float tl = clamp(dot(t1, vec3(.3, .6, .1)) / 0.2, 0.35, 1.8) * 0.65 + clamp(dot(t2, vec3(.3, .6, .1)) / 0.2, 0.5, 1.6) * 0.35;
    vec3 w = pow(abs(n), vec3(4.0)); w /= w.x + w.y + w.z;
    vec3 r = texture(dtex, vec3(vp.xy * 0.23, 0.0)).rgb * w.z + texture(dtex, vec3(vp.zy * 0.23, 0.0)).rgb * w.x + texture(dtex, vec3(vp.xz * 0.23, 0.0)).rgb * w.y;
    float tone = dot(base, vec3(.3, .6, .1));
    float rw = smoothstep(33.0, 50.0, sl) * dcl;
    // pale, colourless flat ground in the photo (frost, glare, bare earth) reads as snow in June: pull it toward the turf
    float sat = max(base.r, max(base.g, base.b)) - min(base.r, min(base.g, base.b));
    float pale = smoothstep(0.5, 0.78, tone) * (1.0 - smoothstep(0.06, 0.2, sat)) * (1.0 - smoothstep(26.0, 36.0, sl)) * dcl;
    base = mix(base, t1 * (0.9 + 0.5 * tone), pale * 0.6);
    base = mix(base * mix(1.0, tl, 0.7 * dcl), r * (0.55 + 0.9 * tone) * 1.15, rw * 0.7);
  }
  // a two-stop tonal ramp (Ridge scales its albedo between a dark and a bright stop): shadows a little deeper, lights a little cleaner, colour a little more muted
  if (view == 0) { float lm = dot(base, vec3(.3, .6, .1)); base = mix(vec3(lm), base, 0.92) * mix(0.84, 1.14, smoothstep(0.1, 0.7, lm)); }
  // photos carry their own light: shade them less than the bare relief
  vec3 amb = mix(vec3(.30,.35,.48), vec3(.46,.52,.62), day);
  vec3 warm = mix(vec3(1.25,.72,.45), vec3(1.0,.96,.90), smoothstep(0.02, 0.45, sun.y));
  vec3 c = base * (amb * (view == 0 ? 1.25 : 0.95) * (0.75 + 0.25 * n.y) + warm * diff * (view == 0 ? 0.6 : 0.9));
  if (view == 0) c = mix(vec3(dot(c, vec3(.3, .6, .1))), c, 1.18);
  float slope = degrees(acos(clamp(n.y, 0.0, 1.0)));
  vec3 grey = vec3(dot(c, vec3(.3,.6,.1))) * 0.9 + 0.08;
  if (analysis == 1) {
    vec3 k = slope < 30.0 ? grey : slope < 35.0 ? vec3(.96,.86,.25) : slope < 40.0 ? vec3(.96,.55,.15) : slope < 45.0 ? vec3(.86,.18,.16) : vec3(.55,.2,.7);
    c = slope < 30.0 ? k : mix(grey, k, 0.82);
  } else if (analysis == 2) {
    float a = atan(n.x, -n.z);                      // 0 north, +90° east
    vec3 k = 0.55 + 0.4 * cos(a + vec3(0.0, -2.1, -4.2) - vec3(3.84));
    c = mix(grey, k * (0.65 + 0.35 * diff + 0.2), clamp((slope - 4.0) / 12.0, 0.0, 0.85));
  } else if (analysis == 3) {
    c = mix(grey, vec3(.20,.78,.45), slope < 7.0 ? 0.8 : slope < 12.0 ? 0.35 : 0.0);
  }
  vec4 ov = texture(overlay, uv);                   // dims what lies outside the 14 communes
  if (borders > 0.5) c = mix(c, ov.rgb, ov.a);
  // haze: thicker low in the valleys, bluer with distance, warm toward a low sun
  float dist = length(vp - eye);
  vec3 view_dir = (vp - eye) / max(dist, 1.0);
  float low = exp(-max(vp.y - 500.0, 0.0) / 900.0);
  float far = 1.0 - exp(-dist * (0.000018 + 0.000045 * low) - valleyMist(eye.y, vp.y, dist));
  float glow = pow(max(dot(view_dir, -normalize(vec3(sun.x, 0.0, sun.z) + 1e-4)), 0.0), 3.0) * (1.0 - smoothstep(0.1, 0.6, sun.y));
  vec3 mist = mix(sky(day), vec3(.62,.70,.79) * (0.4 + 0.6 * day), 0.5);
  mist = mix(mist, vec3(1.0, .72, .48) * day, glow * 0.6);
  o = vec4(mix(c, mist, clamp(far, 0.0, 0.92)), 1.0);
}`;

function shader(type, src) {
  const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}
function texture(unit, image, mip) {
  const t = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
  if (image) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  if (mip) {
    gl.generateMipmap(gl.TEXTURE_2D);
    const a = gl.getExtension('EXT_texture_filter_anisotropic');
    if (a) gl.texParameterf(gl.TEXTURE_2D, a.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  }
  return t;
}
const load = (url, as) => fetch(url).then(r => { if (!r.ok) throw new Error(url + ' ' + r.status); return r[as](); });
const image = url => new Promise((ok, no) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => no(new Error(url)); i.src = url; });   // CORS-clean, so WebGL accepts it even from a CDN

// ---- 5 m tiles: around what is looked at, once close enough ----
const fine = new Map();        // tile -> { vao, buffer } : loaded in the core and drawn, always both
const fetched = new Map();     // tile -> delta samples on their way, or waiting to be meshed
const FINE_FROM = 9000, KEEP = 32;
let fineSet, fineIdx, mainVao, chunkCols;
const centre = c => [(c % chunkCols) * 1280 + 640 - W / 2, Math.floor(c / chunkCols) * 1280 + 640 - D / 2];
const away = c => { const p = centre(c); return Math.hypot(p[0] - cam.x, p[1] - cam.z); };

function wanted() {
  if (cam.dist > FINE_FROM) return [];
  const radius = Math.max(1600, Math.min(3300, cam.dist * 0.9));
  return [...fineSet].filter(c => away(c) < radius).sort((a, b) => away(a) - away(b)).slice(0, 24);
}
function drop(c) {
  const t = fine.get(c);
  gl.deleteVertexArray(t.vao); gl.deleteBuffer(t.buffer); C.fine_unload(BigInt(c)); fine.delete(c);
}
function tiles() {
  const want = wanted();
  let changed = false;
  if (cam.dist > FINE_FROM * 1.15) for (const c of [...fine.keys()]) { drop(c); changed = true; }
  let busy = [...fetched.values()].filter(v => v === null).length;
  for (const c of want) {
    if (fine.has(c) || fetched.has(c) || busy >= 4) continue;
    fetched.set(c, null); busy++;
    const name = `data/fine/${c % chunkCols}_${Math.floor(c / chunkCols)}.gzd`;
    fetch(name).then(r => { if (!r.ok) throw new Error(name + ' ' + r.status); return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); })
      .then(d => { fetched.set(c, d); dirty = true; })
      .catch(e => { console.error(e); fetched.set(c, false); });   // stays false: not asked for again
  }
  for (const [c, data] of fetched) {
    if (!data) continue;
    fetched.delete(c);
    if (!want.includes(c)) continue;
    const at = Number(C.buffer(BigInt(data.byteLength)));
    new Uint8Array(C.memory.buffer).set(new Uint8Array(data), at);
    C.fine_load(BigInt(c), BigInt(at));
    const p = Number(C.fine_mesh(BigInt(c)));
    fine.set(c, terrainVao(new Float32Array(C.memory.buffer, p, 257 * 257 * 6), fineIdx));
    changed = true;
    break;                                    // one per frame keeps the map moving
  }
  while (fine.size > KEEP) { drop([...fine.keys()].sort((a, b) => away(b) - away(a))[0]); changed = true; }
  if (changed) { dirty = true; laterDrape(); }
  const left = want.filter(c => !fine.has(c) && fetched.get(c) !== false).length;
  if (ui.view !== 2) $('#detail').textContent = left ? `relief 5 m… ${want.length - left}/${want.length}` : want.length ? 'relief 5 m' : 'relief 20 m';
}
function terrainVao(verts, indexBuffer) {
  const vao = gl.createVertexArray(), buffer = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
  for (const k of [0, 1]) { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, 3, gl.FLOAT, false, 24, k * 12); }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
  return { vao, buffer };
}
function drawTerrain() {
  // the 20 m mesh, leaving out the tiles that are drawn at 5 m
  gl.bindVertexArray(mainVao);
  const n = chunkCols * Number(C.chunk_rows());
  let from = -1;
  for (let c = 0; c <= n; c++) {
    const coarse = c < n && !fine.has(c);
    if (coarse && from < 0) from = Number(C.chunk_start(BigInt(c)));
    if (!coarse && from >= 0) { gl.drawElements(gl.TRIANGLES, Number(C.chunk_start(BigInt(c))) - from, gl.UNSIGNED_INT, from * 4); from = -1; }
  }
  for (const t of fine.values()) { gl.bindVertexArray(t.vao); gl.drawElements(gl.TRIANGLES, 256 * 256 * 6, gl.UNSIGNED_INT, 0); }
}

// ---- trails: flat polylines, laid on whatever ground is drawn, as screen-wide ribbons ----
let trails, lineProg, lineUni, chosen = -1, drapeTimer = 0;
const lines = {};                              // 'all' and 'route': { flat, n, vao, buffer, count }
const TVS = `#version 300 es
layout(location=0) in vec3 a; layout(location=1) in vec3 b; layout(location=2) in float kind;
uniform mat4 m; uniform vec3 eye; uniform vec2 screen; uniform float casing, scale;
out float k;
vec4 clip(vec3 p) { float d = length(p - eye); return m * vec4(p - (p - eye) / d * min(d * 0.5, 5.0 + 0.004 * d), 1.0); }
void main() {
  vec4 p = clip(a), q = clip(b);
  if (p.w < 20.0 || q.w < 20.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 d = (q.xy / q.w - p.xy / p.w) * screen;
  d = length(d) > 0.001 ? normalize(d) : vec2(1.0, 0.0);
  float width = (kind > 2.5 ? 1.8 : kind > 1.5 ? 5.0 : kind > 0.5 ? 2.8 : 1.4) * scale + casing * 2.0;
  vec4 at = (gl_VertexID & 2) == 0 ? p : q;
  float side = (gl_VertexID & 1) == 0 ? -1.0 : 1.0, end = (gl_VertexID & 2) == 0 ? -1.0 : 1.0;
  at.xy += (vec2(-d.y, d.x) * side + d * end * 0.5) * width / screen * at.w;
  gl_Position = at; k = kind;
}`;
const TFS = `#version 300 es
precision highp float; in float k; out vec4 o; uniform float casing;
void main() {
  vec3 c = k > 2.5 ? vec3(.93,.95,1.0) : k > 1.5 ? vec3(.18,.83,1.0) : k > 0.5 ? vec3(.91,.27,.23) : vec3(1.0,.88,.54);
  o = vec4(casing > 0.0 ? (k > 0.5 ? vec3(1.0) : vec3(.15,.12,.05)) : c, 1.0);
}`;
function segments(ids, kindOf) {
  const out = [];
  for (const i of ids) { const w = trails.ways[i], p = w.p; for (let j = 0; j + 3 < p.length; j += 2) out.push(p[j], p[j + 1], p[j + 2], p[j + 3], kindOf(w)); }
  return out;
}
function setLine(name, segs) {
  const l = lines[name] || (lines[name] = { flat: 0, n: 0, vao: gl.createVertexArray(), buffer: gl.createBuffer(), count: 0 });
  C.release(BigInt(l.flat));
  l.n = segs.length / 5; l.flat = Number(C.buffer(BigInt(Math.max(1, segs.length) * 4)));
  new Float32Array(C.memory.buffer, l.flat, segs.length).set(segs);
  drape(l);
}
function drape(l) {
  l.count = Number(C.drape(BigInt(l.n), BigInt(l.flat), 0n));
  const out = Number(C.buffer(BigInt(Math.max(1, l.count) * 28)));
  C.drape(BigInt(l.n), BigInt(l.flat), BigInt(out));
  gl.bindVertexArray(l.vao); gl.bindBuffer(gl.ARRAY_BUFFER, l.buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(C.memory.buffer, out, l.count * 7), gl.STATIC_DRAW);
  [[0, 3, 0], [1, 3, 12], [2, 1, 24]].forEach(([k, n, at]) => { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, n, gl.FLOAT, false, 28, at); gl.vertexAttribDivisor(k, 1); });
  C.release(BigInt(out));
}
function laterDrape() {
  clearTimeout(drapeTimer);
  drapeTimer = setTimeout(() => { for (const l of Object.values(lines)) drape(l); dirty = true; }, 120);
}
function drawTrails(m, eye, ratio) {
  gl.useProgram(lineProg); gl.disable(gl.CULL_FACE); gl.depthMask(false);
  gl.uniformMatrix4fv(lineUni.m, false, m); gl.uniform3fv(lineUni.eye, eye);
  gl.uniform2f(lineUni.screen, canvas.width, canvas.height);
  gl.uniform1f(lineUni.scale, ratio * (cam.dist > 14000 ? 0.7 : 1));
  for (const name of ['borders', 'paths', 'marked', 'route', 'target']) {
    const l = lines[name];
    const trail = name === 'paths' || name === 'marked';
    if (!l || !l.count || (trail && !ui.trails) || (name === 'borders' && !ui.borders)) continue;
    if (name === 'paths' && cam.dist > 12000) continue;     // seen from far, unmarked paths are only noise
    gl.bindVertexArray(l.vao);
    // an outline first: the chosen route always, marked trails when close
    if (name === 'route' || (name === 'marked' && cam.dist < 12000)) {
      gl.uniform1f(lineUni.casing, ratio);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, l.count);
    }
    gl.uniform1f(lineUni.casing, 0);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, l.count);
  }
  gl.depthMask(true); gl.enable(gl.CULL_FACE); gl.useProgram(prog);
}
function routeList() {
  trails.routes.forEach((r, k) => {
    const li = document.createElement('li'), name = document.createElement('span'), km = document.createElement('small');
    name.textContent = r.name; km.textContent = `${r.km} km`; li.append(name, km);
    li.addEventListener('click', () => {
      chosen = chosen === k ? -1 : k;
      [...$('#routes').children].forEach((e, j) => e.classList.toggle('on', j === chosen));
      setLine('route', chosen < 0 ? [] : segments(r.ways, () => 2)); dirty = true;
      if (chosen < 0) return;
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (const i of r.ways) { const p = trails.ways[i].p; for (let j = 0; j < p.length; j += 2) { x0 = Math.min(x0, p[j]); x1 = Math.max(x1, p[j]); z0 = Math.min(z0, p[j + 1]); z1 = Math.max(z1, p[j + 1]); } }
      fly((x0 + x1) / 2, (z0 + z1) / 2, Math.max(2000, Math.max(x1 - x0, z1 - z0) * 1.5));
      $('#panel').classList.remove('open');
    });
    $('#routes').appendChild(li);
  });
}

// communes: outlines, and a dimming of everything outside them
function overlay() {
  const c = document.createElement('canvas'); c.width = 2048; c.height = Math.round(2048 * D / W);
  const g = c.getContext('2d');
  const trace = ring => { ring.forEach((p, k) => g[k ? 'lineTo' : 'moveTo']((p[0] / W + .5) * c.width, (p[1] / D + .5) * c.height)); g.closePath(); };
  g.fillStyle = 'rgba(14,18,24,0.5)'; g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000';
  for (const m of meta.communes) for (const r of m.rings) { g.beginPath(); trace(r); g.fill(); g.lineWidth = 2; g.stroke(); }
  g.globalCompositeOperation = 'source-over';
  return c;
}
function communeAt(x, z) {
  return meta.communes.find(m => m.rings.some(r => {
    let inside = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++)
      if ((r[i][1] > z) !== (r[j][1] > z) && x < (r[j][0] - r[i][0]) * (z - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) inside = !inside;
    return inside;
  }));
}

function when() {
  const day = +$('#day').value, hour = +$('#hour').value;
  const date = new Date(Date.UTC(2027, 0, day));
  const hm = `${Math.floor(hour)} h ${String(Math.floor(hour % 1 * 60)).padStart(2, '0')}`;
  $('#when').textContent = `${date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' })} · ${hm}`;
  C.sun(meta.lat, meta.lon, BigInt(day), hour);
  dirty = true;                              // the light follows at once,
  clearTimeout(shadowTimer);                 // the cast shadows (a third of a second) once the slider rests
  shadowTimer = setTimeout(() => { sunDirty = dirty = true; }, 160);
}
function now() {
  const t = new Date();
  $('#day').value = Math.min(365, Math.floor((t - new Date(t.getFullYear(), 0, 1)) / 864e5) + 1);
  $('#hour').value = Math.round((t.getHours() + t.getMinutes() / 60) * 20) / 20;
  when();
}
// The clock times worth looking at on the chosen day, from where the sun really is (a June sunset is not at 19 h 45).
function presetHour(name) {
  const day = BigInt(+$('#day').value);
  let rise = 6, set = 20;
  for (let h = 0; h < 24; h += 0.05) {
    const a = C.sun(meta.lat, meta.lon, day, h), b = C.sun(meta.lat, meta.lon, day, h + 0.05);
    if (a < 0 && b >= 0) rise = h + 0.05;
    if (a >= 0 && b < 0) set = h;
  }
  const t = { dawn: rise + 0.2, noon: (rise + set) / 2, eve: set - 1.6, dusk: set - 0.08, night: 0 }[name];
  C.sun(meta.lat, meta.lon, day, +$('#hour').value);
  return Math.round(t * 100) / 100;
}
// time passing: x seconds of sky per second, rolling over midnight into the next day
// rock, turf and needle textures: three layers of one array on unit 10, shared by the terrain and the trees
function loadGround() {
  const flat = gl.createTexture(); gl.activeTexture(gl.TEXTURE10); gl.bindTexture(gl.TEXTURE_2D_ARRAY, flat);   // grey until the picture is in
  gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, 1, 1, 3, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(12).fill(110));
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.activeTexture(gl.TEXTURE0);
  const img = new Image(); img.crossOrigin = 'anonymous';
  img.onload = () => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 1536;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const tex = gl.createTexture(); gl.activeTexture(gl.TEXTURE10); gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
    gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, 512, 512, 3, 0, gl.RGBA, gl.UNSIGNED_BYTE, g.getImageData(0, 0, 512, 1536).data);
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
    const an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an) gl.texParameterf(gl.TEXTURE_2D_ARRAY, an.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    gl.activeTexture(gl.TEXTURE0); dirty = true;
  };
  img.src = 'data/detail.png';
}
// what "light" switches off, applied at start and again if the game turns out to be too slow
function applyQuality() {
  Trees.range = Q.light ? 650 : 1600; Houses.far = Q.light ? 2200 : 5000;
  if (Q.light && ui.shade) { ui.shade = false; $('#shade').checked = false; }
  $('#quality').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.q === Q.mode));
  $('#qnote').textContent = Q.light ? 'Mode léger actif : pas de nuages volumétriques, d’herbe ni d’ombres portées.' : '';
  dirty = true;
}
let slowFor = 0;                                       // seconds the game has run under ~18 fps in the full mode
function watchSpeed(raw) {
  if (Q.light || !Game.on || Q.mode === 'full') { slowFor = 0; return; }
  if (raw > 0.055 && raw < 1) slowFor += raw; else slowFor = Math.max(0, slowFor - raw * 2);
  if (slowFor > 5) {
    Q.light = true; applyQuality(); slowFor = 0;
    const t = $('#toast'); t.textContent = 'Trop lent : mode léger activé (réglable dans le panneau, Qualité).'; t.hidden = false; setTimeout(() => { t.hidden = true; }, 6000);
  }
}
let lapse = false, lapseShadow = 0;
function lapseStep(dt) {
  if (!lapse) return;
  const speed = +$('#speed').value;
  let hour = +$('#hour').value + dt * speed / 3600, day = +$('#day').value;
  while (hour >= 24) { hour -= 24; day = day % 365 + 1; }
  $('#hour').value = hour; $('#day').value = day;
  const d = +$('#day').value;
  const at = new Date(Date.UTC(2027, 0, d));
  const hm = `${Math.floor(hour)} h ${String(Math.floor(hour % 1 * 60)).padStart(2, '0')}`;
  $('#when').textContent = `${at.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' })} · ${hm}`;
  C.sun(meta.lat, meta.lon, BigInt(d), hour);
  dirty = true;
  const t = performance.now();
  if (t - lapseShadow > 1200) { lapseShadow = t; sunDirty = true; }        // the cast shadows follow, a little behind
}

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const raw = ((now || last) - last) / 1000;
  const dt = Math.min(0.05, Math.max(0.001, raw)); last = now || last;
  watchSpeed(raw);
  lapseStep(dt);
  Touch.sync(Game.on ? Game.phase : 'off', Game.standing);
  if (Game.on) { Game.update(dt); dirty = true; }
  tiles();
  if (sunDirty && ui.shade) {
    dirty = true;
    const w = Number(C.shadow_cols()), h = Number(C.shadow_rows()), p = Number(C.shadows());
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, shadowTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(C.memory.buffer, p, w * h));
    sunDirty = false;
  }
  const r = Q.light ? Math.min(window.devicePixelRatio || 1, 1.5) * 0.75 : Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(canvas.clientWidth * r), h = Math.round(canvas.clientHeight * r);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; dirty = true; }
  if (!dirty) return;
  dirty = false;
  const chase = Game.on ? Game.camera(w / h, dt) : null;
  const m = chase ? chase.m : Number(C.camera(cam.x, cam.z, cam.yaw, cam.pitch, cam.dist, w / h));
  const sun = [C.sun_x(), C.sun_y(), C.sun_z()];
  const day = Math.min(1, Math.max(0, (sun[1] + .05) / .17));
  const cp = Math.cos(cam.pitch);
  const eye = chase ? chase.eye : [cam.x - Math.sin(cam.yaw) * cp * cam.dist, C.ground(cam.x, cam.z) + Math.sin(cam.pitch) * cam.dist, cam.z + Math.cos(cam.yaw) * cp * cam.dist];
  const matrix = new Float32Array(C.memory.buffer, m, 16).slice();
  const cloud = ui.view === 2 && !chase;
  const hole = cloud ? Lidar.update(matrix, eye, cam, h) : 0;
  if (cloud) Lidar.begin(w, h); else if (chase && Clouds.state.ready && !Q.light) Clouds.begin(w, h); else gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, w, h);
  gl.clearColor(.04 + .66 * day, .05 + .73 * day, .10 + .75 * day, 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  if (!cloud) Sky.draw(matrix, eye, sun);
  gl.useProgram(prog);
  gl.uniformMatrix4fv(uni.m, false, matrix);
  gl.uniform3f(uni.hole, cam.x, cam.z, hole);
  gl.uniform3fv(uni.sun, sun);
  if (chase) Detail.update(chase.focus[0], chase.focus[1], chase.focus[2]);
  else Detail.update(cam.x, cam.z, cam.dist);
  Detail.use(ui.view === 0);
  gl.uniform3fv(uni.eye, eye);
  gl.uniform1i(uni.view, cloud ? 0 : ui.view); gl.uniform1i(uni.analysis, cloud ? 0 : ui.analysis);
  gl.uniform1f(uni.shade, ui.shade ? 1 : 0); gl.uniform1f(uni.borders, ui.borders ? 1 : 0);
  drawTerrain();
  if (cloud) Lidar.draw(matrix, [W, D], h, ui.colour);
  drawTrails(matrix, eye, r);
  if (!Q.light && !chase && !cloud && Grass.draw(matrix, eye, sun, day, { x: 0.94, z: 0.34, strength: 0.4 }, null, canvas.height, Detail.boxes(), now)) dirty = true;
  if (chase) {
    Game.draw(matrix);
    if (chase.focus[2] < 700) Lidar.update(matrix, eye, { x: cam.x, z: cam.z, dist: 600 }, canvas.height);   // the cloud feeds the trees, not the screen
    const dayness = Math.min(1, Math.max(0, (sun[1] + .05) / .17));
    Trees.draw(matrix, eye, sun, dayness, cam.x, cam.z);
    Houses.draw(matrix, eye, sun, dayness, chase.focus[0], chase.focus[1]);
    const wd = Game.target.wind, wa = (wd.from + 180) * Math.PI / 180, wk = Game.walker;
    if (!Q.light && Grass.draw(matrix, eye, sun, dayness, { x: Math.sin(wa), z: -Math.cos(wa), strength: Math.min(0.9, 0.12 + wd.force * 0.13) },
      wk && { x: wk.x, z: wk.z, y: C.ground(wk.x, wk.z) + 0.2 }, canvas.height, Detail.boxes(), now)) dirty = true;
    if (Clouds.state.ready && !Q.light) Clouds.end(matrix, eye, sun, dayness, performance.now());
  }
  if (cloud) { Lidar.end(); $('#detail').textContent = Lidar.label(cam.dist); }
  labels();
  $('#compass').style.transform = `rotate(${-cam.yaw}rad)`;
}

// names: project, then keep the first of any that would overlap (places come sorted by importance)
function labels() {
  const n = meta.places.length, out = new Float32Array(C.memory.buffer, labelOut, n * 3);
  if (ui.names) C.project(BigInt(n), BigInt(labelIn), BigInt(labelOut));
  const o = new Float32Array(C.memory.buffer, labelOut, n * 3), used = [];
  const vw = canvas.clientWidth, vh = canvas.clientHeight;
  for (let k = 0; k < n; k++) {
    const el = labelEls[k], d = ui.names ? o[k * 3 + 2] : -1;
    const kind = meta.places[k].kind;
    let show = d > 0 && !((kind === 'hamlet' || kind === 'saddle') && d > 9000) && !(kind === 'hut' && d > 20000);
    const x = (o[k * 3] + 1) / 2 * vw, y = (1 - o[k * 3 + 1]) / 2 * vh;
    if (show) {
      const hw = meta.places[k].name.length * 3.6 + 6;
      if (used.some(u => Math.abs(u[0] - x) < u[2] + hw && Math.abs(u[1] - y) < 34)) show = false;
      else used.push([x, y, hw]);
    }
    el.style.display = show ? '' : 'none';
    if (show) { el.style.left = x + 'px'; el.style.top = y + 'px'; }
  }
}

function under(e) {
  const r = canvas.getBoundingClientRect();
  if (!C.pick((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2)) return null;
  return { x: C.hit_x(), z: C.hit_z() };
}
function readout(at) {
  if (!at) { $('#readout').textContent = ''; return; }
  const dx = (C.ground(at.x + 10, at.z) - C.ground(at.x - 10, at.z)) / 20;
  const dz = (C.ground(at.x, at.z + 10) - C.ground(at.x, at.z - 10)) / 20;
  const slope = Math.round(Math.atan(Math.hypot(dx, dz)) * 180 / Math.PI);
  const points = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  const facing = slope < 3 ? 'plat' : 'face ' + points[Math.round((Math.atan2(-dx, dz) * 4 / Math.PI + 8)) % 8];
  const c = communeAt(at.x, at.z);
  $('#readout').innerHTML = `<b>${Math.round(C.ground(at.x, at.z))} m</b><br>pente ${slope}° · ${facing}<br>${c ? c.name : 'hors des 14 communes'}`;
}

function move(dx, dy) {   // drag the ground under the pointer
  const k = cam.dist * 0.83 / canvas.clientHeight, s = Math.sin(cam.yaw), c = Math.cos(cam.yaw);
  cam.x += (-dx * c + dy * s / Math.max(Math.sin(cam.pitch), .35)) * k;
  cam.z += (-dx * s - dy * c / Math.max(Math.sin(cam.pitch), .35)) * k;
  clamp();
}
function clamp() {
  cam.x = Math.max(-W / 2, Math.min(W / 2, cam.x)); cam.z = Math.max(-D / 2, Math.min(D / 2, cam.z));
  cam.dist = Math.max(LIMITS.minDist, Math.min(LIMITS.maxDist, cam.dist));
  cam.pitch = Math.max(LIMITS.minPitch, Math.min(LIMITS.maxPitch, cam.pitch));
  dirty = true;
}
let flight = 0;
function fly(x, z, dist) {
  const from = { x: cam.x, z: cam.z, d: cam.dist }, t0 = performance.now(), id = ++flight;
  (function step(t) {
    if (id !== flight) return;
    const k = Math.min(1, Math.max(0, (t - t0) / 900)), s = k * k * (3 - 2 * k);
    cam.x = from.x + (x - from.x) * s; cam.z = from.z + (z - from.z) * s; cam.dist = from.d + (dist - from.d) * s;
    clamp();
    if (k < 1) requestAnimationFrame(step);
  })(t0);
}

function controls() {
  const pointers = new Map();
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  const lastAt = new Map();                       // a finger's last place: movementX is missing on some phones
  canvas.addEventListener('pointermove', e => {
    if (!Game.on || !e.buttons) { lastAt.delete(e.pointerId); return; }
    const was = lastAt.get(e.pointerId); lastAt.set(e.pointerId, [e.clientX, e.clientY]);
    if (e.pointerType === 'touch') { if (was) Game.drag(e.clientX - was[0], e.clientY - was[1]); } else Game.drag(e.movementX, e.movementY);
  });
  canvas.addEventListener('pointerup', e => lastAt.delete(e.pointerId));
  addEventListener('keyup', e => Game.key(e, false));
  // put him on his feet wherever the map is clicked (or double-clicked)
  let placing = false, downAt = null;
  const place = on => { placing = on; document.body.classList.toggle('placing', on); $('#here').classList.toggle('on', on); };
  $('#here').addEventListener('click', e => { e.target.blur(); place(!placing); });
  canvas.addEventListener('pointerdown', e => { downAt = [e.clientX, e.clientY]; });
  const land = e => { const at = under(e); if (at) { place(false); Game.start(at); } };
  canvas.addEventListener('click', e => { if (placing && !Game.on && downAt && Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) < 6) land(e); });
  canvas.addEventListener('dblclick', e => { if (!Game.on) land(e); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && placing) place(false); });
  canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, e); flight++; });
  for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, e => pointers.delete(e.pointerId));
  canvas.addEventListener('pointermove', e => {
    if (Game.on) return;
    const was = pointers.get(e.pointerId);
    if (!was) { readout(under(e)); return; }
    const dx = e.clientX - was.clientX, dy = e.clientY - was.clientY;
    if (pointers.size === 2) {
      const other = [...pointers.values()].find(p => p.pointerId !== e.pointerId);
      const a = Math.atan2(was.clientY - other.clientY, was.clientX - other.clientX), b = Math.atan2(e.clientY - other.clientY, e.clientX - other.clientX);
      cam.dist *= Math.hypot(was.clientX - other.clientX, was.clientY - other.clientY) / Math.max(1, Math.hypot(e.clientX - other.clientX, e.clientY - other.clientY));
      cam.yaw -= Math.atan2(Math.sin(b - a), Math.cos(b - a));
      cam.pitch += dy * 0.002; clamp();
    } else if ((e.buttons & 6) || e.ctrlKey || e.shiftKey) {
      cam.yaw -= dx * 0.005; cam.pitch += dy * 0.004; clamp();
    } else move(dx, dy);
    pointers.set(e.pointerId, e);
  });
  canvas.addEventListener('wheel', e => { e.preventDefault(); if (Game.on) return; flight++; cam.dist *= Math.exp(e.deltaY * 0.0012); clamp(); }, { passive: false });
  canvas.addEventListener('dblclick', e => { if (Game.on) return; const at = under(e); if (at) fly(at.x, at.z, Math.max(1200, cam.dist * 0.4)); });
  addEventListener('keydown', e => {
    if (Game.key(e, true)) return;
    if (e.target.tagName === 'INPUT') return;
    const k = { ArrowLeft: () => move(60, 0), ArrowRight: () => move(-60, 0), ArrowUp: () => move(0, 60), ArrowDown: () => move(0, -60),
      q: () => cam.yaw -= .08, e: () => cam.yaw += .08, '+': () => cam.dist *= .85, '-': () => cam.dist *= 1.18, n: () => cam.yaw = 0 }[e.key];
    if (k) { e.preventDefault(); k(); clamp(); }
  });
  const seg = (id, key, attr) => $(id).addEventListener('click', e => {
    if (e.target.tagName !== 'BUTTON') return;
    ui[key] = +e.target.dataset[attr];
    for (const b of $(id).children) b.classList.toggle('on', b === e.target);
    legend(); dirty = true;
  });
  seg('#view', 'view', 'v'); seg('#analysis', 'analysis', 'a'); seg('#colour', 'colour', 'c');
  $('#view').addEventListener('click', () => {
    $('#colour').hidden = ui.view !== 2;
    if (ui.view === 2 && cam.dist > 1500) fly(cam.x, cam.z, 900);     // points are for close up
  });
  for (const id of ['names', 'borders', 'shade', 'trails']) $('#' + id).addEventListener('change', e => { ui[id] = e.target.checked; if (id === 'shade') sunDirty = true; dirty = true; });
  $('#day').addEventListener('input', when); $('#hour').addEventListener('input', when);
  $('#now').addEventListener('click', now);
  for (const b of document.querySelectorAll('#time .presets button')) b.addEventListener('click', () => { $('#hour').value = presetHour(b.dataset.p); when(); });
  $('#lapse').addEventListener('click', () => { lapse = !lapse; $('#lapse').textContent = lapse ? '⏸' : '▶'; $('#lapse').classList.toggle('on', lapse); });
  $('#jump').addEventListener('click', e => { e.target.blur(); Game.start(); });
  $('#compass').addEventListener('click', () => { cam.yaw = 0; dirty = true; });
  $('#toggle').addEventListener('click', () => $('#panel').classList.toggle('open'));
  for (const c of [...meta.communes].sort((a, b) => a.name.localeCompare(b.name, 'fr'))) {
    const li = document.createElement('li');
    li.innerHTML = `${c.name} <small>${c.pop} hab.</small>`;
    li.addEventListener('click', () => {
      const p = c.rings.flat(), xs = p.map(q => q[0]), zs = p.map(q => q[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
      fly((x0 + x1) / 2, (z0 + z1) / 2, Math.max(x1 - x0, z1 - z0) * 1.7);
      $('#panel').classList.remove('open');
    });
    $('#communes').appendChild(li);
  }
}
function legend() {
  const sw = (c, t) => `<span><i style="background:${c}"></i>${t}</span>`;
  $('#legend').innerHTML = ['', sw('#f5db40', '30–35°') + sw('#f58c26', '35–40°') + sw('#db2e29', '40–45°') + sw('#8c33b3', '45° et plus') + '<br>Pente sur un relief de 5 m de près, 20 m de loin : indicative, pas un outil de sécurité.',
    'La couleur donne l’orientation du versant : ' + ['nord', 'est', 'sud', 'ouest'].map((t, k) => sw(`rgb(${[0, -2.1, -4.2].map(o => Math.round(255 * (.55 + .4 * Math.cos(k * Math.PI / 2 + o - 3.84)))).join(',')})`, t)).join(''),
    sw('#33c773', 'moins de 7°') + sw('#6c9c7e', '7 à 12°')][ui.analysis];
}

async function main() {
  if (!gl) throw new Error('WebGL2 n’est pas disponible dans ce navigateur.');
  const stubs = new Proxy({}, { get: () => () => 0 });
  const [wasm, m, heights, tr, ...photos] = await Promise.all([
    load('core.wasm', 'arrayBuffer'), load('data/meta.json', 'json'), load('data/height.bin', 'arrayBuffer'), load('data/trails.json', 'json'),
    ...[0, 1, 2, 3].map(k => image(`data/ortho${k}.jpg`))]);
  C = (await WebAssembly.instantiate(wasm, { wasi_snapshot_preview1: stubs })).instance.exports;
  C._initialize();
  meta = m; W = meta.width; D = meta.depth; trails = tr;
  const at = Number(C.terrain(BigInt(meta.nx), BigInt(meta.ny), BigInt(meta.step)));
  new Uint8Array(C.memory.buffer).set(new Uint8Array(heights), at);
  const verts = Number(C.mesh()), idx = Number(C.indices());
  count = (meta.nx - 1) * (meta.ny - 1) * 6;
  chunkCols = Number(C.chunk_cols());
  fineSet = new Set(meta.fine.tiles.map(([i, j]) => j * chunkCols + i));

  prog = gl.createProgram();
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  const elements = data => { const b = gl.createBuffer(); gl.bindVertexArray(null); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
  const mainIdx = elements(new Uint32Array(C.memory.buffer, idx, count));
  const fi = Number(C.fine_indices());
  fineIdx = elements(new Uint32Array(C.memory.buffer, fi, 256 * 256 * 6));
  C.release(BigInt(fi));
  mainVao = terrainVao(new Float32Array(C.memory.buffer, verts, meta.nx * meta.ny * 6), mainIdx).vao;
  C.release(BigInt(idx)); C.release(BigInt(verts));          // both live on the GPU now
  lineProg = gl.createProgram();
  gl.attachShader(lineProg, shader(gl.VERTEX_SHADER, TVS)); gl.attachShader(lineProg, shader(gl.FRAGMENT_SHADER, TFS));
  gl.linkProgram(lineProg);
  if (!gl.getProgramParameter(lineProg, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(lineProg));
  lineUni = {};
  for (const n of ['m', 'eye', 'screen', 'casing', 'scale']) lineUni[n] = gl.getUniformLocation(lineProg, n);
  gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE);

  uni = {};
  for (const n of ['m', 'size', 'sun', 'eye', 'view', 'analysis', 'shade', 'borders', 'hole', 'dtex', 'photo0', 'photo1', 'photo2', 'photo3', 'shadows', 'overlay']) uni[n] = gl.getUniformLocation(prog, n);
  photos.forEach((p, k) => { texture(k, p, true); gl.uniform1i(uni['photo' + k], k); });
  shadowTex = texture(4, null, false); gl.uniform1i(uni.shadows, 4); gl.uniform1i(uni.dtex, 10);
  overlayTex = texture(5, overlay(), true); gl.uniform1i(uni.overlay, 5);
  gl.uniform2f(uni.size, W, D);
  const program = (vs, fs) => {
    const p = gl.createProgram();
    gl.attachShader(p, shader(gl.VERTEX_SHADER, vs)); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  };
  Lidar.init(gl, C, meta, program, () => { dirty = true; });
  window.terrainProgram = prog;
  Detail.init(gl, meta, prog, () => { dirty = true; });
  Trees.init(gl, C, program);
  Houses.init(gl, C, program);
  Grass.init(gl, C, program);
  Sky.init(gl, program);
  loadGround();
  Clouds.init(gl, program);
  Lidar.sink = Trees.ingest;
  gl.useProgram(prog);
  await Game.init(gl, C, meta, program);

  labelIn = Number(C.buffer(BigInt(meta.places.length * 8)));
  labelOut = Number(C.buffer(BigInt(meta.places.length * 12)));
  new Float32Array(C.memory.buffer, labelIn, meta.places.length * 2).set(meta.places.flatMap(p => p.at));
  labelEls = meta.places.map(p => {
    const d = document.createElement('div'); d.className = p.kind; d.textContent = p.name;
    if (p.kind === 'peak' && p.ele) d.insertAdjacentHTML('beforeend', `<small>${p.ele} m</small>`);
    $('#labels').appendChild(d); return d;
  });

  // ?x=&z=&yaw=&pitch=&dist=&day=&hour=&view=&analysis= : a shareable view
  const q = new URLSearchParams(location.search);
  for (const k of Object.keys(cam)) if (q.has(k)) cam[k] = +q.get(k);
  controls(); routeList(); now(); Touch.init();
  const fit = () => document.body.classList.toggle('compact', Touch.on || innerWidth < 760 || innerHeight < 520);
  fit(); addEventListener('resize', fit); addEventListener('orientationchange', fit);
  $('#tclock').addEventListener('click', () => $('#time').classList.toggle('open'));
  for (const id of ['#here', '#jump']) $(id).addEventListener('click', () => $('#panel').classList.remove('open'));
  // a phone is probably on mobile data, and a close view downloads a lot (LiDAR, sharp photos): say so once
  try {
    if ((Q.light || navigator.connection?.saveData || navigator.connection?.type === 'cellular') && !sessionStorage.getItem('bauges-data')) {
      sessionStorage.setItem('bauges-data', '1');
      const t = $('#toast'); t.textContent = 'Les vues rapprochées téléchargent beaucoup (jusqu’à 35 Mo : LiDAR, photos). Le Wi-Fi est conseillé.'; t.hidden = false; setTimeout(() => { t.hidden = true; }, 9000);
    }
  } catch (e) { /* no storage */ }
  for (const b of $('#quality').querySelectorAll('button')) b.addEventListener('click', () => { try { localStorage.setItem('bauges-quality', b.dataset.q); } catch (e) { /* private window */ } location.reload(); });
  applyQuality();
  setLine('borders', meta.communes.flatMap(c => c.rings.flatMap(r => r.flatMap((p, i) => { const n = r[(i + 1) % r.length]; return [p[0], p[1], n[0], n[1], 3]; }))));
  const ids = trails.ways.map((_, i) => i);
  setLine('paths', segments(ids.filter(i => !trails.ways[i].m), () => 0));
  setLine('marked', segments(ids.filter(i => trails.ways[i].m), () => 1));
  if (q.has('trails')) $('#trails').click();
  if (q.has('route')) $('#routes').children[+q.get('route')]?.click();
  if (q.has('day')) $('#day').value = q.get('day');
  if (q.has('hour')) $('#hour').value = q.get('hour');
  else if (C.sun(meta.lat, meta.lon, BigInt(+$('#day').value), +$('#hour').value) < 15) $('#hour').value = 13;   // open in daylight
  when();
  for (const [k, sel, attr] of [['view', '#view', 'v'], ['analysis', '#analysis', 'a'], ['colour', '#colour', 'c']]) if (q.has(k)) $(`${sel} [data-${attr}="${+q.get(k)}"]`).click();
  clamp();
  $('#loading').remove();
  window.ready = true;
  frame();
}
main().catch(e => { $('#loading').textContent = 'Erreur : ' + e.message; console.error(e); });
