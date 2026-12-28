'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
let Pool;

const PORT = Number(process.env.PORT || 10000);
const DATABASE_URL = process.env.DATABASE_URL;
const POSTAL_BASE_URL = (process.env.POSTAL_BASE_URL || '').replace(/\/$/, '');
const POSTAL_SERVER_API_KEY = process.env.POSTAL_SERVER_API_KEY;
const BREVO_API_KEY = process.env.BREVO_API_KEY;
const BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email';
const NEXAMAIL_API_KEY = process.env.NEXAMAIL_API_KEY;
const NEXAMAIL_WEBHOOK_SECRET = process.env.NEXAMAIL_WEBHOOK_SECRET;
const NEXAMAIL_ADMIN_KEY = process.env.NEXAMAIL_ADMIN_KEY;
const DEFAULT_FROM = process.env.EMAIL_FROM;
const DEFAULT_FROM_NAME = process.env.EMAIL_FROM_NAME || 'NexaMarket';
let pool = null;
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const safeEqual = (a,b) => { if (!a || !b) return false; const x=Buffer.from(a), y=Buffer.from(b); return x.length===y.length && crypto.timingSafeEqual(x,y); };
const json = (res,status,data) => { res.writeHead(status, {'content-type':'application/json; charset=utf-8','cache-control':'no-store'}); res.end(JSON.stringify(data)); };
async function body(req, max=256*1024) { const chunks=[]; let size=0; for await (const c of req) { size+=c.length; if(size>max) throw Object.assign(new Error('Request too large'),{status:413}); chunks.push(c); } try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return null;} }
async function migrate() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS nexamail_messages (
      id uuid PRIMARY KEY, idempotency_key varchar(200) UNIQUE, recipient text NOT NULL,
      sender text NOT NULL, subject text NOT NULL, text_body text, html_body text,
      tag varchar(80), status varchar(24) NOT NULL DEFAULT 'queued',
      attempts integer NOT NULL DEFAULT 0, next_attempt_at timestamptz NOT NULL DEFAULT now(),
      postal_message_id text, provider_message_id text, provider_response jsonb, last_error text,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
      sent_at timestamptz, delivered_at timestamptz
    );
    ALTER TABLE nexamail_messages ADD COLUMN IF NOT EXISTS provider_message_id text;
    CREATE INDEX IF NOT EXISTS nexamail_queue_idx ON nexamail_messages(status,next_attempt_at) WHERE status IN ('queued','retrying');
    CREATE INDEX IF NOT EXISTS nexamail_created_idx ON nexamail_messages(created_at DESC);
    CREATE TABLE IF NOT EXISTS nexamail_events (
      id bigserial PRIMARY KEY, message_id uuid REFERENCES nexamail_messages(id) ON DELETE SET NULL,
      event_type text NOT NULL, payload jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS nexamail_events_message_id_idx ON nexamail_events(message_id);
    ALTER TABLE nexamail_messages ENABLE ROW LEVEL SECURITY;
    ALTER TABLE nexamail_events ENABLE ROW LEVEL SECURITY;
  `);
}
function authorized(req, expected) { return safeEqual(req.headers.authorization?.replace(/^Bearer\s+/i,''), expected); }
function emailValid(s) { return typeof s==='string' && s.length<=254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s); }
function postalEventStatus(payload) { const event=String(payload?.event||payload?.type||payload?.status||'').toLowerCase(); if(event.includes('fail')||event.includes('bounce')) return 'failed'; if(event.includes('delay')) return 'delayed'; if(event.includes('held')) return 'held'; if(event.includes('sent')||event==='delivered'||event==='sent') return 'delivered'; return null; }
async function sendViaPostal(message) {
  if(!POSTAL_BASE_URL || !POSTAL_SERVER_API_KEY) throw new Error('Postal transport is not configured');
  const response=await fetch(POSTAL_BASE_URL+'/api/v1/send/message',{method:'POST',headers:{'content-type':'application/json','X-Server-API-Key':POSTAL_SERVER_API_KEY},body:JSON.stringify({to:[message.recipient],from:message.sender,subject:message.subject,plain_body:message.text_body||undefined,html_body:message.html_body||undefined,tag:message.tag||'nexamail'}) ,signal:AbortSignal.timeout(20000)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok || data.status==='error') throw new Error('Postal rejected message: '+(data.message||response.status));
  return data.data || data;
}
function parseSender(sender) {
  const match = String(sender || '').match(/^(.*?)<([^<>]+)>$/);
  const email = (match ? match[2] : String(sender || '')).trim();
  const name = (match?.[1] || DEFAULT_FROM_NAME).trim().replace(/^['"]|['"]$/g, '') || DEFAULT_FROM_NAME;
  if (!emailValid(email)) throw new Error('Brevo sender is missing or invalid');
  return { name, email };
}
async function sendViaBrevo(message) {
  if (!BREVO_API_KEY) throw new Error('Brevo transport is not configured');
  const sender = parseSender(message.sender);
  const payload = {
    sender,
    to: [{ email: message.recipient }],
    subject: message.subject,
    ...(message.html_body ? { htmlContent: message.html_body } : { textContent: message.text_body || '' }),
    tags: [String(message.tag || 'nexamail').slice(0, 50)]
  };
  const response = await fetch(BREVO_API_URL, {
    method: 'POST',
    headers: { 'accept': 'application/json', 'api-key': BREVO_API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.messageId) {
    const detail = data.message || data.code || ('HTTP ' + response.status);
    throw new Error('Brevo rejected message: ' + String(detail).slice(0, 300));
  }
  return data;
}
async function sendMessage(message) {
  if (BREVO_API_KEY) return { provider: 'brevo', result: await sendViaBrevo(message) };
  if (POSTAL_BASE_URL && POSTAL_SERVER_API_KEY) return { provider: 'postal', result: await sendViaPostal(message) };
  throw new Error('No email delivery transport is configured');
}
async function worker() {
  if(!pool || (!BREVO_API_KEY && (!POSTAL_BASE_URL || !POSTAL_SERVER_API_KEY))) return;
  await pool.query("UPDATE nexamail_messages SET status='retrying',next_attempt_at=now(),last_error='Recovered after interrupted send attempt',updated_at=now() WHERE status='sending' AND updated_at < now()-interval '2 minutes'");
  const client=await pool.connect(); let row;
  try { await client.query('BEGIN'); const q=await client.query("SELECT * FROM nexamail_messages WHERE status IN ('queued','retrying') AND next_attempt_at<=now() ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1"); row=q.rows[0]; if(!row){await client.query('COMMIT');return;} await client.query("UPDATE nexamail_messages SET status='sending',attempts=attempts+1,updated_at=now() WHERE id=$1",[row.id]); await client.query('COMMIT'); }
  catch(e){await client.query('ROLLBACK');throw e;} finally{client.release();}
  try {
    const delivery=await sendMessage(row); const result=delivery.result; const messageId=result.messageId||result.message_id||null;
    await pool.query("UPDATE nexamail_messages SET status='sent',postal_message_id=CASE WHEN $2='postal' THEN $3 ELSE postal_message_id END,provider_message_id=$3,provider_response=$4,updated_at=now(),sent_at=now(),last_error=NULL WHERE id=$1",[row.id,delivery.provider,messageId,result]);
    await pool.query("INSERT INTO nexamail_events(message_id,event_type,payload) VALUES($1,$2,$3)",[row.id,'accepted_by_'+delivery.provider,result]);
  } catch(e) {
    const attempts=row.attempts+1, terminal=attempts>=6;
    await pool.query("UPDATE nexamail_messages SET status=$2,next_attempt_at=now()+($3::text||' seconds')::interval,last_error=$4,updated_at=now() WHERE id=$1",[row.id,terminal?'failed':'retrying',Math.min(3600,30*Math.pow(2,attempts-1)),String(e.message).slice(0,500)]);
    await pool.query("INSERT INTO nexamail_events(message_id,event_type,payload) VALUES($1,'transport_error',$2)",[row.id,{attempts,error:String(e.message).slice(0,300)}]);
  }
}
async function handle(req,res) {
  const url=new URL(req.url,'http://localhost');
  if(req.method==='GET' && url.pathname==='/healthz') return json(res,pool?200:503,{service:'nexamail',status:pool?'ok':'database_not_configured',transport:BREVO_API_KEY?'brevo_configured':(POSTAL_BASE_URL&&POSTAL_SERVER_API_KEY?'postal_configured':'not_configured')});
  if(req.method==='GET' && url.pathname==='/') { res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'}); return res.end('<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><title>NexaMail</title><style>body{font:16px system-ui;background:#101827;color:#f8fafc;max-width:760px;margin:8vh auto;padding:24px}main{background:#1e293b;padding:28px;border-radius:18px}h1{color:#fff}p{line-height:1.6;color:#cbd5e1}code{color:#93c5fd}</style><main><h1>NexaMail</h1><p>NexaMarket transactional email service.</p><p>API: <code>/v1/messages</code> · Health: <code>/healthz</code></p><p>Delivery transport: Brevo transactional email. Message acceptance and delivery status are tracked separately.</p></main></html>'); }
  const postalWebhookMatch=url.pathname.match(/^\/webhooks\/postal\/([A-Za-z0-9_-]{32,})$/);
  if(req.method==='POST' && postalWebhookMatch) {
    if(!NEXAMAIL_WEBHOOK_SECRET || !safeEqual(postalWebhookMatch[1],NEXAMAIL_WEBHOOK_SECRET)) return json(res,401,{error:'unauthorized'});
    const payload=await body(req); if(!payload) return json(res,400,{error:'invalid_json'});
    const type=String(payload.event||payload.type||payload.status||'postal_event').slice(0,100);
    const postalId=payload.message_id||payload.message?.message_id||payload.original_message?.message_id||null;
    const client=await pool.connect(); try { await client.query('BEGIN'); const found=postalId?await client.query('SELECT id FROM nexamail_messages WHERE postal_message_id=$1 FOR UPDATE',[postalId]):{rows:[]}; const id=found.rows[0]?.id||null; await client.query('INSERT INTO nexamail_events(message_id,event_type,payload) VALUES($1,$2,$3)',[id,type,payload]); const status=postalEventStatus(payload); if(id && status) await client.query('UPDATE nexamail_messages SET status=$2,delivered_at=CASE WHEN $2=$3 THEN now() ELSE delivered_at END,updated_at=now() WHERE id=$1',[id,status,'delivered']); await client.query('COMMIT'); } catch(e){await client.query('ROLLBACK');throw e;} finally{client.release();} return json(res,200,{received:true});
  }
  if(req.method==='POST' && url.pathname==='/v1/messages') {
    if(!NEXAMAIL_API_KEY || !authorized(req,NEXAMAIL_API_KEY)) return json(res,401,{error:'unauthorized'});
    const data=await body(req); if(!data) return json(res,400,{error:'invalid_json'});
    if(!emailValid(data.to) || typeof data.subject!=='string' || !data.subject.trim() || data.subject.length>200 || !(typeof data.text==='string' || typeof data.html==='string')) return json(res,422,{error:'invalid_message'});
    if(data.text?.length>100000 || data.html?.length>200000) return json(res,413,{error:'content_too_large'});
    const sender=data.from||DEFAULT_FROM; if(!sender || !emailValid(sender.match(/<([^>]+)>/)?.[1]||sender)) return json(res,422,{error:'sender_not_configured'});
    const id=crypto.randomUUID(), idem=req.headers['idempotency-key']?.slice(0,200)||null;
    try { const result=await pool.query("INSERT INTO nexamail_messages(id,idempotency_key,recipient,sender,subject,text_body,html_body,tag) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(idempotency_key) DO NOTHING RETURNING id,status,created_at",[id,idem,data.to,sender,data.subject.trim(),data.text||null,data.html||null,String(data.tag||'transactional').slice(0,80)]); if(!result.rowCount && idem){const existing=await pool.query('SELECT id,status,created_at FROM nexamail_messages WHERE idempotency_key=$1',[idem]);return json(res,202,{message_id:existing.rows[0].id,status:existing.rows[0].status,idempotent_replay:true});} return json(res,202,{message_id:id,status:'queued'}); } catch(e){return json(res,500,{error:'message_enqueue_failed'});}
  }
  const match=url.pathname.match(/^\/v1\/messages\/([0-9a-f-]{36})$/i);
  if(req.method==='GET' && match) { if(!NEXAMAIL_API_KEY || !authorized(req,NEXAMAIL_API_KEY)) return json(res,401,{error:'unauthorized'}); const q=await pool.query('SELECT id,status,subject,created_at,updated_at,sent_at,delivered_at,last_error FROM nexamail_messages WHERE id=$1',[match[1]]); return q.rowCount?json(res,200,q.rows[0]):json(res,404,{error:'not_found'}); }
  if(req.method==='GET' && url.pathname==='/admin/health') { if(!NEXAMAIL_ADMIN_KEY || !authorized(req,NEXAMAIL_ADMIN_KEY)) return json(res,401,{error:'unauthorized'}); return json(res,200,{service:'nexamail',status:pool?'ok':'database_not_configured',database:pool?'connected':'disconnected',provider:BREVO_API_KEY?'brevo':(POSTAL_BASE_URL&&POSTAL_SERVER_API_KEY?'postal':'not_configured'),brevo:BREVO_API_KEY?'configured':'not_configured',postal:POSTAL_BASE_URL&&POSTAL_SERVER_API_KEY?'configured':'not_configured',queueWorker:pool&&(BREVO_API_KEY||(POSTAL_BASE_URL&&POSTAL_SERVER_API_KEY))?'active':'paused'}); }
  if(req.method==='GET' && url.pathname==='/admin') { if(!NEXAMAIL_ADMIN_KEY || !authorized(req,NEXAMAIL_ADMIN_KEY)) return json(res,401,{error:'unauthorized'}); const limit=Math.min(100,Math.max(1,Number(url.searchParams.get('limit')||50))); const offset=Math.max(0,Number(url.searchParams.get('offset')||0)); const q=await pool.query("SELECT status,count(*)::int AS count FROM nexamail_messages GROUP BY status ORDER BY status"); const recent=await pool.query('SELECT id,recipient,subject,status,attempts,created_at,updated_at,sent_at,delivered_at,last_error FROM nexamail_messages ORDER BY created_at DESC LIMIT $1 OFFSET $2',[limit,offset]); const total=await pool.query('SELECT count(*)::int AS count FROM nexamail_messages'); return json(res,200,{summary:q.rows,recent:recent.rows,total:total.rows[0].count,limit,offset}); }
  const retryMatch=url.pathname.startsWith('/admin/messages/') ? url.pathname.match(/^\/admin\/messages\/([0-9a-f-]{36})\/retry$/i) : null;
  if(req.method==='POST' && retryMatch) { if(!NEXAMAIL_ADMIN_KEY || !authorized(req,NEXAMAIL_ADMIN_KEY)) return json(res,401,{error:'unauthorized'}); const result=await pool.query("UPDATE nexamail_messages SET status='retrying',attempts=0,next_attempt_at=now(),last_error=NULL,updated_at=now() WHERE id=$1 AND status='failed' RETURNING id,status",[retryMatch[1]]); if(!result.rowCount) return json(res,409,{error:'message_not_retryable'}); await pool.query("INSERT INTO nexamail_events(message_id,event_type,payload) VALUES($1,'admin_retry_requested',$2)",[retryMatch[1],{source:'admin_console'}]); return json(res,202,{message_id:retryMatch[1],status:'retrying'}); }
  return json(res,404,{error:'not_found'});
}
async function main(){ if(!DATABASE_URL) throw new Error('DATABASE_URL is required'); ({ Pool } = require('pg')); pool = new Pool({ connectionString: DATABASE_URL, ssl: process.env.PGSSLMODE === 'disable' ? false : { rejectUnauthorized: false }, max: 5 }); await migrate(); const server=http.createServer((req,res)=>handle(req,res).catch(e=>{console.error('request_failed',e.message);if(!res.headersSent)json(res,e.status||500,{error:e.status?'request_failed':'internal_error'});})); server.listen(PORT,'0.0.0.0',()=>console.log('NexaMail listening on '+PORT)); setInterval(()=>worker().catch(e=>console.error('worker_failed',e.message)),2000).unref(); }
if(require.main===module) main().catch(e=>{console.error('startup_failed',e.message);process.exit(1);});
module.exports={emailValid,safeEqual,postalEventStatus,parseSender,sendViaBrevo};
