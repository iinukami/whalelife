/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import assert from 'node:assert/strict';
import { hash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Pass a freshly booted isolated app, its data root and the authenticated
// request(path, body?) helper (GET/POST, returns decoded JSON).
export async function checkAutonomy({app,root,request},before) {
  const addr=app.web.server.address();
  assert(addr.address==='127.0.0.1' && addr.port>0 && addr.port!==9270);
  const session=await app.sessions.current();
  const state=body=>request('/plugins/autonomy/state',body);
  const call=async(name,args)=>{
    const tool=app.tools.entries.get(name);
    assert(tool,name);
    const res=await tool.run(args,{id:session,signal:AbortSignal.timeout(15000)});
    assert.equal(res.ok,true,name);
    return res;
  };
  const initial=await state();
  assert.equal(initial.configError,null);
  assert.equal(initial.session,session);
  if (!before) {
    assert.equal(initial.intents.length,0);
    assert.equal(initial.selfWakeVersion,0);
    const config={...initial.config,enabled:true,allowSelfWake:true,selfWakeDuringSleep:false,
      intervalMinutes:113.5,mode:'adaptive',probability:0.373,timezone:'Asia/Tokyo',
      motivation:'离线验收，看看日历 🐋',sleep:[{startDay:1,endDay:5,start:'23:37',end:'07:12'},
      {startDay:6,endDay:7,start:'01:45',end:'09:37'}]};
    assert.deepEqual((await state({action:'configure',config,revision:initial.revision})).config,config);
    const noon=new Date(Date.now()+7*86400000);
    noon.setUTCHours(3,0,0,0);
    await call('autonomy_intents',{action:'remember',requestId:'fixture-idea',kind:'thought',source:'self',
      text:'整理离线测试日历',evidence:'合成验收样例'});
    await call('autonomy_schedule',{action:'set',requestId:'fixture-wake',version:0,at:noon.toISOString(),reason:'隔离测试用日历'});
    const s=await state();
    assert.equal(s.intents.length,1);
    assert.equal(s.intents[0].text,'整理离线测试日历');
    assert.equal(s.selfWake.at,noon.toISOString());
    assert.deepEqual(s.config,config);
  }
  const s=await state();
  const file=readFileSync(join(root,'plugins','autonomy','data','config.json'));
  assert.deepEqual(JSON.parse(file),s.config);
  assert.equal(s.session,session);
  assert.equal(s.configError,null);
  assert.equal(s.selfWakeVersion,1);
  assert.deepEqual(s.runs,[]);
  assert.deepEqual(s.queued,[]);
  assert.equal(s.running,null);
  const intents=await call('autonomy_intents',{action:'list'});
  const wake=await call('autonomy_schedule',{action:'get'});
  assert.deepEqual(intents.items,s.intents);
  assert.deepEqual(wake.schedule,s.selfWake);
  assert.equal(wake.version,1);
  const actual={session,config:s.config,configSha256:hash('sha256',file),intents:s.intents,selfWake:s.selfWake,selfWakeVersion:s.selfWakeVersion};
  if (before) assert.deepEqual(actual,before);
  return actual;
}
