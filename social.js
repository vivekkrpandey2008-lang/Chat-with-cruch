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
async function compress(file,size,grid=false){
  if(!file||!file.type.startsWith('image/')||file.size>25000000)throw Error('Choose an image under 25 MB.');
  const bitmap=await createImageBitmap(file);
  const canvas=el('canvas'),scale=Math.min(1,size/Math.max(bitmap.width,bitmap.height));
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));
  canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
  bitmap.close();
  const full=canvas.toDataURL('image/jpeg',.83);
  if(!grid)return full;
  const small=el('canvas'),factor=Math.min(1,360/Math.max(canvas.width,canvas.height));
  small.width=Math.max(1,Math.round(canvas.width*factor));
  small.height=Math.max(1,Math.round(canvas.height*factor));
  small.getContext('2d').drawImage(canvas,0,0,small.width,small.height);
  return {full,preview:small.toDataURL('image/jpeg',.74)};
}
function enableFields(ids,on){
  for(const id of ids){
    $(id).disabled=!on;
    $(id).parentElement.hidden=!on;
  }
}
function credentials(prefix){
  return {username:$(prefix+'-user').value.trim(),password:$(prefix+'-pass').value};
}
function edit(){
  enableFields(['create-user','create-pass'],!viewer);
  $('timeline').hidden=true;$('account').hidden=false;
  $('account-title').textContent=$('save').textContent=viewer?'Save profile':'Create profile';
  if(viewer)$('account-title').textContent='Edit profile';
  $('display').value=viewer?.name||'';
  $('return-login').hidden=!!viewer;
  $('bio-label').hidden=!viewer;
  $('bio').value=viewer?.bio||'';
  $('cancel-edit').hidden=!viewer;
  $('account-note').textContent=viewer?'Your name, photo and bio belong to this website.':'You can add Instagram later from Profile.';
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
    await api('me',{name:$('display').value.trim(),bio:$('bio').value,avatar,...(viewer?{}:credentials('create'))});
    $('create-pass').value='';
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
const postDate=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric'});
function postCard(p,first=false){
  const card=el('article'),head=el('button',null,'byline'),who=el('div');
  who.append(el('strong',p.name));
  if(p.handle)who.append(el('small','@'+p.handle));
  head.onclick=()=>{
    if($('post-view').open)$('post-view').close();
    if(!$('people').open)showMember(p.author);
  };
  head.append(face(p),who,el('small',postDate.format(new Date(p.created))));
  const image=el('img',null,'post-photo');image.alt=p.caption||'Photo by '+p.name;image.decoding='async';
  image.loading=first?'eager':'lazy';
  if(first)image.fetchPriority='high';
  image.classList.add('waiting');
  image.onload=image.onerror=()=>image.classList.remove('waiting');
  image.src='/api/posts/'+p.id;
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
      recentPages.clear();p.liked=!p.liked;p.likes=result.likes;render();
    }catch(e){inform(e.message)}finally{heart.disabled=false}
  };
  actions.append(heart);
  if(p.mine){
    if(viewer.connected&&igEnabled)actions.append(instagramShare(p));
    const del=el('button','Delete');
    del.onclick=async()=>{
      if(!confirm('Delete this photo for everyone?'))return;
      try{await api('posts/'+p.id,{},'DELETE');recentPages.clear();$('post-view').close();navigate(tab)}catch(e){inform(e.message)}
    };
    actions.append(del);
  }
  card.append(head,image,actions);
  if(p.caption)card.append(el('p',p.caption));
  return card;
}
// Keep only the first page per tab in memory. Never share it across profiles.
const recentPages=new Map();
function pageData(section,before){
  const key=viewer.id+':'+section;
  const hit=recentPages.get(key);
  if(!before&&hit&&performance.now()<hit.until)return hit.promise;
  const path='posts?compact=1&mine='+(section==='Profile'?1:0)+'&before='+before;
  const promise=api(path).then(rows=>{
    const avatars=new Map();
    for(const row of rows){
      if('avatar' in row)avatars.set(row.author,row.avatar);
      else row.avatar=avatars.get(row.author);
    }
    return rows;
  });
  if(!before){
    recentPages.set(key,{promise,until:performance.now()+15000});
    promise.catch(()=>{if(recentPages.get(key)?.promise===promise)recentPages.delete(key)});
  }
  return promise;
}
async function loadPosts(before=''){
  const current=version,items=$('items');
  $('more').hidden=true;
  const hint=el('div',null,'loading-posts');
  hint.setAttribute('aria-label','Loading photos');
  hint.setAttribute('role','status');
  if(!before)items.append(hint);
  try{
    const rows=await pageData(tab,before);
    if(current!==version)return;
    hint.remove();
    if(!rows.length&&!before)empty(tab==='Profile'?'Your photos':'No posts yet','Share a photo with everyone here.','Post a photo');
    const fragment=document.createDocumentFragment();
    rows.forEach((p,i)=>fragment.append(tab==='Profile'?tile(p):postCard(p,!before&&!i)));
    items.append(fragment);
    if(rows.length===12){
      $('more').onclick=()=>loadPosts(rows.at(-1).id);
      $('more').hidden=false;
    }
  }catch(e){
    if(current!==version)return;
    hint.remove();inform(e.message);
    $('more').hidden=false;$('more').onclick=()=>loadPosts(before);
  }
}
async function instagramPosts(after='', skips=0){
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
      const button=el('button'),image=el('img');
      image.loading='lazy';image.alt=post.caption||'Instagram photo';image.referrerPolicy='no-referrer';image.src=post.images[0];
      button.append(image);
      if(post.images.length>1)button.append(el('span','1 / '+post.images.length));
      button.onclick=()=>{
        const detail=$('detail');
        detail.replaceChildren(el('strong','@'+viewer.handle,'byline'));
        const slides=el('div',null,'slides');
        for(const [i,url] of post.images.entries()){
          const img=el('img');
          img.src=url;img.referrerPolicy='no-referrer';img.alt='Photo '+(i+1);
          slides.append(img);
        }
        detail.append(slides);
        if(post.images.length>1){
          const bar=el('div',null,'slide-controls'),count=el('span');
          let index=0;
          const move=n=>{
            index=(n+post.images.length)%post.images.length;
            slides.children[index].scrollIntoView({block:'nearest',inline:'start'});
          };
          const update=()=>count.textContent=(index+1)+' / '+post.images.length;
          slides.onscroll=()=>{index=Math.round(slides.scrollLeft/slides.clientWidth);update()};
          const prev=el('button','‹'),next=el('button','›');
          prev.setAttribute('aria-label','Previous photo');next.setAttribute('aria-label','Next photo');
          prev.onclick=()=>move(index-1);next.onclick=()=>move(index+1);
          update();bar.append(prev,count,next);detail.append(bar);
        }
        if(post.caption)detail.append(el('p',post.caption));
        $('post-view').showModal();$('post-view').scrollTop=0;
      };
      $('ig-grid').append(button);
    }
    if(result.after){
      if(!result.items.length && skips<4 && result.after!==after)return instagramPosts(result.after,skips+1);
      const more=el('button','More from Instagram','soft');
      more.onclick=()=>instagramPosts(result.after);state.append(more);
    }else if(!$('ig-grid').children.length)state.textContent='No Instagram posts yet.';
  }catch(err){
    if(current===version)state.textContent=err.message;
  }
}
function tile(p){
  const button=el('button',null,'tile'),image=el('img');
  image.loading='lazy';image.decoding='async';image.src='/api/posts/'+p.id+'?size=grid';image.alt=p.caption||'View post';
  button.append(image);
  button.onclick=()=>{
    $('detail').replaceChildren(postCard(p));
    $('post-view').showModal();
  };
  return button;
}
async function disconnectInstagram(){
  try{
    await api('instagram',{},'DELETE');
    await boot('Profile');
    profileSource('instagram');
  }catch(e){inform(e.message)}
}
function renderInstagram(){
  const box=$('ig-account');
  box.replaceChildren();
  if(viewer.connected&&viewer.handle){
    const account=el('div',null,'ig-summary');
    const link=instagramLink(viewer);
    link.textContent+=' ↗';
    account.append(link,el('small','Connected'));
    const remove=el('button','Disconnect');
    remove.onclick=()=>{
      if(confirm('Remove Instagram from this website? Both accounts and their posts will stay intact.'))
        disconnectInstagram();
    };
    box.append(account,remove);
  }
  if(!viewer.connected){
    const connect=el(igEnabled?'a':'button','Connect Instagram','solid');
    if(igEnabled)connect.href='/api/instagram';
    else connect.disabled=true;
    const note=el('small',igEnabled
      ? 'Continue with Meta and select one Instagram Creator or Business account. Your username will appear on your profile and posts.'
      : 'Instagram connection is not available yet. You can still use your website profile.');
    box.append(connect,note);
  }
}
function profileSource(source){
  const local=source==='posts';
  $('items').hidden=!local;
  $('ig-gallery').hidden=local;
  $('sources').dataset.source=source;
  for(const b of $('sources').children)b.setAttribute('aria-pressed',String(b.dataset.source===source));
  if(local)return;
  renderInstagram();
  if(viewer.connected&&igEnabled&&!$('ig-grid').children.length)instagramPosts();
  if(viewer.connected&&!igEnabled)$('ig-state').textContent='Instagram sync is temporarily unavailable.';
}
for(const button of $('sources').children)button.onclick=()=>{
  const path=button.dataset.source==='posts'?'/profile':'/profile/instagram';
  if(location.pathname!==path)history.pushState(null,'',path);
  profileSource(button.dataset.source);
};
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
      recentPages.clear();p.published=true;share.textContent='Shared on Instagram';
      $('ig-grid').replaceChildren();
    }catch(e){share.disabled=false;share.textContent='Share to Instagram';alert(e.message)}
  };
  return share;
}

