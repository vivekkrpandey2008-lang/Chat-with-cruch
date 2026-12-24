let viewer, tab, igEnabled, avatar, photo, version=0, noticeTimer;
const el=(tag,text,cls)=>{
  const node=document.createElement(tag);
  if(text!=null)node.textContent=text;
  if(cls)node.className=cls;
  return node;
};
function inform(message){
  clearTimeout(noticeTimer);
  $('notice').textContent=message;
  $('notice').hidden=false;
  noticeTimer=setTimeout(()=>$('notice').hidden=true,4000);
}
async function api(path,data,method=data?'POST':'GET'){
  const response=await fetch('/api/'+path,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const result=await response.json().catch(()=>null);
  if(!response.ok)throw Error(result?.error||'Please refresh and try again.');
  return result;
}
function face(person){
  const a=el('span',person.name?.[0]?.toUpperCase()||'+','face');
  if(person.avatar){
    const img=el('img');img.src=person.avatar;img.alt='';
    a.replaceChildren(img);
  }
  return a;
}
function instagramLink(person){
  const link=el('a','@'+person.handle);
  link.href='https://www.instagram.com/'+encodeURIComponent(person.handle)+'/';
  link.target='_blank';link.rel='noopener noreferrer';
  return link;
}
async function compress(file,size){
  if(!file||!file.type.startsWith('image/')||file.size>25000000)throw Error('Choose an image under 25 MB.');
  const bitmap=await createImageBitmap(file);
  const canvas=el('canvas'),scale=Math.min(1,size/Math.max(bitmap.width,bitmap.height));
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));
  canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg',.83);
}
function edit(){
  $('timeline').hidden=true;$('account').hidden=false;
  $('account-title').textContent=$('save').textContent=viewer?'Save profile':'Create profile';
  if(viewer)$('account-title').textContent='Edit profile';
  $('display').value=viewer?.name||localStorage.getItem('sealed_name')||'';
  $('handle').value=viewer?.handle||'';
  $('handle').disabled=!!viewer?.connected;
  $('cancel-edit').hidden=!viewer;
  $('instagram').hidden=!igEnabled||!!viewer?.connected;
  $('instagram').textContent=viewer?'Connect Instagram':'Continue with Instagram';
  $('account-note').textContent=viewer?.connected?'Instagram connected':igEnabled?'A username adds a link. Connect a professional account to show posts.':'Use a name or Instagram username. A username adds a link only.';
  avatar=viewer?.avatar||'';
  $('portrait').replaceChildren(face({name:$('display').value,avatar}));
  $('stream').scrollTop=0;
}
$('avatar-file').onchange=async e=>{
  $('save').disabled=true;
  try{
    avatar=await compress(e.target.files[0],240);
    $('portrait').replaceChildren(face({avatar}));
  }catch{inform('Unable to read this photo.')}
  finally{$('save').disabled=false}
};
$('account').onsubmit=async e=>{
  e.preventDefault();$('save').disabled=true;
  try{
    await api('me',{name:$('display').value.trim()||$('handle').value.trim().replace(/^@/,'').slice(0,30),handle:$('handle').value,avatar});
    await boot(viewer?'Profile':'Home');
  }catch(err){inform(err.message)}
  finally{$('save').disabled=false}
};
$('cancel-edit').onclick=()=>navigate('Profile');
function roomKey(){return 'recent-rooms-'+viewer.id}
function rooms(){return JSON.parse(localStorage.getItem(roomKey())||'[]')}
function rememberRoom(){
  if(!viewer||!myCode)return;
  const entry={code:myCode,name:myName,peer:peerName};
  localStorage.setItem(roomKey(),JSON.stringify([entry,...rooms().filter(r=>r.code!==myCode)].slice(0,100)));
}
function join(room){
  $('input-name').value=room?.name||viewer.name;
  $('input-code').value=room?.code||'';
  $('home-error').textContent='';
  showScreen('screen-home');
  if(room)$('btn-enter').click();else $('input-code').focus();
}
function openChats(){navigate('Chats')}
$('btn-exit').onclick=openChats;
async function shareCode(share){
  try{
    if(share&&navigator.share)await navigator.share({text:'Join my private chat with '+myCode+' at '+location.origin});
    else {await navigator.clipboard.writeText(myCode);inform('Chat code copied')}
  }catch(e){if(e.name!=='AbortError')prompt('Copy chat code',myCode)}
}
$('room-code-label').onclick=()=>shareCode(false);
$('share-code').onclick=()=>shareCode(true);
function listRooms(){
  const list=rooms();
  if(!list.length)return empty('No chats yet','Create a code or enter one a friend shared.','Start a chat');
  for(const room of list){
    const row=el('button',null,'room-row');
    row.append(face({name:room.peer||'#'}),el('strong',room.peer||'Waiting for someone'),el('small',room.code));
    row.onclick=()=>join(room);
    $('items').append(row);
  }
}
function empty(title,subtitle,action){
  const box=el('div',null,'sheet empty'),button=el('button',action,'solid');
  const icon=el('div',null,'empty-icon');
  icon.innerHTML=tab==='Chats'?document.querySelector('[data-tab=Chats]').firstElementChild.outerHTML:
    '<svg class="line" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="9" cy="9" r="2"/><path d="m4 18 5-5 3 3 4-5 5 6"/></svg>';
  button.onclick=()=>$('add').click();
  box.append(icon,el('h2',title),el('p',subtitle),button);$('items').append(box);
}
function postCard(p){
  const card=el('article'),head=el('div',null,'byline'),who=el('div');
  who.append(el('strong',p.name));
  if(p.handle)who.append(instagramLink(p));
  head.append(face(p),who,el('small',new Date(p.created).toLocaleDateString(undefined,{month:'short',day:'numeric'})));
  const image=el('img',null,'post-photo');image.alt=p.caption||'Photo by '+p.name;image.loading='lazy';image.src='/api/posts/'+p.id;
  const actions=el('div',null,'reactions'),heart=el('button');
  function render(){
    heart.innerHTML='<svg class="line" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21 4 13C-2 6 6 0 12 6 18 0 26 6 20 13Z"/></svg>';
    heart.append(String(p.likes));
    heart.setAttribute('aria-label',p.liked?'Unlike':'Like');
    heart.setAttribute('aria-pressed',String(p.liked));
  }
  render();
  heart.onclick=async()=>{
    heart.disabled=true;
    try{
      const result=await api('posts/'+p.id+'/like',{like:!p.liked});
      p.liked=!p.liked;p.likes=result.likes;render();
    }catch(e){inform(e.message)}finally{heart.disabled=false}
  };
  actions.append(heart);
  if(p.mine){
    const del=el('button','Delete');
    del.onclick=async()=>{
      if(!confirm('Delete this photo for everyone?'))return;
      try{await api('posts/'+p.id,{},'DELETE');navigate(tab)}catch(e){inform(e.message)}
    };
    actions.append(del);
  }
  card.append(head,image,actions);
  if(p.caption)card.append(el('p',p.caption));
  return card;
}
async function loadPosts(before=''){
  const current=version;
  $('more').hidden=true;
  try{
    const rows=await api('posts?mine='+(tab==='Profile'?1:0)+'&before='+before);
    if(current!==version)return;
    if(!rows.length&&!before&&!(tab==='Profile'&&viewer.connected))empty(tab==='Profile'?'Your photos':'No posts yet','Share a photo with everyone here.','Post a photo');
    for(const p of rows)$('items').append(postCard(p));
    if(rows.length===12){
      $('more').onclick=()=>loadPosts(rows.at(-1).id);
      $('more').hidden=false;
    }
  }catch(e){inform(e.message)}
}
async function instagramPosts(after=''){
  const current=version;
  const state=$('ig-state');
  state.textContent='Loading Instagram…';
  try{
    const result=await api('instagram/media?after='+encodeURIComponent(after));
    if(current!==version)return;
    state.replaceChildren();
    if(result.reconnect){
      const link=el('a','Reconnect to see Instagram posts','soft');
      link.href='/api/instagram';state.append(link);return;
    }
    for(const post of result.items){
      const link=el('a'),image=el('img');
      link.href=post.link;link.target='_blank';link.rel='noopener noreferrer';
      image.loading='lazy';image.alt=post.caption;image.referrerPolicy='no-referrer';image.src=post.image;
      link.append(image);$('ig-grid').append(link);
    }
    if(result.after){
      const more=el('button','More from Instagram','soft');
      more.onclick=()=>instagramPosts(result.after);state.append(more);
    }else if(!$('ig-grid').children.length)state.textContent='No Instagram posts yet.';
  }catch(err){
    if(current===version)state.textContent=err.message;
  }
}
function navigate(dest){
  version++;tab=dest;showScreen('network');
  $('dock').dataset.active=dest;
  $('tab-lens').setAttribute('scheme','auto');
  $('dock').hidden=false;$('account').hidden=true;$('timeline').hidden=false;
  for(const b of $('dock').querySelectorAll('button'))b.setAttribute('aria-current',String(b.dataset.tab===tab));
  $('section-title').textContent=tab;
  $('add').setAttribute('aria-label',tab==='Chats'?'New chat':'New post');
  $('items').replaceChildren();$('more').hidden=true;$('stream').scrollTop=0;
  const profile=$('identity');profile.hidden=tab!=='Profile';
  $('ig-gallery').hidden=profile.hidden||!viewer.connected;
  $('ig-grid').replaceChildren();
  if(!$('ig-gallery').hidden)instagramPosts();
  if(!profile.hidden){
    const button=el('button','Edit profile','soft');button.onclick=edit;
    profile.replaceChildren(face(viewer),el('h2',viewer.name));
    if(viewer.handle)profile.append(instagramLink(viewer));
    profile.append(button);
  }
  if(tab==='Chats')listRooms();else loadPosts();
}
for(const button of $('dock').querySelectorAll('button'))button.onclick=()=>navigate(button.dataset.tab);
$('add').onclick=()=>{
  if(tab==='Chats')return join();
  $('publish').reset();$('post-error').textContent='';$('preview-photo').hidden=true;
  photo=null;$('post').disabled=true;$('composer').showModal();
};
$('dismiss').onclick=()=>$('composer').close();
$('picture').onchange=async e=>{
  $('post').disabled=true;
  try{
    photo=await compress(e.target.files[0],1280);
    $('preview-photo').src=photo;$('preview-photo').hidden=false;
    $('post-error').textContent='';$('post').disabled=false;
  }catch{$('post-error').textContent='Choose a supported image under 25 MB.'}
};
$('publish').onsubmit=async e=>{
  e.preventDefault();$('post').disabled=true;
  try{
    await api('posts',{photo,caption:$('caption').value});
    $('composer').close();navigate(tab);
  }catch(err){$('post-error').textContent=err.message;$('post').disabled=false}
};
async function boot(dest='Home'){
  const data=await api('me');viewer=data.me;igEnabled=data.instagram;
  document.body.classList.toggle('inside',!!viewer);
  document.body.classList.remove('loading');
  if(location.search.includes('ig=connected')){
    dest='Profile';history.replaceState(null,'','/');
  }
  if(viewer)navigate(dest);else edit();
  if(location.search.includes('ig=error')){
    history.replaceState(null,'','/');inform('Instagram connection failed. Please try again.');
  }
}
boot().catch(()=>{document.body.classList.remove('loading');const retry=el('button','Unable to load profile · Retry','solid');retry.onclick=()=>location.reload();$('column').append(retry)});

