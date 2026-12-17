// Sharp aerial photos around the point of interest, straight from IGN's WMS (BD ORTHO, Licence Ouverte):
// two square patches, 0.5 and 2 m a pixel, over the baked 4 m map. Offline, the baked map is all there is.
'use strict';
const Detail = (() => {
  const URL_ = 'https://data.geopf.fr/wms-r/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=ORTHOIMAGERY.ORTHOPHOTOS&STYLES=&CRS=EPSG:2154&FORMAT=image/jpeg&WIDTH=2048&HEIGHT=2048';
  const layers = [{ unit: 8, span: 1024, reach: 900 }, { unit: 9, span: 4096, reach: 3500 }];
  let gl, origin, uni, changed;

  function init(context, meta, program, onload) {
    gl = context; origin = [meta.origin[0] + meta.width / 2, meta.origin[1] - meta.depth / 2]; changed = onload;
    layers.forEach((l, i) => {
      l.tex = gl.createTexture(); l.box = [0, 0, 0]; l.busy = false; l.retry = 0;
      gl.activeTexture(gl.TEXTURE0 + l.unit); gl.bindTexture(gl.TEXTURE_2D, l.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array(3));
      gl.useProgram(program);
      gl.uniform1i(gl.getUniformLocation(program, 'sharp' + i), l.unit);
      l.uni = gl.getUniformLocation(program, 'box' + i);
    });
  }
  // x east, z south of the map's centre; near: how far the eye is from the ground there
  function update(x, z, near) {
    for (const l of layers) {
      if (l.busy || near > l.reach || Date.now() < l.retry) continue;
      const step = l.span / 4, cx = Math.round(x / step) * step, cz = Math.round(z / step) * step;
      const x0 = cx - l.span / 2, z0 = cz - l.span / 2;
      if (l.box[2] && Math.abs(x - l.box[0] - l.span / 2) < step && Math.abs(z - l.box[1] - l.span / 2) < step) continue;
      l.busy = true;
      const e = origin[0] + x0, n = origin[1] - z0, image = new Image();
      image.crossOrigin = 'anonymous';
      image.onload = () => {
        gl.activeTexture(gl.TEXTURE0 + l.unit); gl.bindTexture(gl.TEXTURE_2D, l.tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        const a = gl.getExtension('EXT_texture_filter_anisotropic');
        if (a) gl.texParameterf(gl.TEXTURE_2D, a.TEXTURE_MAX_ANISOTROPY_EXT, 8);
        l.box = [x0, z0, l.span]; l.busy = false; changed();
      };
      image.onerror = () => { l.busy = false; l.retry = Date.now() + 15000; };
      image.src = `${URL_}&BBOX=${e},${n - l.span},${e + l.span},${n}`;
    }
  }
  const use = on => { for (const l of layers) gl.uniform3f(l.uni, l.box[0], l.box[1], on ? l.box[2] : 0); };
  return { init, update, use, boxes: () => layers.map(l => [l.box[0], l.box[1], l.box[2]]), get ready() { return layers.map(l => l.box[2] > 0); } };
})();
