// The built wasm, driven the way the page drives it: fractional arguments must survive.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', 'web');
const meta = JSON.parse(fs.readFileSync(path.join(root, 'data/meta.json')));
let bad = 0;
const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + ': ' + got); if (!ok) bad++; };
const stubs = new Proxy({}, { get: () => () => 0 });
WebAssembly.instantiate(fs.readFileSync(path.join(root, 'core.wasm')), { wasi_snapshot_preview1: stubs }).then(({ instance }) => {
  const c = instance.exports;
  c._initialize();
  const p = Number(c.terrain(BigInt(meta.nx), BigInt(meta.ny), BigInt(meta.step)));
  new Uint8Array(c.memory.buffer).set(fs.readFileSync(path.join(root, 'data/height.bin')), p);
  const t = Date.now();
  c.mesh(); c.indices();
  const alt = c.sun(45.66, 6.13, 172n, 13.62);
  c.shadows();
  console.log(`     mesh and shadows: ${Date.now() - t} ms`);
  check('june noon altitude', Math.abs(alt - 67.8) < 0.5, alt.toFixed(2));
  check('quarter hours move the sun', c.sun(45.66, 6.13, 172n, 9.25) > c.sun(45.66, 6.13, 172n, 9.0), 'yes');
  c.camera(1000.5, 2000.5, 0.7, 0.9, 6000, 1.6);
  check('pick', !!c.pick(0, 0) && Math.abs(c.hit_x() - 1000.5) < 15 && Math.abs(c.hit_z() - 2000.5) < 15, `${c.hit_x().toFixed(1)} ${c.hit_z().toFixed(1)}`);
  const top = meta.places.find(q => q.name === 'Le Trélod');
  if (top) check('height at Le Trélod', Math.abs(c.ground(top.at[0], top.at[1]) - 2181) < 30, c.ground(top.at[0], top.at[1]).toFixed(0) + ' m');
  process.exit(bad ? 1 : 0);
});
