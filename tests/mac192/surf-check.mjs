/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import assert from 'node:assert/strict';
import {hash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

// Only use a disposable instance with synthetic settings. No URL or real query is submitted.
function running(app,version) {
  const addr=app.web.server.address();
  assert(addr.address==='127.0.0.1' && addr.port>0 && addr.port!==9270);
  const p=app.runtime.records.get('surf');
  assert.equal(p?.status,'active');
  assert.equal(p.manifest.version,version);
  assert(['0.1.1','0.1.2'].includes(version));
  assert(p.execution.pid>0 && p.execution.pid!==process.pid);
}

export async function probeSurf(app,version,expected={resultsLimit:7}) {
  running(app,version);
  const service=app.runtime.services.get('surf').value;
  const id=await app.sessions.current();
  assert(typeof id==='string' && id);
  async function invoke(name,args) {
    const r=await app.tools.call(name,args,{id,permission:'full',signal:AbortSignal.timeout(15000)});
    assert.equal(r.ok,true,name);
    return r.result;
  }
  const config=await service.settings();
  for (const [key,value] of Object.entries(expected)) assert.equal(config[key],value,key);
  const status=await invoke('surf_status',{});
  assert.deepEqual(status,await service.status());
  assert(status.ready && status.configValid && status.activeRequests===0);
  assert.equal(status.searchProvider,config.searchProvider);
  const calls={surf_status:'ready'};
  for(const [name,args,code] of [
    ['surf_read',{pageRef:'synthetic-missing-page-192'},'page_unavailable'],
    ['surf_search',{query:'   '},'invalid_input']
  ]) {
    assert.equal(app.tools.entries.get(name)?.transientResult,true);
    const result=await invoke(name,args);
    assert.equal(result.status,'error',name);
    assert.equal(result.error.code,code,name);
    calls[name]=result.error.code;
  }
  assert.equal((await service.status()).activeRequests,0);
  if(version==='0.1.2') {
    assert.equal(config.fakeIpCompatibility,false);
    const choose=address=>service.selectAddress({hostname:'example.org',addresses:[{address,family:4}]});
    assert.deepEqual(await choose('93.184.216.34'),{address:'93.184.216.34',family:4});
    assert.equal(await choose('198.18.0.26'),null);
    calls.selectAddress='public accepted, synthetic rejected';
  }
  return {version,resultsLimit:config.resultsLimit,searchProvider:config.searchProvider,calls};
}

// Optional combined fixture. Call with no prior snapshot once, then pass that snapshot unchanged.
export async function checkSurf({app,root,request,version},before) {
  version??=app.runtime.records.get('surf')?.manifest.version;
  running(app,version);
  const prefs={searchProvider:'duckduckgo',resultsLimit:7,concurrency:2,timeoutMs:13200};
  const file=name=>join(root,'plugins','surf','data',name);
  const state=body=>request('/plugins/surf/config',body);
  const note='surf-192-mac.txt',sample='WhaleLife · 网上冲浪 192 🐋\n';
  if(!before) {
    const initial=await state();
    assert.equal(initial.config.resultsLimit,5);
    await probeSurf(app,version,{resultsLimit:5});
    const stored=await state({revision:initial.revision,config:prefs});
    assert(stored.ok && stored.pendingReload);
    writeFileSync(file(note),sample,{flag:'wx'});
    await request('/api/plugin',{id:'surf',action:'reload'});
  }
  const actual=await state();
  assert(actual.status.ready && actual.status.configValid && !actual.pendingReload);
  for(const [key,value] of Object.entries(prefs)) assert.equal(actual.config[key],value,key);
  assert.equal(readFileSync(file(note),'utf8'),sample);
  const snapshot={configSha256:hash('sha256',readFileSync(file('config.json'))),
    sampleSha256:hash('sha256',readFileSync(file(note)))};
  if(before) assert.deepEqual(snapshot,before);
  const diagnostics=await probeSurf(app,version,prefs);
  console.log('surf-check',JSON.stringify({...diagnostics,...snapshot}));
  return snapshot;
}
