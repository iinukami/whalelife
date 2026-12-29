/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import assert from 'node:assert/strict';
import { hash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkAutonomy } from './autonomy-check.mjs';
import { checkSurf } from './surf-check.mjs';

const root = process.cwd(), stage = process.argv[2], scenario = basename(root);
assert.equal(process.platform,'darwin');
assert.equal(process.arch,'arm64');
assert.match(basename(dirname(root)),/^whale-mac-store-[a-zA-Z0-9]{6}$/);
assert(['fresh','manual','receipt'].includes(scenario));
assert(['start','restart'].includes(stage));
const read = f=>JSON.parse(readFileSync(f));
const sha = b=>hash('sha256',b);
const nativeFetch = globalThis.fetch;
const records = read('../records.json');
const ids = ['autonomy','surf'];
const row = (id,old)=>records.filter(x=>x.id===id)[old?0:1];
const report = {scenario,stage,version:read('package.json').version,pid:process.pid,downloads:[],actions:[],assertions:[],checks:0};
const expected = stage==='start' ? {} : read('expected.json');
const triggers = new Set();
const remote='https://raw.githubusercontent.com/iinukami/whalelife/main/market/';
const metadata = new Map([
  [remote+'official-releases.json',readFileSync('../candidate.json')],
  [remote+'catalog.json',readFileSync('market/catalog.json')]
]);
// Substitute only the unpublished registry and catalog. Package downloads go to GitHub.
globalThis.fetch=async(input,init)=>{
  const url = String(input?.url??input);
  if(metadata.has(url)) {
    if(url.endsWith('official-releases.json')) report.checks++;
    return new Response(metadata.get(url));
  }
  const asset=records.find(x=>x.assetUrl===url);
  if(asset) {
    report.downloads.push(asset.id+'@'+asset.version);
    const response=await nativeFetch(input,init);
    const next=response.headers.get('location');
    if(next && ['https://release-assets.githubusercontent.com','https://objects.githubusercontent.com'].includes(new URL(next,url).origin))
      triggers.add(new URL(next,url).href);
    return response;
  }
  if(triggers.delete(url)) return nativeFetch(input,init);
  throw Error('Unexpected request to '+new URL(url).hostname);
};
const config=read('config/config.json');
assert.equal(config.web.port,0);
assert.equal(config.web.host,'127.0.0.1');
const {boot}=await import(pathToFileURL(join(root,'core/index.ts')));
const app=await boot(root);
try {
  const addr=app.web.server.address();
  assert(addr.address==='127.0.0.1' && addr.port>1024 && addr.port!==9270);
  const origin='http://127.0.0.1:'+addr.port;
  let cookie='';
  async function request(path,body) {
    assert(path.startsWith('/') && !path.startsWith('//'));
    const response=await nativeFetch(origin+path,{
      method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(90000),
      headers:{origin,cookie,'content-type':'application/json'},redirect:'error'
    });
    const content=await response.text();
    assert.equal(response.status,200,path+' HTTP '+response.status+' '+content.slice(0,180));
    if(path==='/api/login')cookie=response.headers.get('set-cookie').split(';')[0];
    return JSON.parse(content);
  }
  await request('/api/login',{password:config.web.password});
  const card = async id=>(await request('/api/official-plugins')).plugins.find(k=>k.id===id);
  const check = async()=> (await request('/api/plugin-updates/check',{})).updates;
  const receipt = id=>existsSync('config/community-installs.json')
    ? read('config/community-installs.json').officialInstalls?.find(x=>x.id===id) : undefined;

  async function verify(id,r,manual=false) {
    const ctx={app,root,request,version:r.version};
    const probe=id==='surf'?checkSurf:checkAutonomy;
    if(!expected[id])expected[id]=await probe(ctx);
    await probe(ctx,expected[id]);
    const item=await card(id),record=app.runtime.records.get(id);
    assert(item.installed && item.enabled);
    assert.equal(item.installedVersion,r.version);
    assert.equal(item.recognized,!manual);
    assert.equal(record.status,'active');
    assert.equal(record.manifest.version,r.version);
    const pid=record.execution.pid;
    assert(pid>0 && pid!==process.pid);
    const rec=receipt(id);
    if(manual)assert(!rec);
    else {
      assert.equal(rec.version,r.version);
      assert.equal(rec.platform,process.platform);
      assert.equal(rec.arch,process.arch);
      assert.equal(rec.sha256,r.sha256);
      assert.equal(sha(readFileSync('.artifacts/official-packages/'+rec.sha256+'.wlpkg.gz')),r.sha256);
    }
    const inv=readFileSync('market/inventories/'+r.inventorySha256+'.json');
    assert.equal(sha(inv),r.inventorySha256);
    const {files}=JSON.parse(inv);
    assert.equal(files.length,r.fileCount);
    for(const file of files)assert.equal(sha(readFileSync(join(root,'plugins',id,file.path))),file.sha256,file.path);
    report.assertions.push({id,version:r.version,files:files.length,receipt:!!rec,pid,
      settings:expected[id].configSha256,toolsChecked:true,retained:true});
    return pid;
  }
  const startup=stage==='start', manual=scenario==='manual', upgrading=startup && scenario!=='fresh';
  const previous={},downloads=[];
  for(const id of ids) {
    const r=row(id,upgrading);
    if(startup && !manual) {
      const item=await card(id);
      assert.equal(item.action,'install',item.reason);
      assert.equal(item.version,r.version);
      const res=await request('/api/official-plugins/apply',{action:'install',id,version:r.version,planKey:item.planKey});
      assert.equal(res.ok,true);
      report.actions.push('install '+id+' '+r.version);
      downloads.push(id+'@'+r.version);
    }
    previous[id]=await verify(id,r,startup && manual);
  }
  if(startup) writeFileSync('expected.json',JSON.stringify(expected),{flag:'wx'});
  if(upgrading) {
    assert.deepEqual((await check()).map(k=>k.id).sort(),ids);
    for(const id of ids) {
      const o=row(id,true),n=row(id,false);
      const item=(await check()).find(k=>k.id===id);
      assert.equal(item.installedVersion,o.version);
      assert.equal(item.latestVersion,n.version);
      const intent={id,source:'official',version:n.version};
      const plan=await request('/api/plugin-updates/preview',intent);
      assert.equal(plan.action,'update',plan.reason);
      assert.equal(plan.version,n.version);
      const result=await request('/api/plugin-updates/apply',{...intent,planKey:plan.planKey});
      assert.equal(result.ok,true);
      report.actions.push('upgrade '+id+' '+o.version+' -> '+n.version);
      downloads.push(id+'@'+n.version);
      assert.notEqual(await verify(id,n),previous[id]);
    }
  }
  assert.deepEqual(await check(),[]);
  assert(report.checks>0);
  assert.deepEqual(report.downloads,downloads);
} finally {
  await app.close();
  assert.equal(app.web.server.listening,false);
  report.closed=true;
}
writeFileSync(stage+'.json',JSON.stringify(report),{flag:'wx'});
console.log(JSON.stringify(report));
