const crypto=require('node:crypto');
const derive=require('node:util').promisify(crypto.scrypt);

module.exports=({app,pool,query,route,limited,hash,random,grants,wss})=>{
  async function transaction(fn){
    if(process.argv.includes('--local'))return pool.transaction(fn);
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      const value=await fn(client);
      await client.query('COMMIT');
      return value;
    }catch(e){await client.query('ROLLBACK');throw e}
    finally{client.release()}
  }
  async function init(){
    await query(`CREATE TABLE IF NOT EXISTS recoveries(
      id SERIAL PRIMARY KEY,ref TEXT NOT NULL,member INT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
      created TIMESTAMPTZ NOT NULL DEFAULT now(),digest TEXT UNIQUE,expires TIMESTAMPTZ)`);
    await query('CREATE INDEX IF NOT EXISTS recovery_member ON recoveries(member)');
    await query('CREATE INDEX IF NOT EXISTS recovery_ref ON recoveries(ref)');
    const prune=()=>query("DELETE FROM recoveries WHERE created < now()-interval '24 hours' OR expires<=now()");
    await prune();
    setInterval(()=>prune().catch(()=>console.error('Recovery cleanup failed')),3600000).unref();
  }
  app.post('/api/recovery',route(async(req,res)=>{
    if(limited(req,res))return;
    const term=typeof req.body.identifier==='string'?req.body.identifier.trim():'';
    if(!term||term.length>60)return res.status(400).json({error:'Enter a username, name or #ID.'});
    const ref=random().slice(0,12).toUpperCase();
    // Identical response even when no account matches. Only the admin can see candidates.
    await query(`INSERT INTO recoveries(ref,member)
      SELECT $1,id FROM members WHERE NOT banned AND
      (CASE WHEN $2 LIKE '#%' THEN '#'||id::text=$2
        ELSE username=lower($2) OR lower(name)=lower($2) OR id::text=$2
        OR (ig IS NOT NULL AND lower('@'||handle)=lower($2)) END)
      ORDER BY id LIMIT 25`,ref,term);
    res.json({ref});
  }));
  async function decide(id,issue){
    const code=issue?crypto.randomBytes(10).toString('hex').toUpperCase():null;
    return transaction(async client=>{
      const [entry]=(await client.query(`SELECT r.ref,r.member FROM recoveries r JOIN members m ON m.id=r.member
        WHERE r.id=$1 AND NOT m.banned AND r.created>now()-interval '24 hours' FOR UPDATE OF m`,[id])).rows;
      if(!entry)return;
      const {member,ref}=entry;
      const result=issue?await client.query(`UPDATE recoveries SET digest=$2,expires=now()+interval '15 minutes'
        WHERE id=$1 AND digest IS NULL RETURNING id`,[id,hash(code)]):await client.query('DELETE FROM recoveries WHERE id=$1 RETURNING id',[id]);
      if(!result.rows.length)return;
      if(issue)await client.query('DELETE FROM recoveries WHERE id<>$1 AND (ref=$2 OR (member=$3 AND digest IS NOT NULL))',[id,ref,member]);
      await client.query('INSERT INTO moderation(action,target) VALUES($1,$2)',[issue?'Issued recovery code':'Closed recovery request',member]);
      return {code,ref,member};
    });
  }
  app.post('/api/recovery/reset',route(async(req,res)=>{
    if(limited(req,res))return;
    const code=String(req.body.code||'').replace(/[\s-]/g,'').toUpperCase();
    const {password}=req.body;
    const username=String(req.body.username||'').trim().toLowerCase();
    const invalid=()=>res.status(400).json({error:'Invalid, expired or already used code.'});
    if(!/^[A-F0-9]{20}$/.test(code))return invalid();
    if(typeof password!=='string'||password.trim().length<8||password.length>128)
      return res.status(400).json({error:'Use 8–128 characters for your password.'});
    const digest=hash(code);
    const [target]=await query('SELECT member FROM recoveries WHERE digest=$1 AND expires>now()',digest);
    if(!target)return invalid();
    const salt=random(),secret=salt+':'+(await derive(password,salt,64)).toString('hex');
    const id=target.member;
    let result;
    try{
      result=await transaction(async client=>{
        const [account]=(await client.query('SELECT username FROM members WHERE id=$1 AND NOT banned FOR UPDATE',[id])).rows;
        if(!account)return;
        const valid=await client.query('SELECT id FROM recoveries WHERE member=$1 AND digest=$2 AND expires>clock_timestamp() FOR UPDATE',[id,digest]);
        if(!valid.rows.length)return;
        if(!account.username&&!/^[a-z0-9_.]{3,30}$/.test(username))return {needsUsername:true};
        const login=account.username||username;
        await client.query('UPDATE members SET username=$2,password_hash=$3,login_hash=NULL WHERE id=$1',[id,login,secret]);
        await client.query('DELETE FROM recoveries WHERE member=$1',[id]);
        const keys=(await client.query('DELETE FROM social_sessions WHERE member=$1 RETURNING token',[id])).rows;
        await client.query("INSERT INTO moderation(action,target) VALUES('Password reset',$1)",[id]);
        return {login,keys};
      });
    }catch(e){
      if(e.code==='23505')return res.status(409).json({error:'Username taken. Choose another.'});
      throw e;
    }
    if(!result)return invalid();
    if(result.needsUsername)return res.status(400).json({error:'This older profile needs a username. Use 3–30 letters, digits, dots or underscores.'});
    for(const [key,g] of grants)if(g.member===id)grants.delete(key);
    for(const ws of wss.clients)if(result.keys.some(k=>k.token===ws.sessionKey))ws.close(1008,'Password reset');
    res.json({username:result.login});
  }));
  return {init,decide};
};
