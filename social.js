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
function syncInstagramForm(){
  const handle=$('handle').value.trim().replace(/^@/,'');
  const connect=igEnabled&&!viewer?.connected&&!!handle;
  $('save').textContent=connect?'Save & connect Instagram':viewer?'Save profile':'Create profile';
  $('instagram').hidden=!igEnabled||!!viewer?.connected||connect;
  $('account-note').textContent=viewer?.connected?'Instagram connected':
    connect?'Instagram will ask you to authorize @'+handle+'. Use a Creator or Business account.':
    !igEnabled&&handle?'Instagram sync is not configured on this site. Only your profile link will be saved.':
    igEnabled?'Enter an Instagram username to connect a professional account, or use just your name.':'Use your name to create a profile. Instagram sync is currently unavailable.';
}
$('handle').addEventListener('input',syncInstagramForm);
function edit(){
  $('timeline').hidden=true;$('account').hidden=false;
  $('account-title').textContent=$('save').textContent=viewer?'Save profile':'Create profile';
  if(viewer)$('account-title').textContent='Edit profile';
  $('display').value=viewer?.name||'';
  $('return-login').hidden=!!viewer;
  $('bio-label').hidden=!viewer;
  $('bio').value=viewer?.bio||'';
  $('handle').value=viewer?.handle||'';
  $('handle').disabled=!!viewer?.connected;
  $('cancel-edit').hidden=!viewer;
  $('instagram').hidden=!igEnabled||!!viewer?.connected;
  $('instagram').textContent=viewer?'Connect Instagram':'Continue with Instagram';
  syncInstagramForm();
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
    await api('me',{name:$('display').value.trim()||$('handle').value.trim().replace(/^@/,'').slice(0,30),handle:$('handle').value,bio:$('bio').value,avatar});
    if(igEnabled&&!viewer?.connected&&$('handle').value.trim().replace(/^@/,'')){
      location.assign('/api/instagram');
      return;
    }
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
    const line=el('div',null,'chat-entry');
    const remove=el('button',null,'remove-room');
    remove.setAttribute('aria-label','Delete chat '+room.code);
    remove.innerHTML='<svg class="line" viewBox="0 0 24 24"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/></svg>';
    remove.onclick=async()=>{
      if(!confirm('Delete '+room.code+' for you? Old messages will be hidden for your profile. The other person keeps their copy.'))return;
      remove.disabled=row.disabled=true;
      try{
        await api('chats',{code:room.code},'DELETE');
        localStorage.setItem(roomKey(),JSON.stringify(rooms().filter(r=>r.code!==room.code)));
        if(tab==='Chats'&&$('network').classList.contains('active'))openChats();
        inform('Chat removed for you');
      }catch(err){remove.disabled=row.disabled=false;inform(err.message)}
    };
    line.append(row,remove);
    $('items').append(line);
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
    if(viewer.connected)actions.append(instagramShare(p));
    const del=el('button','Delete');
    del.onclick=async()=>{
      if(!confirm('Delete this photo for everyone?'))return;
      try{await api('posts/'+p.id,{},'DELETE');$('post-view').close();navigate(tab)}catch(e){inform(e.message)}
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
    if(!rows.length&&!before)empty(tab==='Profile'?'Your photos':'No posts yet','Share a photo with everyone here.','Post a photo');
    for(const p of rows)$('items').append(tab==='Profile'?tile(p):postCard(p));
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
function tile(p){
  const button=el('button',null,'tile'),image=el('img');
  image.src='/api/posts/'+p.id;image.loading='lazy';image.alt=p.caption||'View post';
  button.append(image);
  button.onclick=()=>{
    $('detail').replaceChildren(postCard(p));
    $('post-view').showModal();
  };
  return button;
}
function profileSource(source){
  const local=source==='posts';
  $('items').hidden=!local;
  $('ig-gallery').hidden=local;
  $('sources').dataset.source=source;
  for(const b of $('sources').children)b.setAttribute('aria-pressed',String(b.dataset.source===source));
  if(!local){
    if(viewer.connected&&igEnabled){
      if(!$('ig-grid').children.length)instagramPosts();
    }else{
      const state=$('ig-state');
      state.replaceChildren(el('p',igEnabled?'Connect your professional account to see and share posts.':'Instagram sync needs Meta app setup. A username only links your profile.'));
      if(igEnabled){
        const link=el('a',viewer.handle?'Connect @'+viewer.handle:'Connect Instagram','soft');link.href='/api/instagram';state.append(link);
      }else if(viewer.handle)state.append(instagramLink(viewer));
    }
  }
}
for(const button of $('sources').children)button.onclick=()=>profileSource(button.dataset.source);
function renderProfile(profile){
  const current=version;
  const picture=el('button',null,'portrait-edit');
  picture.setAttribute('aria-label','Edit profile photo');
  picture.append(face(viewer),el('span','+','mini-add'));picture.onclick=edit;
  const summary=el('div',null,'summary');
  summary.append(el('h2',viewer.name));
  if(viewer.handle)summary.append(instagramLink(viewer));
  const counts=el('div',null,'counts');
  const values=['Posts','Friends'].map(label=>{
    const group=el('div'),value=el('b','–');
    group.append(value,el('span',label));counts.append(group);return value;
  });
  summary.append(counts);
  if(viewer.handle&&!viewer.connected&&igEnabled){
    const connect=el('a','Connect Instagram ↗','soft');
    connect.href='/api/instagram';
    summary.append(el('br'),connect);
  }
  const controls=el('div',null,'profile-actions');
  const editBtn=el('button','Edit profile','soft'),add=el('button','New post','soft');
  editBtn.onclick=edit;add.onclick=()=>$('add').click();controls.append(editBtn,add);
  profile.replaceChildren(picture,summary);
  if(viewer.bio)profile.append(el('p',viewer.bio,'bio'));
  profile.append(controls);
  api('stats').then(stats=>{
    if(version===current){
      values[0].textContent=stats.posts;
      values[1].textContent=stats.friends;
    }
  }).catch(e=>inform(e.message));
}
function instagramShare(p){
  const share=el('button',p.published?'Shared on Instagram':'Share to Instagram','ig-share');
  share.disabled=p.published;
  share.onclick=async()=>{
    if(!confirm('Publish this photo and caption to Instagram @'+viewer.handle+'?'))return;
    share.disabled=true;share.textContent='Sharing…';
    try{
      const result=await api('instagram/publish/'+p.id,{});
      if(result.reconnect){
        const link=el('a','Reconnect Instagram');link.href='/api/instagram';share.replaceWith(link);return;
      }
      p.published=true;share.textContent='Shared on Instagram';
      $('ig-grid').replaceChildren();
    }catch(e){share.disabled=false;share.textContent='Share to Instagram';alert(e.message)}
  };
  return share;
}

function navigate(dest){
  version++;tab=dest;showScreen('network');
  $('dock').dataset.active=dest;
  $('settings-open').hidden=dest!=='Profile';
  $('dock').hidden=false;$('account').hidden=true;$('timeline').hidden=false;
  for(const b of $('dock').querySelectorAll('button'))b.setAttribute('aria-current',String(b.dataset.tab===tab));
  $('section-title').textContent=tab;
  $('add').setAttribute('aria-label',tab==='Chats'?'New chat':'New post');
  $('items').replaceChildren();$('more').hidden=true;$('stream').scrollTop=0;
  const profile=$('identity');profile.hidden=tab!=='Profile';
  $('sources').hidden=profile.hidden;
  $('items').classList.toggle('tiles',!profile.hidden);
  $('ig-grid').replaceChildren();
  $('ig-state').replaceChildren();
  profileSource(!profile.hidden&&viewer.connected&&igEnabled?'instagram':'posts');
  if(!profile.hidden)renderProfile(profile);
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
    $('composer').close();navigate(tab);if(tab==='Profile')profileSource('posts');
  }catch(err){$('post-error').textContent=err.message;$('post').disabled=false}
};
async function boot(dest='Home'){
  const data=await api('me');viewer=data.me;igEnabled=data.instagram;
  document.body.classList.toggle('inside',!!viewer);
  updateAppearance();
  document.body.classList.remove('loading');
  const status=new URLSearchParams(location.search).get('ig');
  if(status){
    dest='Profile';history.replaceState(null,'','/');
  }
  if(viewer)navigate(dest);else edit();
  if(status&&status!=='connected'){
    if(viewer&&!viewer.connected)profileSource('instagram');
    inform(status==='mismatch'?'Select the Instagram account matching your username, or edit your profile.':
      status==='linked'?'This Instagram is already linked. Log out and use Continue with Instagram.':
      'Instagram was not connected. Please try again.');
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
    if(e.target.closest('#sources'))return;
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

// Appearance is device-local. The same swatches drive the welcome wallpaper.
const systemDark=matchMedia('(prefers-color-scheme: dark)');
document.querySelectorAll('.theme-option').forEach(button=>button.addEventListener('click',()=>localStorage.setItem('app_mode',button.dataset.theme)));
const swatches=[...document.querySelectorAll('.bg-sw')];
function updateAppearance(){
  const mode=localStorage.getItem('app_mode')||'system';
  const effective=mode==='system'?(systemDark.matches?'dark':'light'):mode;
  document.body.dataset.mode=effective;
  if(viewer){
    document.documentElement.dataset.theme=effective;
    $('tab-lens').setAttribute('scheme',effective);
    document.querySelector('meta[name=theme-color]').content=effective==='dark'?'#101010':'#ffffff';
  }
  for(const b of $('modes').children)b.setAttribute('aria-pressed',String(b.dataset.mode===mode));
  const preset=localStorage.getItem('sealed_bg')||'calm';
  const active=swatches.find(b=>b.dataset.bg===preset);
  const tint=active?.style.backgroundColor||active?.getAttribute('style').match(/#[0-9a-f]{6}/i)?.[0];
  document.body.style.setProperty('--tint',tint||'var(--ink)');
  document.body.classList.toggle('tinted',!!tint);
  $('tone-label').textContent=active?.ariaLabel||'Custom';
  for(const b of $('tones').children)b.setAttribute('aria-pressed',String(b.dataset.preset===preset));
}
for(const source of swatches){
  const button=el('button');
  button.dataset.preset=source.dataset.bg;
  button.title=source.getAttribute('aria-label');
  button.setAttribute('aria-label',button.title);
  button.style.background=source.style.background;
  button.onclick=()=>source.click();
  source.addEventListener('click',updateAppearance);
  $('tones').append(button);
}
for(const button of $('modes').children)button.onclick=()=>{
  localStorage.setItem('app_mode',button.dataset.mode);
  applyTheme(button.dataset.mode==='system'?(systemDark.matches?'dark':'light'):button.dataset.mode);
  updateAppearance();
};
systemDark.addEventListener('change',updateAppearance);
$('settings-open').onclick=()=>{
  updateAppearance();
  $('settings-status').textContent='';
  $('get-code').textContent=viewer.has_login?'Replace private login code':'Get private login code';
  $('settings').showModal();
};
$('settings-close').onclick=()=>$('settings').close();
$('settings').oncancel=e=>{if(!$('save-key').hidden)e.preventDefault()};
let pendingLogout=false;
async function createKey(leaving){
  if(viewer.has_login&&!confirm('Replace your private login code? Your previous code will stop working.'))return;
  pendingLogout=leaving;
  $('get-code').disabled=$('logout').disabled=true;
  try{
    const result=await api('login-code',{replace:viewer.has_login});
    viewer.has_login=true;
    $('secret').textContent=result.code;
    $('appearance').hidden=$('settings-close').hidden=true;
    $('save-key').hidden=false;
    $('finish-key').textContent=leaving?'I saved it · Log out':'I saved it';
    $('finish-key').focus();
  }catch(e){$('settings-status').textContent=e.message}
  finally{$('get-code').disabled=$('logout').disabled=false}
}
$('get-code').onclick=()=>createKey(false);
$('copy-key').onclick=async()=>{
  try{await navigator.clipboard.writeText($('secret').textContent);$('settings-status').textContent='Code copied. Store it privately.'}
  catch{$('settings-status').textContent='Select and copy the code above.'}
};
$('finish-key').onclick=()=>{
  $('secret').textContent=$('settings-status').textContent='';
  $('appearance').hidden=$('settings-close').hidden=false;
  $('save-key').hidden=true;
  $('get-code').textContent='Replace private login code';
  if(pendingLogout)signOut();
};
async function signOut(){
  try{
    await api('logout',{});
    localStorage.removeItem('sealed_name');
    localStorage.setItem('signed_out',String(Date.now()));
    location.replace('/');
  }catch(e){$('settings-status').textContent=e.message}
}
$('logout').onclick=()=>{
  if(!viewer.has_login)return createKey(true);
  if(confirm('Log out? You will need your saved login code or connected Instagram to return.'))signOut();
};
window.addEventListener('storage',e=>{if(e.key==='signed_out')location.replace('/')});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
$('return-login').onclick=()=>{
  $('account').hidden=true;$('signin').hidden=false;$('login-code').focus();
};
$('back-create').onclick=()=>{$('signin').hidden=true;$('account').hidden=false};
$('signin').onsubmit=async e=>{
  e.preventDefault();
  try{await api('login',{code:$('login-code').value});location.replace('/')}
  catch(err){inform(err.message)}
};