function navigate(dest,route=true){
  const path='/'+dest.toLowerCase();
  if(route&&location.pathname!==path)history.pushState(null,'',path);
  if(dest===tab)recentPages.delete(viewer.id+':'+dest);
  version++;tab=dest;if(!$('network').classList.contains('active'))showScreen('network');
  $('dock').dataset.active=dest;
  $('settings-open').hidden=dest!=='Profile';
  $('dock').hidden=false;$('account').hidden=true;$('timeline').hidden=false;
  for(const b of $('dock').querySelectorAll('button'))b.setAttribute('aria-current',String(b.dataset.tab===tab));
  $('find').hidden=tab!=='Home';
  $('section-title').textContent=tab;
  $('add').setAttribute('aria-label',tab==='Chats'?'New chat':'New post');
  $('items').replaceChildren();$('more').hidden=true;$('stream').scrollTop=0;
  const profile=$('identity');profile.hidden=tab!=='Profile';
  $('sources').hidden=profile.hidden;
  $('items').classList.toggle('tiles',!profile.hidden);
  $('ig-grid').replaceChildren();
  $('ig-state').replaceChildren();
  profileSource('posts');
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
    photo=await compress(e.target.files[0],1280,true);
    $('preview-photo').src=photo.full;$('preview-photo').hidden=false;
    $('post-error').textContent='';$('post').disabled=false;
  }catch{$('post-error').textContent='Choose a supported image under 25 MB.'}
};
$('publish').onsubmit=async e=>{
  e.preventDefault();$('post').disabled=true;
  try{
    await api('posts',{photo:photo.full,preview:photo.preview,caption:$('caption').value});
    recentPages.clear();$('composer').close();navigate(tab);if(tab==='Profile')profileSource('posts');
  }catch(err){$('post-error').textContent=err.message;$('post').disabled=false}
};
async function boot(dest='Home'){
  recentPages.clear();
  const data=await api('me');viewer=data.me;igEnabled=data.instagram;
  document.body.classList.toggle('inside',!!viewer);
  updateAppearance();
  document.body.classList.remove('loading');
  const status=new URLSearchParams(location.search).get('ig');
  if(status){
    dest='Profile';history.replaceState(null,'','/');
  }
  if(viewer){
    if(!status&&dest==='Home')dest=tabFromPath();
    navigate(dest,false);
    if(!status&&location.pathname==='/profile/instagram')profileSource('instagram');
    if(!viewer.username&&sessionStorage.getItem('legacy-login')){
      sessionStorage.removeItem('legacy-login');
      $('settings-open').click();setupLogin(false);
    }
  }else{
    edit();
    if(location.hash==='#login'||localStorage.getItem('signed_out'))$('return-login').click();
  }
  if(status&&viewer)profileSource('instagram');
  if(status&&status!=='connected'){
    inform(status==='multiple'?'Select just one Instagram account in Meta and try again.':
      status==='missing'?'Share an Instagram professional account with this app in Meta.':
      status==='mismatch'?'Disconnect the previous Instagram account before switching.':
      status==='linked'?'This Instagram is linked to another website profile.':
      'Instagram was not connected. Please try again.');
  }
}
function tabFromPath(){
  return location.pathname.startsWith('/profile')?'Profile':location.pathname==='/chats'?'Chats':'Home';
}
window.addEventListener('popstate',()=>{
  if(!viewer)return;
  navigate(tabFromPath(),false);
  if(location.pathname==='/profile/instagram')profileSource('instagram');
});
boot().catch(()=>{document.body.classList.remove('loading');const retry=el('button','Unable to load profile · Retry','solid');retry.onclick=()=>location.reload();$('column').append(retry)});

