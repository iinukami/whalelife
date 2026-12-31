/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { recheckCommunityEntries, reviewedCommunityEntries } from "../core/community-reviews.ts";

function listing(id: string, version: string) {
  const repository = "https://github.com/example/" + id.replace("/", "-");
  return {id, name:id, repository, version, installation:repository, feedback:repository + "/issues",
    author:"example", description:"测试", dependencies:[] as string[], stars:0, collected:"2026-12-30"};
}

function release(id: string, version: string, platform = "win32", arch = "x64") {
  return {version, platform, arch, hostRange:"0.1.40", sha256:"a".repeat(64), sizeBytes:500, dependencies:{},
    assetUrl:listing(id, version).repository + "/releases/download/v" + version + "/plugin.wlpkg.gz"};
}

const child = {...listing("sample/one", "1.3.0"), dependencies:["sample"],
  verifiedReleases:[{...release("sample/one", "1.3.0"), dependencies:{sample:"1.1.0"}, parentCompatibility:"minimum"}]};
const old = {...listing("sample", "1.0.0"), verifiedReleases:[
  release("sample", "1.0.0"), release("sample", "1.0.0", "linux"), release("sample", "1.0.0", "linux", "arm64"),
].map(row => ({...row, bundledPluginIds:["sample/one","sample/two"]}))};
const split = {version:"1.1.0", description:"拆包", installation:old.installation,
  verifiedReleases:[{...release("sample", "1.1.0"), bundledPluginIds:["sample/two"]}], children:[child]};
const separate = {...listing("separate", "1.0.0"), verifiedReleases:[release("separate", "1.0.0")]};
const catalog = {official:[], community:[{...old, split}, separate]};

test("旧宿主仍读原清单，升级后的宿主可核对历史包及拆出的独立插件", () => {
  const saved = structuredClone(catalog);
  const approved = reviewedCommunityEntries(catalog);
  assert.deepEqual(catalog, saved);
  assert.deepEqual(approved.map(item => [item.id,item.version]),
    [["sample","1.1.0"],["sample/one","1.3.0"],["separate","1.0.0"]]);
  assert.deepEqual(approved[0].splitPluginIds, [child.id]);
  assert.deepEqual(approved[0].verifiedReleases?.slice(1), old.verifiedReleases);
  assert.deepEqual(recheckCommunityEntries(structuredClone(approved)), approved);
  assert.throws(() => recheckCommunityEntries([approved[0]]), /独立子包/);
  assert.throws(() => reviewedCommunityEntries({official:[],community:approved}), /公开目录/);
  assert.throws(() => reviewedCommunityEntries({official:[],community:[old,child]}), /已被占用/);
});

test("只在一个平台拆包时，保留另一个平台独有的随包插件", () => {
  const source = structuredClone({...old, split});
  for (const row of source.verifiedReleases) if (row.platform === "linux") row.bundledPluginIds.push("sample/linux");
  const approved = reviewedCommunityEntries({official:[],community:[source]});
  const linux = recheckCommunityEntries(approved)[0].verifiedReleases?.filter(row => row.platform === "linux");
  assert.deepEqual(linux,source.verifiedReleases.filter(row => row.platform === "linux"));
});

test("缺少拆包授权、清单冲突及过早的父版本均不能获得安装资格，其他插件仍可用", () => {
  const row = child.verifiedReleases[0];
  for (const broken of [
    {...split, children:[]}, {...split, children:[child,child]}, {...split, verifiedReleases:[]},
    {...split, repository:"https://github.com/unrelated/example"},
    {...split, children:[{...child,id:"separate"}]},
    {...split, children:[{...child,id:"sample/one/inner"}]},
    {...split, children:[{...child,id:"sample/unknown"}]},
    {...split, children:[{...child,verifiedReleases:[]}]},
    {...split, children:[{...child,verifiedReleases:[{...row, sha256:"invalid"}]}]},
    {...split, children:[{...child,verifiedReleases:[{...row, platform:"linux"}]}]},
    {...split, children:[{...child,verifiedReleases:[{...row,dependencies:{sample:"1.0.0"}}]}]},
    {...split, verifiedReleases:[{...split.verifiedReleases[0],bundledPluginIds:[child.id]}]},
    {...split, verifiedReleases:[{...split.verifiedReleases[0],bundledPluginIds:[]}]},
  ]) {
    const source = {official:[],community:[{...old,split:broken},separate]};
    assert.throws(() => reviewedCommunityEntries(source), /社区发行包审核记录无效/);
    assert.deepEqual(reviewedCommunityEntries(source, () => {}).map(row => row.id), [separate.id]);
  }
  for (const conflict of [{...catalog,official:[child]}, {...catalog,community:[child,...catalog.community]}]) {
    assert.throws(() => reviewedCommunityEntries(conflict), /重名/);
    assert.deepEqual(reviewedCommunityEntries(conflict, () => {}).map(row => row.id), [separate.id]);
  }
});

test("静态页面与商店展示相同的父子条目，不改写离线原始目录", () => {
  const window = {} as {whaleLifeCatalogView: (raw: object) => {community: (typeof old)[]}};
  runInNewContext(readFileSync(new URL("../market/assets/catalog-validation.js", import.meta.url),"utf8"),{window,URL});
  const view = window.whaleLifeCatalogView(catalog);
  assert.deepEqual(Array.from(view.community, row => [row.id,row.version]),
    reviewedCommunityEntries(catalog).map(row => [row.id,row.version]));
  assert.equal(view.community[0].verifiedReleases.length,4);
  assert.equal(catalog.community[0].version,"1.0.0");
  const unsafe = {...split, children:[{...child,installation:"javascript:void(0)"}]};
  const fallback = window.whaleLifeCatalogView({official:[],community:[{...old,split:unsafe},separate]});
  assert.deepEqual(Array.from(fallback.community, row => [row.id,row.version]), [["sample","1.0.0"],["separate","1.0.0"]]);
});
