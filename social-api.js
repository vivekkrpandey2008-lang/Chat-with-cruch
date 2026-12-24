const crypto = require('node:crypto');
const express = require('express');

module.exports = (app, pool) => {
  const query = async (sql,...params) => (await pool.query(sql, params)).rows;
  const {IG_CLIENT_ID, IG_CLIENT_SECRET, IG_REDIRECT_URI} = process.env;
  const instagram = Boolean(IG_CLIENT_ID && IG_CLIENT_SECRET && IG_REDIRECT_URI);
  // Never send OAuth credentials to the browser or persist them with posts.
  const grants = new Map();
  function grant(session, token) {
    const key = hash(session);
    const entry = {token};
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
  async function login(res,id){
    const token=random();
    await query("INSERT INTO social_sessions(token,member) VALUES($1,$2)",hash(token),id);
    res.cookie('social',token,{...options,maxAge:90*86400000});
    return token;
  }
  app.use('/api',express.json({limit:'2mb'}),route(async(req,res,next)=>{
    res.set('Cache-Control','no-store');
    if(req.method!=='GET' && !req.is('application/json'))return res.sendStatus(415);
    const [me]=await query(`SELECT m.id,m.name,m.handle,m.avatar,m.ig IS NOT NULL AS connected
      FROM members m JOIN social_sessions s ON m.id=s.member WHERE s.token=$1 AND s.created>now()-interval '90 days'`,hash(cookie(req,'social')||''));
    req.me=me;
    if(!me&&!['/me','/instagram','/instagram/callback'].includes(req.path))return res.sendStatus(401);
    next();
  }));
  app.get('/api/me',(req,res)=>res.json({me:req.me||null,instagram}));
  app.post('/api/me',route(async(req,res)=>{
    const name=clean(req.body.name,30), handle=req.me?.connected?req.me.handle:clean(req.body.handle,32).replace(/^@/,'');
    const avatar=req.body.avatar??req.me?.avatar??'';
    if(!name || !/^[\w.]{0,30}$/.test(handle)|| (avatar && (!jpeg(avatar)||avatar.length>160000)))
      return res.status(400).json({error:'Check your name, Instagram username or profile photo.'});
    if(req.me) await query('UPDATE members SET name=$1,handle=$2,avatar=$3 WHERE id=$4',name,handle,avatar,req.me.id);
    else {
      const [row]=await query('INSERT INTO members(name,handle,avatar) VALUES($1,$2,$3) RETURNING id',name,handle,avatar);
      await login(res,row.id);
    }
    res.json({ok:true});
  }));
  app.get('/api/instagram',(req,res)=>{
    if(!instagram)return res.sendStatus(503);
    const state=random();
    res.cookie('igstate',state,{...options,maxAge:600000});
    res.redirect('https://www.instagram.com/oauth/authorize?'+new URLSearchParams({
      client_id:IG_CLIENT_ID,redirect_uri:IG_REDIRECT_URI,response_type:'code',scope:'instagram_business_basic',state
    }));
  });
  app.get('/api/instagram/callback',async(req,res)=>{
    const state=cookie(req,'igstate');
    res.clearCookie('igstate',options);
    if(!instagram||!state||state!==req.query.state||!req.query.code)return res.redirect('/?ig=error');
    try{
      const body=new FormData();
      Object.entries({client_id:IG_CLIENT_ID,client_secret:IG_CLIENT_SECRET,redirect_uri:IG_REDIRECT_URI,
        grant_type:'authorization_code',code:req.query.code}).forEach(([k,v])=>body.set(k,v));
      const token=await (await fetch('https://api.instagram.com/oauth/access_token',{method:'POST',body})).json();
      if(!token.access_token)throw Error();
      const info=await (await fetch('https://graph.instagram.com/me?fields=user_id,username',{headers:{Authorization:'Bearer '+token.access_token}})).json();
      if(!info.username||!info.id)throw Error();
      const uid=String(info.user_id||info.id);
      let session=cookie(req,'social');
      if(req.me){
        const linked=await query('UPDATE members SET ig=$1,handle=$2 WHERE id=$3 AND (ig IS NULL OR ig=$1) RETURNING id',uid,info.username,req.me.id);
        if(!linked.length)throw Error();
      }else{
        const [user]=await query('INSERT INTO members(ig,name,handle) VALUES($1,$2,$2) ON CONFLICT(ig) DO UPDATE SET handle=excluded.handle RETURNING id',uid,info.username);
        session=await login(res,user.id);
      }
      grant(session,token.access_token);
      res.redirect('/?ig=connected');
    }catch{res.redirect('/?ig=error')}
  });
  app.get('/api/instagram/media',route(async(req,res)=>{
    const access=grants.get(hash(cookie(req,'social')||''));
    if(!req.me.connected||!access)return res.json({reconnect:true});
    const params=new URLSearchParams({fields:'id,media_type,media_url,thumbnail_url,permalink,caption',limit:'18'});
    if(req.query.after)params.set('after',clean(req.query.after,2048));
    const response=await fetch('https://graph.instagram.com/me/media?'+params,{
      headers:{Authorization:'Bearer '+access.token},signal:AbortSignal.timeout(12000)
    });
    const result=await response.json();
    if(result.error?.code===190)return res.json({reconnect:true});
    if(!response.ok||!Array.isArray(result.data))return res.status(502).json({error:'Instagram posts unavailable. Try again later.'});
    const items=result.data.map(post=>({
      image:post.thumbnail_url||post.media_url,link:post.permalink,caption:post.caption||'Instagram post'
    })).filter(post=>post.image?.startsWith('https://')&&/^https:\/\/(www\.)?instagram\.com\//.test(post.link));
    res.json({items,after:result.paging?.next?result.paging.cursors?.after:null});
  }));
  app.get('/api/posts',route(async(req,res)=>{
    const rows=await query(`SELECT p.id,p.caption,p.created,m.name,m.handle,m.avatar,m.id=$1 AS mine,
      (SELECT count(*)::int FROM hearts WHERE post=p.id) AS likes,
      EXISTS(SELECT 1 FROM hearts WHERE post=p.id AND member=$1) AS liked
      FROM photos p JOIN members m ON m.id=p.author WHERE p.id<$2 AND ($3=false OR m.id=$1) ORDER BY p.id DESC LIMIT 12`,
      req.me.id,Number(req.query.before)||2147483647,req.query.mine==='1');
    res.json(rows);
  }));
  app.get('/api/posts/:id',route(async(req,res)=>{
    const [p]=await query('SELECT photo FROM photos WHERE id=$1',req.params.id);
    if(!p)return res.sendStatus(404);
    res.type('image/jpeg').set('X-Content-Type-Options','nosniff').send(Buffer.from(p.photo.split(',')[1],'base64'));
  }));
  app.post('/api/posts',route(async(req,res)=>{
    if(!jpeg(req.body.photo))return res.status(400).json({error:'Please choose a smaller photo.'});
    await query('INSERT INTO photos(author,photo,caption) VALUES($1,$2,$3)',req.me.id,req.body.photo,clean(req.body.caption,500));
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
      'hearts(post INT REFERENCES photos(id) ON DELETE CASCADE,member INT REFERENCES members(id),PRIMARY KEY(post,member))'
    ])await query('CREATE TABLE IF NOT EXISTS '+sql);
  };
};
