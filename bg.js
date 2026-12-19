// Background picker (saved in this browser) + Exit button
(function(){
  const root=document.documentElement,$=id=>document.getElementById(id),au=document.querySelector('.aurora');
  const K='sealed_bg',KI='sealed_bg_img',KC='sealed_bg_color';
  function apply(){
    const v=localStorage.getItem(K)||'calm';
    root.setAttribute('data-bg',v);
    au.style.backgroundImage='';au.style.removeProperty('--bg');
    if(v==='image'){const d=localStorage.getItem(KI);if(d)au.style.backgroundImage=`url(${d})`;}
    if(v==='color')au.style.setProperty('--bg',localStorage.getItem(KC)||'#1b1f2a');
    document.querySelectorAll('.bg-sw').forEach(b=>b.classList.toggle('on',b.dataset.bg===v));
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
  $('btn-exit').addEventListener('click',()=>{window.close();setTimeout(()=>{location.replace('about:blank')},150)});
  apply();
})();
