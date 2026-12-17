// Volumetric clouds, after machin-clouds: a 3D Perlin-Worley volume shapes them, a second Worley layer erodes the edges,
// light is a few density samples towards the sun with multi-octave Henyey-Greenstein scattering and a powder term, then ACES.
// They are ray-marched against the scene's depth, so ridges stand inside them. The march runs at a fraction of the
// screen, and that fraction follows the frame time so the game keeps above ~15 fps.
'use strict';
const Clouds = (() => {
  const SCALES = [0.5, 0.4, 0.33, 0.25, 0.2];
  const FS_QUAD = `#version 300 es
out vec2 uv; void main() { vec2 p = vec2((gl_VertexID & 1) * 4 - 1, (gl_VertexID & 2) * 2 - 1); uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;
  const MARCH = `#version 300 es
precision highp float; precision highp sampler3D;
in vec2 uv; out vec4 o;
uniform sampler2D depthTex; uniform sampler3D noise;
uniform mat4 inv; uniform vec3 eye, sun, sunColor, zenith, horizon;
uniform float deck, thick, cover, time, range;
const float SIGMA = 0.03;
float density(vec3 p, bool detail) {
  float h = (p.y - deck) / thick;
  if (h < 0.0 || h > 1.0) return 0.0;
  vec3 q = p + vec3(time * 9.0, 0.0, time * 3.0);
  float a = texture(noise, q * vec3(0.00011, 0.00020, 0.00011)).r;
  float b = texture(noise, q * vec3(0.00029, 0.00045, 0.00029) + 0.37).r;
  float shape = a * 0.62 + b * 0.38;
  float d = (shape - (1.0 - cover)) * 3.4 - h * 1.15;
  d = clamp(d, 0.0, 1.0) * smoothstep(0.0, 0.07, h);
  if (d <= 0.0 || !detail) return d;
  vec3 w = texture(noise, q * 0.0017 + vec3(0.0, time * 0.002, 0.0)).gba;      // fine erosion, drifting up
  float erode = dot(w, vec3(0.55, 0.3, 0.15));
  float wisp = mix(1.0 - erode, erode, clamp(h * 1.4, 0.0, 1.0));
  float cut = (1.0 - wisp) * 0.55 * (1.0 - d);
  return clamp((d - cut) / max(1.0 - cut, 0.001), 0.0, 1.0);
}
float hg(float c, float g) { return (1.0 - g * g) / (12.566 * pow(1.0 + g * g - 2.0 * g * c, 1.5)); }
void main() {
  float depth = texture(depthTex, uv).r;
  vec4 f = inv * vec4(uv * 2.0 - 1.0, 1.0, 1.0); vec3 dir = normalize(f.xyz / f.w - eye);
  float hit = 1e9;
  if (depth < 1.0) { vec4 g = inv * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0); hit = length(g.xyz / g.w - eye); }
  float ta = (deck - eye.y) / (abs(dir.y) < 1e-4 ? 1e-4 : dir.y), tb = (deck + thick - eye.y) / (abs(dir.y) < 1e-4 ? 1e-4 : dir.y);
  float t0 = max(min(ta, tb), 0.0), t1 = min(max(ta, tb), min(hit, t0 + 14000.0));
  if (abs(dir.y) < 1e-4) { t0 = 0.0; t1 = min(hit, 9000.0); if (eye.y < deck || eye.y > deck + thick) t1 = 0.0; }
  vec3 light = vec3(0.0); float trans = 1.0;
  if (t1 > t0) {
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float t = t0 + jitter * clamp(t0 * 0.02, 20.0, 260.0) , mu = dot(dir, sun);        // the same jitter everywhere: a hard cut in it shows as a line
    for (int i = 0; i < 72 && t < t1 && trans > 0.02; i++) {
      float dt = clamp(t * 0.02, 20.0, 260.0);
      vec3 p = eye + dir * t;
      float d = density(p, false);
      float fine = 1.0 - smoothstep(2500.0, 4500.0, t);    // far away the fine erosion would only alias: it fades out, not switches off
      if (d > 0.0 && fine > 0.0) d = mix(d, density(p, true), fine);
      if (d <= 0.0) { t += dt; continue; }
      float od = 55.0 * density(p + sun * 55.0, false) + 110.0 * density(p + sun * 160.0, false) + 200.0 * density(p + sun * 360.0, false);
      float s = 0.0, amp = 1.0, ext = 1.0, ecc = 1.0;
      for (int k = 0; k < 3; k++) {           // multiple scattering: each octave dimmer, less attenuated, less directional
        s += amp * exp(-od * SIGMA * ext) * mix(hg(mu, -0.2 * ecc), hg(mu, 0.75 * ecc), 0.55);
        amp *= 0.55; ext *= 0.3; ecc *= 0.5;
      }
      float powder = 1.0 - 0.6 * exp(-d * 7.0) * clamp(0.5 - 0.5 * mu, 0.0, 1.0);
      float h = clamp((p.y - deck) / thick, 0.0, 1.0);
      vec3 ambient = mix(horizon * 0.5, zenith, h) * (0.3 + 0.7 * h) * (0.55 + 0.45 * exp(-d * 2.0));
      // silver lining: thin edges and wisps facing the sun glow, as Ridge does with pow(dot(ray, sun), 96)
      float rim = pow(max(mu, 0.0), 96.0) * (1.0 - smoothstep(0.0, 0.55, d)) * exp(-od * SIGMA * 0.4);
      vec3 sc = sunColor * s * powder * 7.0 + ambient * 0.8 + sunColor * rim * 16.0;
      float step_trans = exp(-d * SIGMA * dt);
      light += trans * (1.0 - step_trans) * sc;
      trans *= step_trans;
      t += dt;
    }
    float mist = 1.0 - exp(-t0 * 0.00004);                 // far clouds go into the haze like the ground does
    light = mix(light, horizon * (1.0 - trans), mist * 0.75);
    float away = 1.0 - smoothstep(8000.0, 13500.0, t0);    // and the layer ends in the haze, not on a line
    light *= away; trans = 1.0 - (1.0 - trans) * away;
  }
  o = vec4(light * range, 1.0 - clamp((trans - 0.02) / 0.98, 0.0, 1.0));
}`;
  const COMPOSE = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D scene, cloud; uniform float range;
vec3 aces(vec3 x) { return clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main() {
  vec3 s = texture(scene, uv).rgb;
  // the cloud is marched at a fraction of the screen and carries a per-pixel jitter: a small blur turns that into soft edges that do not crawl
  vec2 px = 1.0 / vec2(textureSize(cloud, 0));
  vec4 c = texture(cloud, uv) * 0.4 + 0.15 * (texture(cloud, uv + px * vec2(0.9, 0.4)) + texture(cloud, uv - px * vec2(0.9, 0.4)) + texture(cloud, uv + px * vec2(-0.4, 0.9)) + texture(cloud, uv - px * vec2(-0.4, 0.9)));
  o = vec4(s * (1.0 - c.a) + pow(aces(c.rgb / range * 0.95), vec3(1.0 / 2.2)), 1.0);
}`;

  let half = true, gl, march, compose, mU = {}, cU = {}, scene = null, low = null, noise = null, level = 1, ms = 16, since = 0, calm = 0, last = 0;
  const state = { deck: 1100, thick: 650, cover: 0.62, ready: false, scale: SCALES[1] };

  function init(context, program) {
    gl = context; half = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    march = program(FS_QUAD, MARCH); compose = program(FS_QUAD, COMPOSE);
    for (const k of ['depthTex', 'noise', 'inv', 'eye', 'sun', 'sunColor', 'zenith', 'horizon', 'deck', 'thick', 'cover', 'time', 'range']) mU[k] = gl.getUniformLocation(march, k);
    for (const k of ['scene', 'cloud', 'range']) cU[k] = gl.getUniformLocation(compose, k);
  }

  // 64^3, tileable: r Perlin-Worley (the billows), g b a Worley at three scales (the erosion)
  function makeNoise() {
    const N = 64, data = new Uint8Array(N * N * N * 4), hash = (x, y, z, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2246822519) ^ Math.imul(s, 3266489917); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
    const mod = (a, n) => ((a % n) + n) % n;
    const worley = (x, y, z, cells, s) => {
      const px = x * cells, py = y * cells, pz = z * cells, ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz);
      let best = 9;
      for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const cx = mod(ix + i, cells), cy = mod(iy + j, cells), cz = mod(iz + k, cells);
        const dx = ix + i + hash(cx, cy, cz, s) - px, dy = iy + j + hash(cx, cy, cz, s + 1) - py, dz = iz + k + hash(cx, cy, cz, s + 2) - pz;
        best = Math.min(best, dx * dx + dy * dy + dz * dz);
      }
      return 1 - Math.min(Math.sqrt(best), 1);
    };
    const grad = (cx, cy, cz, s) => { const a = hash(cx, cy, cz, s) * 6.2832, b = hash(cx, cy, cz, s + 5) * 2 - 1, r = Math.sqrt(1 - b * b); return [r * Math.cos(a), r * Math.sin(a), b]; };
    const perlin = (x, y, z, cells, s) => {
      const px = x * cells, py = y * cells, pz = z * cells, ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz);
      const fx = px - ix, fy = py - iy, fz = pz - iz, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
      const c = (i, j, k) => { const g = grad(mod(ix + i, cells), mod(iy + j, cells), mod(iz + k, cells), s); return g[0] * (fx - i) + g[1] * (fy - j) + g[2] * (fz - k); };
      const l = (a, b, t) => a + (b - a) * t;
      return l(l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v), l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v), w) * 0.5 + 0.5;
    };
    for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = x / N, v = y / N, w = z / N, i = ((z * N + y) * N + x) * 4;
      const p = perlin(u, v, w, 4, 1) * 0.55 + perlin(u, v, w, 8, 2) * 0.3 + perlin(u, v, w, 16, 3) * 0.15;
      const wl = worley(u, v, w, 4, 10) * 0.6 + worley(u, v, w, 8, 20) * 0.3 + worley(u, v, w, 16, 30) * 0.1;
      const pw = Math.min(1, Math.max(0, (p - wl) / Math.max(1 - wl, 0.001)));    // remap(perlin, 0, 1, worley, 1)
      data[i] = pw * 255;
      data[i + 1] = worley(u, v, w, 6, 40) * 255; data[i + 2] = worley(u, v, w, 12, 50) * 255; data[i + 3] = worley(u, v, w, 24, 60) * 255;
    }
    // stretch the billows to the full range (5th to 95th percentile), so `cover` means what it says
    const hist = new Uint32Array(256); for (let i = 0; i < data.length; i += 4) hist[data[i]]++;
    let acc = 0, lo = 0, hi = 255; for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc < N * N * N * 0.05) lo = v; if (acc < N * N * N * 0.95) hi = v; }
    for (let i = 0; i < data.length; i += 4) data[i] = Math.min(255, Math.max(0, (data[i] - lo) / Math.max(hi - lo, 1) * 255));
    state.range = [lo, hi];
    noise = gl.createTexture(); gl.activeTexture(gl.TEXTURE10); gl.bindTexture(gl.TEXTURE_3D, noise);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, N, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const a of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, a, gl.REPEAT);
  }
  function prepare() { if (!noise) makeNoise(); state.ready = true; }

  function target(unit, w, h, format, kind, filter) {
    const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  // the scene draws into a texture (colour and depth) instead of the screen
  function begin(w, h) {
    if (!scene || scene.w !== w || scene.h !== h) {
      if (scene) { gl.deleteFramebuffer(scene.fb); gl.deleteTexture(scene.colour); gl.deleteTexture(scene.depth); }
      scene = { w, h, fb: gl.createFramebuffer(), colour: target(11, w, h, gl.RGBA8, 0, gl.LINEAR), depth: target(12, w, h, gl.DEPTH_COMPONENT24, 0, gl.NEAREST) };
      gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, scene.colour, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, scene.depth, 0);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fb);
  }
  // 4x4 inverse by cofactors
  function inverse(m) {
    const inv = new Array(16);
    inv[0] = m[5]*m[10]*m[15] - m[5]*m[11]*m[14] - m[9]*m[6]*m[15] + m[9]*m[7]*m[14] + m[13]*m[6]*m[11] - m[13]*m[7]*m[10];
    inv[4] = -m[4]*m[10]*m[15] + m[4]*m[11]*m[14] + m[8]*m[6]*m[15] - m[8]*m[7]*m[14] - m[12]*m[6]*m[11] + m[12]*m[7]*m[10];
    inv[8] = m[4]*m[9]*m[15] - m[4]*m[11]*m[13] - m[8]*m[5]*m[15] + m[8]*m[7]*m[13] + m[12]*m[5]*m[11] - m[12]*m[7]*m[9];
    inv[12] = -m[4]*m[9]*m[14] + m[4]*m[10]*m[13] + m[8]*m[5]*m[14] - m[8]*m[6]*m[13] - m[12]*m[5]*m[10] + m[12]*m[6]*m[9];
    inv[1] = -m[1]*m[10]*m[15] + m[1]*m[11]*m[14] + m[9]*m[2]*m[15] - m[9]*m[3]*m[14] - m[13]*m[2]*m[11] + m[13]*m[3]*m[10];
    inv[5] = m[0]*m[10]*m[15] - m[0]*m[11]*m[14] - m[8]*m[2]*m[15] + m[8]*m[3]*m[14] + m[12]*m[2]*m[11] - m[12]*m[3]*m[10];
    inv[9] = -m[0]*m[9]*m[15] + m[0]*m[11]*m[13] + m[8]*m[1]*m[15] - m[8]*m[3]*m[13] - m[12]*m[1]*m[11] + m[12]*m[3]*m[9];
    inv[13] = m[0]*m[9]*m[14] - m[0]*m[10]*m[13] - m[8]*m[1]*m[14] + m[8]*m[2]*m[13] + m[12]*m[1]*m[10] - m[12]*m[2]*m[9];
    inv[2] = m[1]*m[6]*m[15] - m[1]*m[7]*m[14] - m[5]*m[2]*m[15] + m[5]*m[3]*m[14] + m[13]*m[2]*m[7] - m[13]*m[3]*m[6];
    inv[6] = -m[0]*m[6]*m[15] + m[0]*m[7]*m[14] + m[4]*m[2]*m[15] - m[4]*m[3]*m[14] - m[12]*m[2]*m[7] + m[12]*m[3]*m[6];
    inv[10] = m[0]*m[5]*m[15] - m[0]*m[7]*m[13] - m[4]*m[1]*m[15] + m[4]*m[3]*m[13] + m[12]*m[1]*m[7] - m[12]*m[3]*m[5];
    inv[14] = -m[0]*m[5]*m[14] + m[0]*m[6]*m[13] + m[4]*m[1]*m[14] - m[4]*m[2]*m[13] - m[12]*m[1]*m[6] + m[12]*m[2]*m[5];
    inv[3] = -m[1]*m[6]*m[11] + m[1]*m[7]*m[10] + m[5]*m[2]*m[11] - m[5]*m[3]*m[10] - m[9]*m[2]*m[7] + m[9]*m[3]*m[6];
    inv[7] = m[0]*m[6]*m[11] - m[0]*m[7]*m[10] - m[4]*m[2]*m[11] + m[4]*m[3]*m[10] + m[8]*m[2]*m[7] - m[8]*m[3]*m[6];
    inv[11] = -m[0]*m[5]*m[11] + m[0]*m[7]*m[9] + m[4]*m[1]*m[11] - m[4]*m[3]*m[9] - m[8]*m[1]*m[7] + m[8]*m[3]*m[5];
    inv[15] = m[0]*m[5]*m[10] - m[0]*m[6]*m[9] - m[4]*m[1]*m[10] + m[4]*m[2]*m[9] + m[8]*m[1]*m[6] - m[8]*m[2]*m[5];
    const det = 1 / (m[0] * inv[0] + m[1] * inv[4] + m[2] * inv[8] + m[3] * inv[12]);
    return inv.map(v => v * det);
  }

  // march at a fraction of the screen, then lay the result over the scene on the screen
  function end(matrix, eye, sun, day, now) {
    if (last) {                                   // frame time follows the whole frame; the scale follows the frame time
      ms += (Math.min(now - last, 250) - ms) * 0.08; since++;
      if (since > 24) {
        since = 0;
        if (ms > 56 && level < SCALES.length - 1) { level++; calm = 0; }
        else if (ms < 24 && level > 0 && ++calm > 6) { level--; calm = 0; }
        else if (ms >= 24) calm = 0;
      }
    }
    last = now;
    state.scale = SCALES[level];
    const w = Math.max(64, Math.round(scene.w * state.scale)), h = Math.max(64, Math.round(scene.h * state.scale));
    if (!low || low.w !== w || low.h !== h) {
      if (low) { gl.deleteFramebuffer(low.fb); gl.deleteTexture(low.tex); }
      low = { w, h, fb: gl.createFramebuffer(), tex: target(13, w, h, half ? gl.RGBA16F : gl.RGBA8, 0, gl.LINEAR) };
      gl.bindFramebuffer(gl.FRAMEBUFFER, low.fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, low.tex, 0);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, low.fb); gl.viewport(0, 0, w, h);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.useProgram(march);
    gl.activeTexture(gl.TEXTURE12); gl.bindTexture(gl.TEXTURE_2D, scene.depth);
    gl.activeTexture(gl.TEXTURE10); gl.bindTexture(gl.TEXTURE_3D, noise);
    gl.uniform1i(mU.depthTex, 12); gl.uniform1i(mU.noise, 10);
    gl.uniformMatrix4fv(mU.inv, false, inverse(matrix));
    gl.uniform3fv(mU.eye, eye); gl.uniform3fv(mU.sun, sun);
    const warm = Math.min(1, Math.max(0, (sun[1] - 0.05) / 0.45));
    gl.uniform3f(mU.sunColor, (1.0 - 0.0 * warm) * day, (0.70 + 0.27 * warm) * day, (0.46 + 0.46 * warm) * day);
    gl.uniform3f(mU.zenith, 0.34 * (0.15 + 0.85 * day), 0.50 * (0.15 + 0.85 * day), 0.72 * (0.15 + 0.85 * day));
    gl.uniform3f(mU.horizon, 0.70 * (0.3 + 0.7 * day), 0.78 * (0.3 + 0.7 * day), 0.85 * (0.3 + 0.7 * day));
    gl.uniform1f(mU.deck, state.deck); gl.uniform1f(mU.thick, state.thick); gl.uniform1f(mU.cover, state.cover); gl.uniform1f(mU.time, now / 1000); gl.uniform1f(mU.range, half ? 1 : 0.2);
    gl.bindVertexArray(null); gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, scene.w, scene.h);
    gl.useProgram(compose);
    gl.activeTexture(gl.TEXTURE11); gl.bindTexture(gl.TEXTURE_2D, scene.colour);
    gl.activeTexture(gl.TEXTURE13); gl.bindTexture(gl.TEXTURE_2D, low.tex);
    gl.uniform1i(cU.scene, 11); gl.uniform1i(cU.cloud, 13); gl.uniform1f(cU.range, half ? 1 : 0.2);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE);
  }
  return { init, prepare, begin, end, state, set(deck, cover) { state.deck = deck; state.cover = cover; } };
})();
