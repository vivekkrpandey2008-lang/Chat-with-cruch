const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const WebSocket = require('ws');
const { Pool } = require('pg');

const app = express();
const local = process.argv.includes('--local');
app.use('/node_modules/@shayxo.dev/liquidglass', express.static(path.join(__dirname,'node_modules/@shayxo.dev/liquidglass')));
app.get(['/','/home','/chats','/profile','/profile/instagram'], (req,res)=>res.sendFile(path.join(__dirname,'index.html')));
for (const page of ['privacy', 'data-deletion', 'forgot']) {
  app.get('/'+page, (req,res) => res.sendFile(path.join(__dirname,page+'.html')));
}
for(const file of ['ui-kit.js','ui-kit.css','Glasmio-LICENSE.txt','forgot.js','policy.css','index.html','silk.webp','app.js','bg.js','liquid-glass.js','glass.js','style.css','social.js','social.css']){
  app.get('/'+file,(req,res)=>res.sendFile(path.join(__dirname,file)));
}

const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// ---------- database ----------
const pool = local
  ? new (require('@electric-sql/pglite').PGlite)(path.join(__dirname,'.local-db'))
  : new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : false,
  connectionTimeoutMillis: 8000, // DB na mile to hang hone ke bajay error do
  statement_timeout: 15000,
  max: 5,
});
if(!local) pool.on('error', (e) => console.error('DB pool error:', e.message));

// Debug: browser mein  <aapki-site>/health  kholo
app.get('/health', async (req, res) => {
  const out = { server: 'ok', hasDatabaseUrl: !!process.env.DATABASE_URL };
  try {
    const t = Date.now();
    await pool.query('SELECT 1');
    out.db = 'ok';
    out.dbMs = Date.now() - t;
    const m = await pool.query('SELECT COUNT(*)::int AS n, COALESCE(SUM(length(ciphertext)),0)::bigint AS bytes FROM messages');
    out.messages = m.rows[0].n;
    out.messagesMB = Math.round(Number(m.rows[0].bytes) / 1048576);
  } catch (e) {
    out.db = 'FAILED';
    out.error = e.message;
  }
  res.json(out);
});

const initSocial = require('./social-api')(app,pool,wss);
async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rooms (
      code TEXT PRIMARY KEY,
      slot1_device TEXT,
      slot2_device TEXT,
      created_at TIMESTAMPTZ DEFAULT now()
    );
  `);
  await pool.query(`ALTER TABLE rooms ADD COLUMN IF NOT EXISTS slot1_name TEXT;`);
  await pool.query(`ALTER TABLE rooms ADD COLUMN IF NOT EXISTS slot2_name TEXT;`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS messages (
      id SERIAL PRIMARY KEY,
      code TEXT NOT NULL,
      sender_slot INTEGER NOT NULL,
      iv TEXT NOT NULL,
      ciphertext TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT now()
    );
  `);

  await pool.query(`CREATE INDEX IF NOT EXISTS idx_messages_code ON messages(code);`);
  await initSocial();
  console.log('Database ready.');
}


// ---------- helpers ----------
const CODE_RE = /^#[a-z0-9_]{2,24}$/;

function normalizeCode(raw) {
  let c = String(raw || '').trim().toLowerCase();
  if (c && !c.startsWith('#')) c = '#' + c;
  return c;
}

