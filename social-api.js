const crypto = require('node:crypto');
const express = require('express');

module.exports = (app, pool, wss) => {
  const query = async (sql,...params) => (await pool.query(sql, params)).rows;
  const {
    META_APP_ID='1724713909440411',
    META_CONFIG_ID='1691121859178706',
    META_APP_SECRET,
    IG_REDIRECT_URI='https://chat-with-cruch.onrender.com/api/instagram/callback'
  }=process.env;
  const graphBase='https://graph.facebook.com/v27.0/';
  const instagram=Boolean(META_APP_ID && META_CONFIG_ID && META_APP_SECRET && IG_REDIRECT_URI);
  async function metaGet(path,params,token){
    const response=await fetch(graphBase+path+'?'+new URLSearchParams(params),{
      headers:token?{Authorization:'Bearer '+token}:{},redirect:'error',signal:AbortSignal.timeout(12000)
    });
    const data=await response.json();
    if(!response.ok||data.error)throw Error('Meta request failed');
    return data;
  }
  // Never send OAuth credentials to the browser or persist them with posts.
  const grants = new Map();
  function grant(session,token,member,account,business) {
    const key = hash(session);
    const entry = {token,member,account,business,config:META_CONFIG_ID};
    grants.set(key,entry);
    setTimeout(()=>{if(grants.get(key)===entry)grants.delete(key)},55*60000).unref();
  }
  const cookie = (req,key) => (req.headers.cookie || '').split(/; */).find(s=>s.startsWith(key+'='))?.slice(key.length+1);
  const options = {httpOnly:true,sameSite:'lax',secure:!process.argv.includes('--local') && (process.env.NODE_ENV==='production'||!!IG_REDIRECT_URI?.startsWith('https:'))};
  const random = () => crypto.randomBytes(32).toString('hex');
  const hash = s => crypto.createHash('sha256').update(s).digest('hex');
  const clean = (x,n) => typeof x==='string' ? x.trim().slice(0,n) : '';
  const jpeg = x => typeof x==='string' && x.length<1800000 && /^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/=]+$/.test(x);
  const route = fn => async(req,res,next)=>{try{await fn(req,res,next)}catch(e){console.error('Social API',e.code);res.status(503).json({error:'Service unavailable. Please try again.'})}};

  async function login(res,id,method){
    const token=random();
    await query(`WITH signed AS (
      INSERT INTO social_sessions(token,member) VALUES($1,$2) RETURNING member,created
    ) INSERT INTO member_logins(member,created,method) SELECT member,created,$3 FROM signed`,hash(token),id,method);
    res.cookie('social',token,{...options,maxAge:90*86400000});
    return token;
  }
  app.use('/api',express.json({limit:'2mb'}),route(async(req,res,next)=>{
    res.set('Cache-Control','no-store');
    if(req.method!=='GET' && !req.is('application/json'))return res.sendStatus(415);
    const lightweight=req.method==='GET' && req.path.startsWith('/posts');
    const [me]=await query(lightweight?`SELECT m.id FROM members m JOIN social_sessions s ON m.id=s.member
      WHERE NOT m.banned AND s.token=$1 AND s.created>now()-interval '90 days'`:`SELECT m.id,m.username,m.name,m.restricted,CASE WHEN m.ig IS NOT NULL THEN m.handle END AS handle,m.avatar,m.bio,m.login_hash IS NOT NULL AS has_login,m.ig IS NOT NULL AS connected
      FROM members m JOIN social_sessions s ON m.id=s.member WHERE NOT m.banned AND s.token=$1 AND s.created>now()-interval '90 days'`,hash(cookie(req,'social')||''));
    req.me=me;
    if(!me&&!['/me','/login','/logout','/recovery','/recovery/reset'].includes(req.path))return res.sendStatus(401);
    next();
  }));
  app.get('/api/post-access',route(async(req,res)=>{
    const [last]=await query('SELECT status FROM appeals WHERE member=$1 ORDER BY id DESC LIMIT 1',req.me.id);
    res.json({status:req.me.restricted?(last?.status||'paused'):'allowed'});
  }));
  app.post('/api/post-access',route(async(req,res)=>{
    await query(`INSERT INTO appeals(member) SELECT id FROM members WHERE id=$1 AND restricted AND NOT banned
      AND NOT EXISTS(SELECT 1 FROM appeals WHERE member=$1 AND created>now()-interval '1 day') ON CONFLICT DO NOTHING`,req.me.id);
    res.json({ok:true});
  }));
  const derive=require('node:util').promisify(crypto.scrypt);
  const attempts=new Map();
  setInterval(()=>{for(const [key,r] of attempts)if(r.end<Date.now())attempts.delete(key)},60000).unref();
  function limited(req,res){
    const key=req.get('x-forwarded-for')?.split(',').pop().trim()||req.ip;
    let r=attempts.get(key);
    if(!r||r.end<Date.now())attempts.set(key,r={count:0,end:Date.now()+300000});
    if(++r.count<=20)return false;
    res.status(429).json({error:'Please wait five minutes before trying again.'});
    return true;
  }
  const recovery=require('./recovery')({app,pool,query,route,limited,hash,random,grants,wss});
  require('./admin')({app,pool,query,route,hash,cookie,random,wss,grants,recovery});
  const usernameOf=body=>typeof body.username==='string'?body.username.trim().toLowerCase():'';
  async function saveCredentials(req,res,profile){
    if(limited(req,res))return;
    const username=usernameOf(req.body),password=req.body.password;
    if(!/^[a-z0-9_.]{3,30}$/.test(username))return res.status(400).json({error:'Use 3–30 letters, numbers, dots or underscores for your username.'});
    if(typeof password!=='string'||password.trim().length<8||password.length>128)
      return res.status(400).json({error:'Use a password of 8–128 characters.'});
    const salt=random();
    const digest=salt+':'+(await derive(password,salt,64)).toString('hex');
    let rows;
    try{
      rows=profile?await query(`WITH saved AS (INSERT INTO members(name,avatar,bio,username,password_hash) VALUES($1,$2,$3,$4,$5) RETURNING id) INSERT INTO moderation(action,target) SELECT 'Password set',id FROM saved RETURNING target AS id`,...profile,username,digest)
        :await query(`WITH saved AS (UPDATE members SET username=$1,password_hash=$2 WHERE id=$3 AND username IS NULL AND NOT banned RETURNING id) INSERT INTO moderation(action,target) SELECT 'Password set',id FROM saved RETURNING target AS id`,username,digest,req.me.id);
    }catch(e){
      if(e.code==='23505')return res.status(409).json({error:'That username is taken. Choose another.'});
      throw e;
    }
    if(!rows.length)return res.status(409).json({error:'Login already set. Refresh this page.'});
    if(profile)await login(res,rows[0].id,'New profile');
    res.json({ok:true,username});
  }
  app.post('/api/credentials',route(async(req,res)=>saveCredentials(req,res)));
  app.post('/api/login',route(async(req,res)=>{
    if(req.me)return res.status(409).json({error:'Log out before switching profiles.'});
    if(limited(req,res))return;
    let account;
    if(req.body.code){
      [account]=await query('SELECT id FROM members WHERE NOT banned AND login_hash=$1',hash(clean(req.body.code,60).toLowerCase()));
    }else{
      const password=req.body.password;
      if(typeof password!=='string'||password.length>128)return res.sendStatus(400);
      [account]=await query('SELECT id,password_hash FROM members WHERE NOT banned AND username=$1',usernameOf(req.body));
      const [salt,expected]=(account?.password_hash||random()+':'+random()+random()).split(':');
      const actual=await derive(password,salt,64);
      if(!crypto.timingSafeEqual(actual,Buffer.from(expected,'hex')))account=null;
    }
    if(!account)return res.status(401).json({error:req.body.code?'Check your saved code.':'Check your username and password.'});
    await login(res,account.id,req.body.code?'Legacy code':'Password');
    res.json({ok:true});
  }));
  app.post('/api/logout',route(async(req,res)=>{
    const session=hash(cookie(req,'social')||'');
    await query('DELETE FROM social_sessions WHERE token=$1',session);
    grants.delete(session);
    for(const socket of wss.clients)if(socket.sessionKey===session)socket.close(1008,'Signed out');
    res.clearCookie('social',options);
    res.clearCookie('igstate',options);
    res.json({ok:true});
  }));
  app.get('/api/me',(req,res)=>res.json({me:req.me||null,instagram}));
  app.post('/api/me',route(async(req,res)=>{
    const name=clean(req.body.name,30);
    const bio=clean(req.body.bio,160);
    const avatar=req.body.avatar??req.me?.avatar??'';
    if(!name || (avatar && (!jpeg(avatar)||avatar.length>160000)))
      return res.status(400).json({error:'Check your name or profile photo.'});
    if(req.me) await query('UPDATE members SET name=$1,avatar=$2,bio=$3 WHERE id=$4',name,avatar,bio,req.me.id);
    else return saveCredentials(req,res,[name,avatar,bio]);
    res.json({ok:true});
  }));
  app.delete('/api/instagram',route(async(req,res)=>{
    await query("UPDATE members SET ig=NULL, handle='' WHERE id=$1",req.me.id);
    for(const [key,entry] of grants)if(entry.member===req.me.id)grants.delete(key);
    res.clearCookie('igstate',options);
    res.json({ok:true});
  }));
  app.get('/api/instagram',(req,res)=>{
    if(!instagram)return res.sendStatus(503);
    const state=random();
    res.cookie('igstate',hash(state+':'+(cookie(req,'social')||'')),{...options,maxAge:600000});
    res.redirect('https://www.facebook.com/dialog/oauth?'+new URLSearchParams({
      client_id:META_APP_ID,config_id:META_CONFIG_ID,display:'popup',override_default_response_type:'true',
      redirect_uri:IG_REDIRECT_URI,response_type:'code',state,prompt:'login'
    }));
  });
  app.get('/api/instagram/callback',async(req,res)=>{
    const state=cookie(req,'igstate');
    res.clearCookie('igstate',options);
    if(!instagram||!state||state!==hash(req.query.state+':'+(cookie(req,'social')||''))||!req.query.code)return res.redirect('/?ig=error');
    try{
      const token=await metaGet('oauth/access_token',{
        client_id:META_APP_ID,client_secret:META_APP_SECRET,code:req.query.code,redirect_uri:IG_REDIRECT_URI
      });
      if(!token.access_token)throw Error();
      const [client,assets]=await Promise.all([
        metaGet('me',{fields:'client_business_id'},token.access_token),
        metaGet('me/assigned_instagram_accounts',{fields:'id,username',limit:'2'},token.access_token)
      ]);
      if(!Array.isArray(assets.data)||!assets.data.length)return res.redirect('/?ig=missing');
      if(assets.data.length!==1||assets.paging?.next)return res.redirect('/?ig=multiple');
      const info=assets.data[0],uid=String(info.id);
      if(!/^[a-zA-Z0-9_.]{1,30}$/.test(info.username||'')||!/^\d+$/.test(uid))throw Error();
      const linked=await query('UPDATE members SET ig=$1,handle=$2 WHERE id=$3 AND (ig IS NULL OR ig=$1) RETURNING id',uid,info.username,req.me.id);
      if(!linked.length)return res.redirect('/?ig=mismatch');
      grant(cookie(req,'social'),token.access_token,req.me.id,uid,client.client_business_id);
      res.redirect('/?ig=connected');
    }catch(e){res.redirect(e.code==='23505'?'/?ig=linked':'/?ig=error')}
  });
  app.get('/api/instagram/media',route(async(req,res)=>{
    const access=grants.get(hash(cookie(req,'social')||''));
    if(!req.me.connected||!access)return res.json({reconnect:true});
    const params=new URLSearchParams({fields:'media_type,media_product_type,media_url,caption,children{media_type,media_url}',limit:'18'});
    if(req.query.after)params.set('after',clean(req.query.after,2048));
    const response=await fetch(graphBase+access.account+'/media?'+params,{
      headers:{Authorization:'Bearer '+access.token},signal:AbortSignal.timeout(12000)
    });
    const result=await response.json();
    if(result.error?.code===190)return res.json({reconnect:true});
    if(!response.ok||!Array.isArray(result.data))return res.status(502).json({error:'Instagram posts unavailable. Try again later.'});
    const items=[];
    for(const post of result.data){
      if(post.media_product_type && post.media_product_type!=='FEED')continue;
      const media=post.media_type==='CAROUSEL_ALBUM'?post.children?.data:[post];
      const images=(media||[]).filter(m=>m.media_type==='IMAGE' && m.media_url?.startsWith('https://')).map(m=>m.media_url);
      if(images.length)items.push({images,caption:post.caption||''});
    }
    res.json({items,after:result.paging?.next?result.paging.cursors?.after:null});
  }));
  // Instagram fetches the JPEG itself. Only expose this photo during a requested publish.
  const tickets=new Map(), pending=new Set();
  app.get('/ig-photo/:ticket',route(async(req,res)=>{
    const id=tickets.get(req.params.ticket);
    if(!id)return res.sendStatus(404);
    const [row]=await query('SELECT photo FROM photos WHERE id=$1 AND author IN (SELECT id FROM members WHERE NOT banned)',id);
    if(!row)return res.sendStatus(404);
    res.set('Cache-Control','no-store').type('image/jpeg').send(Buffer.from(row.photo.split(',')[1],'base64'));
  }));
  app.post('/api/instagram/publish/:id',route(async(req,res)=>{
    const access=grants.get(hash(cookie(req,'social')||''));
    if(!req.me.connected||!access)return res.json({reconnect:true});
    const [post]=await query('SELECT id,caption,instagram_id FROM photos WHERE id=$1 AND author=$2',req.params.id,req.me.id);
    if(!post)return res.sendStatus(404);
    if(post.instagram_id)return res.json({published:true});
    if(pending.has(post.id))return res.status(409).json({error:'Already sharing this photo.'});
    const ticket=random();
    pending.add(post.id);tickets.set(ticket,post.id);
    async function graph(path,fields){
      const opts={headers:{Authorization:'Bearer '+access.token},signal:AbortSignal.timeout(15000)};
      if(fields)Object.assign(opts,{method:'POST',body:new URLSearchParams(fields)});
      const response=await fetch(graphBase+path,opts);
      const data=await response.json();
      if(!response.ok||data.error)throw Error();
      return data;
    }
    try{
      const image_url=new URL('/ig-photo/'+ticket,IG_REDIRECT_URI).href;
      const container=await graph(access.account+'/media',{image_url,caption:post.caption});
      if(!container.id)throw Error();
      for(let i=0;i<12;i++){
        const status=await graph(container.id+'?fields=status_code');
        if(status.status_code==='FINISHED')break;
        if(status.status_code!=='IN_PROGRESS'||i===11)throw Error();
        await new Promise(resolve=>setTimeout(resolve,1500));
      }
      const published=await graph(access.account+'/media_publish',{creation_id:container.id});
      if(!published.id)throw Error();
      await query('UPDATE photos SET instagram_id=$1 WHERE id=$2',published.id,post.id);
      res.json({published:true});
    }catch{
      res.status(502).json({error:'Could not confirm publication. Check Instagram before retrying.'});
    }finally{tickets.delete(ticket);pending.delete(post.id)}
  }));

  app.delete('/api/chats',route(async(req,res)=>{
    const code=clean(req.body.code,26);
    await query(`UPDATE room_members SET cleared_through=GREATEST(cleared_through,
      COALESCE((SELECT max(id) FROM messages WHERE code=$1),0))
      WHERE code=$1 AND member=$2`,code,req.me.id);
    res.json({ok:true});
  }));
  app.get('/api/stats',route(async(req,res)=>{
    const [stats]=await query(`SELECT (SELECT count(*)::int FROM photos WHERE author=$1) AS posts,
      count(DISTINCT peer.member)::int AS friends FROM room_members own
      JOIN room_members peer ON peer.code=own.code AND peer.slot<>own.slot
      WHERE own.member=$1 AND peer.member<>$1
      AND EXISTS(SELECT 1 FROM messages WHERE code=own.code AND sender_slot=own.slot)
      AND EXISTS(SELECT 1 FROM messages WHERE code=own.code AND sender_slot=peer.slot)`,req.me.id);
    res.json(stats);
  }));
  const publicFields='id,name,avatar,bio,CASE WHEN ig IS NOT NULL THEN handle END AS handle';
  app.get('/api/people',route(async(req,res)=>{
    const term=clean(req.query.q,60).replace(/^@/,'').trim();
    if(!term)return res.json([]);
    res.json(await query(`SELECT ${publicFields} FROM members
      WHERE NOT banned AND (strpos(lower(name),lower($1))>0 OR (ig IS NOT NULL AND strpos(lower(handle),lower($1))>0))
      ORDER BY lower(name)=$2 DESC, name, id LIMIT 20`,term,term.toLowerCase()));
  }));
  app.get('/api/people/:id',route(async(req,res)=>{
    const [person]=await query(`SELECT ${publicFields},
      (SELECT count(*)::int FROM photos WHERE author=members.id) AS posts
      FROM members WHERE NOT banned AND id=$1`,Number(req.params.id)||0);
    if(!person)return res.status(404).json({error:'Profile unavailable.'});
    res.json(person);
  }));
  app.get('/api/posts',route(async(req,res)=>{
    const author=req.query.mine==='1'?req.me.id:Number(req.query.author)||0;
    const rows=await query(`SELECT p.id,p.author,p.caption,p.instagram_id IS NOT NULL AS published,p.created,m.name,CASE WHEN m.ig IS NOT NULL THEN m.handle END AS handle,m.avatar,m.id=$1 AS mine,
      (SELECT count(*)::int FROM hearts WHERE post=p.id) AS likes,
      EXISTS(SELECT 1 FROM hearts WHERE post=p.id AND member=$1) AS liked
      FROM photos p JOIN members m ON m.id=p.author WHERE NOT m.banned AND p.id<$2 AND ($3=0 OR m.id=$3) ORDER BY p.id DESC LIMIT 12`,
      req.me.id,Number(req.query.before)||2147483647,author);
    if(req.query.compact==='1'){
      const seen=new Set();
      for(const row of rows){
        if(seen.has(row.author))delete row.avatar;
        seen.add(row.author);
      }
    }
    res.json(rows);
  }));
  app.get('/api/posts/:id',route(async(req,res)=>{
    // Check access and existence even when the browser already has the bytes.
    const preview=req.query.size==='grid';
    const tag='"photo-'+req.me.id+'-'+Number(req.params.id)+(preview?'-grid':'')+'"';
    const cached=req.get('If-None-Match')===tag;
    const [p]=await query(`SELECT CASE WHEN $2 THEN NULL WHEN $3 THEN COALESCE(preview,photo) ELSE photo END AS photo
      FROM photos WHERE id=$1 AND author IN (SELECT id FROM members WHERE NOT banned)`,req.params.id,cached,preview);
    if(p){
      res.set({'Cache-Control':'private, no-cache',ETag:tag,Vary:'Cookie'});
      if(cached)return res.status(304).end();
    }
    if(!p)return res.sendStatus(404);
    res.type('image/jpeg').set('X-Content-Type-Options','nosniff').send(Buffer.from(p.photo.split(',')[1],'base64'));
  }));
  app.post('/api/posts',route(async(req,res)=>{
    if(req.me.restricted)return res.status(403).json({error:'Posting paused. Request access in Profile → Settings.'});
    if(!jpeg(req.body.photo))return res.status(400).json({error:'Please choose a smaller photo.'});
    const preview=jpeg(req.body.preview)&&req.body.preview.length<140000?req.body.preview:null;
    await query('INSERT INTO photos(author,photo,caption,preview) VALUES($1,$2,$3,$4)',req.me.id,req.body.photo,clean(req.body.caption,500),preview);
    res.json({ok:true});
  }));
  app.delete('/api/posts/:id',route(async(req,res)=>{
    await query('DELETE FROM photos WHERE id=$1 AND author=$2',req.params.id,req.me.id);
    res.json({ok:true});
  }));
  app.post('/api/posts/:id/like',route(async(req,res)=>{
    await query(req.body.like?'INSERT INTO hearts(post,member) VALUES($1,$2) ON CONFLICT DO NOTHING':'DELETE FROM hearts WHERE post=$1 AND member=$2',req.params.id,req.me.id);
    res.json((await query('SELECT count(*)::int AS likes FROM hearts WHERE post=$1',req.params.id))[0]);
  }));
  return async()=>{
    for(const sql of [
      'members(id SERIAL PRIMARY KEY,name TEXT NOT NULL,handle TEXT,avatar TEXT,ig TEXT UNIQUE)',
      'social_sessions(token TEXT PRIMARY KEY,member INT REFERENCES members(id),created TIMESTAMPTZ DEFAULT now())',
      'photos(id SERIAL PRIMARY KEY,author INT REFERENCES members(id),photo TEXT,caption TEXT,created TIMESTAMPTZ DEFAULT now())',
      'room_members(code TEXT,slot INT,member INT REFERENCES members(id),PRIMARY KEY(code,slot))',
      'hearts(post INT REFERENCES photos(id) ON DELETE CASCADE,member INT REFERENCES members(id),PRIMARY KEY(post,member))'
    ])await query('CREATE TABLE IF NOT EXISTS '+sql);
    await query("ALTER TABLE members ADD COLUMN IF NOT EXISTS bio TEXT DEFAULT ''");
    await query("ALTER TABLE photos ADD COLUMN IF NOT EXISTS instagram_id TEXT");
    await query("ALTER TABLE room_members ADD COLUMN IF NOT EXISTS cleared_through INTEGER NOT NULL DEFAULT 0");
    await query("CREATE INDEX IF NOT EXISTS room_members_by_profile ON room_members(member)");
    await query("CREATE INDEX IF NOT EXISTS messages_by_participant ON messages(code,sender_slot)");
    await query('ALTER TABLE members ADD COLUMN IF NOT EXISTS login_hash TEXT UNIQUE');
    await query('ALTER TABLE members ADD COLUMN IF NOT EXISTS banned BOOLEAN NOT NULL DEFAULT false');
    await query('ALTER TABLE members ADD COLUMN IF NOT EXISTS restricted BOOLEAN NOT NULL DEFAULT false');
    await query("CREATE TABLE IF NOT EXISTS appeals(id SERIAL PRIMARY KEY,member INT REFERENCES members(id),status TEXT DEFAULT 'pending',created TIMESTAMPTZ DEFAULT now())");
    await query("CREATE UNIQUE INDEX IF NOT EXISTS pending_appeal ON appeals(member) WHERE status='pending'");
    await query('CREATE TABLE IF NOT EXISTS moderation(id SERIAL PRIMARY KEY,action TEXT,target INT,created TIMESTAMPTZ DEFAULT now())');
    await query('ALTER TABLE members ADD COLUMN IF NOT EXISTS username TEXT UNIQUE');
    await query('ALTER TABLE members ADD COLUMN IF NOT EXISTS password_hash TEXT');
    await query(`CREATE TABLE IF NOT EXISTS member_logins(
      id BIGSERIAL PRIMARY KEY, member INT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
      created TIMESTAMPTZ NOT NULL, method TEXT NOT NULL, UNIQUE(member,created))`);
    await query('CREATE INDEX IF NOT EXISTS logins_by_time ON member_logins(created DESC,id DESC)');
    await query('CREATE INDEX IF NOT EXISTS sessions_by_member ON social_sessions(member,created)');
    await query(`INSERT INTO member_logins(member,created,method)
      SELECT member,created,'Earlier session' FROM social_sessions
      WHERE created>now()-interval '90 days' ON CONFLICT DO NOTHING`);
    const pruneLogins=()=>query("DELETE FROM member_logins WHERE created<=now()-interval '90 days'");
    await pruneLogins();
    setInterval(()=>pruneLogins().catch(()=>console.error('Login history cleanup failed')),3600000).unref();
    await query('CREATE INDEX IF NOT EXISTS moderation_target_time ON moderation(target,created DESC)');
    await query('ALTER TABLE photos ADD COLUMN IF NOT EXISTS preview TEXT');
    await query('CREATE INDEX IF NOT EXISTS photos_author_recent ON photos(author,id DESC)');
    await recovery.init();
    app.locals.chatSession=async(req,ws)=>{
      ws.sessionKey=hash(cookie(req,'social')||'');
      const [session]=await query("SELECT member FROM social_sessions WHERE member IN (SELECT id FROM members WHERE NOT banned) AND token=$1 AND created>now()-interval '90 days'",ws.sessionKey);
      return session?.member;
    };
    app.locals.trackRoom=async(req,code,slot)=>{
      const key=cookie(req,'social');
      if(key)await query(`INSERT INTO room_members(code,slot,member)
        SELECT $1,$2,member FROM social_sessions WHERE token=$3 AND created>now()-interval '90 days'
        ON CONFLICT(code,slot) DO NOTHING`,code,slot,hash(key));
    };
  };
};
