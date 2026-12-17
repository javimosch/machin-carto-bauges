// Close-up grass: a WebGL2 port of OpenGrass (https://github.com/javimosch/opengrass, MIT, (c) javimosch) for this map.
// Blades follow the camera in world-snapped tiles, thinned with distance (OpenGrass's tiles, LOD prefixes and shader:
// tussocks, wind with gusts, arching blades, seed heads, sun through thin blades, parting round bodies).
// Here the ground height comes from a window of C.ground, and where grass grows and its colour come from the sharp aerial
// photo (greenness and brightness: no grass on roofs, roads, rock or under dark forest). Only drawn within ~40 m of the ground.
'use strict';
const Grass = (() => {
  const TILE = 8, RADIUS = 38, NEAR = 7, DENSITY = 110, WIN = 128, MAXBODIES = 16, ACTIVE = 40;
  const PROFILES = [[0, 0.38, 0.7, 0.86], [0, 0.7, 0.86], [0, 0.8], [0]], FRACTIONS = [1, 0.5, 0.2, 0.08];
  // the looks (OpenGrass presets): density, height, width, clumping, dryness, root, tip, dry, heads, shape, head colours
  const LOOKS = {
    meadow: { h: 0.55, w: 0.022, clump: 0.35, dry: 0.18, root: [.07, .14, .04], tip: [.38, .56, .18], dryc: [.64, .62, .30], heads: 0.08, shape: 0, hc: [.72, .70, .42], hc2: [.60, .64, .34], back: 0.9, arch: 0.5, flex: 0.9 },
    fescue: { h: 0.45, w: 0.009, clump: 1.0, dry: 0.2, root: [.09, .13, .09], tip: [.42, .55, .42], dryc: [.68, .64, .42], heads: 0.06, shape: 0, hc: [.70, .62, .40], hc2: [.58, .54, .36], back: 0.6, arch: 0.75, flex: 0.6 },
  };
  let gl, C, prog, uni, vao, blades = [], inst, heightTex, hx = 1e9, hz = 1e9, cells = [], ready = false, bodies = [], lastBody = null, look = 'meadow';
  const state = { drawn: 0, tiles: 0 };

  const VS = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
layout(location=0) in vec2 uv0;                      // side (0/1), height along the blade
layout(location=1) in vec3 inst;                     // position in the tile, share of blades kept
uniform mat4 m; uniform vec3 eye; uniform vec2 tile; uniform float time, pixel;
uniform float bladeH, bladeW, clumping, dryness, seedHeads, arch, flexi, windStrength; uniform vec2 windDir; uniform int headShape;
uniform sampler2D ground; uniform vec2 gorigin;
uniform sampler2D sharp0, sharp1; uniform vec3 box0, box1;
uniform vec4 bodies[${MAXBODIES}]; uniform int bodyCount;
uniform float radius, nearD;
out float t; out float dry; out float cover; out float head; out float shade; out float hue; out vec2 uv; out vec3 vn; out vec3 wp; out vec3 tint; out float lit;
const float TAU = 6.2831853;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1)), f.x), f.y); }
float height(vec2 at) {
  vec2 p = at - gorigin; ivec2 i = ivec2(floor(p)); vec2 f = fract(p);
  ivec2 hi = clamp(i, ivec2(0), ivec2(${WIN - 2})), lo = hi + 1;
  float a = texelFetch(ground, hi, 0).r, b = texelFetch(ground, ivec2(lo.x, hi.y), 0).r, c = texelFetch(ground, ivec2(hi.x, lo.y), 0).r, d = texelFetch(ground, lo, 0).r;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
// the photo under a root: rgb and whether there is one
vec4 photo(vec2 at) {
  vec2 q = box0.z > 0.0 ? (at - box0.xy) / box0.z : vec2(-1.0);
  if (q == clamp(q, vec2(0.02), vec2(0.98))) return vec4(textureLod(sharp0, q, 1.0).rgb, 1.0);
  q = box1.z > 0.0 ? (at - box1.xy) / box1.z : vec2(-1.0);
  if (q == clamp(q, vec2(0.02), vec2(0.98))) return vec4(textureLod(sharp1, q, 0.0).rgb, 1.0);
  return vec4(0.0);
}
void main() {
  t = uv0.y; uv = uv0;
  vec3 root = vec3(tile.x + inst.x, 0.0, tile.y + inst.y);
  root.xz += (vec2(hash(root.xz), hash(root.zx + 19.7)) - 0.5) * 0.35;
  vec2 warp = (vec2(noise(root.xz * 0.9), noise(root.xz * 0.9 + 31.0)) - 0.5) * 0.9;
  vec2 cell = floor((root.xz + warp) / 0.55);
  vec2 heart = (cell + vec2(hash(cell), hash(cell + 41.0))) * 0.55 - warp;
  vec2 splay = clamp(root.xz - heart, vec2(-0.45), vec2(0.45));
  root.xz = mix(root.xz, heart, clumping * 0.8);
  root.y = height(root.xz);

  float d = distance(root, eye);
  float keep = d <= nearD ? 1.0 : pow(nearD / d, 1.5);
  float alive = smoothstep(0.0, 0.2, 1.0 - inst.z / keep);
  alive *= 1.0 - smoothstep(radius * 0.8, radius, d);
  alive *= smoothstep(0.5, 1.8, distance(root + vec3(0.0, bladeH * 0.8, 0.0), eye));
  // where the photo says grass: green rather than grey or red, and not the dark of a forest
  vec4 ph = photo(root.xz);
  tint = ph.rgb;
  float luma = dot(ph.rgb, vec3(0.3, 0.55, 0.15));
  float green = smoothstep(0.0, 0.03, ph.g - ph.b) * smoothstep(-0.05, -0.01, ph.g - ph.r) * smoothstep(0.09, 0.2, luma);
  alive *= ph.a > 0.5 ? step(hash(root.xz + 71.0), green * 1.02 - 0.01) * mix(0.55, 1.0, green) : 0.0;

  float tuft = noise(root.xz * 0.8);
  float h = bladeH * (0.55 + 0.7 * hash(root.xz + 3.1)) * (0.6 + 0.8 * tuft) * (1.0 + clumping * (hash(cell + 9.0) - 0.5)) * alive;
  float yaw = hash(root.xz + 7.9) * TAU;
  vec3 side = vec3(cos(yaw), 0.0, sin(yaw)), front = vec3(-side.z, 0.0, side.x);
  float lean = 0.15 + 0.45 * hash(root.xz + 11.3);
  float gust = noise(root.xz * 0.09 - windDir * time * 0.9);
  float flutter = sin(time * (2.2 + windStrength * 3.0) + hash(root.xz) * TAU);
  vec2 bend = front.xz * lean * (1.0 - 0.6 * windStrength) + splay * clumping * 1.6 + windDir * windStrength * flexi * (0.55 + 1.1 * gust * gust + 0.08 * flutter);
  float flat_ = 0.0;
  for (int i = 0; i < ${MAXBODIES}; i++) {
    if (i >= bodyCount) break;
    vec3 away = root - bodies[i].xyz; float len = length(away.xz);
    float k = (1.0 - smoothstep(bodies[i].w * 0.4, bodies[i].w * 1.4, len)) * (1.0 - smoothstep(bodies[i].w, bodies[i].w * 2.0, abs(away.y)));
    if (k > 0.0) { bend = mix(bend, away.xz / max(len, 0.001) * 1.2, k); flat_ = max(flat_, k); }
  }
  float b = min(length(bend), 1.3);
  vec2 off = b > 0.001 ? normalize(bend) * b : vec2(0.0);
  float curve = t * t;
  head = step(hash(root.xz + 51.0), seedHeads);
  h *= 1.0 + (headShape == 3 ? 0.1 : 0.4) * head;
  hue = hash(root.xz + 61.0);
  float rise = (head > 0.5 && headShape == 3 && t >= 0.69) ? mix(0.9, 1.0, (t - 0.7) / 0.3) : t;
  vec3 v = root;
  v.xz += off * h * curve * 0.85;
  v.y += h * (rise * (1.0 - 0.35 * b * t) - arch * (1.0 - 0.7 * head) * b * t * t * t) * (1.0 - 0.78 * flat_);
  float shp = 1.0 - t * 0.92;
  if (head > 0.5) {
    float neck = t < 0.65 ? 0.35 : 0.0;
    if (headShape == 1) shp = neck > 0.0 ? neck : (t < 0.8 ? 1.8 : (t < 0.99 ? 1.3 : 0.3));
    else if (headShape == 2) shp = neck > 0.0 ? neck : (t < 0.8 ? 1.4 : (t < 0.99 ? 2.6 : 0.4));
    else if (headShape == 3) shp = t < 0.65 ? 0.3 : (t < 0.8 ? 0.5 : (t < 0.99 ? 3.2 : 0.8));
    else if (headShape == 4) shp = t < 0.65 ? 0.2 : (t < 0.99 ? 2.1 : 0.1);
    else shp = neck > 0.0 ? neck : (t < 0.8 ? 1.2 : (t < 0.99 ? 1.6 : 0.2));
  }
  float hw = 0.5 * bladeW * shp * min(inversesqrt(max(keep, 0.001)), 3.0) * step(0.001, alive);
  float px = pixel * distance(v, eye);
  float wide = max(hw, 0.4 * px * step(0.001, alive));
  cover = hw / max(wide, 0.0001);
  v += side * (uv0.x * 2.0 - 1.0) * wide;
  vn = normalize(vec3(0.0, 1.0, 0.0) + side * (uv0.x - 0.5) * 0.8 + front * 0.35);
  float roll = noise(root.xz * 0.16 - windDir * time * 0.7);
  shade = mix(0.55, 1.25, smoothstep(0.25, 0.75, roll * 0.65 + noise(root.xz * 0.045 + 13.0) * 0.35));
  dry = smoothstep(1.0 - dryness - 0.15, 1.0 - dryness + 0.15, noise(root.xz * 0.12) * 0.75 + hash(root.xz + 23.0) * 0.25);
  lit = 1.0 - 0.0 * flat_;
  wp = v;
  gl_Position = m * vec4(v, 1.0);
}`;
  const FS = `#version 300 es
precision highp float; precision highp int;
in float t; in float dry; in float cover; in float head; in float shade; in float hue; in vec2 uv; in vec3 vn; in vec3 wp; in vec3 tint; in float lit;
uniform vec3 sun, eye; uniform float day, backlight; uniform int headShape;
uniform vec3 rootC, tipC, dryC, headC, headC2; uniform float photoMix; out vec4 o;
float valleyMist(float y0, float y1, float dist) {   // a mist that thins exponentially with height (after Ridge's marine layer), as an optical depth
  float a = max(y0 - 560.0, 0.0) / 240.0, b = max(y1 - 560.0, 0.0) / 240.0;
  float k = abs(b - a) < 0.02 ? exp(-a) : (exp(-a) - exp(-b)) / (b - a);
  return 0.00042 * dist * k;
}
void main() {
  vec3 n = normalize(vn); if (!gl_FrontFacing) n = -n;
  vec3 ground = pow(tint, vec3(2.2));                // the photo under the blade, linear
  vec3 tip = mix(mix(tipC, dryC, dry), ground * 1.9, photoMix);
  vec3 root = mix(rootC, ground * 0.45, photoMix);
  vec3 c = mix(root, tip, smoothstep(0.0, 0.85, t));
  float plume = head * smoothstep(headShape == 3 ? 0.75 : 0.68, headShape == 3 ? 0.8 : 0.76, uv.y);
  c = mix(c, mix(headC, headC2, step(0.6, hue)), plume);
  if (headShape < 2 && plume > 0.5 && cover > 0.7 && abs(uv.x - 0.5) > 0.16 && fract(uv.y * 38.0 + abs(uv.x - 0.5) * 9.0) > 0.55) discard;
  vec3 albedo = mix(mix(root, tip, 0.45), c, clamp(cover * 1.5, 0.0, 1.0)) * shade;
  float ao = mix(0.35, 1.0, smoothstep(0.0, 0.75, t));
  vec3 V = normalize(eye - wp);
  float wrap = clamp(dot(n, sun) * 0.5 + 0.5, 0.0, 1.0);
  float through = pow(clamp(dot(-V, sun), 0.0, 1.0), 3.0) * backlight * uv.y * uv.y * (1.0 + head);
  vec3 amb = vec3(.5, .56, .68) * (0.7 + 0.3 * n.y) * (0.16 + 0.84 * day) * ao;
  vec3 col = albedo * (amb + mix(vec3(1.0, .52, .26), vec3(1.0, .92, .82), smoothstep(0.02, 0.4, sun.y)) * day * (wrap * 0.65 + through * 1.1) * ao);
  float fog = 1.0 - exp(-length(wp - eye) * 0.00004 - valleyMist(eye.y, wp.y, length(wp - eye)));
  o = vec4(pow(mix(col, vec3(.60, .69, .78) * (0.3 + 0.7 * day), min(fog, 0.9)), vec3(1.0 / 2.2)), 1.0);
}`;

  function bladeMesh(rings) {
    const v = [], idx = [];
    for (const t of rings) for (let s = 0; s < 2; s++) v.push(s, t);
    v.push(0.5, 1);
    for (let s = 0; s < rings.length - 1; s++) { const a = s * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const last = (rings.length - 1) * 2; idx.push(last, last + 2, last + 1);
    return { v: new Float32Array(v), idx: new Uint16Array(idx) };
  }

  function init(context, core, program) {
    gl = context; C = core; prog = program(VS, FS);
    uni = {}; const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const nm = gl.getActiveUniform(prog, i).name.replace(/\[0\]$/, ''); uni[nm] = gl.getUniformLocation(prog, nm + (nm === 'bodies' ? '[0]' : '')); }
    // one random order shared by every LOD: a smaller bucket is a prefix of the full one, so nothing jumps
    const full = Math.max(1, Math.floor(DENSITY * TILE * TILE));
    let s = 7; const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
    const pts = new Float32Array(full * 3);
    for (let i = 0; i < full; i++) pts.set([rnd() * TILE, rnd() * TILE, (i + 0.5) / full], i * 3);
    inst = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, inst); gl.bufferData(gl.ARRAY_BUFFER, pts, gl.STATIC_DRAW);
    blades = PROFILES.map(r => {
      const m = bladeMesh(r), vb = gl.createBuffer(), ib = gl.createBuffer(), va = gl.createVertexArray();
      gl.bindVertexArray(va);
      gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, m.v, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, inst); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(1, 1);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
      return { va, n: m.idx.length, full };
    });
    gl.bindVertexArray(null);
    const span = Math.ceil(RADIUS / TILE);
    for (let z = -span; z <= span; z++) for (let x = -span; x <= span; x++) if (Math.hypot(x, z) * TILE <= RADIUS + TILE) cells.push([x, z]);
    heightTex = gl.createTexture(); gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, heightTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, WIN, WIN, 0, gl.RED, gl.FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.activeTexture(gl.TEXTURE0);
    ready = true;
    window.grassStats = () => ({ ...state, look });
  }

  function heights(cx, cz) {                          // the ground round the camera, 1 m apart
    const ox = Math.floor(cx) - WIN / 2, oz = Math.floor(cz) - WIN / 2, a = new Float32Array(WIN * WIN);
    for (let j = 0; j < WIN; j++) for (let i = 0; i < WIN; i++) a[j * WIN + i] = C.ground(ox + i, oz + j);
    gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, heightTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, WIN, WIN, gl.RED, gl.FLOAT, a);
    gl.activeTexture(gl.TEXTURE0);
    hx = ox; hz = oz;
  }

  // bodies: the walker now, then where he has been; each part the grass, and the older ones lie less
  function walker(p) {
    if (p && (!lastBody || Math.hypot(p.x - lastBody.x, p.z - lastBody.z) > 0.9)) { bodies.unshift({ x: p.x, y: p.y, z: p.z }); lastBody = { x: p.x, z: p.z }; if (bodies.length > MAXBODIES - 1) bodies.pop(); }
    if (!p) { bodies = []; lastBody = null; }
  }

  // planes from the matrix, to leave out the tiles that cannot be seen
  function planes(m) {
    const r = (i, s) => [m[3] + s * m[i], m[7] + s * m[i + 4], m[11] + s * m[i + 8], m[15] + s * m[i + 12]];
    return [r(0, 1), r(0, -1), r(1, 1), r(1, -1), r(2, 1), r(2, -1)].map(p => { const l = Math.hypot(p[0], p[1], p[2]); return p.map(v => v / l); });
  }

  // m: view-projection, eye: [x, y, z], sun, day; wind: {x, z, strength}; pos: walker (or null); screenH: canvas pixels high
  function draw(m, eye, sun, day, wind, pos, screenH, boxes, time) {
    state.drawn = 0; state.tiles = 0;
    if (!ready) return false;
    const agl = eye[1] - C.ground(eye[0], eye[2]);
    if (agl > ACTIVE || (!boxes[0][2] && !boxes[1][2])) return false;
    if (Math.abs(eye[0] - hx - WIN / 2) > 22 || Math.abs(eye[2] - hz - WIN / 2) > 22) heights(eye[0], eye[2]);
    const L = LOOKS[eye[1] > 1500 ? 'fescue' : 'meadow']; look = eye[1] > 1500 ? 'fescue' : 'meadow';
    walker(pos);
    gl.useProgram(prog);
    const u = (n, ...a) => uni[n] != null && gl['uniform' + a.length + 'f'](uni[n], ...a);
    gl.uniformMatrix4fv(uni.m, false, m); gl.uniform3fv(uni.eye, eye); gl.uniform3fv(uni.sun, sun);
    u('day', day); u('time', time / 1000); u('pixel', 2 / (1.5 * screenH));
    u('bladeH', L.h); u('bladeW', L.w * 1.5); u('clumping', L.clump); u('dryness', L.dry); u('seedHeads', L.heads); u('arch', L.arch); u('flexi', L.flex);
    u('windStrength', wind.strength); u('windDir', wind.x, wind.z); gl.uniform1i(uni.headShape, L.shape); u('backlight', L.back);
    u('radius', RADIUS); u('nearD', NEAR);
    gl.uniform3fv(uni.rootC, L.root.map(v => Math.pow(v, 2.2))); gl.uniform3fv(uni.tipC, L.tip.map(v => Math.pow(v, 2.2)));
    gl.uniform3fv(uni.dryC, L.dryc.map(v => Math.pow(v, 2.2))); gl.uniform3fv(uni.headC, L.hc.map(v => Math.pow(v, 2.2))); gl.uniform3fv(uni.headC2, L.hc2.map(v => Math.pow(v, 2.2)));
    u('photoMix', 0.2);
    gl.uniform1i(uni.ground, 15); u('gorigin', hx, hz); gl.uniform1i(uni.sharp0, 8); gl.uniform1i(uni.sharp1, 9);
    gl.uniform3fv(uni.box0, boxes[0]); gl.uniform3fv(uni.box1, boxes[1]);
    const near = bodies.slice(0, MAXBODIES), flat = new Float32Array(MAXBODIES * 4);
    near.forEach((b, i) => flat.set([b.x, b.y, b.z, i === 0 ? 0.9 : 0.7], i * 4));
    gl.uniform4fv(uni.bodies, flat); gl.uniform1i(uni.bodyCount, near.length);
    gl.disable(gl.CULL_FACE);
    const pl = planes(m), cx = Math.floor(eye[0] / TILE), cz = Math.floor(eye[2] / TILE), gy = eye[1] - agl;
    for (const [i, j] of cells) {
      const x0 = (cx + i) * TILE, z0 = (cz + j) * TILE;
      let vis = true;                                  // the tile's bounding sphere against the frustum
      for (const p of pl) if (p[0] * (x0 + TILE / 2) + p[1] * (gy + 1) + p[2] * (z0 + TILE / 2) + p[3] < -TILE * 0.8 - 3) { vis = false; break; }
      if (!vis) continue;
      const dx = Math.max(x0 - eye[0], 0, eye[0] - (x0 + TILE)), dz = Math.max(z0 - eye[2], 0, eye[2] - (z0 + TILE)), gap = Math.hypot(dx, dz);
      if (gap > RADIUS) continue;
      const need = gap <= NEAR ? 1 : Math.pow(NEAR / gap, 1.5);
      let lod = 0; while (lod + 1 < FRACTIONS.length && FRACTIONS[lod + 1] >= need) lod++;
      const bl = blades[lod], n = Math.max(1, Math.floor(bl.full * FRACTIONS[lod]));
      gl.uniform2f(uni.tile, x0, z0); gl.bindVertexArray(bl.va);
      gl.drawElementsInstanced(gl.TRIANGLES, bl.n, gl.UNSIGNED_SHORT, 0, n);
      state.drawn += n; state.tiles++;
    }
    gl.bindVertexArray(null); gl.enable(gl.CULL_FACE);
    return true;
  }
  return { init, draw, get ready() { return ready; }, state };
})();
