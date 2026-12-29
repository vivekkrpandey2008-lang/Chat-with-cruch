const crypto=require('node:crypto');
const express=require('express');
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pages={overview:'Overview',members:'Members',logins:'Logins',posts:'Posts',recovery:'Recovery',requests:'Requests',activity:'Activity'};
const rules={
  logout:'SELECT id FROM members WHERE id=$1',
  ban:'UPDATE members SET banned=true WHERE id=$1 AND NOT banned RETURNING id',
  unban:'UPDATE members SET banned=false WHERE id=$1 AND banned RETURNING id',
  restrict:'UPDATE members SET restricted=true WHERE id=$1 AND NOT restricted RETURNING id',
  restore:'UPDATE members SET restricted=false WHERE id=$1 AND restricted RETURNING id',
  remove:'DELETE FROM photos WHERE id=$1 RETURNING id',
  delete:'DELETE FROM members WHERE id=$1 RETURNING id',
  approve:"UPDATE appeals SET status='approved' WHERE id=$1 AND status='pending' RETURNING member",
  reject:"UPDATE appeals SET status='declined' WHERE id=$1 AND status='pending' RETURNING member"
};
module.exports=({app,pool,query,route,hash,cookie,random,wss,grants,recovery})=>{
  const router=express.Router(),sessions=new Map(),attempts=new Map();
  const password=process.env.ADMIN_PASSWORD||'';
  const local=process.argv.includes('--local');
  const opts={secure:!local,httpOnly:true,path:'/admin',sameSite:'strict'};
  const lifetime=3600000;
  setInterval(()=>{
    for(const collection of [sessions,attempts])for(const [k,v] of collection)if(v.until<Date.now())collection.delete(k);
  },60000).unref();
  app.use('/admin',router);
  router.use((req,res,next)=>{
    res.set({'Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'self'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",'Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex'});
    next();
  });
  router.get('/style.css',(req,res)=>res.sendFile(__dirname+'/admin.css'));
  const layout=(title,body)=>`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · Elomeno7</title><link rel="stylesheet" href="/admin/style.css"><link rel="stylesheet" href="/ui-kit.css"><script defer src="/ui-kit.js"></script><body class="console-ui">${body}</body></html>`;
  const login=(msg='')=>layout('Admin sign in',`<main class="entry"><form method="post" action="/admin/login"><b>Elomeno7 <small>ADMIN</small></b><h1>Sign in</h1><p>Community management</p><label>Admin password<input type="password" autocomplete="current-password" name="password" minlength="12" required></label><button>Sign in →</button><p role="alert">${msg}</p><a href="/">← Return to app</a></form></main>`);
  router.get('/login',(req,res)=>res.send(login()));
  router.use(express.urlencoded({extended:false,limit:'4kb'}));
  router.post('/login',(req,res)=>{
    if(password.length<12)return res.status(503).send(login('Set ADMIN_PASSWORD in Render to at least 12 characters and redeploy.'));
    if(req.get('Sec-Fetch-Site')==='cross-site')return res.sendStatus(403);
    const ip=req.get('x-forwarded-for')?.split(',').pop().trim()||req.ip;
    let rate=attempts.get(ip);
    if(!rate||rate.until<Date.now())attempts.set(ip,rate={count:0,until:Date.now()+600000});
    if(++rate.count>8)return res.status(429).send(login('Try again in 10 minutes.'));
    if(!crypto.timingSafeEqual(Buffer.from(hash(password)),Buffer.from(hash(String(req.body.password||'')))))
      return res.status(401).send(login('Incorrect password.'));
    attempts.delete(ip);
    const token=random();
    sessions.set(hash(token),{csrf:random(),until:Date.now()+lifetime});
    res.cookie('admin_session',token,{...opts,maxAge:lifetime}).redirect(303,'/admin/overview');
  });
  router.use((req,res,next)=>{
    req.key=hash(cookie(req,'admin_session')||'');
    req.session=sessions.get(req.key);
    if(!req.session||req.session.until<=Date.now())return res.redirect(303,'/admin/login');
    if(req.method!=='GET'&&req.body.csrf!==req.session.csrf)return res.sendStatus(403);
    next();
  });
  router.post('/logout',(req,res)=>{
    sessions.delete(req.key);res.clearCookie('admin_session',opts).redirect(303,'/admin/login');
  });
  router.get('/members/:id/history',route(async(req,res)=>{
    const id=Number(req.params.id);
    if(!Number.isSafeInteger(id)||id<1)return res.sendStatus(404);
    const [member]=await query('SELECT name FROM members WHERE id=$1',id);
    if(!member)return res.sendStatus(404);
    const start=Math.max(0,parseInt(req.query.start)||0);
    const events=await query(`SELECT action,created FROM moderation WHERE target=$1 AND action IN ('Password set','Password reset')
      ORDER BY created DESC,id DESC LIMIT 21 OFFSET $2`,id,start);
    const entries=events.slice(0,20).map(e=>`<article><div><b>${escape(e.action)}</b><p>${new Date(e.created).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'medium'})} IST</p></div></article>`).join('');
    res.send(layout('Last Password Change History',`<main><header><a href="/admin/members?q=${id}">← Members</a></header>
      <b>${escape(member.name)} · #${id}</b><h1>Last Password Change History</h1>
      ${entries||'<p>No recorded password changes.</p>'}
      <footer>${start?'<a href="?start='+Math.max(0,start-20)+'">Newer</a>':''}${events.length>20?'<a href="?start='+(start+20)+'">Older</a>':''}</footer></main>`));
  }));
  router.post('/recovery',route(async(req,res)=>{
    const direct=req.body.action==='member-reset';
    const issue=direct||req.body.action==='issue';
    let id=Number(req.body.id);
    if(!Number.isSafeInteger(id)||(!issue&&req.body.action!=='close')||(issue&&req.body.verified!=='yes'))return res.sendStatus(400);
    if(direct){
      const [ticket]=await query('INSERT INTO recoveries(ref,member) SELECT $1,id FROM members WHERE id=$2 AND NOT banned RETURNING id',random().slice(0,12).toUpperCase(),id);
      if(!ticket)return res.sendStatus(409);
      id=ticket.id;
    }
    const result=await recovery.decide(id,issue);
    if(!result||!issue)return res.redirect(303,'/admin/recovery');
    res.send(layout('One-time code',`<main class="entry"><section><h1>One-time code</h1>
      <p>Member #${result.member} · Request ${escape(result.ref)}</p>
      <h2><code>${result.code.match(/.{4}/g).join('-')}</code></h2>
      <p>Shown once. Expires in 15 minutes. Send privately to the verified owner only. They can select “I have a code” on <a href="/forgot">Forgot password</a>.</p>
      <a href="/admin/recovery">← Recovery requests</a></section></main>`));
  }));
  router.post('/action',route(async(req,res)=>{
    const {action,confirm}=req.body,id=Number(req.body.id);
    if(!Object.hasOwn(rules,action)||!Number.isSafeInteger(id)||id<1)return res.sendStatus(400);
    if(['delete','remove'].includes(action)&&confirm!==String(id))return res.status(400).send('ID does not match. Go back to try again.');
    const work=async client=>{
      const run=async sql=>(await client.query(sql,[id])).rows;
      let keys=[];
      if(['ban','delete','logout'].includes(action)){
        await run('SELECT id FROM members WHERE id=$1 FOR UPDATE');
        await run('DELETE FROM recoveries WHERE member=$1');
        keys=await run('DELETE FROM social_sessions WHERE member=$1 RETURNING token');
      }
      if(action==='delete'){
        // Retire the slot so a new profile on the same device cannot inherit chat history.
        for(const slot of [1,2])await client.query(
          `UPDATE rooms SET slot${slot}_device=$2,slot${slot}_name='Deleted account'
            WHERE code IN (SELECT code FROM room_members WHERE member=$1 AND slot=${slot})`,
          [id,random()]);
        for(const table of ['hearts','room_members','appeals'])await run('DELETE FROM '+table+' WHERE member=$1');
        await run('DELETE FROM photos WHERE author=$1');
      }
      const [result]=await run(rules[action]);
      if(result){
        if(action==='restore')await run("UPDATE appeals SET status='approved' WHERE member=$1 AND status='pending'");
        if(action==='approve')await client.query('UPDATE members SET restricted=false WHERE id=$1',[result.member]);
        await client.query('INSERT INTO moderation(action,target) VALUES($1,$2)',[action,id]);
      }
      return keys;
    };
    let keys;
    if(local)keys=await pool.transaction(work);
    else{
      const client=await pool.connect();
      try{await client.query('BEGIN');keys=await work(client);await client.query('COMMIT')}
      catch(e){await client.query('ROLLBACK');throw e}
      finally{client.release()}
    }
    if(['ban','delete','logout'].includes(action)){
      for(const [k,g] of grants)if(g.member===id)grants.delete(k);
      for(const ws of wss.clients)if(keys.some(k=>k.token===ws.sessionKey))ws.close(1008,'Account unavailable');
    }
    res.redirect(303,'/admin/'+(action==='remove'?'posts':['approve','reject'].includes(action)?'requests':'members'));
  }));
  router.get('/image/:id',route(async(req,res)=>{
    const [row]=await query('SELECT photo FROM photos WHERE id=$1',req.params.id);
    if(!row)return res.sendStatus(404);
    res.type('jpeg').set('X-Content-Type-Options','nosniff').send(Buffer.from(row.photo.split(',')[1],'base64'));
  }));
  router.get('/',(req,res)=>res.redirect('/admin/overview'));
  router.get('/:page',route(async(req,res)=>{
    const {page}=req.params;
    if(!Object.hasOwn(pages,page))return res.sendStatus(404);
    const csrf=`<input type="hidden" name="csrf" value="${req.session.csrf}">`;
    function button(action,id,label){
      const danger=['remove','delete'].includes(action);
      const form=`<form method="post" action="/admin/action">${csrf}<input type="hidden" name="id" value="${id}">${danger?'<input name="confirm" required placeholder="Type ID '+id+'" aria-label="Confirm ID">':''}<button name="action" value="${action}">${label}</button></form>`;
      return danger?`<details><summary>${label}</summary><p>Permanently delete ${action==='remove'?'this website post':'this profile, posts, likes and requests'}? Private chat history remains.</p>${form}</details>`:form;
    }
    const nav=Object.entries(pages).filter(([key])=>!['logins','activity'].includes(key)).map(([slug,label])=>`<a href="/admin/${slug}" class="${page===slug?'active':''}">${label}</a>`).join('');
    const term=String(req.query.q||'').trim().slice(0,60);
    const offset=Math.min(10000000,Math.max(0,parseInt(req.query.start)||0));
    let body='',rows;
    if(page==='recovery'||page==='overview'){
      const [pending]=await query("SELECT count(*) AS n FROM recoveries WHERE digest IS NULL AND created>now()-interval '24 hours'");
      body=`<a href="/admin/recovery">Account recovery · ${pending.n} pending matches →</a>`;
    }
    if(page==='logins'){
      const history=await query(`SELECT l.member,l.created,l.method,m.name,m.username,m.password_hash IS NOT NULL AS has_password,
        EXISTS(SELECT 1 FROM social_sessions s WHERE s.member=l.member AND s.created=l.created) AS active
        FROM member_logins l JOIN members m ON m.id=l.member
        WHERE l.created>now()-interval '90 days'
        ORDER BY l.created DESC,l.id DESC LIMIT $1 OFFSET $2`,21,offset);
      body+='<p>Last 90 days · India time. An open session does not mean someone is online.</p>';
      if(!history.length)body+='<article>No sign-ins yet.</article>';
      for(const event of history.slice(0,20)){
        const time=new Date(event.created).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'medium'});
        body+=`<article><div><b>${escape(event.name)} · #${event.member}</b>
          <p>Username · ${escape(event.username||'Not set')} · Password ${event.has_password?'set':'not set'}</p>
          <small>${time} IST · ${escape(event.method)}</small></div>
          <small>${event.active?'Session open':'Session ended'}</small></article>`;
      }
      body+='<footer>';
      if(offset)body+='<a href="?start='+Math.max(0,offset-20)+'">← Newer</a>';
      if(history.length>20)body+='<a href="?start='+(offset+20)+'">Older →</a>';
      body+='</footer>';
      return res.send(dashboard(body));
    }
    if(page==='overview'){
      const [counts]=await query(`SELECT (SELECT count(*) FROM members) members,(SELECT count(*) FROM photos) posts,
        (SELECT count(*) FROM appeals WHERE status='pending') requests,(SELECT count(*) FROM members WHERE banned) banned`);
      body+='<div class="metrics">'+Object.entries(counts).map(([key,n])=>`<a href="/admin/${key==='banned'?'members?banned=1':key}">${key==='requests'?'Pending requests':key}<strong>${n}</strong></a>`).join('')+'</div>';
      return res.send(dashboard(body));
    }
    if(page==='members'){
      body=`<form class="search"><input type="search" name="q" value="${escape(term)}" placeholder="Name, username, @handle or ID"><button>Search</button><a href="/admin/members">All</a><a href="/admin/members?banned=1">Banned</a></form>`;
      rows=await query(`SELECT id,name,bio,avatar,banned,restricted,username,password_hash IS NOT NULL AS has_password,CASE WHEN ig IS NOT NULL THEN handle END AS handle,
        (SELECT count(*) FROM photos WHERE author=members.id) posts FROM members
        WHERE (NOT $2 OR banned) AND (strpos(lower(name),lower($1))>0 OR id::text=$1 OR strpos(username,lower($1))>0 OR (ig IS NOT NULL AND strpos(lower(handle),lower($1))>0))
        ORDER BY id DESC LIMIT 21 OFFSET $3`,term.replace(/^@/,''),req.query.banned==='1',offset);
    }
    if(page==='posts')rows=await query('SELECT p.id,p.caption,m.name,p.author FROM photos p JOIN members m ON m.id=p.author ORDER BY p.id DESC LIMIT 21 OFFSET $1',offset);
    if(page==='recovery'){
      body+='<p>Match the request reference and verify ownership through a previously linked account or trusted contact. A name, ID or reference alone is insufficient. Decline if unsure.</p>';
      rows=await query(`SELECT r.id,r.ref,r.created,r.expires,r.member,m.name,m.username,CASE WHEN m.ig IS NOT NULL THEN m.handle END AS handle
        FROM recoveries r JOIN members m ON m.id=r.member WHERE NOT m.banned AND r.created>now()-interval '24 hours'
        AND (r.expires IS NULL OR r.expires>now()) ORDER BY r.id DESC LIMIT 21 OFFSET $1`,offset);
    }
    if(page==='requests')rows=await query("SELECT a.*,m.name FROM appeals a JOIN members m ON m.id=a.member ORDER BY (status='pending') DESC,a.id DESC LIMIT 21 OFFSET $1",offset);
    if(page==='activity')rows=await query('SELECT * FROM moderation ORDER BY id DESC LIMIT 21 OFFSET $1',offset);
    for(const r of rows.slice(0,20)){
      let info,controls='',image='';
      if(page==='members'){
        const portrait=r.avatar?`<img loading="lazy" alt="" src="${escape(r.avatar)}">`:`<span class="initial">${escape(Array.from(r.name)[0])}</span>`;
        const fields=[
          ['Username',r.username||'Not set'],
          ['Instagram',r.handle?'@'+r.handle:'Not linked'],['Posting',r.banned?'Blocked':r.restricted?'Paused':'Allowed'],
          ['Website posts',r.posts],['Bio',r.bio||'No bio yet']
        ];
        info=`<details class="member-card"><summary>${portrait}<span><b>${escape(r.name)} · #${r.id}</b>
          <small>${r.posts} posts · ${r.banned?'Banned':'Active'}${r.restricted?' · Posting paused':''}</small></span></summary>
          <dl>${fields.map(([label,value])=>'<dt>'+label+'</dt><dd>'+escape(value)+'</dd>').join('')}</dl>
          <details class="security"><summary>Password · ${r.has_password?'Set':'Not set'}</summary>
            <a href="/admin/members/${r.id}/history">Last Password Change History →</a>
            <details><summary>Reset Password</summary>
              ${r.banned?'Unavailable for banned accounts.':`<form method="post" action="/admin/recovery">${csrf}<input type="hidden" name="id" value="${r.id}">
                <p>Verify the owner through a trusted contact before sending a one-time code. The owner chooses the new password.</p>
                <label><input type="checkbox" name="verified" value="yes" required> Owner verified</label>
                <button name="action" value="member-reset">Generate reset code</button></form>`}
            </details>
            <details><summary>Logout All Devices</summary><p>End all sessions and cancel recovery codes for member #${r.id}?</p>${button('logout',r.id,'Confirm logout')}</details>
          </details></details>`;
        controls=(r.banned?button('unban',r.id,'Unban'):button('ban',r.id,'Ban'))+(r.restricted?button('restore',r.id,'Allow posts'):button('restrict',r.id,'Pause posts'))+button('delete',r.id,'Delete account');
      }else if(page==='posts'){
        image=`<a href="/admin/image/${r.id}"><img loading="lazy" class="photo" alt="View photo" src="/admin/image/${r.id}"></a>`;
        info=`<b>${escape(r.name)} · Member #${r.author}</b><p>${escape(r.caption)}</p><small>Post #${r.id}</small>`;
        controls=button('remove',r.id,'Delete post');
      }else if(page==='recovery'){
        info=`<b>${escape(r.name)} · #${r.member}</b><p>Login · ${escape(r.username||'Not set')}<br>Instagram · ${r.handle?'@'+escape(r.handle):'Not linked'}</p><strong>${escape(r.ref)}</strong><p>${new Date(r.created).toUTCString()}</p>`;
        const fields=csrf+'<input type="hidden" name="id" value="'+r.id+'">';
        controls=(r.expires?'<p>Issued · expires '+new Date(r.expires).toUTCString()+'</p>':`<form method="post" action="/admin/recovery">${fields}<label><input type="checkbox" name="verified" value="yes" required> Owner verified</label><button name="action" value="issue">Generate code</button></form>`)+`<form method="post" action="/admin/recovery">${fields}<button name="action" value="close">${r.expires?'Revoke':'Decline'}</button></form>`;
      }else if(page==='requests'){
        info=`<b>${escape(r.name)} · Member #${r.member}</b><p>Restore posting access · #${r.id}</p><small>${escape(r.status)}</small>`;
        if(r.status==='pending')controls=button('approve',r.id,'Approve')+button('reject',r.id,'Decline');
      }else info=`<b>${escape(r.action)} · ${r.action==='remove'?'Post':['approve','reject'].includes(r.action)?'Request':'Member'} #${r.target}</b><p>${new Date(r.created).toUTCString()}</p>`;
      body+=`<article>${image}<div>${info}</div><aside>${controls}</aside></article>`;
    }
    if(!rows.length)body+='<article>No entries here yet.</article>';
    const link=n=>'?'+escape(new URLSearchParams({q:term,banned:req.query.banned==='1'?'1':'0',start:n}));
    body+=`<footer>${offset?'<a href="'+link(offset-20)+'">← Previous</a>':''}${rows.length>20?'<a href="'+link(offset+20)+'">Next →</a>':''}</footer>`;
    res.send(dashboard(body));
    function dashboard(content){
      return layout(pages[page],`<header><b>Elomeno7 <small>ADMIN</small></b><form method="post" action="/admin/logout">${csrf}<button>Sign out</button></form></header><nav>${nav}</nav><main><h1>${pages[page]}</h1>${content}</main>`);
    }
  }));
};
