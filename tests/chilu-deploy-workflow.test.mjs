import {strict as assert} from 'node:assert';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {verifyRelease,exactHome} from '../.github/scripts/chilu-release-check.mjs';

const wf = readFileSync(new URL('../.github/workflows/deploy-chilu-dev.yml', import.meta.url), 'utf8');
const extract = marker => {
  const start = "<<'" + marker + "'\n";
  const end = '\n          ' + marker + '\n';
  assert.equal(wf.split(start).length, 2, 'exactly one source here-doc: ' + marker);
  assert.equal(wf.split(end).length, 2, 'exactly one closing marker: ' + marker);
  return wf.split(start)[1].split(end)[0].replace(/^ {10}/gm, '');
};
const preflight = extract('CHILU_PREFLIGHT');
const verifyWorkflow = readFileSync(new URL('../.github/workflows/verify-chilu-dev.yml', import.meta.url), 'utf8');
const app = preflight.match(/host = '([^']+)\.chilu\.dev', worker = '([^']+)'/)?.[2];
assert.ok(['plot','tier-table'].includes(app));
const isPlot = app === 'plot';
const host = app + '.chilu.dev';
const account = 'b'.repeat(32);
const db = '12345678-1234-1234-1234-123456789012';
const zone = 'f'.repeat(32);
const wid = 'c'.repeat(32);
const domainId = 'd'.repeat(32);
const env = {
  DESTINATION_ACCOUNT_ID:account, EXPECTED_ACCOUNT_ID:account, DESTINATION_STORAGE_ID:db,
  EXPECTED_STORAGE_ID:db, EXPECTED_D1_NAME:app+'-db', EXPECTED_WORKER_ID:'NEW',
  CLOUDFLARE_API_TOKEN:'MOCK-NOT-A-REAL-TOKEN', RELEASE_OPERATION:'preflight',
  PLOT_WORKSPACE_ID:'workspace', EXPECTED_WORKSPACE_ID:'workspace',
};
const z = {id:zone,name:'chilu.dev',status:'active',account:{id:account}};
const domain = {id:domainId,hostname:host,service:app,environment:'production',zone_id:zone,zone_name:'chilu.dev',enabled:true,previews_enabled:false};
const worker = {id:wid,name:app,references:{domains:[{id:domainId,hostname:host,zone_id:zone}],dispatch_namespace_outbounds:[],durable_objects:[],queues:[],workers:[]}};
const bindings = {bindings:[{name:'DB',type:'d1',database_id:db},{name:'ASSETS',type:'assets'}]};
const paginated = new Set(['zone','allZones','hostDomains','serviceDomains','workers','dns','wild']);
const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor;
// Only the opaque provider metadata key is substituted in the in-memory
// fixture. The real immutable account/zone/Worker/record pins remain exact.
const managedAccount='7f8c51064926b430c21ea0198dd7782b', managedZone='acf425b3fd4eca77ab7871dc6b473ad7', managedWorker='584d991eb98c4c7cb5bef905501a43c6', managedDnsId='008f8d19fba14177cc9cf252d27bff73';
const providerHash='1450b2c47da500eb236b1af62f412dcd2dd5e09f52fbf011eeaa72b489b434b2', mockProviderKey='synthetic_provider_only';
const mockProviderHash=createHash('sha256').update(JSON.stringify([mockProviderKey])).digest('hex');
for (const pin of [managedAccount,managedZone,managedWorker,managedDnsId,providerHash]) assert.equal(preflight.split(pin).length,2);
const execute = new AsyncFunction('process','fetch','writeFileSync','readdirSync','createHash',
  preflight.replace(providerHash,mockProviderHash).replace(/^import .*;\n/gm,''));
function context() {
  return {e:{...env},answers:{zone:[structuredClone(z)],allZones:[structuredClone(z)],db:{uuid:db,name:env.EXPECTED_D1_NAME},
    hostDomains:[],serviceDomains:[],workers:[],dns:[],wild:[],routes:[],settings:structuredClone(bindings),
    subdomain:{enabled:false,previews_enabled:false}}, override:{},pending:false,extraMigration:false,missingWorkspace:false,querySuccess:true,blocked:false,requests:[]};
}
function existing(c) {
  c.e.EXPECTED_WORKER_ID=wid;
  c.answers.hostDomains=[structuredClone(domain)];
  c.answers.serviceDomains=[structuredClone(domain)];
  c.answers.workers=[structuredClone(worker)];
}
function managed(c) {
  c.e.DESTINATION_ACCOUNT_ID=c.e.EXPECTED_ACCOUNT_ID=managedAccount;
  c.e.EXPECTED_WORKER_ID=managedWorker;
  c.answers.zone=c.answers.allZones=[{...z,id:managedZone,account:{id:managedAccount}}];
  const d={...domain,zone_id:managedZone};
  c.answers.hostDomains=[structuredClone(d)];
  c.answers.serviceDomains=[structuredClone(d)];
  c.answers.workers=[{...structuredClone(worker),id:managedWorker,references:{...worker.references,domains:[{id:domainId,hostname:host,zone_id:managedZone}]}}];
  const rec={id:managedDnsId,name:host,type:'AAAA',content:'100::',proxied:true,proxiable:true,ttl:1,
    meta:{read_only:true,[mockProviderKey]:'synthetic-value'}};
  c.answers.dns=[structuredClone(rec)];c.answers.dnsDirect=structuredClone(rec);
}
function keyFor(url) {
  const p=url.pathname;
  if(p.endsWith('/zones')) return url.searchParams.has('name')?'zone':'allZones';
  if(p.endsWith('/workers/domains')) return url.searchParams.has('hostname')?'hostDomains':'serviceDomains';
  if(p.endsWith('/workers/workers')) return 'workers';
  if(p.endsWith('/dns_records')) return url.searchParams.get('name.exact')==='*.chilu.dev'?'wild':'dns';
  if(p.endsWith('/dns_records/'+managedDnsId)) return 'dnsDirect';
  if(p.endsWith('/workers/routes')) return 'routes';
  if(p.endsWith('/settings')) return 'settings';
  if(p.endsWith('/subdomain')) return 'subdomain';
  if(p.endsWith('/query')) return 'query';
  if(p.includes('/d1/database/')) return 'db';
  assert.fail('Unexpected mock path: '+p);
}
async function attempt(change) {
  const c=context();change?.(c);let cfg;
  const fetch=async (path,init={})=>{
    const url=new URL(path);
    assert.equal(url.origin,'https://api.cloudflare.com');
    const k=keyFor(url); c.requests.push(k);
    let result=c.answers[k];
    if(k==='query'){
      assert.equal(init.method,'POST');
      const q=JSON.parse(init.body);
      assert.ok(['SELECT name FROM d1_migrations','SELECT id FROM workspaces WHERE id = ?'].includes(q.sql),'only fixed SELECT queries permitted');
      const rows=q.sql.includes('workspaces')?(c.missingWorkspace?[]:[{id:'workspace'}]):c.pending?[]:c.extraMigration?[{name:'0001.sql'},{name:'foreign.sql'}]:[{name:'0001.sql'}];
      result=[{success:c.querySuccess,results:rows}];
    }else assert.ok(init.method===undefined || init.method==='GET');
    let body={success:!c.blocked,errors:[],result};
    if(paginated.has(k)) body.result_info={page:1,count:result.length,per_page:100,total_count:result.length,total_pages:result.length?1:0};
    if(c.override[k]) body=c.override[k](body);
    return {ok:!c.blocked,status:c.blocked?403:200,json:async()=>body};
  };
  const action=()=>execute({env:c.e},fetch,(path,value)=>{assert.equal(path,'wrangler.chilu-dev.json');cfg=JSON.parse(value)},()=>['0001.sql'],createHash);
  return {c,action,config:()=>cfg};
}
async function allow(name, change) {
  await test(name, async()=>{const a=await attempt(change);await a.action();assert.equal(a.config().d1_databases[0].database_id,db);assert.equal(a.config().routes[0].pattern,host);assert.equal(a.config().workers_dev,false);assert.ok(a.c.requests.includes('hostDomains')&&a.c.requests.includes('serviceDomains'));});
}
async function deny(name, change) {
  await test(name,async()=>{const a=await attempt(change);await assert.rejects(a.action());assert.equal(a.config(),undefined,'no deploy config on failed check');});
}

// Exact sanitized response shapes from the destination account; no record contents are logged.
const inventory = b => ({...b,errors:null,messages:null,result_info:{page:1,per_page:100,count:b.result.length,total_count:b.result.length}});
const domains = b => ({...inventory(b),result_info:{page:1,per_page:b.result.length,count:b.result.length,total_count:b.result.length}});
await allow('observed fourteen-worker and zero-domain API envelopes',c=>{
  c.answers.workers=Array.from({length:14},(_,i)=>({id:String(i+1).padStart(32,'0'),name:'other-'+i}));
  c.override.workers=inventory;c.override.hostDomains=domains;c.override.serviceDomains=domains;
});
await allow('new API envelope preserves existing domain and Worker pins',c=>{existing(c);c.override.workers=inventory;c.override.hostDomains=domains;c.override.serviceDomains=domains;});
for (const key of ['zone','db','dns','wild','routes']) await deny('null Workers envelope forbidden at '+key,c=>c.override[key]=b=>({...b,errors:null,messages:null}));
for (const alter of [
  b=>({...b,success:false}), b=>({...b,errors:[{code:1}]}), b=>({...b,messages:['warning']}),
  b=>{delete b.errors;return b}, b=>{delete b.messages;return b}, b=>{delete b.result;return b},
  b=>({...b,result:null}), b=>{delete b.result_info;return b},
  b=>({...b,result_info:{...b.result_info,next_page_token:'more'}}),
  b=>({...b,result_info:{...b.result_info,next_page_token:null}}),
  b=>({...b,result_info:{...b.result_info,has_more:true}}),
  b=>({...b,result_info:Object.assign([],{...b.result_info})}),
  b=>({...b,result_info:{...b.result_info,page:2}}), b=>({...b,result_info:{...b.result_info,per_page:-1}}),
  b=>({...b,result_info:{...b.result_info,total_pages:null}}), b=>({...b,result_info:{...b.result_info,total_pages:2}}),
  b=>({...b,result_info:{...b.result_info,total_count:1}}), b=>({...b,result_info:{...b.result_info,count:1}}),
  b=>({...b,result_info:{...b.result_info,next_cursor:'next'}}), b=>({...b,result_info:{...b.result_info,cursors:{after:'next'}}}),
]) await deny('reject corrupted Workers-domain observation '+String(alter),c=>c.override.hostDomains=b=>alter(domains(b)));
await deny('zero per_page never accepted for a nonempty domain list',c=>{existing(c);c.override.hostDomains=b=>{b=domains(b);b.result_info.per_page=0;return b}});
await deny('Workers inventory did not report zero per_page',c=>c.override.workers=b=>({...inventory(b),result_info:{page:1,per_page:0,count:0,total_count:0}}));

await allow('new independently verified destination',()=>{});
await allow('existing identity, bindings, aliases and previews verified',existing);
await allow('publish with exact applied schema and workspace',c=>c.e.RELEASE_OPERATION='publish');
await deny('missing account pin',c=>delete c.e.EXPECTED_ACCOUNT_ID);
await deny('wrong storage pin',c=>c.e.EXPECTED_STORAGE_ID='wrong');
await deny('wrong database API name',c=>c.answers.db.name='wrong-app');
await deny('old account',c=>c.e.DESTINATION_ACCOUNT_ID=c.e.EXPECTED_ACCOUNT_ID='e8e79c1a939bb7254e5f5f210626ddef');
await deny('missing token',c=>delete c.e.CLOUDFLARE_API_TOKEN);
await deny('HTTP 403',c=>c.blocked=true);
await deny('truthy non-boolean API success',c=>c.override.zone=b=>({...b,success:'true'}));
await deny('API errors even with success true',c=>c.override.zone=b=>({...b,errors:[{code:1}]}));
await deny('missing errors field',c=>c.override.zone=b=>{delete b.errors;return b;});
await deny('null list result',c=>c.override.zone=b=>({...b,result:null}));
await deny('wrong zone account',c=>c.answers.zone[0].account.id='wrong');
for(const field of ['page','count','total_count','per_page','total_pages']) {
  await deny('missing pagination '+field,c=>c.override.hostDomains=b=>{delete b.result_info[field];return b});
}
await deny('second page',c=>c.override.hostDomains=b=>({...b,result_info:{...b.result_info,page:2}}));
await deny('truncated page',c=>c.override.hostDomains=b=>({...b,result_info:{...b.result_info,total_count:1}}));
await deny('more pages',c=>c.override.hostDomains=b=>({...b,result_info:{...b.result_info,total_pages:2}}));
await deny('count mismatch',c=>c.override.hostDomains=b=>({...b,result_info:{...b.result_info,count:1}}));
await deny('next cursor',c=>c.override.hostDomains=b=>({...b,result_info:{...b.result_info,cursor:'next'}}));
await deny('previous cursor',c=>c.override.dns=b=>({...b,result_info:{...b.result_info,prev_cursor:'prev'}}));
await deny('entire pagination missing',c=>c.override.workers=b=>{delete b.result_info;return b});
await deny('existing Worker without a pin',c=>{existing(c);delete c.e.EXPECTED_WORKER_ID;});
await deny('expected NEW but existing name',c=>{existing(c);c.e.EXPECTED_WORKER_ID='NEW';});
await deny('existing identity pin mismatch',c=>{existing(c);c.e.EXPECTED_WORKER_ID='a'.repeat(32)});
await deny('worker name inventory missing',c=>c.answers.workers=[{id:wid}]);
await deny('duplicate worker names',c=>{existing(c);c.answers.workers.push({...worker,id:'a'.repeat(32)})});
await deny('host belongs to different service',c=>{existing(c);c.answers.hostDomains[0].service='other'});
await deny('additional service custom domain alias',c=>{existing(c);c.answers.serviceDomains.push({...domain,hostname:'legacy.chilu.dev',id:'a'.repeat(32)})});
await deny('hostname/service IDs differ',c=>{existing(c);c.answers.serviceDomains[0].id='a'.repeat(32)});
await deny('service domain list missing host',c=>{existing(c);c.answers.serviceDomains=[]});
await deny('domain enabled is missing',c=>{existing(c);delete c.answers.hostDomains[0].enabled});
await deny('domain enabled string',c=>{existing(c);c.answers.hostDomains[0].enabled='true'});
await deny('domain disabled',c=>{existing(c);c.answers.hostDomains[0].enabled=false});
await deny('another environment',c=>{existing(c);c.answers.hostDomains[0].environment='preview'});
await deny('domain preview enabled',c=>{existing(c);c.answers.hostDomains[0].previews_enabled=true});
await deny('unexpected reference dependency',c=>{existing(c);c.answers.workers[0].references.workers=[{name:'foreign'}]});
await deny('worker references missing',c=>{existing(c);delete c.answers.workers[0].references});
await deny('existing wrong DB binding',c=>{existing(c);c.answers.settings.bindings[0].database_id='wrong'});
await deny('existing ambiguous DB binding IDs',c=>{existing(c);c.answers.settings.bindings[0].id='other'});
await deny('additional data binding',c=>{existing(c);c.answers.settings.bindings.push({name:'OTHER',type:'kv_namespace'})});
await deny('workers.dev enabled',c=>{existing(c);c.answers.subdomain.enabled=true});
await deny('previews unknown',c=>{existing(c);delete c.answers.subdomain.previews_enabled});
await deny('extra account zone',c=>{existing(c);c.answers.allZones.push({...z,id:'a'.repeat(32),name:'other.dev'})});
await deny('explicit DNS record',c=>c.answers.dns=[{name:host,type:'CNAME'}]);
await test('existing verified provider-managed DNS allows only exact read-only list and direct proofs',async()=>{
  const a=await attempt(managed);await a.action();assert.equal(a.config().account_id,managedAccount);
  assert.equal(a.config().routes[0].pattern,host);assert.equal(a.config().d1_databases[0].database_id,db);
  assert.equal(a.c.requests.filter(k=>k==='dnsDirect').length,1);
  assert.ok(!a.c.requests.includes('wild')&&!a.c.requests.includes('query'));
});
await allow('established exact managed DNS permits publish schema SELECT only',c=>{managed(c);c.e.RELEASE_OPERATION='publish';});
for(const [label,change] of [
  ['unverified account',c=>{c.e.DESTINATION_ACCOUNT_ID=c.e.EXPECTED_ACCOUNT_ID=account;c.answers.zone[0].account.id=account;}],
  ['unverified zone',c=>{c.answers.zone[0].id=zone;c.answers.hostDomains[0].zone_id=zone;c.answers.serviceDomains[0].zone_id=zone;c.answers.workers[0].references.domains[0].zone_id=zone;}],
  ['unverified Worker',c=>{c.e.EXPECTED_WORKER_ID=wid;c.answers.workers[0].id=wid;}],
  ['NEW Worker',c=>{c.e.EXPECTED_WORKER_ID='NEW';c.answers.workers=[];c.answers.hostDomains=[];c.answers.serviceDomains=[];}],
  ['no existing domain',c=>{c.answers.hostDomains=[];c.answers.serviceDomains=[];c.answers.workers[0].references.domains=[];}],
  ['unrelated record ID',c=>c.answers.dns[0].id='1'.repeat(32)],
  ['extra record',c=>c.answers.dns.push({...c.answers.dns[0],id:'1'.repeat(32)})],
  ['ordinary AAAA',c=>c.answers.dns[0].content='2001:db8::1'],
  ['wrong record name',c=>c.answers.dns[0].name='other.chilu.dev'],
  ['wrong type',c=>c.answers.dns[0].type='CNAME'],
  ['not proxied',c=>c.answers.dns[0].proxied=false],
  ['not proxiable',c=>c.answers.dns[0].proxiable=false],
  ['wrong TTL',c=>c.answers.dns[0].ttl=60],
  ['locked field appears',c=>c.answers.dns[0].locked=false],
  ['no metadata',c=>delete c.answers.dns[0].meta],
  ['not provider-read-only',c=>c.answers.dns[0].meta.read_only=false],
  ['unknown provider key',c=>c.answers.dns[0].meta={read_only:true,other:'x'}],
  ['routing metadata',c=>c.answers.dns[0].meta={read_only:true,shadowed_by:'x'}],
  ['extra metadata',c=>c.answers.dns[0].meta.extra='x'],
  ['non-string opaque metadata',c=>c.answers.dns[0].meta[mockProviderKey]=true],
  ['direct result missing',c=>c.answers.dnsDirect=null],
  ['direct identity mismatch',c=>c.answers.dnsDirect.id='1'.repeat(32)],
  ['direct core mismatch',c=>c.answers.dnsDirect.content='2001:db8::1'],
  ['direct locked field',c=>c.answers.dnsDirect.locked=false],
  ['direct metadata changed',c=>c.answers.dnsDirect.meta[mockProviderKey]='changed'],
  ['direct metadata missing',c=>delete c.answers.dnsDirect.meta],
  ['direct API errors',c=>c.override.dnsDirect=b=>({...b,errors:[{code:1}]})],
  ['foreign normal route',c=>c.answers.routes=[{pattern:host+'/*',script:'foreign'}]],
  ['migration not authorized by managed DNS exception',c=>c.e.RELEASE_OPERATION='migrate'],
]) await deny('provider-managed DNS rejects '+label,c=>{managed(c);change(c);});

await deny('wildcard DNS',c=>c.answers.wild=[{name:'*.chilu.dev',type:'A'}]);
await deny('foreign route intercepts target',c=>c.answers.routes=[{pattern:'https://*.chilu.dev/*',script:'foreign'}]);
await deny('same Worker legacy ordinary route',c=>c.answers.routes=[{pattern:'legacy.chilu.dev/*',script:app}]);
await deny('same Worker target ordinary route',c=>c.answers.routes=[{pattern:host+'/*',script:app}]);
await deny('malformed route pattern',c=>c.answers.routes=[{pattern:'https://',script:'other'}]);
await deny('explicit no-script exclusion intercepts target',c=>c.answers.routes=[{pattern:host+'/*',script:null}]);
await deny('publish missing migration',c=>{c.e.RELEASE_OPERATION='publish';c.pending=true});
await deny('publish unexpected extra migration',c=>{c.e.RELEASE_OPERATION='publish';c.extraMigration=true});
await deny('publish query success not boolean',c=>{c.e.RELEASE_OPERATION='publish';c.querySuccess='true'});
if(isPlot){
  await deny('workspace pin missing',c=>delete c.e.EXPECTED_WORKSPACE_ID);
  await deny('workspace pin mismatch',c=>c.e.EXPECTED_WORKSPACE_ID='another');
  await deny('publish missing workspace',c=>{c.e.RELEASE_OPERATION='publish';c.missingWorkspace=true});
}
await test('actual workflow shell syntax / separated write operation guards',()=>{
  const steps=[...wf.matchAll(/^ {6}- name: ([^\n]+)\n((?:^(?! {6}- )[^\n]*\n)*)/gm)].map(m=>({name:m[1],raw:m[2]}));
  const get=name=>steps.find(s=>s.name.includes(name))?.raw;
  const migrate=get('Record recovery'),publish=get('Publish Worker'),guard=get('Verify the destination'),verify=get('Verify published');
  assert.match(wf,/default: preflight/);assert.match(guard,/cat > "\$RUNNER_TEMP\/chilu-preflight\.mjs"/);
  assert.match(migrate,/if: inputs\.operation == 'migrate'/); assert.match(publish,/if: inputs\.operation == 'publish'/);
  assert.match(verify,/if: inputs\.operation == 'publish'/);
  assert.match(verify,/node \.github\/scripts\/chilu-release-check\.mjs dist/);
  assert.ok(migrate.indexOf('time-travel info')<migrate.indexOf('migrations apply'));
  const driftGuard='node "$RUNNER_TEMP/chilu-preflight.mjs"';
  assert.ok(migrate.lastIndexOf(driftGuard)>migrate.indexOf('time-travel info')&&migrate.lastIndexOf(driftGuard)<migrate.indexOf('migrations apply'));
  assert.ok(publish.indexOf(driftGuard)>=0&&publish.indexOf(driftGuard)<publish.indexOf('deploy --config'));
  assert.ok(!migrate.includes(' deploy ')&&!publish.includes('migrations apply')&&!wf.includes('time-travel restore'));
  assert.ok(wf.indexOf('--dry-run')<wf.indexOf('Record recovery bookmark'));
  for(const m of wf.matchAll(/^ {8}run: \|\n((?:^ {10}[^\n]*\n)+)/gm)){
    const shell=m[1].replace(/^ {10}/gm,'');
    const parsed=spawnSync('bash',['-n'],{input:shell,encoding:'utf8'});
    assert.equal(parsed.status,0,parsed.stderr);
  }
});
await test('standalone verify workflow is fixed-target and contains no deploy or Cloudflare credentials',()=>{
  assert.match(verifyWorkflow,/workflow_dispatch:/);
  assert.match(verifyWorkflow,/permissions:\n  contents: read/);
  assert.match(verifyWorkflow,/if: github\.ref == 'refs\/heads\/main'/);
  assert.match(verifyWorkflow,/ref: 32945c8b4c9338a698966de633e9ccb7276c77aa/);
  assert.match(verifyWorkflow,/node \.github\/scripts\/chilu-release-check\.mjs release-source\/dist/);
  assert.equal([...verifyWorkflow.matchAll(/persist-credentials: false/g)].length,2);
  assert.ok(!/\b(?:secrets|wrangler|account_id|storage_id|operation|inputs|api_token)\b/i.test(verifyWorkflow));
  assert.ok(!verifyWorkflow.includes('workflow_run:'));
});
const fixedAssetPaths=['/favicon.svg','/assets/app.js','/assets/app.css','/brand.svg','/ui-jp.woff'];
const baseHtml='<!doctype html><html><head><title>Tier表</title><link rel="icon" href="/favicon.svg"><link rel="stylesheet" href="/assets/app.css"><script type="module" src="/assets/app.js"></script></head><body>x<noscript>JavaScript</noscript></body></html>\n';
const compatIconPaths=["/favicon.ico?v=efd7fb2ef0","/favicon-efd7fb2ef0-16.png","/favicon-efd7fb2ef0-32.png","/favicon-efd7fb2ef0-64.png","/favicon-efd7fb2ef0-128.png","/apple-touch-icon.png?v=efd7fb2ef0","/favicon.ico","/apple-touch-icon.png"];
const compatHtml=baseHtml.replace('<link rel="icon" href="/favicon.svg">',"<link rel=\"icon\" href=\"/favicon.svg\"><link rel=\"icon\" type=\"image/x-icon\" sizes=\"16x16 32x32 48x48\" href=\"/favicon.ico?v=efd7fb2ef0\"><link rel=\"icon\" type=\"image/png\" sizes=\"16x16\" href=\"/favicon-efd7fb2ef0-16.png\"><link rel=\"icon\" type=\"image/png\" sizes=\"32x32\" href=\"/favicon-efd7fb2ef0-32.png\"><link rel=\"icon\" type=\"image/png\" sizes=\"64x64\" href=\"/favicon-efd7fb2ef0-64.png\"><link rel=\"icon\" type=\"image/png\" sizes=\"128x128\" href=\"/favicon-efd7fb2ef0-128.png\"><link rel=\"apple-touch-icon\" sizes=\"180x180\" href=\"/apple-touch-icon.png?v=efd7fb2ef0\">");
const iconType=path=>path.split('?')[0].endsWith('.ico')?'image/x-icon':'image/png';
const missingBoard='/api/boards/'+'a'.repeat(32);
const networkError = code => Object.assign(new TypeError('fetch failed'),{cause:{code}});
function releaseContext() {
  return {html:baseHtml,live:baseHtml,apiStatus:404,homeStatus:200,badAsset:'',apiType:'application/json',
    requests:[],sleeps:[],clock:0,summary:'',faults:{},elapsed:{},cancels:0,badMime:''};
}
function prepareRelease(change) {
  const c=releaseContext();change?.(c);
  const read=(path,encoding)=>path==='dist/index.html'?c.html:Buffer.from('valid-'+path);
  const response=(status,type,text,raw)=>({status,ok:status>=200&&status<300,headers:new Headers({'content-type':type}),
    text:async()=>text,arrayBuffer:async()=>raw,body:{cancel:async()=>{c.cancels++}}});
  const fetcher=async (path,options)=>{
    const u=new URL(path);assert.equal(u.origin,'https://tier-table.chilu.dev');
    assert.equal(options.method,'GET');assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');assert.ok(options.signal);
    const request=u.pathname+u.search;c.requests.push(request);c.clock+=c.elapsed[request]??0;
    const f=c.faults[request]?.shift();
    if(f?.error)throw f.error;
    if(f?.status)return response(f.status,'text/plain','transient',Buffer.from('transient'));
    if(u.pathname==='/'){
      const r=response(c.homeStatus,'text/html',c.live);
      if(f?.bodyError)r.text=async()=>{throw f.bodyError};
      return r;
    }
    if(u.pathname===missingBoard)return response(c.apiStatus,c.apiType,'{}');
    assert.ok(fixedAssetPaths.includes(request)||compatIconPaths.includes(request));
    const raw=Buffer.from(c.badAsset===request?'wrong bytes':'valid-dist'+u.pathname);
    const type=compatIconPaths.includes(request)?iconType(request):'application/octet-stream';
    const r=response(200,c.badMime===request?'text/html':type,'',raw);
    if(f?.bodyError)r.arrayBuffer=async()=>{throw f.bodyError};
    return r;
  };
  const action=()=>verifyRelease({distRoot:'dist',summary:'mock-summary',fetcher,readFile:read,
    appendFile:(p,s)=>{assert.equal(p,'mock-summary');c.summary+=s},sleep:async ms=>{c.sleeps.push(ms);c.clock+=ms},
    now:()=>c.clock,makeId:()=> 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'});
  return {c,action};
}
async function runRelease(change) {
  const a=prepareRelease(change);await a.action();return a.c.summary;
}
await test('publish automated smoke compares exact root, all fixed build assets, favicon and read-only D1 API',async()=>{
  const a=prepareRelease();let r=await a.action();assert.equal(r.retries,0);assert.equal(r.hadPinnedBeacon,false);
  assert.match(a.c.summary,/Automated checks passed/);
  assert.deepEqual(a.c.requests,['/',...fixedAssetPaths,missingBoard]);
});
await test('compatibility favicon release checks exact fixed physical links, bytes and MIME including bare fallbacks',async()=>{
  const a=prepareRelease(c=>{c.html=c.live=compatHtml});
  await a.action();assert.deepEqual(a.c.requests,['/',...fixedAssetPaths,...compatIconPaths,missingBoard]);
});
await test('compatibility favicon release rejects incomplete or unapproved links',async()=>{
  const a=prepareRelease(c=>{c.html=c.live=compatHtml.replace('/favicon-efd7fb2ef0-16.png','/not-approved.png')});
  await assert.rejects(a.action(),/Unexpected trusted release build/);assert.deepEqual(a.c.requests,[]);
});
for(const href of compatIconPaths)await test('compatibility favicon rejects stale bytes or nonimage MIME '+href,async()=>{
  for(const field of ['badAsset','badMime']){
    const a=prepareRelease(c=>{c.html=c.live=compatHtml;c[field]=href});
    await assert.rejects(a.action(),/Published favicon status, content type, or bytes differ/);
    assert.equal(a.c.requests.filter(p=>p===href).length,1);assert.deepEqual(a.c.sleeps,[]);
  }
});
await test('publish rejects wrong title',async()=>{
  const a=prepareRelease(c=>c.live=c.live.replace('Tier表','wrong'));await assert.rejects(a.action());
  assert.deepEqual(a.c.requests,['/']);assert.deepEqual(a.c.sleeps,[]);
});
await test('publish rejects wrong favicon link',()=>assert.rejects(runRelease(c=>c.live=c.live.replace('/favicon.svg','/wrong.svg'))));
for(const asset of fixedAssetPaths)await test('publish refuses changed build asset '+asset,async()=>{
  const a=prepareRelease(c=>c.badAsset=asset);await assert.rejects(a.action());
  assert.equal(a.c.requests.filter(p=>p===asset).length,1);assert.deepEqual(a.c.sleeps,[]);
});
await test('publish rejects unknown module and classic script',async()=>{
  for(const tag of ['<script type="module" src="https://not-approved.test/a.js"></script>','<script>alert(1)</script>']){
    const a=prepareRelease(c=>c.live=c.live.replace('</body>',tag+'</body>'));await assert.rejects(a.action());
    assert.deepEqual(a.c.sleeps,[]);
  }
});
await test('publish rejects broken non-mutating D1 API read',async()=>{
  const a=prepareRelease(c=>c.apiStatus=500);await assert.rejects(a.action());assert.equal(a.c.requests.at(-1),missingBoard);
  assert.equal(a.c.requests.filter(p=>p===missingBoard).length,1);assert.deepEqual(a.c.sleeps,[]);
});
await test('publish rejects non-JSON board 404',async()=>{
  const a=prepareRelease(c=>c.apiType='text/html');await assert.rejects(a.action());assert.deepEqual(a.c.sleeps,[]);
});
for(const status of [400,401,403,404,429,500,501])await test('home HTTP '+status+' fails immediately without retry',async()=>{
  const a=prepareRelease(c=>c.homeStatus=status);await assert.rejects(a.action());assert.deepEqual(a.c.requests,['/']);assert.deepEqual(a.c.sleeps,[]);
});
await test('unrecognized network error, TLS failure, and redirect fail immediately',async()=>{
  for(const error of [networkError('CERT_HAS_EXPIRED'),new TypeError('unexpected redirect'),new Error('other')]){
    const a=prepareRelease(c=>c.faults['/']=[{error}]);await assert.rejects(a.action());assert.deepEqual(a.c.requests,['/']);assert.deepEqual(a.c.sleeps,[]);
  }
});
await test('ENOTFOUND and temporary DNS retry, then exact content required',async()=>{
  const a=prepareRelease(c=>c.faults['/']=[{error:networkError('ENOTFOUND')},{error:networkError('EAI_AGAIN')}]);
  const r=await a.action();assert.equal(r.retries,2);assert.deepEqual(a.c.sleeps,[1000,2000]);
  assert.equal(a.c.requests.filter(p=>p==='/').length,3);
});
for(const status of [502,503,504,520,521,522,523,524])await test('explicit transient HTTP '+status+' retries once',async()=>{
  const a=prepareRelease(c=>c.faults['/']=[{status}]);let r=await a.action();assert.equal(r.retries,1);assert.deepEqual(a.c.sleeps,[1000]);assert.equal(a.c.cancels,1);
});
await test('transient body read retries even after successful headers',async()=>{
  const a=prepareRelease(c=>c.faults['/assets/app.js']=[{bodyError:networkError('UND_ERR_SOCKET')}]);
  const r=await a.action();assert.equal(r.retries,1);assert.equal(a.c.requests.filter(p=>p==='/assets/app.js').length,2);
});
await test('retry cannot hide a subsequent 200 content mismatch',async()=>{
  const a=prepareRelease(c=>{c.faults['/']=[{status:503}];c.live=c.html.replace('Tier表','wrong')});await assert.rejects(a.action());
  assert.equal(a.c.requests.length,2);assert.deepEqual(a.c.sleeps,[1000]);
});
await test('retry limited to five total attempts on a target',async()=>{
  const a=prepareRelease(c=>c.faults['/']=Array.from({length:6},()=>({error:networkError('ENOTFOUND')})));await assert.rejects(a.action());
  assert.equal(a.c.requests.length,5);assert.deepEqual(a.c.sleeps,[1000,2000,4000,8000]);assert.equal(a.c.summary,'');
});
await test('global 60-second deadline prevents further requests even when each path recovers',async()=>{
  const a=prepareRelease(c=>{c.elapsed['/']=59000;c.faults['/']=[{status:503}]});await assert.rejects(a.action());
  assert.equal(a.c.requests.length,1);assert.deepEqual(a.c.sleeps,[]);
});
// Exact synthetic fixture for the observed Cloudflare tag. Production uses only its fixed token hash.
const fakeToken='0123456789abcdef0123456789abcdef', fakeHash=createHash('sha256').update(fakeToken).digest('hex');
const cfSrc='https://static.cloudflareinsights.com/beacon.min.js/vce701823e78c4301a35b7e07294d87301792088814092';
const cfSri='sha512-UKNk8GbxkABxKcXYuLkO16EleLGUkcvJWtpSNmExE0Too3ZaFAxTscNWEc1OdAv5/BikHawapSCaiD2XCmp+Bw==';
const cfTag='<script type="module" src="'+cfSrc+'" integrity="'+cfSri+'" crossorigin="anonymous" data-cf-beacon=\'{"version":"2024.11.0","token":"'+fakeToken+'","r":1,"spa":2}\'></script>';
const insertBeforeBody=(html,tag)=>html.replace('</body>',tag+'</body>');
await test('exact HTML check accepts absent beacon and only one exact pinned synthetic beacon',()=>{
  assert.equal(exactHome(baseHtml,baseHtml),false);
  assert.equal(exactHome(insertBeforeBody(baseHtml,cfTag+'\n'),baseHtml,fakeHash),true);
  // The synthetic token is not the site's production pin; live verification must reject it.
  assert.throws(()=>exactHome(insertBeforeBody(baseHtml,cfTag+'\n'),baseHtml));
  assert.throws(()=>exactHome(insertBeforeBody(baseHtml,cfTag),baseHtml,fakeHash),'missing observed final LF');
  assert.throws(()=>exactHome(baseHtml.replace('</head>',cfTag+'\n</head>'),baseHtml,fakeHash),'wrong observed position');
});
await test('pin does not permit unknown scripts, extra attributes, changed SRI/version/site token or HTML edits',()=>{
  const changed=[
    cfTag.replace(cfSrc,'https://other.example/beacon.min.js'),
    cfTag.replace(cfSrc,cfSrc+'-different'),
    cfTag.replace(cfSri,'sha512-invalid'),
    cfTag.replace(fakeToken,'a'.repeat(32)),
    cfTag.replace('2024.11.0','2024.12.0'),
    cfTag.replace('"r":1','"r":"1"'),
    cfTag.replace('"spa":2','"spa":false'),
    cfTag.replace('"spa":2','"spa":2,"token":"'+fakeToken+'"'),
    cfTag.replace('crossorigin="anonymous"','crossorigin="anonymous" defer'),
    cfTag.replace('type="module"','type="module" type="text/javascript"'),
    cfTag.replace('</script>','x</script>'),
    cfTag+cfTag,
    cfTag+'<script type="module" src="/unknown.js"></script>',
  ];
  for(const tag of changed)assert.throws(()=>exactHome(insertBeforeBody(baseHtml,tag+'\n'),baseHtml,fakeHash));
  assert.throws(()=>exactHome(insertBeforeBody(baseHtml,cfTag+'\n').replace('Tier表','wrong'),baseHtml,fakeHash));
});
