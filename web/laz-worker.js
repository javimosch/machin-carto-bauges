// Decodes IGN's LAZ octree nodes off the main thread.
importScripts('vendor/laz-perf.js');
const ready = createLazPerf({ locateFile: f => 'vendor/' + f });
onmessage = async ({ data: { id, url } }) => {
  try {
    const lp = await ready;
    const r = await fetch(url);
    if (!r.ok) throw new Error(url + ' ' + r.status);
    const file = new Uint8Array(await r.arrayBuffer()), view = new DataView(file.buffer);
    // the LAS header: scale at 131, offset at 155
    const scale = [0, 8, 16].map(k => view.getFloat64(131 + k, true)), offset = [0, 8, 16].map(k => view.getFloat64(155 + k, true));
    const at = lp._malloc(file.length), zip = new lp.LASZip();
    lp.HEAPU8.set(file, at);
    zip.open(at, file.length);
    const n = zip.getCount(), len = zip.getPointLength(), one = lp._malloc(len), out = new Uint8Array(n * len);
    for (let k = 0; k < n; k++) { zip.getPoint(one); out.set(lp.HEAPU8.subarray(one, one + len), k * len); }
    zip.delete(); lp._free(one); lp._free(at);
    postMessage({ id, n, len, scale, offset, raw: out.buffer }, [out.buffer]);
  } catch (e) {
    postMessage({ id, error: String(e) });
  }
};
