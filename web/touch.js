// Touch controls: a stick on the left that holds the arrow keys, buttons on the right that depend on the phase, and a drag anywhere else
// (handled in app.js) to look around. Everything goes through Game.key, so the game has one input path.
'use strict';
const Touch = (() => {
  const on = matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && 'ontouchstart' in window) || /[?&]touch=1/.test(location.search);
  const press = (k, down) => Game.key({ key: k, preventDefault() {} }, down);
  const BUTTONS = {                                  // phase -> [label, key, hold?]
    plane: [['Sauter', 'j']],
    fall: [['Ouvrir', ' ']],
    wing: [],
    land: [['Méditer', 'c'], ['Vue', 'v'], ['Musique', 't'], ['Courir', 'Shift', true], ['Rejouer', 'Enter']],
  };
  let stick, knob, acts, shown = '', quit, mute;

  function init() {
    if (!on) return;
    document.body.classList.add('touch');
    const root = document.createElement('div'); root.id = 'touch';
    root.innerHTML = '<div id="stick"><i></i></div><div id="acts"></div><button id="quit" aria-label="Quitter">✕</button><button id="mute" aria-label="Son">♪</button><button id="clock" aria-label="Heure">🕐</button>';
    document.body.appendChild(root);
    stick = root.querySelector('#stick'); knob = stick.querySelector('i'); acts = root.querySelector('#acts');
    quit = root.querySelector('#quit'); mute = root.querySelector('#mute');
    quit.addEventListener('click', () => press('Escape', true));
    root.querySelector('#clock').addEventListener('click', () => document.querySelector('#time').classList.toggle('open'));
    mute.addEventListener('click', () => press('m', true));
    for (const el of [root]) el.addEventListener('contextmenu', e => e.preventDefault());

    const held = { ArrowLeft: false, ArrowRight: false, ArrowUp: false, ArrowDown: false };
    const set = (k, v) => { if (held[k] !== v) { held[k] = v; press(k, v); } };
    const move = e => {
      const r = stick.getBoundingClientRect(), R = r.width / 2;
      let dx = e.clientX - (r.left + R), dy = e.clientY - (r.top + R);
      const d = Math.hypot(dx, dy); if (d > R) { dx *= R / d; dy *= R / d; }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      const t = R * 0.32;
      set('ArrowLeft', dx < -t); set('ArrowRight', dx > t); set('ArrowUp', dy < -t); set('ArrowDown', dy > t);
    };
    const release = () => { knob.style.transform = ''; for (const k of Object.keys(held)) set(k, false); };
    let id = null;
    stick.addEventListener('pointerdown', e => { id = e.pointerId; stick.setPointerCapture(id); move(e); e.preventDefault(); });
    stick.addEventListener('pointermove', e => { if (e.pointerId === id) move(e); });
    for (const t of ['pointerup', 'pointercancel']) stick.addEventListener(t, e => { if (e.pointerId === id) { id = null; release(); } });
  }

  // called every frame: the buttons that make sense now
  function sync(phase, standing) {
    if (!on || !stick) return;
    document.body.classList.toggle('has-music', !!standing);
    const key = phase === 'plane' ? 'plane' : phase === 'fall' ? 'fall' : phase === 'wing' ? 'wing' : standing ? 'land' : 'crash';
    if (key === shown) return;
    shown = key; acts.innerHTML = '';
    for (const [label, k, hold] of BUTTONS[key] || []) {
      const b = document.createElement('button'); b.textContent = label;
      if (hold) {                                    // a toggle: Courir stays down until tapped again
        let d = false;
        b.addEventListener('click', () => { d = !d; b.classList.toggle('on', d); press(k, d); });
      } else b.addEventListener('click', () => { press(k, true); press(k, false); });
      acts.appendChild(b);
    }
  }
  return { init, sync, on };
})();