// A drag on the dock tracks the finger. A page swipe advances one tab.
(function setupSwipe(){
  const root=$('network'), dock=$('dock'), lens=$('tab-lens');
  const tabs=Array.from(dock.querySelectorAll('[data-tab]'),b=>b.dataset.tab);
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const clamp=x=>Math.max(0,Math.min(tabs.length-1,x));
  let drag=null, blockClick=false;
  root.addEventListener('pointerdown',e=>{
    if(!e.isPrimary || e.button!==0 || dock.hidden)return;
    blockClick=false;
    const onDock=dock.contains(e.target);
    if(!onDock && (!$('account').hidden || e.target.closest('input,textarea,label')))return;

    drag={id:e.pointerId,x:e.clientX,y:e.clientY,time:e.timeStamp,onDock,
      index:tabs.indexOf(tab),step:lens.offsetWidth};
  });
  root.addEventListener('pointermove',e=>{
    if(!drag||e.pointerId!==drag.id)return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if(!drag.active){
      if(Math.hypot(dx,dy)<7)return;
      if(Math.abs(dx)<1.2*Math.abs(dy)){drag=null;return}
      drag.active=true;
      root.setPointerCapture(e.pointerId);
      root.classList.add('gliding');
    }
    const span=Math.min(290,root.clientWidth*.56);
    const raw=drag.onDock
      ? (e.clientX-dock.getBoundingClientRect().left-6)/drag.step-.5
      : drag.index-Math.max(-1,Math.min(1,dx/span));
    const position=clamp(raw);
    drag.target=position;
    const tension=Math.abs(Math.sin(position*Math.PI));
    const overshoot=Math.tanh(raw-position)*.1;
    if(!reduced.matches){
      lens.style.transform='translateX('+((position+overshoot)*100)+'%) scale('+
        (1+0.20*tension+Math.abs(overshoot))+','+(1-.085*tension)+')';
    }
  });
  function finish(e){
    if(e.type==='lostpointercapture' && e.target!==root)return;
    if(!drag || (e.pointerId!=null&&drag.id!==e.pointerId))return;
    const d=drag;drag=null;
    if(!d.active)return;
    blockClick=true;
    root.classList.remove('gliding');
    lens.style.removeProperty('transform');
    if(e.type!=='pointerup')return;
    const dx=e.clientX-d.x;
    const fast=Math.abs(dx)>28 && Math.abs(dx)/(e.timeStamp-d.time)>.55;
    const next=d.onDock?Math.round(d.target):
      clamp(d.index-(fast||Math.abs(dx)>Math.min(80,root.clientWidth*.18)?Math.sign(dx):0));
    if(next!==d.index)navigate(tabs[next]);
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture'])root.addEventListener(type,finish);
  window.addEventListener('blur',finish);
  root.addEventListener('dragstart',e=>{if(drag)e.preventDefault()});
  root.addEventListener('click',e=>{
    if(blockClick&&e.detail){blockClick=false;e.preventDefault();e.stopImmediatePropagation()}
  },true);
})();
