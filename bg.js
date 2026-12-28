// Background picker (saved in this browser) + Exit button
(function(){
  const root=document.documentElement,$=id=>document.getElementById(id),au=document.querySelector('.aurora');
  const K='sealed_bg',KI='sealed_bg_img',KC='sealed_bg_color';
  const themes = [...document.querySelectorAll('.bg-sw')];
  const canvas = au.appendChild(document.createElement('canvas'));
  const ctx = canvas.getContext('2d', {alpha:false});
  const silk = new Image();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let shape = null, frame;
  function paint() {
    if (!shape || !silk.naturalWidth || document.body.classList.contains('inside')) return;
    const w = canvas.width, h = canvas.height;
    const scale = Math.max(w / silk.width, h / silk.height);
    const [bend, arc, lift, tilt, zoom] = shape;
    const width = w / scale / zoom;
    const height = h / scale / zoom;
    // Sample the same silk surface along a continuously curved centre line.
    for (let x = 0; x < w; x+=2) {
      const u = x / w;
      const offset = bend * Math.sin(6.28*u) + arc * Math.cos(6.28*u)
        + lift + tilt * (u-.5);
      const sx = (silk.width-width)/2 + u*width;
      const sy = (silk.height-height)/2 + offset*height;
      ctx.drawImage(silk,sx,sy,2*width/w,height,x,0,2,h);
    }
  }
  function resize() {
    if(document.body.classList.contains("inside"))return;
    const ratio = Math.min(devicePixelRatio, 1152 / Math.max(innerWidth,innerHeight));
    canvas.width = Math.round(innerWidth*ratio);
    canvas.height = Math.round(innerHeight*ratio);
    paint();
  }
  silk.onload = resize;
  const ready=new MutationObserver(()=>{
    if(document.body.classList.contains('loading'))return;
    if(!document.body.classList.contains('inside'))silk.src='silk.webp';
    ready.disconnect();
  });
  ready.observe(document.body,{attributes:true,attributeFilter:['class']});
  window.addEventListener('resize', resize);
  function morph(i) {
    cancelAnimationFrame(frame);
    const phase = i * 2.4;
    const target = i ? [.102*Math.sin(phase), .102*Math.cos(phase),
      .035*Math.sin(i*1.4), .09*Math.cos(i*1.9), 1.4] : [0,0,0,0,1];
    const from = shape;
    const start = performance.now();
    function tick(now) {
      const t = !from || document.body.classList.contains("inside") || reduced.matches ? 1 : Math.min(1, Math.max(0,(now-start)/1150));
      const progress = t*t*(3-2*t);
      shape = t === 1 ? target : from.map((v,k)=>v+(target[k]-v)*progress);
      paint();
      if (t < 1) frame = requestAnimationFrame(tick);
    }
    tick(start);
  }
  function apply(){
    const v=localStorage.getItem(K)||'calm';
    root.setAttribute('data-bg',v);
    au.style.backgroundImage='';au.style.removeProperty('--bg');
    if(v==='image'){const d=localStorage.getItem(KI);if(d)au.style.backgroundImage=`url(${d})`;}
    if(v==='color')au.style.setProperty('--bg',localStorage.getItem(KC)||'#1b1f2a');
    const index = themes.findIndex(b => b.dataset.bg === v);
    const waves = index >= 0 || v === 'color';
    au.classList.toggle('waves', waves);
    if (waves) {
      const tone = index < 0 ? au.style.getPropertyValue('--bg') : themes[index].getAttribute('style');
      const colors = tone.match(/#[0-9a-f]{6}/ig) || ['#808080'];
      au.style.setProperty('--start-color', colors[0]);
      au.style.setProperty('--end-color', colors[1] || colors[0]);
      morph(index < 0 ? themes.length : index);
    } else {
      cancelAnimationFrame(frame);
      shape = null;
    }
    themes.forEach(b => {
      b.classList.toggle('on', b.dataset.bg === v);
      b.setAttribute('aria-pressed', String(b.dataset.bg === v));
      b.title = b.getAttribute('aria-label');
    });
  }
  const set=v=>{try{localStorage.setItem(K,v)}catch(e){}apply()};
  document.querySelectorAll('.bg-sw').forEach(b=>b.addEventListener('click',()=>set(b.dataset.bg)));
  $('bg-reset').addEventListener('click',()=>set('calm'));
  $('bg-color').addEventListener('input',e=>{try{localStorage.setItem(KC,e.target.value)}catch(_){}set('color')});
  $('bg-photo').addEventListener('click',()=>$('bg-file').click());
  $('bg-file').addEventListener('change',e=>{
    const f=e.target.files[0];if(!f)return;
    const u=URL.createObjectURL(f),im=new Image();
    im.onload=()=>{const s=Math.min(1,1400/Math.max(im.width,im.height)),c=document.createElement('canvas');
      c.width=Math.round(im.width*s);c.height=Math.round(im.height*s);c.getContext('2d').drawImage(im,0,0,c.width,c.height);
      URL.revokeObjectURL(u);
      try{localStorage.setItem(KI,c.toDataURL('image/jpeg',.82));set('image')}catch(_){alert('Photo bahut badi hai, chhoti photo chuno.')}};
    im.src=u;e.target.value='';
  });
  apply();
})();
