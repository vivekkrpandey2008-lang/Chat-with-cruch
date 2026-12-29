// Liquid glass: SVG displacement-map refraction (+ RGB dispersion) for backdrop-filter.
// Chromium only; other browsers keep the CSS blur + rim-light fallback.
(function () {
  const ok = !!(window.chrome || /Chrom(e|ium)|Edg/.test(navigator.userAgent)) && CSS.supports('backdrop-filter', 'blur(1px)');
  if (!ok) return;
  const touch=matchMedia('(pointer: coarse)').matches;
  const NS = 'http://www.w3.org/2000/svg';
  const defs = document.getElementById('glass-defs');
  const SEL = '.chat-topbar,.chat-input-row,.seal-card,.theme-menu,.theme-btn,.icon-btn,.lock-pill,.btn-primary,.reply-preview';
  const cache = new Map();

  // Adapted for Canvas/SVG from NEORUAA/Glasmio 0.1.7, Apache 2.0.
  // NativeGlassRefraction.kt + NavigationIndicatorGeometry.kt. See /Glasmio-LICENSE.txt.
  function makeMap(w, h, r, b, magnify, optical) {
    const key = [w, h, r, b, magnify, optical].join('x');
    if (cache.has(key)) return cache.get(key);
    if(optical){
      const map=window.dockGlassMap?.(w,h,magnify);
      if(map){cache.set(key,map);return map}
    }
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d'), img = x.createImageData(w, h), d = img.data;
    const hx = w / 2, hy = h / 2;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const px = i + 0.5 - hx, py = j + 0.5 - hy;
      const qx = Math.abs(px) - (hx - r), qy = Math.abs(py) - (hy - r);
      const sd = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
      const dist = -sd, o = (j * w + i) * 4;
      let dx = 0, dy = 0;
      if (dist < b) {
        const t = Math.max(dist, 0) / b, mag = 1 - Math.sqrt(t*(2-t));
        let nx, ny;
        if (qx > 0 && qy > 0) { const l = Math.hypot(qx, qy) || 1; nx = Math.sign(px) * qx / l; ny = Math.sign(py) * qy / l; }
        else if (qx > qy) { nx = Math.sign(px); ny = 0; } else { nx = 0; ny = Math.sign(py); }
        dx = -nx * mag; dy = -ny * mag; // sample from further inside the glass
      }
      if(magnify){
        // Sample the actual tab glyphs once. Keep the optical centre clear
        // and taper displacement to zero at the edge to avoid duplicate text.
        const u=Math.max(0,Math.min(1,dist/9));
        const edge=Math.sin(Math.PI*u)*.42;
        dx*=edge;dy*=edge;
      }
      d[o] = 128 + dx * 127; d[o + 1] = 128 + dy * 127; d[o + 2] = 128; d[o + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    const url = c.toDataURL(); cache.set(key, url); return url;
  }

  let n = 0;
  function apply(el) {
    const cs = getComputedStyle(el), w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight);
    if (!w || !h) return;
    const magnify=el.id==='tab-lens';
    const optical=el.id==='tab-lens'||el.id==='dock';
    const r = optical?Math.min(w,h)/2:Math.min(parseFloat(cs.borderTopLeftRadius) || 20, w / 2, h / 2);
    const b = optical?10:Math.max(8, Math.min(r * 0.9, Math.min(w, h) / 2 - 1, 28));
    const id = el.dataset.gid || (el.dataset.gid = 'lg' + (++n));
    const s = optical?28:Math.round(b * 1.5), u = makeMap(w, h, r, b, magnify, optical);
    let f = document.getElementById(id);
    if (!f) { f = document.createElementNS(NS, 'filter'); f.id = id; defs.appendChild(f); }
    f.setAttribute('color-interpolation-filters', 'sRGB');
    f.setAttribute('x', 0); f.setAttribute('y', 0); f.setAttribute('width', w); f.setAttribute('height', h);
    f.setAttribute('filterUnits', 'userSpaceOnUse');
    const ch = (name, k, m) => `<feDisplacementMap in="SourceGraphic" in2="m" scale="${(s * k).toFixed(1)}" xChannelSelector="R" yChannelSelector="G" result="${name}d"/><feColorMatrix in="${name}d" type="matrix" values="${m}" result="${name}"/>`;
    f.innerHTML = `<feImage href="${u}" x="0" y="0" width="${w}" height="${h}" result="m"/>` +
      ch('r', 1.08, '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0') +
      ch('g', 1.0, '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0') +
      ch('b', 0.92, '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0') +
      '<feBlend in="r" in2="g" mode="screen" result="rg"/><feBlend in="rg" in2="b" mode="screen"/>';
    if(optical){
      // One pass on touch devices, no RGB tripling or per-frame map generation.
      if(touch||magnify)f.innerHTML='<feImage href="'+u+'" width="'+w+'" height="'+h+'" result="m"/><feDisplacementMap in="SourceGraphic" in2="m" scale="28" xChannelSelector="R" yChannelSelector="G"/>';
      el.style.setProperty('--optics','url(#'+id+')');
      return;
    }
    el.style.setProperty('--g-filter', `url(#${id})`);
  }

  const ro = new ResizeObserver((es) => es.forEach((e) => requestAnimationFrame(() => apply(e.target))));
  for(const id of ['dock','tab-lens'])ro.observe(document.getElementById(id));
  if(touch)return;
  const seen = new WeakSet();
  function scan() { document.querySelectorAll(SEL).forEach((el) => { if (!seen.has(el)) { seen.add(el); ro.observe(el); } }); }
  scan();
  new MutationObserver(scan).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
})();