function send(ws, obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

// In-memory bookkeeping of who is currently connected for each code.
const liveSockets = new Map(); // code -> { 1: ws|null, 2: ws|null }

function registerLive(code, slot, ws) {
  if (!liveSockets.has(code)) liveSockets.set(code, { 1: null, 2: null });
  liveSockets.get(code)[slot] = ws;
}
function unregisterLive(code, slot, ws) {
  const entry = liveSockets.get(code);
  if (entry && entry[slot] === ws) entry[slot] = null;
}
function getPeerSocket(code, slot) {
  const entry = liveSockets.get(code);
  if (!entry) return null;
  return slot === 1 ? entry[2] : entry[1];
}
function isPeerOnline(code, slot) {
  const entry = liveSockets.get(code);
  if (!entry) return false;
  return slot === 1 ? !!entry[2] : !!entry[1];
}

// Claim slot 1 or 2 for this device on this code, saving/updating its display name.
async function claimSlot(code, deviceId, name, member) {
  const claim = async client => {
    let res = await client.query('SELECT * FROM rooms WHERE code = $1 FOR UPDATE', [code]);

    if (res.rows.length === 0) {
      await client.query(
        'INSERT INTO rooms (code, slot1_device, slot1_name) VALUES ($1, $2, $3)',
        [code, deviceId, name]
      );

      return { slot: 1 };
    }

    const room = res.rows[0];
    const owners=(await client.query('SELECT slot,member FROM room_members WHERE code=$1',[code])).rows;
    const active=owners.find(row=>row.member===member);
    if(active)return {slot:active.slot};
    if (room.slot1_device === deviceId && !owners.some(row=>row.slot===1)) {
      await client.query('UPDATE rooms SET slot1_name = $1 WHERE code = $2', [name, code]);

      return { slot: 1 };
    }
    if (room.slot2_device === deviceId && !owners.some(row=>row.slot===2)) {
      await client.query('UPDATE rooms SET slot2_name = $1 WHERE code = $2', [name, code]);

      return { slot: 2 };
    }
    if (!room.slot1_device) {
      await client.query('UPDATE rooms SET slot1_device = $1, slot1_name = $2 WHERE code = $3', [deviceId, name, code]);

      return { slot: 1 };
    }
    if (!room.slot2_device) {
      await client.query('UPDATE rooms SET slot2_device = $1, slot2_name = $2 WHERE code = $3', [deviceId, name, code]);

      return { slot: 2 };
    }


    return { slot: null };
  };
  if(local) return pool.transaction(claim);
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const result=await claim(client);
    await client.query('COMMIT');
    return result;
  }catch(e){
    await client.query('ROLLBACK');
    throw e;
  }finally{client.release()}
}

async function getRoomNames(code) {
  const res = await pool.query('SELECT slot1_name, slot2_name FROM rooms WHERE code = $1', [code]);
  if (res.rows.length === 0) return { 1: null, 2: null };
  return { 1: res.rows[0].slot1_name, 2: res.rows[0].slot2_name };
}

async function fetchMessages(code,member) {
  const res = await pool.query(
    'SELECT * FROM (SELECT id, sender_slot, iv, ciphertext, created_at FROM messages WHERE code = $1 AND id > COALESCE((SELECT max(cleared_through) FROM room_members WHERE code=$1 AND member=$2),0) ORDER BY created_at DESC, id DESC LIMIT 30) t ORDER BY created_at ASC, id ASC',
    [code,member]
  );
  return res.rows.map((m) => ({
    id: m.id,
    slot: m.sender_slot,
    iv: m.iv,
    ct: m.ciphertext,
    at: m.created_at,
  }));
}

