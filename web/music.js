// Meditation music, synthesised in the browser with Web Audio: no samples. Four pieces that never repeat exactly:
// singing bowls, morning breeze, frozen lake and starry night. T moves to the next one.
// A piece is a planner: step(until) schedules every event that starts before `until` (seconds on the audio clock), so the
// same code plays live (a timer asks for the next few seconds) and renders offline (one call for the whole length).
'use strict';
const Music = (() => {
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
  const rng = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = (R, a) => a[Math.floor(R() * a.length)];
  const between = (R, a, b) => a + R() * (b - a);

  function impulse(ctx, secs) {                       // a soft hall: decaying stereo noise
    const n = Math.floor(ctx.sampleRate * secs), buf = ctx.createBuffer(2, n, ctx.sampleRate), R = rng(99);
    for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); let lp = 0;
      for (let i = 0; i < n; i++) { lp += ((R() * 2 - 1) - lp) * 0.35; d[i] = lp * Math.pow(1 - i / n, 2.6); } }
    return buf;
  }
  function noise(ctx, secs) {
    const n = Math.floor(ctx.sampleRate * secs), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0), R = rng(5);
    for (let i = 0; i < n; i++) d[i] = R() * 2 - 1;
    return buf;
  }
  const env = (ctx, out, t, a, hold, r, g) => {       // attack, hold, release
    const e = ctx.createGain();
    e.gain.setValueAtTime(0.00001, t); e.gain.linearRampToValueAtTime(g, t + a);
    e.gain.setValueAtTime(g, t + a + hold); e.gain.exponentialRampToValueAtTime(0.00001, t + a + hold + r);
    e.connect(out); return e;
  };
  const osc = (ctx, type, f, t, end, dest, cents = 0) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = cents; o.connect(dest); o.start(t); o.stop(end); return o; };

  // voices
  function pad(ctx, out, t, dur, f, g, cut = 1100) {
    const a = Math.min(dur * 0.4, 6), r = Math.min(dur * 0.5, 7);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = cut; lp.Q.value = 0.4;
    const e = env(ctx, out, t, a, Math.max(0.1, dur - a - r), r, g); lp.connect(e);
    const end = t + dur + 0.2;
    osc(ctx, 'sawtooth', f, t, end, lp, -7); osc(ctx, 'sawtooth', f, t, end, lp, 6); osc(ctx, 'triangle', f / 2, t, end, lp, 0);
  }
  function bell(ctx, out, t, f, g, ring = 5) {
    for (const [k, a, d] of [[1, 1, ring], [2.01, 0.32, ring * 0.55], [3.98, 0.1, ring * 0.3]]) {
      const e = ctx.createGain(); e.gain.setValueAtTime(0.00001, t); e.gain.linearRampToValueAtTime(g * a, t + 0.006); e.gain.exponentialRampToValueAtTime(0.00001, t + d); e.connect(out);
      osc(ctx, 'sine', f * k, t, t + d + 0.1, e);
    }
  }
  function bowl(ctx, out, t, f, g) {                  // a struck bowl: inharmonic partials that beat slowly
    for (const [k, a, d] of [[1, 1, 11], [2.32, 0.5, 8], [4.25, 0.25, 5], [6.63, 0.1, 3]]) for (const dh of [-1.3, 1.3]) {
      const e = ctx.createGain(); e.gain.setValueAtTime(0.00001, t); e.gain.linearRampToValueAtTime(g * a * 0.5, t + 0.09); e.gain.exponentialRampToValueAtTime(0.00001, t + d); e.connect(out);
      osc(ctx, 'sine', f * k + dh, t, t + d + 0.1, e);
    }
  }
  function pluck(ctx, out, t, f, g) {
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(3200, t); lp.frequency.exponentialRampToValueAtTime(500, t + 1.2);
    const e = ctx.createGain(); e.gain.setValueAtTime(0.00001, t); e.gain.linearRampToValueAtTime(g, t + 0.008); e.gain.exponentialRampToValueAtTime(0.00001, t + 2.2);
    lp.connect(e); e.connect(out); osc(ctx, 'triangle', f, t, t + 2.3, lp); osc(ctx, 'sine', f * 2, t, t + 1.0, lp);
  }
  function wind(ctx, out, t, g) {
    const src = ctx.createBufferSource(); src.buffer = noise(ctx, 6); src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 560; bp.Q.value = 0.8;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07; const depth = ctx.createGain(); depth.gain.value = 260; lfo.connect(depth).connect(bp.frequency);
    const swell = ctx.createOscillator(); swell.frequency.value = 0.11; const sd = ctx.createGain(); sd.gain.value = g * 0.6; const level = ctx.createGain(); level.gain.value = g; swell.connect(sd).connect(level.gain);
    src.connect(bp).connect(level).connect(out); src.start(t); lfo.start(t); swell.start(t);
    return () => { try { src.stop(); lfo.stop(); swell.stop(); } catch (e) { /* already stopped */ } };
  }

  // pieces: make(ctx, out, R, t0) -> { step(until), dispose() }
  const PIECES = [
    { name: 'Bols chantants', make(ctx, out, R, t0) {
      const chords = [[57, 64, 69, 71], [54, 61, 64, 69], [50, 57, 61, 66], [52, 59, 64, 66]], notes = [69, 71, 73, 76, 78, 81];
      let chord = t0, bowls = t0 + 2, i = 0;
      return { step(until) {
        while (chord < until) { const c = chords[i++ % chords.length]; for (const m of c) pad(ctx, out, chord + R() * 0.8, 24, mtof(m), 0.05, 900);
          pad(ctx, out, chord, 26, 55, 0.09, 300); pad(ctx, out, chord, 26, 82.4, 0.04, 300); chord += 18; }
        while (bowls < until) { bowl(ctx, out, bowls, mtof(pick(R, notes)), 0.14); bowls += between(R, 7, 13); }
      }, dispose() {} };
    } },
    { name: 'Brise du matin', make(ctx, out, R, t0) {
      const chords = [[50, 57, 61, 64], [55, 62, 66, 71], [47, 54, 59, 62], [52, 59, 64, 67]], notes = [62, 64, 66, 69, 71, 74, 76, 78];
      let chord = t0, plucks = t0 + 3, i = 0;
      const stopWind = wind(ctx, out, t0, 0.05);
      return { step(until) {
        while (chord < until) { for (const m of chords[i++ % chords.length]) pad(ctx, out, chord + R(), 20, mtof(m), 0.045, 1000); chord += 16; }
        while (plucks < until) { const n = pick(R, notes); pluck(ctx, out, plucks, mtof(n), 0.10); if (R() < 0.3) pluck(ctx, out, plucks + 0.45, mtof(pick(R, notes)), 0.06); plucks += between(R, 1.8, 4.5); }
      }, dispose: stopWind };
    } },
    { name: 'Lac gelé', make(ctx, out, R, t0) {
      const scale = [60, 62, 64, 67, 69, 72, 74, 76, 79]; let phrase = t0 + 1, drone = t0;
      return { step(until) {
        while (drone < until) { pad(ctx, out, drone, 30, 65.4, 0.08, 280); pad(ctx, out, drone + 1, 30, 98, 0.04, 280); drone += 24; }
        while (phrase < until) { let k = Math.floor(R() * 5), dir = R() < 0.5 ? 1 : -1; const n = 3 + Math.floor(R() * 3);
          for (let j = 0; j < n; j++) { bell(ctx, out, phrase + j * between(R, 0.8, 1.1), mtof(scale[Math.max(0, Math.min(scale.length - 1, k))]), 0.075, 6); k += dir * (R() < 0.75 ? 1 : 2); }
          phrase += between(R, 8, 13); }
      }, dispose() {} };
    } },
    { name: 'Nuit étoilée', make(ctx, out, R, t0) {
      const notes = [76, 79, 81, 83, 86, 88]; let shimmer = t0, bells = t0 + 2, sub = t0;
      return { step(until) {
        while (sub < until) { pad(ctx, out, sub, 36, 41.2, 0.10, 160); pad(ctx, out, sub + 2, 36, 61.7, 0.05, 160); sub += 30; }
        while (shimmer < until) { for (const m of [76, 83, 91]) pad(ctx, out, shimmer + R() * 2, 18, mtof(m), 0.012, 3500); shimmer += 12; }
        while (bells < until) { const f = mtof(pick(R, notes)); bell(ctx, out, bells, f, 0.06, 8); bell(ctx, out, bells + 0.6, f, 0.03, 8); bell(ctx, out, bells + 1.2, f, 0.015, 8); bells += between(R, 4, 9); }
      }, dispose() {} };
    } },
  ];

  let ctx, master, mix, bus, current = -1, inst = null, timer = 0, on = false, muted = false, level = 0.5, started = 0, onChange = () => {};

  function chain(c, dest) {                           // piece bus -> dry + reverb -> out
    const input = c.createGain(), dry = c.createGain(), wet = c.createGain(), verb = c.createConvolver();
    verb.buffer = impulse(c, 4.5); dry.gain.value = 0.75; wet.gain.value = 0.55;
    input.connect(dry).connect(dest); input.connect(verb).connect(wet).connect(dest);
    return input;
  }
  function ensure() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -20; comp.ratio.value = 3; comp.attack.value = 0.05; comp.release.value = 0.5;
    master.connect(comp).connect(ctx.destination);
    mix = chain(ctx, master);
  }
  function play(i) {                                   // crossfade to piece i
    const old = bus, oldInst = inst, t = ctx.currentTime;
    if (old) { old.gain.cancelScheduledValues(t); old.gain.setValueAtTime(old.gain.value, t); old.gain.linearRampToValueAtTime(0, t + 3); setTimeout(() => { try { oldInst && oldInst.dispose(); old.disconnect(); } catch (e) { /* gone */ } }, 3500); }
    current = i; bus = ctx.createGain(); bus.gain.value = 0; bus.connect(mix);
    bus.gain.setValueAtTime(0, t); bus.gain.linearRampToValueAtTime(1, t + (old ? 3 : 0.5));
    inst = PIECES[i].make(ctx, bus, rng((Date.now() + i * 7919) | 0), t + 0.2);
    inst.step(t + 8); started = t;
    onChange(PIECES[i].name);
  }
  function tick() { if (inst && ctx.state === 'running') inst.step(ctx.currentTime + 8); }
  function fade() {
    if (!ctx) return;
    const t = ctx.currentTime, want = on && !muted ? level : 0;
    master.gain.cancelScheduledValues(t); master.gain.setValueAtTime(master.gain.value, t); master.gain.linearRampToValueAtTime(want, t + (want ? 4 : 2.5));
  }
  return {
    pieces: PIECES.map(p => p.name),
    get name() { return current >= 0 ? PIECES[current].name : ''; },
    get playing() { return on && !muted; },
    set onchange(f) { onChange = f; },
    // on: he is on land and may hear it. Must follow a user gesture the first time.
    active(v) {
      if (v === on) return; on = v;
      if (on) { ensure(); if (current < 0) play(0); if (!timer) timer = setInterval(tick, 1000); } else { clearInterval(timer); timer = 0; }
      fade();
      if (!on && ctx) setTimeout(() => { if (!on && ctx && ctx.state === 'running') ctx.suspend(); }, 3000);
    },
    next() { if (!on) return; ensure(); play((current + 1) % PIECES.length); },
    mute(v) { muted = v; fade(); },
    // for tests: the samples of a piece, rendered offline
    async render(i, seconds) {
      const off = new OfflineAudioContext(2, Math.floor(44100 * seconds), 44100), m = off.createGain(); m.gain.value = level;
      const comp = off.createDynamicsCompressor(); comp.threshold.value = -20; comp.ratio.value = 3; m.connect(comp).connect(off.destination);
      const b = off.createGain(); b.connect(chain(off, m));
      const p = PIECES[i].make(off, b, rng(1234 + i), 0.2); p.step(seconds);
      const buf = await off.startRendering(); p.dispose();
      return buf;
    },
  };
})();
