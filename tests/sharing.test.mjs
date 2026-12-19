import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../worker/index.js';

const migration=readFileSync(new URL('../migrations/0001_boards.sql',import.meta.url),'utf8');
function setup(t){
  const sqlite=new DatabaseSync(':memory:');
  t.after(()=>sqlite.close());
  sqlite.exec(migration);
  const db={prepare(sql){return {bind(...args){return {first:async()=>sqlite.prepare(sql).get(...args)??null};}};}};
  const sample={title:'図鑑',ranks:[{id:'s',name:'好き',color:'#e3a0b1',items:[{id:'i',name:'雲'}]}],unranked:[{id:'t',name:'月'}]};
  async function call(path,method='GET',body,ownerToken,extra={}){
    const headers={'Content-Type':'application/json',...extra};
    if(ownerToken)headers.Authorization='Bearer '+ownerToken;
    const req=new Request('https://tier.example'+path,{method,headers,body:body!==undefined?JSON.stringify(body):undefined});
    const res=await worker.fetch(req,{DB:db,ASSETS:{fetch:()=>new Response('SPA')}});
    const result= res.status===204||res.headers.get('content-type')?.includes('json')!==true?null:await res.json();
    return {status:res.status,result,res};
  }
  async function create(mode){const out=await call('/api/boards','POST',{board:sample,mode});assert.equal(out.status,201);return out.result;}
  return {sqlite,call,sample,create};
}

test('share URL identifies this board, owner credential is private, order survives',async t=>{
  const {sqlite,call,create,sample}=setup(t);
  const b=await create();assert.match(b.id,/^[0-9a-f]{32}$/);assert.equal(b.mode,'view');assert.match(b.ownerToken,/^[0-9a-f]{64}$/);assert.equal(b.isOwner,true);
  assert.notEqual(sqlite.prepare('select owner_hash from boards').get().owner_hash,b.ownerToken);
  const path='/api/boards/'+b.id;
  const read=await call(path);assert.equal(read.status,200);assert.deepEqual(read.result,{id:b.id,mode:'view',version:1,board:sample,isOwner:false});assert.equal(read.res.headers.get('cache-control'),'no-store');
  assert.equal((await call(path,'GET',undefined,b.ownerToken)).result.isOwner,true);
  assert.equal((await call('/t/'+b.id)).status,200);
});

test('only the creator controls sharing; a second browser saves in edit mode; locking takes effect on the same URL',async t=>{
  const {call,create,sample}=setup(t), b=await create(), path='/api/boards/'+b.id,payload={...sample,title:'星空'};
  assert.equal((await call(path,'PUT',{board:payload,version:1})).status,403);
  assert.equal((await call(path,'PATCH',{mode:'edit',version:1})).status,403);
  const ownerSave=await call(path,'PUT',{board:payload,version:1},b.ownerToken);assert.equal(ownerSave.result.version,2);
  const mode=await call(path,'PATCH',{mode:'edit',version:2},b.ownerToken);assert.equal(mode.result.version,3);assert.equal(mode.result.mode,'edit');
  const edit=await call(path,'PUT',{board:{...sample,title:'星'},version:3});assert.equal(edit.result.version,4);assert.equal(edit.result.isOwner,false);assert.equal(edit.result.board.title,'星');
  assert.equal((await call(path,'PUT',{board:payload,version:3},b.ownerToken)).status,409);
  assert.equal((await call(path,'DELETE',{version:4})).status,403);
  assert.equal((await call(path,'PATCH',{mode:'view',version:4},b.ownerToken)).status,200);
  assert.equal((await call(path,'PUT',{board:payload,version:5})).status,403);
  assert.equal((await call(path,'DELETE',{version:5},b.ownerToken)).status,204);assert.equal((await call(path)).status,404);
});

test('cross-origin writes rejected; validates shapes and persists only intended data',async t=>{
  const {call,sample}=setup(t), path='/api/boards';
  assert.equal((await call(path,'POST',{board:sample},null,{origin:'https://elsewhere.test'})).status,403);
  assert.equal((await call(path,'POST',{board:sample},null,{'content-type':'text/plain'})).status,415);
  assert.equal((await call(path,'POST',{board:{...sample,title:'  '}})).status,422);
  assert.equal((await call(path,'POST',{board:{...sample,unranked:[{id:'i',name:'重複'}]}})).status,422);
  assert.equal((await call(path,'POST',{board:{...sample,ranks:[{...sample.ranks[0],color:'invalid'}]}})).status,422);
  assert.equal((await call(path,'POST',{board:sample,note:'あ'.repeat(110000)})).status,413);
  const withExtra={...sample,theme:'black',privateState:'ignore',unranked:[{...sample.unranked[0],ownerToken:'ignore'}]};
  assert.deepEqual((await call(path,'POST',{board:withExtra})).result.board,sample);
});

test('one board owner cannot change another board settings and no shared list is exposed',async t=>{
  const {call,create}=setup(t), a=await create(),b=await create();
  assert.equal((await call('/api/boards/'+b.id,'PATCH',{mode:'edit',version:1},a.ownerToken)).status,403);
  assert.equal((await call('/api/boards')).status,405);
  assert.equal((await call('/api/boards/unknown')).status,404);
});