// ---------- websocket protocol ----------
wss.on('connection', (ws,req) => {
  ws.code = null;
  ws.slot = null;
  ws.deviceId = null;
  ws.name = null;

  ws.on('message', async (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch (e) {
      return;
    }

    if (msg.type === 'enter') {
      const code = normalizeCode(msg.code);
      const deviceId = String(msg.deviceId || '').slice(0, 80);
      const name = String(msg.name || '').trim().slice(0, 30) || 'Anonymous';

      if (!CODE_RE.test(code)) {
        send(ws, { type: 'error', message: 'Code # ke saath likho, jaise #love79 (3-20 letters/numbers).' });
        return;
      }
      if (!deviceId) {
        send(ws, { type: 'error', message: 'Device pehchan nahi ho payi. Page reload karo.' });
        return;
      }

      try {
        const member=await app.locals.chatSession(req,ws);
        if(!member || ws.readyState!==WebSocket.OPEN)return ws.close(1008,'Sign in first');
        const { slot } = await claimSlot(code, deviceId, name, member);
        if (!slot) {
          send(ws, { type: 'error', message: 'Ye code pehle hi do logo ke beech use ho raha hai.' });
          return;
        }
        await app.locals.trackRoom(req,code,slot);
        ws.code = code;
        ws.slot = slot;
        ws.deviceId = deviceId;
        ws.name = name;
        registerLive(code, slot, ws);

        const names = await getRoomNames(code);
        const peerName = slot === 1 ? names[2] : names[1];
        const messages = await fetchMessages(code,member);

        send(ws, {
          type: 'entered',
          code,
          slot,
          peerOnline: isPeerOnline(code, slot),
          peerName: peerName || null,
          myName: name,
          messages,
        });

        const peer = getPeerSocket(code, slot);
        send(peer, { type: 'peer-status', online: true, name });
      } catch (e) {
        console.error(e);
        send(ws, { type: 'error', message: 'Kuch galat ho gaya, dobara try karo.' });
      }
      return;
    }

    if (!ws.code) return; // must 'enter' before anything else

    // Voice/video call signaling (WebRTC): server sirf peer tak relay karta hai
    if (typeof msg.type === 'string' && msg.type.startsWith('call-')) {
      const allowed = ['call-offer', 'call-answer', 'call-ice', 'call-end', 'call-reject'];
      if (!allowed.includes(msg.type)) return;
      const peer = getPeerSocket(ws.code, ws.slot);
      if (!peer) {
        if (msg.type === 'call-offer') send(ws, { type: 'call-unavailable' });
        return;
      }
      send(peer, { type: msg.type, video: !!msg.video, sdp: msg.sdp, candidate: msg.candidate, reason: msg.reason });
      return;
    }

    if (msg.type === 'message') {
      try {
        const ins = await pool.query(
          'INSERT INTO messages (code, sender_slot, iv, ciphertext) VALUES ($1,$2,$3,$4) RETURNING id',
          [ws.code, ws.slot, msg.iv, msg.ct]
        );
        const id = ins.rows[0].id;

        send(ws, { type: 'message-ack', tempId: msg.tempId, id });

        const peer = getPeerSocket(ws.code, ws.slot);
        send(peer, { type: 'chat', id, slot: ws.slot, iv: msg.iv, ct: msg.ct });
      } catch (e) {
        console.error('message save failed', e.message);
        send(ws, { type: 'error', message: 'Message save nahi ho paya.' });
      }
      return;
    }

    if (msg.type === 'image') {
      try {
        const ins = await pool.query(
          'INSERT INTO messages (code, sender_slot, iv, ciphertext) VALUES ($1,$2,$3,$4) RETURNING id',
          [ws.code, ws.slot, msg.iv, msg.ct]
        );
        const id = ins.rows[0].id;

        send(ws, { type: 'image-ack', tempId: msg.tempId, id });

        const peer = getPeerSocket(ws.code, ws.slot);
        send(peer, { type: 'image', id, slot: ws.slot, iv: msg.iv, ct: msg.ct });
      } catch (e) {
        console.error('image save failed', e.message);
        send(ws, { type: 'error', message: 'Image save nahi ho paya.' });
      }
      return;
    }

    if (msg.type === 'edit-message') {
      const id=Number(msg.id); if(!id || !msg.iv || !msg.ct) return;
      try {
        const upd=await pool.query("UPDATE messages SET iv=$1, ciphertext=$2 WHERE id=$3 AND code=$4 AND sender_slot=$5 AND created_at >= now() - interval '15 minutes' RETURNING id",[msg.iv,msg.ct,id,ws.code,ws.slot]);
        if(upd.rows.length){ const packet={type:'message-edited',id,iv:msg.iv,ct:msg.ct}; send(ws,packet); send(getPeerSocket(ws.code,ws.slot),packet); }
        else send(ws,{type:'error',message:'Message edit ka 15-minute time khatam ho gaya ya message nahi mila.'});
      } catch(e){ console.error('edit-message failed:',e.message); send(ws,{type:'error',message:'Message edit nahi ho paya.'}); }
      return;
    }

    if (msg.type === 'delete-message') {
      const id = Number(msg.id);
      if (!id) return;
      try {
        const del = await pool.query(
          'DELETE FROM messages WHERE id = $1 AND code = $2 AND sender_slot = $3 RETURNING id',
          [id, ws.code, ws.slot]
        );
        if (del.rows.length > 0) {
          send(ws, { type: 'message-deleted', id });
          const peer = getPeerSocket(ws.code, ws.slot);
          send(peer, { type: 'message-deleted', id });
        }
      } catch (e) {
        console.error('delete-message failed', e.message);
      }
      return;
    }
  });

  ws.on('close', () => {
    if (!ws.code) return;
    unregisterLive(ws.code, ws.slot, ws);
    const peer = getPeerSocket(ws.code, ws.slot);
    send(peer, { type: 'peer-status', online: false });
  });
});

const PORT = process.env.PORT || 3000;
initDb().then(()=>{
  server.listen(PORT,local?'127.0.0.1':'0.0.0.0',()=>console.log('Chat server running on port', PORT));
}).catch(e=>{console.error('DB init failed:',e.message);process.exitCode=1});
