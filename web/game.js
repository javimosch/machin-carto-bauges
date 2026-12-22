// The jump: ride the plane, freefall, open, fly the paraglider to the target. Flight is machin
// (src/flight.src); the body is vacille in pilot.wasm, when that was built.
'use strict';
const Game = (() => {
  const keys = new Set(), look = { yaw: 0, pitch: 0 };
  let C, gl, meta, P = null, pilotTried = false, prog, uni, plane, prop, beacon, bodyBuf, lineBuf, meshes = {};
  let phase = 'off', t = 0, brakeL = 0, brakeR = 0, spin = 0, target = null, offset = null, result = null, dead = false;
  let counts = 0, audio = null, beepAt = 0, mute = false, health = 100, first = false, sitting = false, resultTimer = 0;
  const held = (...k) => k.some(x => keys.has(x)) ? 1 : 0;
  const left = () => held('ArrowLeft', 'a', 'q'), right = () => held('ArrowRight', 'd');
  const up = () => held('ArrowUp', 'w', 'z'), down = () => held('ArrowDown', 's');

  const VS = `#version 300 es
layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec3 c;
uniform mat4 m, model; out vec3 vn; out vec3 vc;
void main() { vec4 w = model * vec4(p, 1.0); vn = mat3(model) * n; vc = c; gl_Position = m * w; }`;
  const FS = `#version 300 es
precision highp float; in vec3 vn; in vec3 vc; uniform vec3 sun; out vec4 o;
void main() {
  if (vc.r > 1.0) { o = vec4(pow(vc / 1.05, vec3(1.0 / 2.2)), 1.0); return; }     // lit through, or a light
  vec3 n = normalize(vn); if (!gl_FrontFacing) n = -n;
  float d = max(dot(n, sun), 0.0);
  o = vec4(pow(vc * (0.55 + 0.25 * n.y + 0.75 * d), vec3(1.0 / 2.2)), 1.0);
}`;

  // valley clouds: one translucent deck, thick in patches, that the ridges stand out of
  let deck = 1100, cover = 0.62;

  function vao(data) {
    const v = gl.createVertexArray(), b = gl.createBuffer();
    gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    for (const k of [0, 1, 2]) { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, 3, gl.FLOAT, false, 36, k * 12); }
    return { v, b, n: data.length / 9 };
  }
  async function init(context, core, data, program) {
    gl = context; C = core; meta = data;
    prog = program(VS, FS);
    uni = {}; for (const n of ['m', 'model', 'sun']) uni[n] = gl.getUniformLocation(prog, n);
    const mesh = async name => { const d = await (await fetch(`data/${name}.mesh`)).arrayBuffer(); return vao(new Float32Array(d, 4)); };
    [plane, prop] = await Promise.all([mesh('plane_body'), mesh('plane_prop')]);
    // the target's mast: two crossed blades, 120 m, drawn unlit
    const q = [], quad = (a, b, c, d) => { for (const v of [a, b, c, b, d, c]) q.push(...v, 0, 1, 0, 1.04, 0.55, 0.02); };
    quad([-.7, 0, 0], [.7, 0, 0], [-.7, 120, 0], [.7, 120, 0]); quad([0, 0, -.7], [0, 0, .7], [0, 120, -.7], [0, 120, .7]);
    beacon = vao(new Float32Array(q));
    bodyBuf = vao(new Float32Array(9)); lineBuf = vao(new Float32Array(9));
  }

  // vacille in wasm; absent in a clone that could not build it
  async function loadPilot() {
    pilotTried = true;
    try {
      const [wasm, skin] = await Promise.all(['pilot.wasm', 'data/jumper.skin'].map(async u => { const r = await fetch(u); if (!r.ok) throw new Error(u); return r.arrayBuffer(); }));
      // no files, no arguments: every descriptor probe answers "bad descriptor"
      const wasi = new Proxy({ proc_exit: c => { throw new Error('pilot exited ' + c); }, fd_write: () => 0 }, { get: (o, k) => o[k] || (() => 8) });
      const x = (await WebAssembly.instantiate(wasm, { wasi_snapshot_preview1: wasi })).instance.exports;
      x._initialize();
      const at = x.pl_alloc(skin.byteLength);
      new Uint8Array(x.memory.buffer).set(new Uint8Array(skin), at);
      x.pl_init(at, skin.byteLength);
      counts = x.pl_alloc(8);
      P = x;
    } catch (e) { console.warn('no pilot:', e.message); }
  }

  let before = null;
  function light(day, hour) { $('#day').value = day; $('#hour').value = hour; $('#day').dispatchEvent(new Event('input')); }

  let spawn = null;                                    // where he was put on foot, when the game did not start in the plane
  async function start(at) {
    if (!pilotTried) await loadPilot();
    if (at && !P) at = null;                           // no body to put down: fly instead
    spawn = at || null;
    if (at) { cam.x = at.x; cam.z = at.z; }
    const wind = Math.random() * Math.PI * 2, force = 1.5 + Math.random() * 2;
    C.air_start(Math.sin(wind) * force, -Math.cos(wind) * force);
    C.plane_place(cam.x, cam.z, cam.yaw);              // over what was on the map
    if (!(typeof Q !== 'undefined' && Q.light)) await Clouds.prepare();
    // the target: a flat field by one of the villages of the 14 communes
    const villages = meta.places.filter(p => (p.kind === 'village' || p.kind === 'town') && communeAt(...p.at));
    villages.sort((a, b) => Math.hypot(a.at[0] - cam.x, a.at[1] - cam.z) - Math.hypot(b.at[0] - cam.x, b.at[1] - cam.z));
    for (let k = 0; k < 30; k++) {
      const v = villages[Math.floor(Math.random() * Math.min(6, villages.length))];       // one of the nearest
      if (C.field(v.at[0], v.at[1])) { target = { x: C.field_x(), z: C.field_z(), name: v.name }; break; }
    }
    target.wind = { from: (wind * 180 / Math.PI + 180) % 360, force };
    const ring = (r, n) => Array.from({ length: n }, (_, i) => { const a = i / n * 2 * Math.PI, b = (i + 1) / n * 2 * Math.PI;
      return [target.x + Math.sin(a) * r, target.z + Math.cos(a) * r, target.x + Math.sin(b) * r, target.z + Math.cos(b) * r, 2]; }).flat();
    setLine('target', [...ring(30, 48), ...ring(12, 24), ...ring(2, 8)]);
    if (P) P.pl_reset(C.plane_x(), C.plane_z());
    deck = 950 + Math.random() * 350; cover = 0.5 + Math.random() * 0.2; Clouds.set(deck, cover);
    phase = 'plane'; t = 0; brakeL = brakeR = 0; offset = null; result = null; dead = false; health = 100; look.yaw = look.pitch = 0; first = sitting = false; Music.active(false);
    keys.clear();
    if (!before) before = [$('#day').value, $('#hour').value];
    light(172, 8.5);                                   // a June morning light, whatever the date is
    if (at) {                                          // straight onto his feet where the map was clicked: no plane, no jump
      const y = C.ground(at.x, at.z);
      P.pl_reset(at.x, at.z); P.pl_stand(at.x, y, at.z, Math.PI - cam.yaw);
      phase = 'land'; health = 100; offset = null; C.plane_place(at.x + 400, at.z, cam.yaw);
    }
    document.body.classList.add('game');
    $('#game').hidden = false; $('#result').hidden = true;
  }
  function stop() {
    phase = 'off'; keys.clear(); first = sitting = false; Music.active(false);
    document.body.classList.remove('game'); $('#game').hidden = true;
    setLine('target', []);
    light(...before); before = null;
    cam.dist = 9000; cam.pitch = 0.55; dirty = true;
  }

  // on his feet on land: after a clean landing, or once the ragdoll has got up
  const standing = () => phase === 'land' || (phase === 'crash' && !!P && P.pl_phase() === 5);
  const who = () => ({ x: C.man_x(), y: C.man_y(), z: C.man_z(), h: C.man_heading() });
  function body() {                                  // where he is: the ragdoll or the walker knows best once down
    if (P && (phase === 'crash' || phase === 'land')) return { x: P.pl_x(), y: P.pl_y() + (phase === 'land' ? 0.95 : 0), z: P.pl_z(), h: Math.PI - P.pl_heading() };
    return who();
  }
  function ground(dt, turn, walk) {                  // give vacille the terrain under him, and let it run
    if (!P) return;
    if (P.pl_patch_wanted()) {
      const cx = P.pl_patch_cx(), cz = P.pl_patch_cz();
      for (let r = 0; r < 64; r++) for (let c = 0; c < 64; c++) P.pl_patch_height(r * 64 + c, C.ground(cx + (c - 31.5) * 3, cz + (r - 31.5) * 3));
      P.pl_patch_apply();
    }
    P.pl_step(dt, turn, walk);
  }
  function arrive(code) {
    const at = who(), dist = Math.hypot(at.x - target.x, at.z - target.z), onfeet = code === 1;
    health = onfeet ? 100 : Math.max(0, 100 - C.man_damage());
    dead = health <= 0;
    phase = onfeet ? 'land' : 'crash';
    if (P) {
      const yaw = Math.PI - at.h;
      if (onfeet) P.pl_stand(at.x, at.y - 0.95, at.z, yaw);
      else P.pl_crash(C.man_vx(), C.man_vy() * 0.5, C.man_vz(), C.man_damage());
    }
    const pts = dead ? 0 : Number(C.score(dist, BigInt(onfeet ? 1 : 0), health));
    let best = pts;
    try { best = Math.max(pts, +localStorage.getItem('bauges-best') || 0); localStorage.setItem('bauges-best', best); } catch (e) { /* private window */ }
    result = { dist, onfeet, pts, best, speed: C.man_impact() * 3.6 };
  }

  function beep(dt) {                                // the variometer: faster and higher the harder it climbs
    const up = C.man_vy();
    if (mute || phase !== 'wing' || up < 0.3) return;
    beepAt -= dt;
    if (beepAt > 0) return;
    beepAt = Math.max(0.12, 0.6 - up * 0.12);
    audio = audio || new AudioContext();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = 500 + up * 180; g.gain.value = 0.04;
    o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + 0.08);
  }

  function update(dt) {
    t += dt; spin += dt * 38;
    const turn = right() - left();
    // the plane flies on, with or without him
    C.plane_step(dt, phase === 'plane' ? turn : 0, phase === 'plane' ? up() - down() : 0);
    if (phase === 'plane') { cam.x = C.plane_x(); cam.z = C.plane_z(); }
    else {
      if (phase === 'fall') {
        const code = Number(C.fall_step(dt, turn, up(), down()));
        if (P) P.pl_fly(1, C.man_x(), C.man_y(), C.man_z(), Math.PI - C.man_heading(), 0, C.man_bank() * 0.5, C.man_track(), C.man_dive(), C.man_bank(), 0, dt);
        if (code) arrive(code);
      } else if (phase === 'wing') {
        const pull = (v, want) => v + Math.max(-dt * 3, Math.min(dt * 2.5, want - v));
        brakeL = pull(brakeL, Math.max(left(), down())); brakeR = pull(brakeR, Math.max(right(), down()));
        const code = Number(C.wing_step(dt, brakeL, brakeR, up()));
        const swing = Math.max(-0.5, Math.min(0.5, -(C.man_pitch ? C.man_pitch() : 0) * 0.9));   // pendulum pitch from the flight model
        if (P) P.pl_fly(2, C.man_x(), C.man_y(), C.man_z(), Math.PI - C.man_heading(), swing, C.man_bank(), brakeL, brakeR, 0, C.man_open(), dt);
        if (code) arrive(code);
      } else {
        const walk = standing() ? up() * (keys.has('Shift') ? 2 : 1) - down() : 0;
        if (sitting && (walk || turn)) sitting = false;      // any step gets him up
        ground(dt, turn, walk);
        if (P && phase === 'crash') { if (P.pl_phase() === 6) dead = true; }
        if (t > 0 && result && $('#result').hidden && (result.shown = (result.shown || 0) + dt) > 1.5) show();
      }
      const b = body(); cam.x = b.x; cam.z = b.z;
      beep(dt);
    }
    {
      const on = standing() && !dead;
      if (!on) { first = false; sitting = false; }
      Music.active(on);
    }
    cam.dist = 2500;                                 // fine terrain tiles around him
    hud();
  }

  // a chase camera; dragging the mouse swings it round
  function eyes(ratio) {                             // first person: his own eyes, a little ahead of the neck
    const p = body(), s = P ? P.pl_sitting() : 0;
    const h = p.h + look.yaw, pitch = Math.max(-1.25, Math.min(1.25, -look.pitch));
    const eye = [p.x + Math.sin(p.h) * 0.12, p.y + 0.67 - 0.72 * s, p.z - Math.cos(p.h) * 0.12];
    const c = Math.cos(pitch);
    const m = Number(C.look_near(eye[0], eye[1], eye[2], eye[0] + Math.sin(h) * c, eye[1] + Math.sin(pitch), eye[2] - Math.cos(h) * c, ratio, 0.35));
    return { m, eye, focus: [p.x + Math.sin(h) * 20, p.z - Math.cos(h) * 20, 1.6] };
  }
  function camera(ratio, dt) {
    if (first && standing()) return eyes(ratio);
    const p = phase === 'plane' ? { x: C.plane_x(), y: C.plane_y(), z: C.plane_z(), h: C.plane_heading() } : body();
    const [back, rise, ahead, aim] = phase === 'plane' ? [24, 7, 8, 0] : phase === 'fall' ? [7.5, 4.2, 2.5, -1.2] : phase === 'wing' ? [17, 7, 3, 3.2] : [11, 5.5, 6, 0.3];
    const h = p.h + look.yaw, lift = Math.max(-1.2, Math.min(1.4, Math.atan2(rise, back) + look.pitch)), r = Math.hypot(back, rise);
    const want = [-Math.sin(h) * Math.cos(lift) * r, Math.sin(lift) * r, Math.cos(h) * Math.cos(lift) * r];
    // the offset is smoothed, not the position: at 200 km/h a lagging camera would lose him
    offset = offset ? offset.map((v, i) => v + (want[i] - v) * (1 - Math.exp(-4 * dt))) : want;
    const eye = [p.x + offset[0], p.y + offset[1], p.z + offset[2]];
    eye[1] = Math.max(eye[1], C.ground(eye[0], eye[2]) + 1.5);
    const m = Number(C.look(eye[0], eye[1], eye[2], p.x + Math.sin(p.h) * ahead, p.y + aim, p.z - Math.cos(p.h) * ahead, ratio));
    const high = Math.max(0, p.y - C.ground(p.x, p.z));     // sharp photos under him, a bit ahead
    return { m, eye, focus: [p.x + Math.sin(p.h) * Math.min(300, high), p.z - Math.cos(p.h) * Math.min(300, high), high] };
  }

  // model matrix from a heading and a bank: the meshes are x forward, y up, z right
  function placed(x, y, z, h, bank) {
    const f = [Math.sin(h), 0, -Math.cos(h)], s = [Math.cos(h), 0, Math.sin(h)], c = Math.cos(bank), k = Math.sin(bank);
    const r = [s[0] * c, -k, s[2] * c], u = [s[0] * k, c, s[2] * k];
    return [...f, 0, ...u, 0, ...r, 0, x, y, z, 1];
  }
  // No pilot.wasm (public clone / preview): a procedural pilot and wing, so the
  // flight model can still be judged visually. The wing geometry mirrors
  // Pilot::wing() in game/pilot/pilot.cpp; vacille replaces all of this when built.
  function drawFallback() {
    const at = who(), h = at.h;
    const f = [Math.sin(h), 0, -Math.cos(h)], right = [Math.cos(h), 0, Math.sin(h)], up = [0, 1, 0];
    const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const norm = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };
    const tris = [], segs = [];
    const vert = (p, n, c) => tris.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2]);
    const quad = (a, b, c, d, col) => { const n = norm(cross(sub(b, a), sub(c, a))); for (const p of [a, b, c, b, d, c]) vert(p, n, col); };
    const limb = (a, b, r, col) => {                       // a box from a to b
      const d = norm(sub(b, a)), p = norm(cross(d, Math.abs(d[1]) > 0.9 ? f : up)), q = cross(d, p);
      const corner = (base, s1, s2) => add(add(base, p, s1 * r), q, s2 * r);
      const A = [corner(a, 1, 1), corner(a, 1, -1), corner(a, -1, -1), corner(a, -1, 1)];
      const B = [corner(b, 1, 1), corner(b, 1, -1), corner(b, -1, -1), corner(b, -1, 1)];
      for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; quad(A[i], B[i], B[j], A[j], col); }
      quad(A[3], A[2], A[1], A[0], col); quad(B[0], B[1], B[2], B[3], col);
    };
    const suit = [0.08, 0.16, 0.42], harness = [0.05, 0.05, 0.07], helmet = [0.92, 0.92, 0.95], skin = [0.76, 0.55, 0.40];
    const swing = phase === 'wing' ? Math.max(-0.5, Math.min(0.5, -(C.man_pitch ? C.man_pitch() : 0) * 0.9)) : 0;
    const bodyUp = phase === 'fall' ? f : norm(add(up, f, Math.sin(swing)));
    const pelvis = [at.x, at.y, at.z], chest = add(pelvis, bodyUp, 0.42), neck = add(pelvis, bodyUp, 0.62);
    limb(add(pelvis, bodyUp, -0.12), chest, 0.17, harness);            // harness / seat
    limb(chest, neck, 0.15, suit);
    limb(neck, add(neck, bodyUp, 0.24), 0.115, helmet);                // helmeted head
    const hands = {};
    for (const side of [-1, 1]) {
      const shoulder = add(chest, right, side * 0.21);
      const brake = side < 0 ? brakeL : brakeR;
      const hand = phase === 'wing' ? add(add(add(chest, right, side * 0.30), up, 0.34 - brake * 0.52), f, 0.05)
        : phase === 'fall' ? add(add(shoulder, right, side * 0.52), f, 0.10)
        : add(add(shoulder, right, side * 0.10), up, -0.55);
      hands[side] = hand;
      limb(shoulder, hand, 0.055, suit); limb(hand, add(hand, bodyUp, 0.07), 0.045, skin);
      const hip = add(pelvis, right, side * 0.11);
      const knee = phase === 'wing' ? add(add(hip, f, 0.42), up, -0.16)
        : phase === 'fall' ? add(add(hip, f, -0.42), right, side * 0.16)
        : add(hip, up, -0.45);
      const foot = phase === 'wing' ? add(add(knee, f, -0.10), up, -0.46)
        : phase === 'fall' ? add(add(knee, f, -0.42), up, 0.08)
        : add(knee, up, -0.48);
      limb(hip, knee, 0.085, suit); limb(knee, foot, 0.065, suit);
    }
    if (phase === 'wing' && C.man_open() > 0.02) {
      const bank = C.man_bank(), open = C.man_open();
      const rightB = [right[0] * Math.cos(bank), -Math.sin(bank), right[2] * Math.cos(bank)];
      const upB = norm(add(up, right, Math.sin(bank)));
      const wingChest = [at.x, at.y + 0.35, at.z], N = 24, R = 6.6, spread = 0.15 + 0.85 * open;
      const atCell = (i, k) => {
        const u = i / N * 2 - 1, a = u * 0.92 * spread, chord = 2.5 * (1 - 0.55 * u * u);
        let c = add(add(wingChest, rightB, Math.sin(a) * R), upB, Math.cos(a) * R * (0.55 + 0.45 * open));
        const fwd = k === 0 ? 0.45 : k === 1 ? 0.12 : -0.55;
        let lift = k === 1 ? 0.28 : 0;
        if (k === 2) lift -= (u > 0 ? brakeR : brakeL) * Math.max(0, Math.abs(u) - 0.15) * 0.8;
        return add(add(c, f, fwd * chord), upB, lift);
      };
      const cols = [[0.90, 0.10, 0.05], [0.96, 0.62, 0.02], [0.95, 0.95, 0.97]];
      for (let i = 0; i < N; i++) {
        const col = (i < 3 || i >= N - 3) ? cols[2] : cols[(i / 2 | 0) % 2];
        for (let k = 0; k < 2; k++) quad(atCell(i, k), atCell(i + 1, k), atCell(i, k + 1), atCell(i + 1, k + 1), col);
      }
      for (let i = 1; i < N; i += 2) {
        const hand = hands[i < N / 2 ? -1 : 1];
        segs.push(...hand, ...atCell(i, 0), ...hand, ...atCell(i, 2));
      }
    }
    const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    gl.uniformMatrix4fv(uni.model, false, identity);
    gl.bindVertexArray(bodyBuf.v); gl.bindBuffer(gl.ARRAY_BUFFER, bodyBuf.b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(tris), gl.DYNAMIC_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, tris.length / 9);
    if (segs.length) {
      const data = new Float32Array(segs.length / 3 * 9);
      for (let i = 0; i < segs.length / 3; i++) data.set([segs[i * 3], segs[i * 3 + 1], segs[i * 3 + 2], 0, 1, 0, 0.02, 0.02, 0.02], i * 9);
      gl.bindVertexArray(lineBuf.v); gl.bindBuffer(gl.ARRAY_BUFFER, lineBuf.b);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW); gl.drawArrays(gl.LINES, 0, segs.length / 3);
    }
  }
  function draw(matrix) {
    gl.useProgram(prog); gl.disable(gl.CULL_FACE);
    gl.uniformMatrix4fv(uni.m, false, matrix);
    gl.uniform3f(uni.sun, C.sun_x(), Math.max(C.sun_y(), 0.2), C.sun_z());
    const one = (o, model) => { gl.uniformMatrix4fv(uni.model, false, model); gl.bindVertexArray(o.v); gl.drawArrays(gl.TRIANGLES, 0, o.n); };
    const at = placed(C.plane_x(), C.plane_y(), C.plane_z(), C.plane_heading(), C.plane_bank());
    one(plane, at);
    // the blades turn about the nose's axis, 8 cm under the mesh's origin
    const c = Math.cos(spin), s = Math.sin(spin), y = 0.08;
    const turned = [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, -y + y * c, y * s, 1];
    const mul = (a, b) => Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((v, k) => v + a[k * 4 + i % 4] * b[Math.floor(i / 4) * 4 + k], 0));
    one(prop, mul(at, turned));
    one(beacon, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, target.x, C.ground(target.x, target.z), target.z, 1]);
    if (phase !== 'plane' && P) {
      const n = counts, mesh = P.pl_mesh(n), count = new Int32Array(P.memory.buffer, n, 1)[0];
      const lines = P.pl_lines(n + 4), segments = new Int32Array(P.memory.buffer, n + 4, 1)[0];
      const model = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, P.pl_ox(), 0, P.pl_oz(), 1];
      if (count && !(first && standing())) {
        gl.uniformMatrix4fv(uni.model, false, model); gl.bindVertexArray(bodyBuf.v); gl.bindBuffer(gl.ARRAY_BUFFER, bodyBuf.b);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(P.memory.buffer, mesh, count * 9), gl.DYNAMIC_DRAW);
        gl.drawArrays(gl.TRIANGLES, 0, count);
      }
      if (segments) {
        const from = new Float32Array(P.memory.buffer, lines, segments * 6), data = new Float32Array(segments * 18);
        for (let i = 0; i < segments * 2; i++) data.set([from[i * 3], from[i * 3 + 1], from[i * 3 + 2], 0, 1, 0, 0.02, 0.02, 0.02], i * 9);
        gl.bindVertexArray(lineBuf.v); gl.bindBuffer(gl.ARRAY_BUFFER, lineBuf.b);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW); gl.drawArrays(gl.LINES, 0, segments * 2);
      }
    } else if (phase !== 'plane') {                  // no vacille body: procedural pilot + wing
      drawFallback();
    }
    gl.enable(gl.CULL_FACE); gl.useProgram(window.terrainProgram);
  }

  const TIPS = {
    plane: '← → virer · ↑ ↓ monter, descendre · <b>J</b> sauter',
    fall: '← → virer · ↑ filer (tracking) · ↓ tête en bas · <b>Espace</b> ouvrir',
    wing: '← → freins (virer) · ↓ les deux freins : ralentir, <b>arrondir à 2 m du sol, face au vent</b> · ↑ accélérateur · freins profonds tenus = décrochage, un frein profond lent = vrille',
    land: 'à pied : ↑ marcher, ← → tourner, Maj courir · <b>C</b> méditer · <b>V</b> vue subjective · <b>T</b> musique',
    crash: 'Entrée : rejouer',
  };
  const TOUCH_TIPS = {
    plane: 'stick : virer, monter, descendre',
    fall: 'stick : virer, filer (haut), tête en bas (bas) · Ouvrir',
    wing: 'stick ← → : freins · ↓ les deux freins, arrondir à 2 m du sol face au vent · ↑ accélérateur',
    land: 'stick : marcher, tourner · glisser : regarder autour',
    crash: '',
  };
  let tipPhase = '', tipT = 0;
  function hud() {
    const b = phase === 'plane' ? { x: C.plane_x(), y: C.plane_y(), z: C.plane_z(), h: C.plane_heading() } : body();
    const agl = Math.max(0, b.y - C.ground(b.x, b.z) - (phase === 'plane' ? 0 : 0.95));
    const dist = Math.hypot(target.x - b.x, target.z - b.z), bearing = Math.atan2(target.x - b.x, -(target.z - b.z)) - b.h;
    const flying = phase === 'fall' || phase === 'wing';
    const ground = Math.hypot(C.man_vx(), C.man_vz()) * 3.6;
    const speed = phase === 'wing' && C.man_air ? C.man_air() * 3.6 : flying ? Math.hypot(C.man_vx(), C.man_vy(), C.man_vz()) * 3.6 : phase === 'plane' ? 180 : 0;
    const vario = flying ? C.man_vy() : 0;
    const names = ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-ouest', 'ouest', 'nord-ouest'];
    const warn = phase === 'fall' && agl < 450 ? '<em>OUVREZ !</em>'
      : phase === 'wing' && C.man_spin && Math.abs(C.man_spin()) > 0.45 ? '<em>VRILLE — MAINS HAUTES</em>'
      : phase === 'wing' && C.man_stall && C.man_stall() > 0.45 ? '<em>DÉCROCHAGE — MAINS HAUTES</em>'
      : phase === 'wing' && agl < 12 && vario < -0.5 ? '<em>ARRONDISSEZ</em>' : '';
    $('#gauges').innerHTML = `<span><b>${Math.round(agl)}</b> m sol</span><span><b>${Math.round(speed)}</b> km/h</span>` +
      `<span><b>${vario > 0 ? '+' : ''}${vario.toFixed(1).replace('.', ',')}</b> m/s</span>` +
      `<span><i style="transform:rotate(${bearing}rad)">▲</i> <b>${dist < 1000 ? Math.round(dist) + ' m' : (dist / 1000).toFixed(1).replace('.', ',') + ' km'}</b> ${target.name}</span>` +
      `<span>vent de ${names[Math.round(target.wind.from / 45) % 8]} ${Math.round(target.wind.force * 3.6)} km/h</span>` +
      (Music.playing && standing() ? `<span>♪ <b>${Music.name}</b></span>` : '') +
      (phase === 'crash' || phase === 'land' ? `<span>santé <b>${Math.round(P && phase === 'crash' ? P.pl_health() : health)}</b></span>` : '');
    const tumbling = phase === 'crash' && P && P.pl_phase() === 3, up_ = phase === 'crash' && P && P.pl_phase() === 5;
    const tp = $('#tips');
    if (tipPhase !== phase) { tipPhase = phase; tipT = performance.now(); }
    tp.classList.toggle('gone', document.body.classList.contains('touch') && phase !== 'land' && !warn && performance.now() - tipT > 8000);
    tp.innerHTML = warn + (up_ ? 'Debout. ' + TIPS.land + ' · Entrée : rejouer' : tumbling ? 'Il se relèvera une fois immobile (dans la pente, il dévale) · Entrée : rejouer' : TIPS[phase]);
    if (document.body.classList.contains('touch')) $('#tips').innerHTML = warn + (up_ ? TOUCH_TIPS.land : tumbling ? 'Il se relèvera une fois immobile' : TOUCH_TIPS[phase]);
  }
  function show() {
    const r = result;
    $('#result').hidden = false; $('#result').classList.remove('away');
    $('#result').innerHTML = `<h2>${dead ? 'Accident mortel' : r.onfeet ? 'Posé sur les pieds' : 'Arrivée brutale'}</h2>` +
      `<p>${Math.round(r.dist)} m de la cible · ${Math.round(r.speed)} km/h</p>` +
      `<p class="pts">${r.pts} pts <small>(meilleur ${r.best})</small></p>`;
    clearTimeout(resultTimer); resultTimer = setTimeout(() => $('#result').classList.add('away'), 7000);   // it gets out of the way by itself
  }

  function key(e, isDown) {
    if (phase === 'off') return false;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (!isDown) { keys.delete(k); return true; }
    e.preventDefault(); keys.add(k);
    if (k === 'j' && phase === 'plane') { C.jump(); phase = 'fall'; offset = null; if (P) P.pl_reset(C.man_x(), C.man_z()); }
    else if (k === ' ' && phase === 'fall') phase = 'wing';
    else if (k === 'Enter' && (phase === 'crash' || phase === 'land')) start(spawn);
    else if (k === 'Escape') stop();
    else if (k === 'm') { mute = !mute; Music.mute(mute); }
    else if (k === 'v' && standing()) first = !first;
    else if (k === 'c' && standing() && P) { sitting = !sitting; P.pl_sit(sitting ? 1 : 0); }
    else if (k === 't' && standing()) Music.next();
    else if (k === 'r') look.yaw = look.pitch = 0;
    return true;
  }
  const drag = (dx, dy) => { look.yaw -= dx * 0.006; look.pitch += dy * 0.004; };

  return { init, start, stop, update, camera, draw, key, drag, keys, get on() { return phase !== 'off'; }, get standing() { return standing(); }, get phase() { return phase; }, get pilot() { return P; }, get target() { return target; }, get walker() { return phase === 'land' || phase === 'crash' ? body() : null; }, get result() { return result; } };
})();
