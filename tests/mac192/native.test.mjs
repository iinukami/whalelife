/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { test, before } from 'node:test';
import { temporaryDirectory } from '../temporary-directory.ts';
import assert from 'node:assert/strict';
import { hash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname, sep, basename } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { release } from 'node:os';

const version = process.env.WL_TRIAL_HOST;
const hosts = {
  '0.1.40': 'e304452df844519a7ce7958e4798d4dc3880318ab9009aea5fedb4190f8cea22',
  '0.1.41': '94800b026419ba36ab365e0791b768d8d82b9e2cb733dfec29b9358f6ad632db'
};
const sha = bytes => hash('sha256', bytes);
const read = file => JSON.parse(readFileSync(file));
const checkout = resolve(import.meta.dirname, '../..');
const versions = { autonomy: ['0.6.3','0.7.0'], surf: ['0.1.1','0.1.2'] };
const targets = Object.keys(versions);
const artifacts = join(checkout, '.artifacts/mac192');
let base, host, registry, oldOnly;
const oldPackages = {};
const records = [];

function download(url, digest) {
  const body = execFileSync('curl', ['--proto','=https','--proto-redir','=https',
    '--fail','--location','--silent','--show-error','--retry','3','--max-time','80',url],
    { maxBuffer: 20*1024*1024, timeout: 180000 });
  assert.equal(sha(body), digest);
  return body;
}

function unpack(destination, data, expected) {
  const bytes = gunzipSync(data, {maxOutputLength: 120*1024*1024});
  let cursor = bytes.indexOf(10) + 1;
  assert(cursor > 0 && cursor < 2*1024*1024);
  const manifest = JSON.parse(bytes.subarray(0, cursor));
  if (expected) assert.equal(manifest.version, expected);
  for (const item of manifest.files) {
    assert(item.path.split('/').every(p=>p && p!=='.' && p!=='..' && !p.includes('\\')));
    const file = resolve(destination,item.path);
    assert(file.startsWith(destination + sep));
    assert(Number.isSafeInteger(item.size) && item.size >= 0 && cursor + item.size <= bytes.length);
    const part = bytes.subarray(cursor,cursor+item.size);
    if (item.sha256) assert.equal(sha(part),item.sha256);
    mkdirSync(dirname(file), {recursive:true});
    writeFileSync(file,part,{flag:'wx'});
    cursor += item.size;
  }
  assert.equal(cursor,bytes.length);
}

before(async () => {
  assert.equal(process.platform,'darwin');
  assert.equal(process.arch,'arm64');
  assert.equal(process.version,'v24.22.1');
  assert(Object.hasOwn(hosts,version));
  base = await temporaryDirectory('whale-mac-store-');
  mkdirSync(artifacts, {recursive:true});
  host = download('https://github.com/iinukami/whalelife/releases/download/v'+version+
    '/whalelife-v'+version+'.wlhost.gz',hosts[version]);
  registry = read(join(checkout,'market/official-releases.json'));
  oldOnly = structuredClone(registry);
  for (const id of targets) {
    for (const v of versions[id]) {
      const row = registry.plugins.find(p=>p.id===id);
      const source = row.verifiedReleases.find(r=>r.version===v && !r.recognitionOnly && r.platform==='linux' && r.arch==='arm64');
      assert(source && source.assetUrl.startsWith('https://github.com/iinukami/whalelife-plugin-'+id+'/releases/download/v'+v+'/'));
      const r = {...source,platform:'darwin',hostRange:'0.1.40',verification:'Apple Silicon CI candidate (#192)'};
      records.push({id,...r});
      for (const doc of v===versions[id][0] ? [registry,oldOnly] : [registry]) {
        const list = doc.plugins.find(p=>p.id===id).verifiedReleases;
        assert(!list.some(x=>x.platform==='darwin' && x.arch==='arm64' && x.version===v));
        list.splice(list.findIndex(x=>x.platform==='linux' && x.arch==='arm64' && x.version===v)+1,0,r);
      }
      if (v===versions[id][0]) oldPackages[id] = download(r.assetUrl,r.sha256);
    }
  }
  const machine = {version,hostSHA:sha(host),os:process.platform,arch:process.arch,kernel:release(),node:process.version,commit:process.env.GITHUB_SHA};
  writeFileSync(join(artifacts,'inputs.json'),JSON.stringify({machine,records},null,2));
  console.log(JSON.stringify(machine));
  for(const r of records) console.log(r.id,r.version,r.sha256,r.inventorySha256);
  writeFileSync(join(base,'candidate.json'),JSON.stringify(registry));
  writeFileSync(join(base,'records.json'),JSON.stringify(records));
});

for (const scenario of ['fresh','receipt','manual']) {
  test(scenario+' store trial '+version, () => {
    const root = join(base, scenario);
    mkdirSync(root);
    unpack(root,host,version);
    assert.equal(read(join(root,'package.json')).version,version);
    const market = join(root,'market/official-releases.json');
    const stock = sha(readFileSync(market));
    assert(!existsSync(join(root,'.artifacts/official-packages')));
    for (const id of targets) {
      assert(!existsSync(join(root,'plugins',id)));
      if (scenario==='manual') unpack(join(root,'plugins',id),oldPackages[id]);
    }
    if (scenario!=='manual') writeFileSync(market,JSON.stringify(scenario==='fresh'?registry:oldOnly));
    const cfg = read(join(checkout,'config.example.json'));
    cfg.web = {host:'127.0.0.1',port:0,open_browser_on_start:false,lan_enabled:false,password:randomUUID()};
    cfg.network = {download_mode:'github'};
    cfg.log.level = 'warn';
    cfg.providers = [{id:'fixture',protocol:'openai-compatible',base_url:'https://unused.invalid/v1',api_key:'synthetic'}];
    cfg.models = [{id:'fixture',provider:'fixture',model:'fixture',type:'chat',context_window:32000}];
    cfg.model_bindings.chat = 'fixture';
    mkdirSync(join(root,'config'),{recursive:true});
    writeFileSync(join(root,'config/config.json'),JSON.stringify(cfg),{flag:'wx'});
    for(const phase of ['start','restart']) {
      if(phase==='restart' && scenario==='receipt') writeFileSync(market,JSON.stringify(registry));
      if(scenario==='manual') assert.equal(sha(readFileSync(market)),stock);
      const env = {HOME:root,TMPDIR:root,PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8',CI:'1'};
      execFileSync(process.execPath,[join(import.meta.dirname,'exercise.mjs'),phase],{
        cwd:root,env,stdio:'inherit',timeout:170000,windowsHide:true
      });
      const report = read(join(root,phase+'.json'));
      assert(report.closed && report.scenario===basename(root));
      assert.equal(report.assertions.length,phase==='start' && scenario!=='fresh' ? 4 : 2);
      writeFileSync(join(artifacts,scenario+'-'+phase+'.json'),JSON.stringify(report,null,2));
    }
    assert.notEqual(read(join(root,'start.json')).pid,read(join(root,'restart.json')).pid);
    if (scenario==='manual') assert.equal(sha(readFileSync(market)),stock);
  });
}
