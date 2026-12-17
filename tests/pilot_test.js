// The body in wasm: vacille takes a hard arrival on flat ground, and he gets up again.
'use strict';
const fs = require('fs'), web = __dirname + '/../web/';
if (!fs.existsSync(web + 'pilot.wasm')) { console.log('skip pilot: not built (needs vacille)'); process.exit(0); }
const wasi = new Proxy({ fd_write: () => 0 }, { get: (o, k) => o[k] || (() => 8) });
let bad = 0;
const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + ': ' + got); if (!ok) bad++; };
WebAssembly.instantiate(fs.readFileSync(web + 'pilot.wasm'), { wasi_snapshot_preview1: wasi }).then(({ instance }) => {
  const c = instance.exports, skin = fs.readFileSync(web + 'data/jumper.skin');
  c._initialize();
  const at = c.pl_alloc(skin.length);
  new Uint8Array(c.memory.buffer).set(skin, at);
  c.pl_init(at, skin.length);
  c.pl_reset(1000, -500);
  c.pl_fly(2, 1000, 101.5, -500, 0, 0, 0, 0, 0, 0, 1, 1 / 60);
  c.pl_crash(0, -5, 6, 30);
  const phases = [];
  for (let i = 0; i < 1800; i++) {
    if (c.pl_patch_wanted()) { for (let k = 0; k < 4096; k++) c.pl_patch_height(k, 100); c.pl_patch_apply(); }
    c.pl_step(1 / 60, 0, 0);
    if (phases[phases.length - 1] !== c.pl_phase()) phases.push(c.pl_phase());
  }
  check('down, getting up, up', phases.join() === '3,4,5', phases.join());
  check('hurt but alive', c.pl_health() > 25 && c.pl_health() < 90, c.pl_health().toFixed(0));
  check('on the ground', Math.abs(c.pl_y() - 100) < 0.3, c.pl_y().toFixed(2));
  const y = c.pl_z();
  for (let i = 0; i < 240; i++) c.pl_step(1 / 60, 0, 1);
  check('walks', Math.abs(c.pl_z() - y) > 2, Math.abs(c.pl_z() - y).toFixed(1) + ' m');
  process.exit(bad ? 1 : 0);
});
