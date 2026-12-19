// D1 stores a board snapshot, not browser settings. An owner's management
// credential is returned once, never embedded in a share URL, and stored hashed.
const BODY_LIMIT = 256 * 1024;
const MAX_ITEMS = 2000;
const MAX_RANKS = 100;
const boardPath = /^\/api\/boards\/([a-f0-9]{32})$/;
const utf8 = new TextEncoder();
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
const random = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const digest = async value => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', utf8.encode(value))));
const validMode = mode => mode === 'view' || mode === 'edit';
const validVersion = value => Number.isSafeInteger(value) && value >= 1;
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const validName = value => typeof value === 'string' && value.trim() !== '' && value.length <= 500;
const INVALID = Symbol('invalid');
class HttpError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}
function fail(status, code) { throw new HttpError(status, code); }
function json(body, status = 200, headers = {}) {
  return Response.json(body, {status, headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer', ...headers}});
}

async function readBody(req) {
  if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') fail(415,'json_required');
  if (Number(req.headers.get('content-length')) > BODY_LIMIT) fail(413,'too_large');
  const reader = req.body?.getReader();
  if (!reader) fail(400,'invalid_json');
  let size = 0;
  const chunks = [];
  try {
    for (;;) {
      const {value,done} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > BODY_LIMIT) { await reader.cancel().catch(()=>{}); fail(413,'too_large'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const value of chunks) {bytes.set(value, at); at += value.byteLength;}
  let payload;
  try { payload = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(bytes)); } catch { fail(400,'invalid_json'); }
  if (!object(payload)) fail(400,'invalid_json');
  return payload;
}

// Whitelist only fields that belong to the shareable list, deliberately
// leaving local state, owner credentials, and any extra properties behind.
function snapshot(b) {
  if (!object(b) || !validName(b.title) || !Array.isArray(b.ranks) || b.ranks.length > MAX_RANKS || !Array.isArray(b.unranked)) fail(422,'invalid_board');
  const ids = new Set();
  function ident(x) {
    if (!object(x) || typeof x.id !== 'string' || x.id.length < 1 || x.id.length > 128 || ids.has(x.id) || !validName(x.name)) throw INVALID;
    ids.add(x.id);
    return {id:x.id, name:x.name};
  }
  let count = 0;
  function items(xs) {
    if (!Array.isArray(xs) || (count += xs.length) > MAX_ITEMS) throw INVALID;
    return xs.map(ident);
  }
  try {
    const ranks = b.ranks.map(r => {
      const base=ident(r);
      if (typeof r.color!=='string' || !/^#[0-9a-fA-F]{6}$/.test(r.color)) throw INVALID;
      return {...base,color:r.color,items:items(r.items)};
    });
    return JSON.stringify({title:b.title, ranks, unranked:items(b.unranked)});
  } catch (e) { if (e===INVALID) fail(422,'invalid_board'); throw e; }
}

function output(row) {
  return {id:row.id,mode:row.mode,version:row.version,board:JSON.parse(row.snapshot),isOwner:row.is_owner===1};
}
async function ownerHash(req) {
  const a=req.headers.get('Authorization');
  if (!a) return ''; // No stored hashes have zero length.
  const match = /^Bearer ([0-9a-f]{64})$/i.exec(a);
  if (!match) fail(401,'invalid_owner_token');
  return digest(match[1]);
}
const fields='id, mode, version, snapshot, (owner_hash = ?) AS is_owner';

async function handle(req, env) {
  const url=new URL(req.url), path=url.pathname;
  if (!path.startsWith('/api/')) return env.ASSETS.fetch(req);
  const collection=path==='/api/boards', id=boardPath.exec(path)?.[1];
  if (!collection && !id) fail(404,'not_found');
  const method=req.method;
  const allowed=collection?['POST']:['GET','PUT','PATCH','DELETE'];
  if (!allowed.includes(method)) return json({error:'method_not_allowed'},405,{Allow:allowed.join(', ')});
  if (method!=='GET') {
    const origin=req.headers.get('origin');
    if ((origin && origin!==url.origin) || req.headers.get('sec-fetch-site')==='cross-site') fail(403,'cross_origin');
  }
  if (!env.DB) fail(503,'database_unavailable');
  const db=env.DB;
  if (collection) {
    const {board,mode='view'}=await readBody(req);
    if (!validMode(mode)) fail(422,'invalid_mode');
    const value=snapshot(board), ownerToken=random(32), hash=await digest(ownerToken), newId=random(16);
    const row=await db.prepare('INSERT INTO boards (id,owner_hash,mode,snapshot) VALUES(?,?,?,?) RETURNING '+fields).bind(newId,hash,mode,value,hash).first();
    return json({...output(row),ownerToken},201,{Location:'/api/boards/'+newId});
  }
  const hash=await ownerHash(req);
  const current=await db.prepare('SELECT '+fields+' FROM boards WHERE id=?').bind(hash,id).first();
  if (!current) fail(404,'not_found');
  if (method==='GET') return json(output(current));
  const hasOwner=current.is_owner===1;
  if (!hasOwner && (method!=='PUT' || current.mode!=='edit')) fail(403,'forbidden');
  const input=await readBody(req);
  if (!validVersion(input.version)) fail(422,'version_required');
  if (input.version!==current.version) fail(409,'version_conflict');
  // Permission and version are rechecked atomically at write time, including
  // races against the owner revoking editing while another client is saving.
  if (method==='DELETE') {
    const deleted=await db.prepare('DELETE FROM boards WHERE id=? AND version=? AND owner_hash=? RETURNING id').bind(id,input.version,hash).first();
    if (!deleted) fail(409,'version_conflict');
    return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});
  }
  let updated;
  if (method==='PATCH') {
    if (!validMode(input.mode)) fail(422,'invalid_mode');
    updated=await db.prepare('UPDATE boards SET mode=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND version=? AND owner_hash=? RETURNING '+fields).bind(input.mode,id,input.version,hash,hash).first();
  } else {
    const value=snapshot(input.board);
    updated=await db.prepare("UPDATE boards SET snapshot=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND version=? AND (owner_hash=? OR mode='edit') RETURNING "+fields).bind(value,id,input.version,hash,hash).first();
  }
  if (!updated) fail(409,'version_conflict');
  return json(output(updated));
}
export default {
  async fetch(req,env) {
    try {return await handle(req,env);} catch(e) {
      if (e instanceof HttpError) return json({error:e.code},e.status);
      // Do not log content, credentials, or private share URLs.
      return json({error:'server_error'},500);
    }
  }
};
