// The sky: a gradient that follows the sun (day blue, a warm glow low on its side at dawn and dusk, then stars and a moon).
// Its horizon is the colour the terrain haze fades to, so far ridges melt into it.
'use strict';
const Sky = (() => {
  let gl, prog, uni, vao;
  const VS = `#version 300 es
out vec2 ndc;
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); ndc = p * 2.0 - 1.0; gl_Position = vec4(ndc, 1.0, 1.0); }`;
  const FS = `#version 300 es
precision highp float; in vec2 ndc; uniform mat4 inv; uniform vec3 eye, sun; out vec4 o;
float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
void main() {
  vec4 p = inv * vec4(ndc, 1.0, 1.0); vec3 dir = normalize(p.xyz / p.w - eye);
  float d = smoothstep(-0.05, 0.12, sun.y), up = clamp(dir.y, 0.0, 1.0);
  vec3 horizon = vec3(.04 + .66 * d, .05 + .73 * d, .10 + .75 * d), zenith = mix(vec3(.008, .012, .035), vec3(.34, .50, .72), d);
  vec3 col = mix(horizon, zenith, pow(up, 0.5));
  // dawn and dusk: warm on the sun's side, a pink band opposite
  float tw = (1.0 - smoothstep(0.0, 0.3, sun.y)) * smoothstep(-0.2, -0.02, sun.y);
  vec2 hs = normalize(sun.xz + 1e-5), hd = normalize(dir.xz + 1e-5);
  float az = max(dot(hd, hs), 0.0);
  col = mix(col, mix(vec3(1.0, .42, .18), vec3(.95, .66, .5), up) * (0.55 + 0.45 * d), clamp(tw * pow(az, 2.5) * (1.0 - up * 0.65) * 1.1, 0.0, 0.92));
  col = mix(col, vec3(.55, .38, .55) * (0.35 + 0.65 * d), tw * pow(1.0 - az, 3.0) * (1.0 - up) * 0.4);
  float s = max(dot(dir, sun), 0.0);
  col += vec3(1.0, .82, .55) * (pow(s, 24.0) * 0.18 + pow(s, 400.0) * 0.9) * smoothstep(-0.12, 0.04, sun.y);
  col += vec3(1.0, .96, .85) * smoothstep(0.9993, 0.9997, s) * smoothstep(-0.02, 0.04, sun.y);
  // night: stars, and a moon on the other side
  float night = 1.0 - smoothstep(-0.16, 0.0, sun.y);
  if (night > 0.0 && dir.y > 0.0) {
    vec3 q = floor(dir * 260.0); float h = hash(q);
    float star = step(0.9972, h) * (0.45 + 0.55 * hash(q + 7.0)) * smoothstep(0.0, 0.2, dir.y);
    col += vec3(.85, .92, 1.0) * star * night;
    vec3 moon = normalize(vec3(-sun.x * 0.7 + 0.2, 0.55, -sun.z * 0.7 + 0.1));
    float m = dot(dir, moon);
    col += vec3(.80, .86, .95) * (smoothstep(0.9985, 0.9990, m) * 0.9 + pow(max(m, 0.0), 150.0) * 0.12) * night;
  }
  o = vec4(col, 1.0);
}`;
  function inverse(m) {
    const a = m, b = new Float32Array(16);   // general 4x4 by cofactors
    const inv = new Float32Array(16);
    inv[0] = a[5]*a[10]*a[15] - a[5]*a[11]*a[14] - a[9]*a[6]*a[15] + a[9]*a[7]*a[14] + a[13]*a[6]*a[11] - a[13]*a[7]*a[10];
    inv[4] = -a[4]*a[10]*a[15] + a[4]*a[11]*a[14] + a[8]*a[6]*a[15] - a[8]*a[7]*a[14] - a[12]*a[6]*a[11] + a[12]*a[7]*a[10];
    inv[8] = a[4]*a[9]*a[15] - a[4]*a[11]*a[13] - a[8]*a[5]*a[15] + a[8]*a[7]*a[13] + a[12]*a[5]*a[11] - a[12]*a[7]*a[9];
    inv[12] = -a[4]*a[9]*a[14] + a[4]*a[10]*a[13] + a[8]*a[5]*a[14] - a[8]*a[6]*a[13] - a[12]*a[5]*a[10] + a[12]*a[6]*a[9];
    inv[1] = -a[1]*a[10]*a[15] + a[1]*a[11]*a[14] + a[9]*a[2]*a[15] - a[9]*a[3]*a[14] - a[13]*a[2]*a[11] + a[13]*a[3]*a[10];
    inv[5] = a[0]*a[10]*a[15] - a[0]*a[11]*a[14] - a[8]*a[2]*a[15] + a[8]*a[3]*a[14] + a[12]*a[2]*a[11] - a[12]*a[3]*a[10];
    inv[9] = -a[0]*a[9]*a[15] + a[0]*a[11]*a[13] + a[8]*a[1]*a[15] - a[8]*a[3]*a[13] - a[12]*a[1]*a[11] + a[12]*a[3]*a[9];
    inv[13] = a[0]*a[9]*a[14] - a[0]*a[10]*a[13] - a[8]*a[1]*a[14] + a[8]*a[2]*a[13] + a[12]*a[1]*a[10] - a[12]*a[2]*a[9];
    inv[2] = a[1]*a[6]*a[15] - a[1]*a[7]*a[14] - a[5]*a[2]*a[15] + a[5]*a[3]*a[14] + a[13]*a[2]*a[7] - a[13]*a[3]*a[6];
    inv[6] = -a[0]*a[6]*a[15] + a[0]*a[7]*a[14] + a[4]*a[2]*a[15] - a[4]*a[3]*a[14] - a[12]*a[2]*a[7] + a[12]*a[3]*a[6];
    inv[10] = a[0]*a[5]*a[15] - a[0]*a[7]*a[13] - a[4]*a[1]*a[15] + a[4]*a[3]*a[13] + a[12]*a[1]*a[7] - a[12]*a[3]*a[5];
    inv[14] = -a[0]*a[5]*a[14] + a[0]*a[6]*a[13] + a[4]*a[1]*a[14] - a[4]*a[2]*a[13] - a[12]*a[1]*a[6] + a[12]*a[2]*a[5];
    inv[3] = -a[1]*a[6]*a[11] + a[1]*a[7]*a[10] + a[5]*a[2]*a[11] - a[5]*a[3]*a[10] - a[9]*a[2]*a[7] + a[9]*a[3]*a[6];
    inv[7] = a[0]*a[6]*a[11] - a[0]*a[7]*a[10] - a[4]*a[2]*a[11] + a[4]*a[3]*a[10] + a[8]*a[2]*a[7] - a[8]*a[3]*a[6];
    inv[11] = -a[0]*a[5]*a[11] + a[0]*a[7]*a[9] + a[4]*a[1]*a[11] - a[4]*a[3]*a[9] - a[8]*a[1]*a[7] + a[8]*a[3]*a[5];
    inv[15] = a[0]*a[5]*a[10] - a[0]*a[6]*a[9] - a[4]*a[1]*a[10] + a[4]*a[2]*a[9] + a[8]*a[1]*a[6] - a[8]*a[2]*a[5];
    const det = a[0] * inv[0] + a[1] * inv[4] + a[2] * inv[8] + a[3] * inv[12];
    if (!det) return null;
    for (let i = 0; i < 16; i++) b[i] = inv[i] / det;
    return b;
  }
  function init(context, program) {
    gl = context; prog = program(VS, FS); vao = gl.createVertexArray();
    uni = {}; for (const k of ['inv', 'eye', 'sun']) uni[k] = gl.getUniformLocation(prog, k);
  }
  function draw(m, eye, sun) {
    const inv = inverse(m); if (!inv) return;
    gl.useProgram(prog); gl.bindVertexArray(vao);
    gl.uniformMatrix4fv(uni.inv, false, inv); gl.uniform3fv(uni.eye, eye); gl.uniform3fv(uni.sun, sun);
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.CULL_FACE);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthMask(true); gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.bindVertexArray(null);
  }
  return { init, draw };
})();