// A drag on the dock tracks the finger. A page swipe advances one tab.
(function setupSwipe(){
  const root=$('network'), dock=$('dock'), lens=$('tab-lens');
  const tabs=Array.from(dock.querySelectorAll('[data-tab]'),b=>b.dataset.tab);
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const clamp=x=>Math.max(0,Math.min(tabs.length-1,x));
  const icons=Array.from(dock.querySelectorAll('[data-tab] svg'));
  function pullIcons(position,speed){
    icons.forEach((icon,i)=>{
      const distance=position-i;
      const proximity=Math.max(0,1-Math.abs(distance)/1.15);
      const weight=proximity*proximity*(3-2*proximity);
      const pull=(distance*17+Math.max(-3,Math.min(3,speed*10)))*weight;
      icon.style.transform='translate3d('+pull+'px,'+(-3.6*weight)+'px,0) rotate('+(pull*.8)+'deg) scale('+(1+.18*weight)+')';
    });
  }
  dock.addEventListener('click',event=>{
    const icon=event.target.closest('[data-tab]')?.querySelector('svg');
    if(!icon||reduced.matches||!icon.animate)return;
    icon.animate([{transform:'translateY(1px) scale(.94)'},{transform:'translateY(-3px) scale(1.19)',offset:.4},
      {transform:'translateY(.6px) scale(1.05)',offset:.77},{transform:'scale(1.09)'}],
      {duration:340,easing:'ease-out'});
  });
  let drag=null, blockClick=false;
  root.addEventListener('pointerdown',e=>{
    if(!e.isPrimary || e.button!==0 || dock.hidden)return;
    blockClick=false;
    const onDock=dock.contains(e.target);
    if(e.target.closest('#sources'))return;
    if(!onDock && (!$('account').hidden || e.target.closest('input,textarea,label')))return;

    drag={id:e.pointerId,x:e.clientX,y:e.clientY,time:e.timeStamp,onDock,
      span:Math.min(290,root.clientWidth*.56),left:dock.getBoundingClientRect().left,index:tabs.indexOf(tab),step:lens.offsetWidth};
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
    const span=drag.span;
    const raw=drag.onDock
      ? (e.clientX-drag.left-6)/drag.step-.5
      : drag.index-Math.max(-1,Math.min(1,dx/span));
    const position=clamp(raw);
    drag.target=position;
    const tension=Math.abs(Math.sin(position*Math.PI));
    const overshoot=Math.tanh(raw-position)*.1;
    if(!reduced.matches){
      // Glasmio NavigationIndicatorGeometry.kt, adapted for CSS transforms.
      const dt=Math.max(8,e.timeStamp-(drag.lastTime||drag.time));
      const speed=(position-(drag.lastPos??drag.index))*16/dt;
      pullIcons(position+overshoot,speed);
      drag.lastTime=e.timeStamp;drag.lastPos=position;
      const velocity=Math.min(.24,Math.abs(speed));
      const lift=1+16*(.45+.55*tension)/Math.max(1,drag.step);
      const sx=lift/(1-.75*velocity),sy=1.10*(1-.25*velocity);
      lens.style.transform='translateX('+((position+overshoot)*100)+'%) scale('+sx+','+sy+')';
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
    icons.forEach(icon=>icon.style.removeProperty('transform'));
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
  const tint=active?.getAttribute('style').match(/#[0-9a-f]{6}/i)?.[0];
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
async function postAccess(){
  const button=$('appeal');
  const {status}=await api('post-access');
  button.hidden=status==='allowed';
  button.disabled=status==='pending';
  button.textContent=status==='pending'?'Posting request pending':status==='declined'?'Declined · Retry after 24 hours':'Request posting access';
}
$('appeal').onclick=async()=>{
  try{await api('post-access',{});await postAccess()}catch(e){$('settings-status').textContent=e.message}
};
$('settings-open').onclick=()=>{
  postAccess().catch(e=>$('settings-status').textContent=e.message);
  updateAppearance();
  $('settings-status').textContent='';
  $('get-code').textContent=viewer.username?'Username · '+viewer.username:'Set username and password';
  $('get-code').disabled=!!viewer.username;
  $('settings').showModal();
};
$('settings-close').onclick=()=>$('settings').close();
let pendingLogout=false;
function setupLogin(leaving){
  pendingLogout=leaving;
  $('settings-status').textContent='';
  $('appearance').hidden=true;
  $('setup-login').hidden=false;
  $('save-login').textContent=leaving?'Save and log out':'Save login';
  $('setup-user').focus();
}
function resetSetup(){
  $('setup-login').reset();
  $('setup-login').hidden=true;
  $('appearance').hidden=false;
  pendingLogout=false;
}
$('settings').onclose=resetSetup;
$('get-code').onclick=()=>setupLogin(false);
$('cancel-login').onclick=resetSetup;
$('setup-login').onsubmit=async e=>{
  e.preventDefault();
  $('save-login').disabled=true;
  try{
    const data=await api('credentials',credentials('setup'));
    viewer.username=data.username;
    const leave=pendingLogout;
    resetSetup();
    $('get-code').disabled=true;
    $('get-code').textContent='Username · '+viewer.username;
    if(leave)await signOut();
    else $('settings-status').textContent='Login saved. Use your username and password next time.';
  }catch(err){$('settings-status').textContent=err.message}
  finally{$('save-login').disabled=false}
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
  if(!viewer.username)return setupLogin(true);
  if(confirm('Log out? Sign back in with '+viewer.username+' and your password.'))signOut();
};
window.addEventListener('storage',e=>{if(e.key==='signed_out')location.replace('/')});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
function loginMode(code){
  enableFields(['login-user','login-pass'],!code);
  enableFields(['login-code'],code);
  $('switch-login').textContent=code?'Use username and password':'Use an old login code';
  $(code?'login-code':'login-user').focus();
}
$('switch-login').onclick=()=>loginMode($('login-code').disabled);
$('return-login').onclick=()=>{
  $('account').hidden=true;$('signin').hidden=false;loginMode(false);
};
$('back-create').onclick=()=>{$('signin').hidden=true;$('account').hidden=false};
$('signin').onsubmit=async e=>{
  e.preventDefault();
  const legacy=!$('login-code').disabled;
  try{
    await api('login',legacy?{code:$('login-code').value}:credentials('login'));
    if(legacy)sessionStorage.setItem('legacy-login','1');
    location.replace('/');
  }catch(err){inform(err.message)}
};

let searchTimer, searchVersion=0, memberVersion=0;
const people=$('people'), matches=$('matches'), member=$('member');
function showSearch(reset){
  memberVersion++;
  $('return-search').hidden=true;
  $('people-title').textContent='Search people';
  member.hidden=true;
  $('lookup').hidden=false;
  if(reset){
    $('term').value='';
    matches.textContent='Find members by name or connected Instagram handle.';
    people.showModal();
  }
  $('term').focus();
}
$('find').onclick=()=>showSearch(true);
$('exit-people').onclick=()=>people.close();
people.onclose=()=>{
  searchVersion++;memberVersion++;clearTimeout(searchTimer);
  member.replaceChildren();matches.replaceChildren();
};
$('return-search').onclick=()=>showSearch(false);
$('term').oninput=()=>{
  const current=++searchVersion,term=$('term').value.trim();
  clearTimeout(searchTimer);
  matches.textContent=term?'Searching…':'Enter a name or @handle.';
  if(!term)return;
  searchTimer=setTimeout(async()=>{
    try{
      const rows=await api('people?q='+encodeURIComponent(term));
      if(current!==searchVersion)return;
      matches.textContent=rows.length?'':'No members found.';
      for(const person of rows){
        const row=el('button'),label=el('span');
        label.append(el('strong',person.name));
        if(person.handle)label.append(el('small','@'+person.handle));
        row.append(face(person),label);
        row.onclick=()=>showMember(person.id);
        matches.append(row);
      }
    }catch(e){if(current===searchVersion)matches.textContent=e.message}
  },240);
};
async function showMember(id){
  if(id===viewer.id){
    people.close();navigate('Profile');return;
  }
  const current=++memberVersion;
  $('return-search').hidden=!people.open;
  $('people-title').textContent='Profile';
  $('lookup').hidden=true;member.hidden=false;
  member.textContent='Loading profile…';
  if(!people.open)people.showModal();
  people.scrollTop=0;
  try{
    const person=await api('people/'+id);
    if(current!==memberVersion)return;
    const info=el('div',null,'member-info'),label=el('div');
    label.append(el('strong',person.name));
    if(person.handle)label.append(el('small','Instagram · @'+person.handle));
    label.append(el('small',person.posts+(person.posts===1?' post':' posts')));
    info.append(face(person),label);
    member.replaceChildren(info);
    if(person.bio)member.append(el('p',person.bio));
    const grid=el('div',null,'member-grid'),more=el('button','Load more');
    member.append(grid,more);
    async function load(before=''){
      more.disabled=true;more.textContent='Loading…';
      try{
        const rows=await api('posts?author='+id+'&before='+before);
        if(current!==memberVersion)return;
        for(const post of rows)grid.append(tile(post));
        if(!before&&!rows.length)member.append(el('p','No posts yet.'));
        more.hidden=rows.length<12;
        more.textContent='Load more';
        more.onclick=()=>load(rows.at(-1).id);
      }catch(e){more.textContent='Retry';more.onclick=()=>load(before)}
      finally{more.disabled=false}
    }
    await load();
  }catch(e){if(current===memberVersion)member.textContent=e.message}
}
