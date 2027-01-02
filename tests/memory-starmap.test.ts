/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import io from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { Memory } from "../core/memory.ts";
import { MemoryEngine } from "../core/memory-engine.ts";
import { MemoryStarmap } from "../core/memory-starmap.ts";
import { registerStarmapTools } from "../core/memory-starmap-tools.ts";
import { layoutStarMap, selectSeedCandidates, type SeedCandidate } from "../core/memory-starmap-scene.ts";
import { contextPolicy } from "../core/session-context.ts";
import { Tools } from "../core/tools.ts";
import { boot } from "../core/index.ts";
import { temporaryDirectory } from "./temporary-directory.ts";

const TAB_A = "a".repeat(32);
const TAB_B = "b".repeat(32);

async function fixture(t: TestContext) {
  const root = await temporaryDirectory("whale-starmap-v1-");
  const logger: any = { info() {}, warn() {}, error() {} };
  const memory = new Memory(join(root, "memory"), logger);
  await memory.init();
  const engine = new MemoryEngine(memory);
  const starmaps = new MemoryStarmap({ memory, engine });
  const tools = new Tools(logger);
  registerStarmapTools(tools, starmaps);
  t.after(async () => { await memory.queue; });

  await memory.saveSessionMeta("sessA", { name: "Alpha会话" });
  await memory.saveSessionMeta("sessB", { name: "Beta会话" });
  await memory.saveSessionMeta("sessC", { name: "Gamma会话" });
  const rA = await engine.record("sessA", { kind: "episode", text: "琥珀色星空投影仪放在书房第二层书架", source: "user" });
  const rA2 = await engine.record("sessA", { kind: "episode", text: "周末去海边灯塔看日出的约定已经定好", source: "user" });
  const rB = await engine.record("sessB", { kind: "episode", text: "北境极光观测站寄来的明信片收到了", source: "user" });
  const rC = await engine.record("sessC", { kind: "episode", text: "私人旅行计划只保存在Gamma会话里", source: "user" });
  const space = await engine.createSpace("家庭共享空间");
  const defaults = { enabled: true, half_life_days: 30, recall_tokens: 800 };
  await engine.settings("sessA", defaults, [space.id]);
  await engine.settings("sessB", defaults, [space.id]);
  await engine.settings("sessC", defaults, [space.id]);
  await engine.change("sessA", rA.id, "share", space.id);
  await engine.change("sessA", rA2.id, "share", space.id);
  await engine.change("sessB", rB.id, "share", space.id);
  return { root, memory, engine, starmaps, tools, space, rA, rA2, rB, rC };
}

async function engineSpaceRefs(starmaps: MemoryStarmap, spaceId: string) {
  const raw = JSON.parse(await readFile(join(starmaps["memory"].root, "shared", "spaces.json"), "utf8"));
  return raw.spaces.find((s: any) => s.id === spaceId).refs;
}

/** Write plain conversation rows: an ordinary chat message has no entry in the knowledge state file. */
async function writeChatRows(memory: Memory, session: string, rows: any[]) {
  const dir = join(memory.root, "sessions", session, "episodes");
  await mkdir(dir, { recursive: true });
  const file = join(dir, new Date().toISOString().slice(0, 7) + ".jsonl");
  await writeFile(file, rows.map((row) => JSON.stringify(row)).join("\n") + "\n", "utf8");
}

test("seed selection and 3D layout are deterministic for identical inputs and distinct across seeds/queries", () => {
  const nouns = ["蓝鲸", "珊瑚", "灯塔", "松果", "琥珀", "银杏", "白鹭", "陨石", "竹筏", "铜铃", "苔藓", "萤火", "冰川", "瀑布", "沙滩", "火山", "麦田", "竹林", "雪原", "海岛"];
  const verbs = ["漂浮在", "收藏于", "生长在", "闪烁于", "埋藏在", "回响于", "出现在", "停驻在", "映照着", "伴随着"];
  const places = ["清晨窗台", "远山溪谷", "深夜书房", "南方小镇", "雨后街道", "海边灯塔", "林间空地", "旧日庭院", "静谧湖畔", "屋顶花园"];
  const pool: SeedCandidate[] = Array.from({ length: 60 }, (_, i) => {
    const a = nouns[i % nouns.length], b = verbs[i % verbs.length], c = places[(i * 7 + Math.floor(i / 20)) % places.length];
    const topicPrefix = i < 30 ? "桂花乌龙香气记忆：" : i < 45 ? "代码部署排错记录：" : "日常饮食起居片段：";
    return {
      refType: "record",
      session: i % 2 ? "sessA" : "sessB",
      refId: "rec_" + i,
      label: "标签" + i,
      text: `${topicPrefix}${a}${b}${c}，编号零${i}的独立细节`,
      kind: "event",
      tags: [],
      weight: 3,
      ts: new Date(1700000000000 + i * 3600000).toISOString(),
      status: "active",
    };
  });
  const a = selectSeedCandidates({ pool, query: "桂花乌龙", seed: "秋分", targetCount: 12 });
  const shuffled = [...pool].reverse();
  const b = selectSeedCandidates({ pool: shuffled, query: "桂花乌龙", seed: "秋分", targetCount: 12 });
  assert.deepEqual(a.candidates.map((x) => x.refId), b.candidates.map((x) => x.refId));
  assert.equal(a.candidates.length, 12);
  assert.ok(a.candidates.slice(0, 4).every((c) => c.text.includes("桂花乌龙")));

  const otherSeed = selectSeedCandidates({ pool, query: "桂花乌龙", seed: "冬至", targetCount: 12 });
  assert.notDeepEqual(a.candidates.map((x) => x.refId), otherSeed.candidates.map((x) => x.refId));

  const stratifiedA = selectSeedCandidates({ pool, seed: "alpha", targetCount: 20 });
  const stratifiedB = selectSeedCandidates({ pool, seed: "beta", targetCount: 20 });
  assert.equal(stratifiedA.candidates.length, 20);
  assert.notDeepEqual(stratifiedA.candidates.map((x) => x.refId).sort(), stratifiedB.candidates.map((x) => x.refId).sort());

  const nodes = stratifiedA.candidates.map((item, idx) => ({
    id: "st_" + String(idx).padStart(8, "0"),
    refType: "record" as const,
    session: item.session,
    refId: item.refId,
    label: item.label,
    cluster: "工作学习",
    kind: item.kind,
    tags: [],
    weight: 3,
    pinned: false,
    source: "auto" as const,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  }));
  const doc = { id: "map_abcdefghijkl", seed: "alpha", nodes, edges: [] };
  assert.deepEqual(layoutStarMap(doc), layoutStarMap(doc));
  assert.deepEqual(layoutStarMap(doc), layoutStarMap({ ...doc, nodes: [...doc.nodes].reverse() }));
  assert.notDeepEqual(layoutStarMap(doc), layoutStarMap({ ...doc, seed: "beta" }));
});

test("existing shared space is inherited directly: map stores references only, graph/list stay in sync", async (t) => {
  const { starmaps, engine, space, rA, rA2, rB } = await fixture(t);
  const beforeVersion = await engine.spaceDataVersion();
  const created = await starmaps.createMap({ spaceId: space.id, name: "家庭星图", seed: "2026-冬至", targetCount: 10 });
  assert.equal(created.spaceId, space.id);
  assert.ok(created.nodeCount >= 1);
  assert.equal(await engine.spaceDataVersion(), beforeVersion, "creating a visualization map must not alter shared authorizations");

  const doc = JSON.parse(await readFile(join(starmaps["memory"].root, "starmaps", "maps", created.id + ".json"), "utf8"));
  assert.equal(doc.spaceId, space.id);
  assert.ok(!JSON.stringify(doc).includes("琥珀色星空投影仪"), "no cached memory body in map file");
  assert.ok(doc.nodes.every((n: any) => n.refType === "record" && typeof n.refId === "string" && !("text" in n) && !("confirmed" in n)));
  assert.ok(doc.edges.every((e: any) => !("confirmed" in e) && !("authorize" in e)));
  assert.equal((await starmaps.listSpaces()).find((s: any) => s.id === space.id)?.maps.length, 1);

  const overview = await starmaps.getSpaceOverview(space.id);
  assert.equal(overview.space.refCount, 3);
  assert.equal(overview.entries.length, 3);
  assert.deepEqual(overview.members.sort(), ["sessA", "sessB", "sessC"]);
  assert.ok(overview.entries.some((entry: any) => entry.session === "sessB" && entry.record === rB.id));
  assert.ok(overview.entries.some((entry: any) => entry.onMap && entry.session === "sessA" && entry.record === rA.id));
  const consoleMap = await starmaps.getMap(created.id);
  assert.ok(consoleMap.live[consoleMap.nodes.find((n: any) => n.refId === rA.id)!.id].text.includes("琥珀色星空投影仪"));
  assert.ok(consoleMap.live[consoleMap.nodes.find((n: any) => n.refId === rA2.id)!.id].text.length > 0);
  assert.deepEqual(await starmaps.getConfig(), { version: 1, overlayOnly: true, nativeRecall: true });
});

test("model tools are read-only + suggestions only; get filters bodies per calling session", async (t) => {
  const { starmaps, tools, space, rA, rC } = await fixture(t);
  const created = await starmaps.createMap({ spaceId: space.id, seed: "auth", targetCount: 10 });
  const mapId = created.id;
  const viewer = (id: string, extra: any = {}) => ({ id, permission: "ask", ...extra });
  const call = async (args: any, session: any) => {
    const res = await tools.call("manage_starmap", args, session);
    if (!res.ok) throw Error(String(res.result));
    return res.result;
  };

  const listed = await call({ action: "list" }, viewer("sessA"));
  assert.equal(listed.maps.length, 1);
  assert.equal(listed.config.nativeRecall, true);
  assert.deepEqual(await call({ action: "list" }, viewer("sessA", { transientContext: true })), listed);

  // No model parameter can authorize, revise, archive, or switch recall rules.
  for (const args of [
    { action: "add_edge", mapId, from: "st_1", to: "st_2", confirmed: true, authorize: true },
    { action: "update_node", mapId, nodeId: "st_1", text: "覆盖正文", syncText: true },
    { action: "add_node", mapId, session: "sessC", record: rC.id, text: "越权正文", syncRecord: true },
    { action: "remove_node", mapId, nodeId: "st_1", archiveRecord: true },
    { action: "set_recall_mode", recallMode: "starmap" },
    { action: "confirm", ticket: "forged" },
  ]) {
    await assert.rejects(() => call(args, viewer("sessA")));
  }

  const asMember = await call({ action: "get", mapId }, viewer("sessA"));
  assert.ok(asMember.nodes.find((n: any) => n.refId === rA.id).text.includes("琥珀色星空投影仪"));

  // Adding a cross-session node to a map must not expose its body to unauthorized sessions.
  const starmapFile = join(starmaps["memory"].root, "starmaps", "maps", mapId + ".json");
  const doc = JSON.parse(await readFile(starmapFile, "utf8"));
  doc.nodes.push({ id: "st_zzzzzzzz1111", refType: "record", session: "sessC", refId: rC.id, label: "未授权星", cluster: "生活片段", kind: "event", tags: [], weight: 3, pinned: false, source: "manual", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" });
  await writeFile(starmapFile, JSON.stringify(doc));
  const asOther = await call({ action: "get", mapId }, viewer("sessB"));
  assert.equal(asOther.nodes.some((n: any) => n.refId === rC.id), false, "unauthorized star is filtered out entirely");
  assert.equal(asOther.sessionNames.sessC, undefined, "unauthorized session name is filtered out");
  assert.ok(!JSON.stringify(asOther).includes("私人旅行计划"), "private body never leaks through manage_starmap get");
  assert.ok(!JSON.stringify(asOther).includes("未授权星"), "unauthorized label never leaks");
  assert.equal(asOther.sessionNames.sessC, undefined, "unauthorized session name never leaks");
  const asOutsider = await call({ action: "get", mapId }, viewer("outsider"));
  assert.equal(asOutsider.nodes.length, 0);
  assert.equal(asOutsider.edges.length, 0);
  assert.deepEqual(asOutsider.sessionNames, {});
  assert.equal(asOutsider.seed, undefined);
  assert.equal(asOutsider.query, undefined);
  assert.ok(!JSON.stringify(await call({ action: "list" }, viewer("outsider"))).includes(mapId), "outsider cannot discover maps");

  const suggestion = await call({ action: "suggest_share", mapId, spaceId: space.id, refs: [{ session: "sessC", record: rC.id }], reason: "这段旅行计划也许对家庭空间有用" }, viewer("sessC"));
  assert.equal(suggestion.ok, true);
  const pending = await starmaps.listSuggestions();
  assert.equal(pending.length, 1);
  assert.equal(pending[0].fromSession, "sessC");
  assert.ok(!JSON.stringify(pending).includes("私人旅行计划"), "suggestions store references and reason only");
  assert.equal((await engineSpaceRefs(starmaps, space.id)).length, 3, "suggestion changed no authorization");
  await assert.rejects(() => call({ action: "suggest_share", spaceId: space.id, refs: [{ session: "sessC", record: rC.id }], reason: "临时" }, viewer("sessC", { transientContext: true })));
});

test("one-time confirmation tickets: cancel, replay and stale versions all fail", async (t) => {
  const { starmaps, engine, space, rC } = await fixture(t);
  await engine.change("sessC", rC.id, "share", space.id);
  const input = { action: "unshare", spaceId: space.id, refs: [{ session: "sessC", record: rC.id }] };

  const preview1 = await starmaps.previewConfirm(input, TAB_A);
  assert.equal(preview1.action, "unshare");
  assert.deepEqual(preview1.losesAccess.sort(), ["sessA", "sessB", "sessC"]);
  assert.ok(preview1.records.some((r: any) => r.text.includes("私人旅行计划")));
  const payload1 = { tab: TAB_A, ticket: preview1.ticket, action: input.action, target: preview1.target };
  assert.equal((await starmaps.cancelConfirm(payload1, TAB_A)).ok, true);
  await assert.rejects(() => starmaps.confirmAction(payload1, TAB_A), (e: any) => e.status === 409);

  const preview2 = await starmaps.previewConfirm(input, TAB_A);
  const payload2 = { tab: TAB_A, ticket: preview2.ticket, action: input.action, target: preview2.target };
  const done = await starmaps.confirmAction(payload2, TAB_A);
  assert.equal(done.applied, 1);
  assert.ok(!(await engineSpaceRefs(starmaps, space.id)).some((r: any) => r.record === rC.id));
  await assert.rejects(() => starmaps.confirmAction(payload2, TAB_A), (e: any) => e.status === 409, "ticket cannot be replayed");

  // Another window changes data after preview -> 409 forces re-preview.
  const preview3 = await starmaps.previewConfirm({ action: "share", spaceId: space.id, refs: [{ session: "sessC", record: rC.id }] }, TAB_A);
  await engine.change("sessC", rC.id, "share", space.id);
  await assert.rejects(() => starmaps.confirmAction({ tab: TAB_A, ticket: preview3.ticket, action: "share", target: preview3.target }, TAB_A), (e: any) => e.status === 409);
});

test("two console windows conflict on tickets and map revisions", async (t) => {
  const { starmaps, space, rC } = await fixture(t);
  await starmaps.createMap({ spaceId: space.id, seed: "concurrent", targetCount: 5 });
  const input = { action: "share", spaceId: space.id, refs: [{ session: "sessC", record: rC.id }] };
  const pA = await starmaps.previewConfirm(input, TAB_A);
  const pB = await starmaps.previewConfirm(input, TAB_B);
  const resA = await starmaps.confirmAction({ tab: TAB_A, ticket: pA.ticket, action: input.action, target: pA.target }, TAB_A);
  assert.equal(resA.ok, true);
  await assert.rejects(() => starmaps.confirmAction({ tab: TAB_B, ticket: pB.ticket, action: input.action, target: pB.target }, TAB_B), (e: any) => e.status === 409);

  const maps = await starmaps.listMaps();
  const stale = await starmaps.updateMap(maps.maps[0].id, { name: "旧窗口改名", revision: maps.maps[0].revision });
  await assert.rejects(() => starmaps.updateMap(stale.id, { name: "另一窗口改名", revision: maps.maps[0].revision }), (e: any) => e.status === 409);
});

test("failed unshare keeps the star visible and retryable; successful retry revokes authorization", async (t) => {
  const { starmaps, engine, space, rA } = await fixture(t);
  const created = await starmaps.createMap({ spaceId: space.id, seed: "revoke", targetCount: 10 });
  const input = { action: "unshare", spaceId: space.id, refs: [{ session: "sessA", record: rA.id }] };
  const preview = await starmaps.previewConfirm(input, TAB_A);
  const payload = { tab: TAB_A, ticket: preview.ticket, action: input.action, target: preview.target };
  const spacesFile = join(starmaps["memory"].root, "shared", "spaces.json");
  const originalOpen = io.open;
  let failOnce = true;
  io.open = (async (file: any, flags: any, ...args: any[]) => {
    if (failOnce && flags === "wx" && String(file).startsWith(spacesFile) && /spaces\.json\.[a-z0-9-]+\.tmp$/.test(String(file))) {
      failOnce = false;
      throw Object.assign(new Error("模拟撤回写入中断"), { code: "ENOSPC" });
    }
    return (originalOpen as any).call(io, file, flags, ...args);
  }) as any;
  syncBuiltinESMExports();
  let error: any;
  try { await starmaps.confirmAction(payload, TAB_A); }
  catch (e: any) { error = e; }
  finally { io.open = originalOpen; syncBuiltinESMExports(); }
  assert.ok(error?.retryable === true, "failed unshare is retryable");
  assert.ok((await engineSpaceRefs(starmaps, space.id)).some((r: any) => r.record === rA.id), "authorization untouched when revoke fails");
  const afterFail = await starmaps.getMap(created.id);
  const nodeId = afterFail.nodes.find((n: any) => n.refId === rA.id)!.id;
  assert.ok(nodeId, "star stays on graph when revoke fails");
  assert.ok((await starmaps.getMap(created.id, "sessB")).live[nodeId].text.includes("琥珀色"), "other session can still read while revoke failed");

  const retry = await starmaps.previewConfirm(input, TAB_A);
  const res = await starmaps.confirmAction({ tab: TAB_A, ticket: retry.ticket, action: input.action, target: retry.target }, TAB_A);
  assert.equal(res.applied, 1);
  assert.ok(!(await engineSpaceRefs(starmaps, space.id)).some((r: any) => r.record === rA.id));
  const afterRetry = await starmaps.getMap(created.id, "sessB");
  assert.equal(afterRetry.nodes.some((n: any) => n.id === nodeId), false, "revoked star is filtered out for other sessions");
  assert.equal(afterRetry.live[nodeId]?.text, undefined, "revoked memory body is no longer readable by other sessions");
  assert.ok(!JSON.stringify(afterRetry).includes("琥珀色星空投影仪"), "revoked body and metadata no longer leak");
});

test("visual organization operations never alter shared-space authorizations", async (t) => {
  const { starmaps, engine, space, rA, rA2, rB } = await fixture(t);
  const created = await starmaps.createMap({ spaceId: space.id, seed: "visual", targetCount: 10 });
  const version = await engine.spaceDataVersion();
  const map = await starmaps.getMap(created.id);
  const node = map.nodes.find((n: any) => n.refId === rA.id)!;
  const other = map.nodes.find((n: any) => n.refId === rB.id)!;

  const edited = await starmaps.updateNode(created.id, node.id, { label: "改过的星点标题", tags: ["星图标签"] });
  assert.equal(edited.sharedRefsAffected, 0);
  const edge = await starmaps.addEdge(created.id, { from: node.id, to: other.id, kind: "cause" });
  assert.match(edge.impact, /不授予共享权限/);
  if (edge.edgeId) {
    const removedEdge = await starmaps.removeEdge(created.id, edge.edgeId);
    assert.match(removedEdge.impact, /不影响共享授权/);
  }
  const removed = await starmaps.removeNode(created.id, node.id);
  assert.equal(removed.sharedRefsAffected, 0);
  assert.equal((await starmaps.getMap(created.id)).nodes.some((n: any) => n.id === node.id), false, "removed star leaves no visual node");
  const deduped = await starmaps.dedupeNodes(created.id);
  assert.equal(deduped.sharedRefsAffected, 0);
  const regenerated = await starmaps.regenerateMap(created.id, { seed: "visual-2", targetCount: 10 });
  assert.equal(regenerated.sharedRefsAffected, 0);
  assert.equal(await engine.spaceDataVersion(), version);
  assert.deepEqual((await engineSpaceRefs(starmaps, space.id)).map((r: any) => r.record).sort(), [rA.id, rA2.id, rB.id].sort());
  const deleted = await starmaps.deleteMap(created.id);
  assert.equal(deleted.sharedRefsAffected, 0);
  assert.equal(await engine.spaceDataVersion(), version);
});

test("confirmed revise is separated from star metadata and keeps original chat immutable", async (t) => {
  const { starmaps, memory, engine, space, rA } = await fixture(t);
  await starmaps.createMap({ spaceId: space.id, seed: "revise", targetCount: 10 });
  const updated = await starmaps.updateNode((await starmaps.listMaps()).maps[0].id, "", {}).catch((e: any) => e.message);
  assert.match(String(updated), /星点不存在/);

  const preview = await starmaps.previewConfirm({ action: "revise", session: "sessA", record: rA.id, text: "琥珀色星空投影仪已移到客厅" }, TAB_A);
  assert.match(preview.warning, /日记/);
  assert.equal(preview.proposedText, "琥珀色星空投影仪已移到客厅");
  const res = await starmaps.confirmAction({ tab: TAB_A, ticket: preview.ticket, action: "revise", target: preview.target }, TAB_A);
  assert.equal(res.originalMemoryRevised, true);
  assert.equal((await engine.state("sessA")).records.find((r: any) => r.id === rA.id).text, "琥珀色星空投影仪已移到客厅");

  await memory.appendEvent({ session: "sessA", type: "message", role: "user", text: "这是一条原始聊天消息正文", ts: new Date().toISOString() });
  const chatRow = (await memory.readSession("sessA")).find((r: any) => r.type === "message" && r.text.includes("原始聊天"));
  await assert.rejects(engine.revise("sessA", chatRow.id, "试图改写原话"), /原始聊天消息不可改写/);
});

test("phase 1 has no second recall rule or session recall_mode", async (t) => {
  const { engine, starmaps } = await fixture(t);
  assert.equal((starmaps as any).recall, undefined);
  assert.equal((engine as any).starmapRecall, undefined);
  assert.equal("recall_mode" in contextPolicy({}, {}), false);
  const traced = await engine.search("sessA", "琥珀色星空投影仪", { persistTrace: false });
  assert.equal((traced.trace as any).mode, undefined);
  assert.ok(traced.items.some((item: any) => item.text.includes("琥珀色星空投影仪")));
});

test("full host boot: auth, static assets, ticket HTTP flow, native recall, backup/restore and rollback", async (t) => {
  const root = await temporaryDirectory("whale-starmap-boot-");
  const configDir = join(root, "config");
  await mkdir(configDir, { recursive: true });
  await writeFile(join(configDir, "config.json"), JSON.stringify({
    web: { host: "127.0.0.1", port: 0, password: "starmap-test-password" },
    log: { level: "error" },
    providers: [{ id: "syn", name: "Syn", enabled: true, protocol: "openai-compatible",
      base_url: "http://127.0.0.1:1/v1", api_key: "", timeout_seconds: 2 }],
    models: [{ id: "syn-chat", name: "Syn chat", model: "syn-chat", provider: "syn",
      type: "chat", enabled: true, context_window: 262144, parameters: { max_tokens: 1024 } }],
    model_bindings: { chat: "syn-chat" },
    personas: { syn: { name: "测试人格", file: "memory/personas/syn.md", model: "syn-chat", permission: "off" } },
    channels: { web: { persona: "syn", permission: "off" } },
    memory: { root: "memory", diary_enabled: false, recall_tokens: 1500 },
  }));
  const app: any = await boot(root);
  t.after(async () => { await app.close(); });
  const url = "http://127.0.0.1:" + app.web.server.address().port;

  assert.equal((await fetch(url + "/api/memory/starmaps")).status, 401);
  const login = await fetch(url + "/api/login", { method: "POST", body: JSON.stringify({ password: "starmap-test-password" }) });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  const get = (p: string) => fetch(url + p, { headers: { Cookie: cookie } });
  const post = (p: string, body: any) => fetch(url + p, { method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify(body) });

  assert.equal((await get("/ui/starmap.js")).status, 200);
  assert.equal((await get("/ui/starmap.css")).status, 200);
  assert.match(await (await get("/ui/starmap.js")).text(), /共享空间管理/);
  assert.match(await (await get("/ui/memory.js")).text(), /共享空间/);

  await app.memory.saveSessionMeta("sessA", { name: "Alpha会话" });
  await app.memory.saveSessionMeta("sessB", { name: "Beta会话" });
  const rA = await app.memoryEngine.record("sessA", { kind: "episode", text: "琥珀色星空投影仪放在书房第二层", source: "user" });
  const rB = await app.memoryEngine.record("sessB", { kind: "episode", text: "北境极光观测站寄来的明信片收到了", source: "user" });
  const space = await app.memoryEngine.createSpace("家庭空间");
  const defaults = { enabled: true, half_life_days: 30, recall_tokens: 800 };
  await app.memoryEngine.settings("sessA", defaults, [space.id]);
  await app.memoryEngine.settings("sessB", defaults, [space.id]);
  await app.memoryEngine.change("sessA", rA.id, "share", space.id);
  await app.memoryEngine.change("sessB", rB.id, "share", space.id);

  const createRes = await post("/api/memory/starmaps/create", { spaceId: space.id, name: "家庭星图", seed: "boot-seed", targetCount: 10 });
  assert.equal(createRes.status, 200, await createRes.clone().text());
  const created = await createRes.json();
  assert.equal(created.spaceId, space.id);
  const overview = await (await get("/api/memory/starmaps/space-detail?spaceId=" + space.id)).json();
  assert.equal(overview.entries.length, 2);

  const tab = "c".repeat(32);
  const previewRes = await post("/api/memory/starmaps/preview", { tab, action: "unshare", spaceId: space.id, refs: [{ session: "sessB", record: rB.id }] });
  assert.equal(previewRes.status, 200, await previewRes.clone().text());
  const preview = await previewRes.json();
  const confirmRes = await post("/api/memory/starmaps/confirm", { tab, ticket: preview.ticket, action: "unshare", target: preview.target });
  assert.equal(confirmRes.status, 200, await confirmRes.clone().text());
  assert.equal((await (await get("/api/memory/starmaps/space-detail?spaceId=" + space.id)).json()).entries.length, 1);

  // Native recall remains unchanged: the unshared cross-session memory is never injected.
  const captured: string[] = [];
  app.llm.chat = async (request: any) => {
    captured.push(JSON.stringify(request.messages));
    return { text: "收到", toolCalls: [], finish_reason: "stop", usage: { prompt_tokens: 80, completion_tokens: 5 } };
  };
  app.modelConfig.listModels = async () => { throw Error("no model discovery"); };
  await app.sessions.chat("sessA", "琥珀色星空投影仪在哪里", () => {});
  assert.ok(captured.at(-1)!.includes("琥珀色星空投影仪"));
  assert.equal(captured.at(-1)!.includes("北境极光观测站"), false);

  assert.ok(app.tools.list().some((t: any) => t.function.name === "manage_starmap"));

  const backupRes = await post("/api/memory/backup", {});
  assert.equal(backupRes.status, 200);
  const backup = await backupRes.json();
  // Unshare syncs bound map nodes, so take the latest revision before renaming.
  const latest = await (await get("/api/memory/starmaps/detail?id=" + created.id)).json();
  const renameRes = await post("/api/memory/starmaps/update", { id: created.id, name: "备份后改名", revision: latest.revision });
  assert.equal(renameRes.status, 200, await renameRes.clone().text());
  const restoreRes = await post("/api/memory/restore", { id: backup.id });
  assert.equal(restoreRes.status, 200, await restoreRes.clone().text());
  assert.equal((await (await get("/api/memory/starmaps/detail?id=" + created.id)).json()).name, "家庭星图");

  // Rolling back to an older host that ignores starmaps/ leaves shared authorizations intact.
  const spacesPath = join(app.memory.root, "shared", "spaces.json");
  const beforeRollback = await readFile(spacesPath, "utf8");
  await rm(join(app.memory.root, "starmaps"), { recursive: true, force: true });
  assert.equal(await readFile(spacesPath, "utf8"), beforeRollback);
  const oldRec = await app.memoryEngine.record("sessA", { kind: "episode", text: "回退后旧程序继续写入的合成记忆", source: "user" });
  await app.memoryEngine.change("sessA", oldRec.id, "share", space.id);
  assert.ok((await readFile(spacesPath, "utf8")).includes(oldRec.id));
  assert.ok((await app.memoryEngine.search("sessB", "回退后旧程序", { persistTrace: false })).items.some((i: any) => i.id === oldRec.id));
});

test("viewer-scoped list/get/overview filter unauthorized metadata, edges and session names", async (t) => {
  const { starmaps, engine, tools, space, rA, rA2, rB } = await fixture(t);
  const created = await starmaps.createMap({ spaceId: space.id, name: "私密星图名", seed: "私密种子", query: "私密搜索词", targetCount: 10 });
  const mapId = created.id;
  let map = await starmaps.getMap(mapId);
  for (const { session, record } of [{ session: "sessA", record: rA }, { session: "sessA", record: rA2 }, { session: "sessB", record: rB }]) {
    if (!map.nodes.some((n: any) => n.refId === record.id)) {
      await starmaps.addNode(mapId, { revision: map.revision, session, refId: record.id, label: "补星" });
      map = await starmaps.getMap(mapId);
    }
  }
  const nodeA = map.nodes.find((n: any) => n.refId === rA.id)!;
  await starmaps.updateNode(mapId, nodeA.id, { revision: map.revision, label: "私密星点标签", tags: ["私密标签"] });
  map = await starmaps.getMap(mapId);
  if (!map.edges.length) await starmaps.addEdge(mapId, { revision: map.revision, from: map.nodes[0].id, to: map.nodes[1].id, kind: "cause", note: "私密连线备注" });

  const call = async (id: string, args: any) => {
    const res = await tools.call("manage_starmap", args, { id, permission: "ask" });
    if (!res.ok) throw Error(String(res.result));
    return res.result;
  };
  for (const view of [await call("outsider", { action: "list" }), await call("outsider", { action: "get", mapId }), await starmaps.getSpaceOverview(space.id, "outsider")]) {
    const raw = JSON.stringify(view);
    for (const secret of ["私密星图名", "私密种子", "私密搜索词", "私密星点标签", "私密标签", "私密连线备注", "Alpha会话", rA.id, rB.id, "琥珀色星空投影仪"])
      assert.equal(raw.includes(secret), false, `outsider must not see ${secret}`);
  }
  assert.equal((await call("sessC", { action: "get", mapId })).nodes.length, map.nodes.length, "space member sees all shared nodes");

  // Batch unshare both sessA records -> sessB loses all sessA metadata and the edge between them.
  const p = await starmaps.previewConfirm({ action: "unshare", spaceId: space.id, refs: [{ session: "sessA", record: rA.id }, { session: "sessA", record: rA2.id }] }, TAB_A);
  const res = await starmaps.confirmAction({ tab: TAB_A, ticket: p.ticket, action: p.action, target: p.target }, TAB_A);
  assert.equal(res.applied, 2);
  const afterUnshare = await starmaps.getMap(mapId, "sessB");
  const afterRaw = JSON.stringify(afterUnshare);
  assert.equal(afterUnshare.sessionNames.sessA, undefined);
  assert.equal(afterUnshare.edges.length, 0, "edge is hidden when either endpoint is invisible");
  for (const secret of ["私密星点标签", "私密标签", "私密连线备注", "琥珀色星空投影仪", rA.id])
    assert.equal(afterRaw.includes(secret), false, `unshared details must disappear: ${secret}`);
  assert.equal((await starmaps.getSpaceOverview(space.id, "sessB")).entries.length, 1);

  const leave = await starmaps.previewConfirm({ action: "leave", spaceId: space.id, sessionIds: ["sessB"] }, TAB_A);
  await starmaps.confirmAction({ tab: TAB_A, ticket: leave.ticket, action: leave.action, target: leave.target }, TAB_A);
  const afterLeave = await starmaps.getSpaceOverview(space.id, "sessB");
  assert.ok(afterLeave.entries.every((entry: any) => entry.session === "sessB"), "left session only sees its own records");
  assert.equal(afterLeave.sessionNames.sessA, undefined);
});

test("suggestions verify proposing session read access, allow own unshared records and reject pasted bodies", async (t) => {
  const { starmaps, tools, engine, space, rA, rA2, rB } = await fixture(t);
  await engine.settings("sessD", { enabled: true, half_life_days: 30, recall_tokens: 800 }, []);
  const call = async (id: string, args: any) => {
    const res = await tools.call("manage_starmap", args, { id, permission: "ask" });
    return res.ok ? res.result : { error: String(res.result) };
  };
  assert.ok((await call("sessD", { action: "suggest_share", spaceId: space.id, refs: [{ session: "sessA", record: rA.id }], reason: "越权建议" })).error);
  assert.ok((await call("sessD", { action: "suggest_edge", refs: [{ session: "sessA", record: rA.id }, { session: "sessB", record: rB.id }], reason: "越权连线", kind: "cause" })).error);
  assert.ok((await call("sessD", { action: "suggest_revise", refs: [{ session: "sessA", record: rA.id }], reason: "越权修订" })).error);
  const join = await call("sessD", { action: "suggest_join", spaceId: space.id, sessionIds: ["sessD"], reason: "希望加入" });
  assert.equal(join.ok, true, "join suggestion needs no record reference");
  const own = await call("sessA", { action: "suggest_share", spaceId: space.id, refs: [{ session: "sessA", record: rA2.id }], reason: "本会话尚未分享的记忆" });
  assert.equal(own.ok, true, "WL can still propose sharing its own session's unshared records");
  const edge = await call("sessA", { action: "suggest_edge", refs: [{ session: "sessA", record: rA2.id }, { session: "sessB", record: rB.id }], reason: "主题相符", kind: "cause" });
  assert.equal(edge.ok, true);
  assert.ok((await call("sessA", { action: "suggest_share", spaceId: space.id, refs: [{ session: "sessA", record: rA2.id }], reason: "请分享：" + "周末去海边灯塔看日出的约定已经定好" })).error, "reason must not paste memory body");
  const list = await starmaps.listSuggestions();
  assert.equal(list.find((s: any) => s.id === own.id)?.refs.length, 1);
  assert.equal(list.find((s: any) => s.id === join.id)?.refs.length, 0);
  assert.equal(list.find((s: any) => s.id === edge.id)?.edgeKind, "cause");
});

test("preview snapshots match versions under concurrent writes and show revise scope", async (t) => {
  const { starmaps, engine, space, rA } = await fixture(t);
  const payload = (preview: any, tab: string) => ({ tab, ticket: preview.ticket, action: preview.action, target: preview.target });

  // Share preview bound to members [sessA, sessB, sessC]; another window adds sessD.
  await engine.change("sessA", rA.id, "unshare", space.id);
  const share = await starmaps.previewConfirm({ action: "share", spaceId: space.id, refs: [{ session: "sessA", record: rA.id }] }, TAB_A);
  assert.deepEqual(share.gainsAccess.sort(), ["sessA", "sessB", "sessC"]);
  const join = await starmaps.previewConfirm({ action: "join", spaceId: space.id, sessionIds: ["sessD"] }, TAB_B);
  assert.ok(join.records.length >= 2, "join preview lists all shared records the new member will gain");
  assert.equal((await starmaps.confirmAction(payload(join, TAB_B), TAB_B)).ok, true);
  await assert.rejects(() => starmaps.confirmAction(payload(share, TAB_A), TAB_A), (e: any) => e.status === 409, "stale share preview must not grant sessD access");
  assert.equal((await engine.authorizedRecords("sessD", [{ session: "sessA", record: rA.id }])).length, 0);
  const reshare = await starmaps.previewConfirm({ action: "share", spaceId: space.id, refs: [{ session: "sessA", record: rA.id }] }, TAB_A);
  assert.equal((await starmaps.confirmAction(payload(reshare, TAB_A), TAB_A)).ok, true);

  // A record body revision invalidates a join ticket issued before the revision.
  const join2 = await starmaps.previewConfirm({ action: "join", spaceId: space.id, sessionIds: ["sessD"] }, TAB_A);
  assert.ok(join2.records.every((r: any) => r.text), "preview shows what joining session would read");
  const revise = await starmaps.previewConfirm({ action: "revise", session: "sessA", record: rA.id, text: "修订后的合成正文" }, TAB_B);
  assert.equal(revise.oldText, "琥珀色星空投影仪放在书房第二层书架");
  assert.equal(revise.proposedText, "修订后的合成正文");
  assert.ok(revise.affectedSpaces.some((s: any) => s.id === space.id));
  assert.ok(revise.affectedSessions.includes("sessA") && revise.affectedSessions.includes("sessB"));
  assert.equal((await starmaps.confirmAction(payload(revise, TAB_B), TAB_B)).ok, true);
  await assert.rejects(() => starmaps.confirmAction(payload(join2, TAB_A), TAB_A), (e: any) => e.status === 409, "revised text invalidates earlier join preview");
});

test("concurrent leave+join merge safely, fresh empty session join and atomic batch share/unshare", async (t) => {
  const { starmaps, engine, memory, space, rA, rA2, rB } = await fixture(t);
  const second = await engine.createSpace("目标空间");
  await engine.settings("sessC", { enabled: true, half_life_days: 30, recall_tokens: 800 }, [space.id]);
  await engine.change("sessA", rA.id, "share", space.id);
  const pLeave = await starmaps.previewConfirm({ action: "leave", spaceId: space.id, sessionIds: ["sessC"] }, TAB_A);
  const pJoin = await starmaps.previewConfirm({ action: "join", spaceId: second.id, sessionIds: ["sessC"] }, TAB_B);
  const results = await Promise.allSettled([
    starmaps.confirmAction({ tab: TAB_A, ticket: pLeave.ticket, action: pLeave.action, target: pLeave.target }, TAB_A),
    starmaps.confirmAction({ tab: TAB_B, ticket: pJoin.ticket, action: pJoin.action, target: pJoin.target }, TAB_B),
  ]);
  assert.ok(results.every((r) => r.status === "fulfilled"), "independent leave+join tickets can both merge");
  const memberships = (await engine.state("sessC")).memberships;
  assert.deepEqual(memberships, [second.id], "session ends only in the new space");
  assert.equal((await engine.authorizedRecords("sessC", [{ session: "sessA", record: rA.id }])).length, 0, "old space content is no longer readable");

  await memory.saveSessionMeta("sessFresh", { name: "新建空会话" });
  const fresh = await starmaps.previewConfirm({ action: "join", spaceId: space.id, sessionIds: ["sessFresh"] }, TAB_A);
  assert.equal((await starmaps.confirmAction({ tab: TAB_A, ticket: fresh.ticket, action: fresh.action, target: fresh.target }, TAB_A)).ok, true);
  assert.ok((await engine.state("sessFresh")).memberships.includes(space.id));
  assert.equal((await engine.authorizedRecords("sessFresh", [{ session: "sessA", record: rA.id }])).length, 1);

  const created = await starmaps.createMap({ spaceId: space.id, seed: "batch", targetCount: 10 });
  const batchShare = await starmaps.previewConfirm({ action: "share", spaceId: space.id, refs: [{ session: "sessB", record: rB.id }, { session: "sessA", record: rA2.id }] }, TAB_A);
  const shared = await starmaps.confirmAction({ tab: TAB_A, ticket: batchShare.ticket, action: batchShare.action, target: batchShare.target }, TAB_A);
  assert.equal(shared.atomic, true);
  assert.equal(shared.applied, 0, "repeat share of already-shared refs reports zero actual changes");
  assert.equal(shared.sharedRefsAffected, 0);
  assert.deepEqual(shared.appliedRefs, []);
  const allRefs = await engineSpaceRefs(starmaps, space.id);
  assert.ok(allRefs.some((r: any) => r.record === rB.id) && allRefs.some((r: any) => r.record === rA2.id));
  assert.ok((await starmaps.getMap(created.id)).nodes.some((n: any) => n.refId === rB.id));

  const batchUnshare = await starmaps.previewConfirm({ action: "unshare", spaceId: space.id, refs: [{ session: "sessB", record: rB.id }, { session: "sessA", record: rA2.id }] }, TAB_A);
  const revoked = await starmaps.confirmAction({ tab: TAB_A, ticket: batchUnshare.ticket, action: batchUnshare.action, target: batchUnshare.target }, TAB_A);
  assert.equal(revoked.atomic, true);
  assert.equal(revoked.applied, 2);
  const remaining = await engineSpaceRefs(starmaps, space.id);
  assert.equal(remaining.some((r: any) => r.record === rB.id || r.record === rA2.id), false);
  assert.equal((await starmaps.getMap(created.id)).nodes.some((n: any) => n.refId === rB.id), false);

  // A stale cancel for an earlier ticket must not clear a newer preview on the same tab.
  const old = await starmaps.previewConfirm({ action: "share", spaceId: space.id, refs: [{ session: "sessB", record: rB.id }] }, TAB_A);
  const recent = await starmaps.previewConfirm({ action: "share", spaceId: space.id, refs: [{ session: "sessA", record: rA2.id }] }, TAB_A);
  await assert.rejects(() => starmaps.cancelConfirm({ tab: TAB_A, ticket: old.ticket, action: old.action, target: old.target }, TAB_A), (e: any) => e.status === 409);
  assert.equal((await starmaps.confirmAction({ tab: TAB_A, ticket: recent.ticket, action: recent.action, target: recent.target }, TAB_A)).ok, true);
});

test("map annotations require owning-space membership even when bodies remain readable via another space", async (t) => {
  const { starmaps, engine, tools, space, rA, rA2 } = await fixture(t);
  const second = await engine.createSpace("第二个共享空间");
  const defaults = { enabled: true, half_life_days: 30, recall_tokens: 800 };
  await engine.settings("sessA", defaults, [space.id, second.id]);
  await engine.change("sessA", rA.id, "share", second.id);
  await engine.change("sessA", rA2.id, "share", second.id);
  await engine.settings("sessB", defaults, [space.id, second.id]);
  const created = await starmaps.createMap({ spaceId: space.id, seed: "space-one", targetCount: 10 });
  const mapId = created.id;
  const before = await starmaps.getMap(mapId);
  const [a, b] = before.nodes.filter((n: any) => [rA.id, rA2.id].includes(n.refId));
  assert.ok(a && b);
  await starmaps.addEdge(mapId, { revision: before.revision, from: a.id, to: b.id, note: "原有关系", kind: "cause" });
  const call = (arg: any) => tools.call("manage_starmap", arg, { id: "sessB", permission: "ask" });
  assert.equal(((await call({ action: "get", mapId })) as any).result.nodes.length, 3);

  const leave = await starmaps.previewConfirm({ action: "leave", spaceId: space.id, sessionIds: ["sessB"] }, TAB_A);
  assert.equal((await starmaps.confirmAction({ tab: TAB_A, ticket: leave.ticket, action: leave.action, target: leave.target }, TAB_A)).ok, true);
  let map = await starmaps.getMap(mapId);
  await starmaps.updateNode(mapId, a.id, { revision: map.revision, label: "退出后才写入的专属标签", tags: ["离开后新增的说明"] });
  map = await starmaps.getMap(mapId);
  await starmaps.updateEdge(mapId, map.edges[0].id, { revision: map.revision, note: "一小时前没有的关系备注" });

  const detail = (await call({ action: "get", mapId })) as any;
  assert.equal(detail.ok, true);
  assert.deepEqual(detail.result.nodes, []);
  assert.deepEqual(detail.result.edges, []);
  const body = JSON.stringify(detail.result);
  assert.equal(body.includes("退出后才写入的专属标签"), false);
  assert.equal(body.includes("离开后新增的说明"), false);
  assert.equal(body.includes("一小时前没有的关系备注"), false);
  assert.equal((await starmaps.getSpaceOverview(space.id, "sessB")).entries.length, 0);
  // Legitimate access to the underlying body through the second space is untouched.
  assert.equal((await engine.authorizedRecords("sessB", [{ session: "sessA", record: rA.id }])).length, 1);
  // Console management keeps full visibility.
  const consoleText = JSON.stringify(await starmaps.getMap(mapId));
  assert.equal(consoleText.includes("退出后才写入的专属标签"), true);
  assert.equal(consoleText.includes("一小时前没有的关系备注"), true);
});

test("revision preview binds the edit-session baseline and refuses stale-draft overwrite", async (t) => {
  const { starmaps, engine, tools, space } = await fixture(t);
  const longText = "这是很长的合成航行记录。".repeat(13);
  const rec = await engine.record("sessA", { kind: "episode", text: longText + "初始备注", source: "user" });
  await engine.change("sessA", rec.id, "share", space.id);
  const baseline = longText + "初始备注";
  const pB = await starmaps.previewConfirm({ action: "revise", session: "sessA", record: rec.id, text: baseline + "乙窗末尾确认", baseText: baseline }, TAB_B);
  assert.equal(pB.conflict, undefined);
  assert.equal((await starmaps.confirmAction({ tab: TAB_B, ticket: pB.ticket, action: pB.action, target: pB.target }, TAB_B)).ok, true);
  const bText = baseline + "乙窗末尾确认";
  const pA = await starmaps.previewConfirm({ action: "revise", session: "sessA", record: rec.id, text: "甲窗开头。" + baseline, baseText: baseline }, TAB_A);
  assert.equal(pA.conflict, true);
  assert.equal(pA.baseText, baseline);
  assert.equal(pA.oldText, bText, "conflict preview must expose the complete current text");
  await assert.rejects(() => starmaps.confirmAction({ tab: TAB_A, ticket: pA.ticket, action: pA.action, target: pA.target }, TAB_A), (e: any) => e.status === 409);
  assert.equal((await engine.recordsByIds("sessA", [rec.id]))[0].text, bText, "stale draft never overwrites the later edit");
  assert.equal((await tools.call("manage_starmap", { action: "get", mapId: "" }, { id: "sessB", permission: "ask" }))?.ok, false);
  const pFresh = await starmaps.previewConfirm({ action: "revise", session: "sessA", record: rec.id, text: "甲窗开头。" + bText, baseText: bText }, TAB_A);
  assert.equal(pFresh.conflict, undefined);
  assert.equal((await starmaps.confirmAction({ tab: TAB_A, ticket: pFresh.ticket, action: pFresh.action, target: pFresh.target }, TAB_A)).ok, true);
});

test("batch leave rollback failure reports who still has access and never asks exited members to re-join", async (t) => {
  const { memory, engine, starmaps, space, rA } = await fixture(t);
  const preview = await starmaps.previewConfirm({ action: "leave", spaceId: space.id, sessionIds: ["sessB", "sessC"] }, TAB_A);
  const prefix = join(memory.root, "sessions");
  const originalOpen = io.open;
  let writes = 0;
  io.open = (async (file: any, flags: any, ...args: any[]) => {
    const path = String(file);
    if (flags === "wx" && path.startsWith(prefix) && /[\\/](sessB|sessC)[\\/]knowledge[\\/]state\.json\.[a-z0-9-]+\.tmp$/.test(path)) {
      writes++;
      // 1st: sessB leaves. 2nd: sessC leave fails. 3rd: sessB rollback fails too.
      if (writes >= 2) throw Object.assign(new Error("synthetic ENOSPC"), { code: "ENOSPC" });
    }
    return (originalOpen as any).call(io, file, flags, ...args);
  }) as any;
  syncBuiltinESMExports();
  let error: any;
  try {
    error = await starmaps.confirmAction({ tab: TAB_A, ticket: preview.ticket, action: preview.action, target: preview.target }, TAB_A).catch((e: any) => e);
  } finally {
    io.open = originalOpen;
    syncBuiltinESMExports();
  }
  assert.equal(writes, 3);
  assert.equal(error.status, 409);
  assert.equal(error.retryable, true);
  assert.match(error.message, /sessC（Gamma会话） 仍有该共享空间的读取权限/);
  assert.match(error.message, /sessB（Beta会话） 已退出，无读取权限/);
  assert.match(error.message, /请重新预览并确认退出 sessC（Gamma会话）/);
  assert.equal(/重新加入/.test(error.message), false, "must not ask exited members to re-join (that would re-grant access)");
  assert.deepEqual(error.failedRollback, ["sessB"]);
  assert.deepEqual(error.unconfirmedSessions, ["sessB"]);
  assert.equal((await engine.state("sessB")).memberships.includes(space.id), false);
  assert.equal((await engine.state("sessC")).memberships.includes(space.id), true);
  assert.equal((await engine.authorizedRecords("sessB", [{ session: "sessA", record: rA.id }])).length, 0);

  // Following the corrected hint only needs to confirm leaving the member that still has access.
  const retry = await starmaps.previewConfirm({ action: "leave", spaceId: space.id, sessionIds: ["sessC"] }, TAB_A);
  assert.equal((await starmaps.confirmAction({ tab: TAB_A, ticket: retry.ticket, action: retry.action, target: retry.target }, TAB_A)).ok, true);
  assert.equal((await engine.state("sessC")).memberships.includes(space.id), false);
  assert.equal((await engine.authorizedRecords("sessC", [{ session: "sessA", record: rA.id }])).length, 0);
});

test("suggestion reason rejects arbitrary body fragments, not just the first eight characters", async (t) => {
  const { tools, space, rA } = await fixture(t);
  const call = (reason: string, extra: any = {}) =>
    tools.call("manage_starmap", { action: "suggest_share", refs: [{ session: "sessA", record: rA.id }], reason, ...extra }, { id: "sessB", permission: "ask" });
  assert.equal(((await call(rA.text.slice(-8))) as any).ok, false, "trailing 8-char body fragment is rejected");
  assert.equal(((await call(rA.text.slice(6, 14))) as any).ok, false, "middle 8-char body fragment is rejected");
  assert.equal(((await call("这两条记忆适合放在一起")) as any).ok, true, "short neutral reason still works");
  const join = await tools.call("manage_starmap", { action: "suggest_join", spaceId: space.id, reason: rA.text.slice(-8) }, { id: "sessB", permission: "ask" });
  assert.equal(join.ok, false, "join without refs also rejects readable body fragments");
});

test("batch join failure never directs revoking pre-existing members", async (t) => {
  const { memory, engine, starmaps, space } = await fixture(t);
  const defaults = { enabled: true, half_life_days: 30, recall_tokens: 800 };
  // sessB is already a member, sessC is the only new target of this batch.
  await engine.settings("sessC", defaults, []);
  assert.equal((await engine.state("sessB")).memberships.includes(space.id), true);
  assert.equal((await engine.state("sessC")).memberships.includes(space.id), false);
  const preview = await starmaps.previewConfirm({ action: "join", spaceId: space.id, sessionIds: ["sessB", "sessC"] }, TAB_A);
  const prefix = join(memory.root, "sessions");
  const originalOpen = io.open;
  let writes = 0;
  io.open = (async (file: any, flags: any, ...args: any[]) => {
    const path = String(file);
    if (flags === "wx" && path.startsWith(prefix) && /[\\/]sessC[\\/]knowledge[\\/]state\.json\.[a-z0-9-]+\.tmp$/.test(path)) {
      writes++;
      throw Object.assign(new Error("synthetic ENOSPC"), { code: "ENOSPC" });
    }
    return (originalOpen as any).call(io, file, flags, ...args);
  }) as any;
  syncBuiltinESMExports();
  let error: any;
  try {
    error = await starmaps.confirmAction({ tab: TAB_A, ticket: preview.ticket, action: preview.action, target: preview.target }, TAB_A).catch((e: any) => e);
  } finally {
    io.open = originalOpen;
    syncBuiltinESMExports();
  }
  assert.equal(writes, 1, "pre-existing member needs no write");
  assert.equal(error.status, 409);
  assert.match(error.message, /已回滚/);
  assert.doesNotMatch(error.message, /请重新预览并确认退出 sessB/);
  assert.equal(error.unconfirmedSessions, undefined);
  assert.equal((await engine.state("sessB")).memberships.includes(space.id), true, "pre-existing permission is preserved");
  assert.equal((await engine.state("sessC")).memberships.includes(space.id), false);
});

test("batch join failure names only newly added residual members, not pre-existing ones", async (t) => {
  const { memory, engine, starmaps, space } = await fixture(t);
  const defaults = { enabled: true, half_life_days: 30, recall_tokens: 800 };
  await memory.saveSessionMeta("sessD", { name: "Delta会话" });
  await engine.settings("sessD", defaults, []);
  await engine.settings("sessC", defaults, []);
  const preview = await starmaps.previewConfirm({ action: "join", spaceId: space.id, sessionIds: ["sessB", "sessC", "sessD"] }, TAB_A);
  const prefix = join(memory.root, "sessions");
  const originalOpen = io.open;
  let writes = 0;
  io.open = (async (file: any, flags: any, ...args: any[]) => {
    const path = String(file);
    if (flags === "wx" && path.startsWith(prefix) && /[\\/](sessC|sessD)[\\/]knowledge[\\/]state\.json\.[a-z0-9-]+\.tmp$/.test(path)) {
      writes++;
      // 1st: sessC joins. 2nd: sessD join fails. 3rd: sessC rollback fails too.
      if (writes >= 2) throw Object.assign(new Error("synthetic ENOSPC"), { code: "ENOSPC" });
    }
    return (originalOpen as any).call(io, file, flags, ...args);
  }) as any;
  syncBuiltinESMExports();
  let error: any;
  try {
    error = await starmaps.confirmAction({ tab: TAB_A, ticket: preview.ticket, action: preview.action, target: preview.target }, TAB_A).catch((e: any) => e);
  } finally {
    io.open = originalOpen;
    syncBuiltinESMExports();
  }
  assert.equal(writes, 3);
  assert.equal(error.status, 409);
  assert.match(error.message, /请重新预览并确认退出 sessC（Gamma会话）/);
  assert.doesNotMatch(error.message, /请重新预览并确认退出 sessB/);
  assert.deepEqual(error.unconfirmedSessions, ["sessC"]);
  assert.equal((await engine.state("sessB")).memberships.includes(space.id), true, "pre-existing member keeps access");
  assert.equal((await engine.state("sessC")).memberships.includes(space.id), true, "newly added residual still has access");
  assert.equal((await engine.state("sessD")).memberships.includes(space.id), false);
});

test("batch rollback preserves eligibility when a restored state has duplicate space IDs", async (t) => {
  const { memory, engine, starmaps, space } = await fixture(t);
  const defaults = { enabled: true, half_life_days: 30, recall_tokens: 800 };
  await memory.saveSessionMeta("sessD", { name: "Delta会话" });
  await engine.settings("sessD", defaults, [space.id]);
  // Synthetic inconsistent history accepted by backup/restore: sessC has no access to the space,
  // but carries unrelated duplicate IDs that a Set-based writeback would silently collapse.
  const file = join(memory.root, "sessions", "sessC", "knowledge", "state.json");
  const state = JSON.parse(await io.readFile(file, "utf8"));
  state.memberships = ["legacy-duplicate", "legacy-duplicate"];
  await io.writeFile(file, JSON.stringify(state, null, 2));
  const preview = await starmaps.previewConfirm({ action: "leave", spaceId: space.id, sessionIds: ["sessC", "sessD"] }, TAB_A);
  const prefix = join(memory.root, "sessions");
  const originalOpen = io.open;
  io.open = (async (file: any, flags: any, ...args: any[]) => {
    const path = String(file);
    if (flags === "wx" && path.startsWith(prefix) && /[\\/]sessD[\\/]knowledge[\\/]state\.json\.[a-z0-9-]+\.tmp$/.test(path))
      throw Object.assign(new Error("synthetic ENOSPC"), { code: "ENOSPC" });
    return (originalOpen as any).call(io, file, flags, ...args);
  }) as any;
  syncBuiltinESMExports();
  let error: any;
  try {
    error = await starmaps.confirmAction({ tab: TAB_A, ticket: preview.ticket, action: preview.action, target: preview.target }, TAB_A).catch((e: any) => e);
  } finally {
    io.open = originalOpen;
    syncBuiltinESMExports();
  }
  assert.equal(error.status, 409, JSON.stringify(error));
  assert.match(error.message, /已回滚/);
  assert.equal((await engine.state("sessC")).memberships.includes(space.id), false, "rollback must not grant access");
  assert.deepEqual((await engine.state("sessC")).memberships, state.memberships, "unrelated duplicates stay untouched");
  assert.equal((await engine.state("sessD")).memberships.includes(space.id), true, "existing member keeps access");
});

test("batch join rollback with unreadable pre-existing member gives a neutral check hint only", async (t) => {
  const { memory, engine, starmaps, space } = await fixture(t);
  const defaults = { enabled: true, half_life_days: 30, recall_tokens: 800 };
  await engine.settings("sessC", defaults, []);
  const preview = await starmaps.previewConfirm({ action: "join", spaceId: space.id, sessionIds: ["sessB", "sessC"] }, TAB_A);
  const prefix = join(memory.root, "sessions");
  const originalOpen = io.open;
  const originalReadFile = io.readFile;
  let attempted = false, failed = false;
  io.open = (async (file: any, flags: any, ...args: any[]) => {
    const path = String(file);
    if (flags === "wx" && path.startsWith(prefix) && /[\\/]sessC[\\/]knowledge[\\/]state\.json\.[a-z0-9-]+\.tmp$/.test(path)) {
      attempted = true;
      throw Object.assign(new Error("synthetic ENOSPC"), { code: "ENOSPC" });
    }
    return (originalOpen as any).call(io, file, flags, ...args);
  }) as any;
  io.readFile = (async (file: any, ...args: any[]) => {
    const path = String(file);
    if (attempted && !failed && /[\\/]sessB[\\/]knowledge[\\/]state\.json$/.test(path)) {
      failed = true;
      throw Object.assign(new Error("synthetic EIO on read"), { code: "EIO" });
    }
    return (originalReadFile as any).call(io, file, ...args);
  }) as any;
  syncBuiltinESMExports();
  let error: any;
  try {
    error = await starmaps.confirmAction({ tab: TAB_A, ticket: preview.ticket, action: preview.action, target: preview.target }, TAB_A).catch((e: any) => e);
  } finally {
    io.open = originalOpen;
    io.readFile = originalReadFile;
    syncBuiltinESMExports();
  }
  assert.equal(failed, true, "injected readback failure");
  assert.equal(error.status, 409, JSON.stringify(error));
  assert.match(error.message, /状态读取失败，无法确认/);
  assert.match(error.message, /请逐个核对 sessB（Beta会话） 在该共享空间的成员状态$/);
  assert.doesNotMatch(error.message, /请重新预览并确认退出/);
  assert.equal((await engine.state("sessB")).memberships.includes(space.id), true, "pre-existing permission stays intact");
  assert.equal((await engine.state("sessC")).memberships.includes(space.id), false);
});

test("stale member-list preview reports only remaining eligibility changes", async (t) => {
  const { memory, engine, starmaps, space } = await fixture(t);
  const defaults = { enabled: true, half_life_days: 30, recall_tokens: 800 };
  await memory.saveSessionMeta("sessD", { name: "Delta会话" });
  await engine.settings("sessD", defaults, []);
  // Another window already completed the join before this stale preview is created.
  const other = await starmaps.previewConfirm({ action: "join", spaceId: space.id, sessionIds: ["sessD"] }, TAB_B);
  await starmaps.confirmAction({ tab: TAB_B, ticket: other.ticket, action: other.action, target: other.target }, TAB_B);
  const stale = await starmaps.previewConfirm({ action: "join", spaceId: space.id, sessionIds: ["sessB", "sessD"] }, TAB_A);
  assert.deepEqual(stale.gainsAccess, [], "already-member session is not listed as gaining access");
  const res = await starmaps.confirmAction({ tab: TAB_A, ticket: stale.ticket, action: stale.action, target: stale.target }, TAB_A);
  assert.equal(res.applied, 0, "no actual membership change is reported");
  assert.deepEqual(res.appliedSessions, []);
  assert.equal((await engine.state("sessD")).memberships.includes(space.id), true);
});

test("confirmation re-checks the previewed membership scope inside the shared write queue", async (t) => {
  const { memory, engine, starmaps, space } = await fixture(t);
  const defaults = { enabled: true, half_life_days: 30, recall_tokens: 800 };
  await memory.saveSessionMeta("sessD", { name: "Delta会话" });
  await engine.settings("sessD", defaults, []);
  // sessB is already in the space, so only sessD is in the previewed change scope.
  const preview = await starmaps.previewConfirm({ action: "join", spaceId: space.id, sessionIds: ["sessB", "sessD"] }, TAB_A);
  assert.deepEqual(preview.gainsAccess, ["sessD"]);
  const payload = { tab: TAB_A, ticket: preview.ticket, action: preview.action, target: preview.target };
  // Another window leaves the space after the initial version check, before A enters the queue.
  const original = memory.listSessionMeta;
  let calls = 0;
  memory.listSessionMeta = async function (...args: any[]) {
    const res = await original.apply(this, args as any);
    if (++calls === 2) await engine.settings("sessB", defaults, []);
    return res;
  };
  try {
    await assert.rejects(() => starmaps.confirmAction(payload, TAB_A), (e: any) => e.status === 409);
  } finally {
    memory.listSessionMeta = original;
  }
  assert.equal((await engine.state("sessB")).memberships.includes(space.id), false, "other window's leave is preserved");
  assert.equal((await engine.state("sessD")).memberships.includes(space.id), false, "previewed change is not applied when scope changed");
  await assert.rejects(() => starmaps.confirmAction(payload, TAB_A), (e: any) => e.status === 409, "old ticket cannot be replayed");
  // Re-previewing the new state allows both sessions to join explicitly.
  const retry = await starmaps.previewConfirm({ action: "join", spaceId: space.id, sessionIds: ["sessB", "sessD"] }, TAB_A);
  assert.deepEqual(retry.gainsAccess, ["sessB", "sessD"]);
  const done = await starmaps.confirmAction({ tab: TAB_A, ticket: retry.ticket, action: retry.action, target: retry.target }, TAB_A);
  assert.equal(done.applied, 2);
  assert.equal((await engine.state("sessB")).memberships.includes(space.id), true);
  assert.equal((await engine.state("sessD")).memberships.includes(space.id), true);
});


test("stale share/unshare and revise previews conflict when another window changes the authorization scope", async (t) => {
  const { starmaps, engine, space, rA } = await fixture(t);
  const payload = (preview: any, tab: string) => ({ tab, ticket: preview.ticket, action: preview.action, target: preview.target });
  const originalVersion = engine.spaceDataVersion.bind(engine);

  // 1) A previews re-sharing an already-shared ref; B withdraws it during A's version check.
  const share = await starmaps.previewConfirm({ action: "share", spaceId: space.id, refs: [{ session: "sessA", record: rA.id }] }, TAB_A);
  let calls = 0;
  engine.spaceDataVersion = async () => {
    const res = await originalVersion();
    if (++calls === 1) await engine.change("sessA", rA.id, "unshare", space.id);
    return res;
  };
  try {
    await assert.rejects(() => starmaps.confirmAction(payload(share, TAB_A), TAB_A), (e: any) => e.status === 409);
  } finally { engine.spaceDataVersion = originalVersion; }
  assert.equal((await engineSpaceRefs(starmaps, space.id)).some((r: any) => r.record === rA.id), false, "B's unshare stays effective");
  await assert.rejects(() => starmaps.confirmAction(payload(share, TAB_A), TAB_A), (e: any) => e.status === 409, "old ticket cannot be replayed");

  // 2) A previews revising an unshared record; B shares it during A's version check.
  const rA2 = await engine.record("sessA", { kind: "episode", text: "未共享的夜航船票", source: "user" });
  const before = await starmaps.previewConfirm({ action: "revise", session: "sessA", record: rA2.id, text: "修订后的夜航船票" }, TAB_A);
  assert.deepEqual(before.affectedSpaces, []);
  calls = 0;
  engine.spaceDataVersion = async () => {
    const res = await originalVersion();
    if (++calls === 1) await engine.change("sessA", rA2.id, "share", space.id);
    return res;
  };
  try {
    await assert.rejects(() => starmaps.confirmAction(payload(before, TAB_A), TAB_A), (e: any) => e.status === 409);
  } finally { engine.spaceDataVersion = originalVersion; }
  const stored = (await engine.state("sessA")).records.find((x: any) => x.id === rA2.id);
  assert.equal(stored.text, "未共享的夜航船票", "revise did not leak a new body to the newly added readers");
  assert.equal((await engine.authorizedRecords("sessB", [{ session: "sessA", record: rA2.id }])).length, 1, "B's share stays effective");
  await assert.rejects(() => starmaps.confirmAction(payload(before, TAB_A), TAB_A), (e: any) => e.status === 409);
});

test("preview overlapping write binds one consistent snapshot and refuses first confirmation", async (t) => {
  const { memory, starmaps, engine, space, rA, rA2 } = await fixture(t);
  await memory.saveSessionMeta("sessD", { name: "Delta会话" });
  await engine.settings("sessD", { enabled: true, half_life_days: 30, recall_tokens: 800 }, []);
  const originalVersion = engine.spaceDataVersion.bind(engine);
  const input = { action: "join", spaceId: space.id, sessionIds: ["sessD"] };

  // Withdraw rA during join preview's baseline version read: dialog must list the post-change
  // shared list from ONE snapshot (no rA), and first confirm must still 409 rather than partially apply.
  let calls = 0;
  engine.spaceDataVersion = async () => {
    const v = await originalVersion();
    if (++calls === 1) await engine.change("sessA", rA.id, "unshare", space.id);
    return v;
  };
  let overlapPreview: any;
  try {
    overlapPreview = await starmaps.previewConfirm(input, TAB_A);
  } finally { engine.spaceDataVersion = originalVersion; }
  assert.ok(!overlapPreview.records.some((r: any) => r.record === rA.id), "dialog snapshot must not show pre-withdrawal shared ref");
  assert.ok(overlapPreview.records.some((r: any) => r.record === rA2.id), "dialog snapshot still shows refs that stayed shared");
  await assert.rejects(
    () => starmaps.confirmAction({ tab: TAB_A, ticket: overlapPreview.ticket, action: overlapPreview.action, target: overlapPreview.target }, TAB_A),
    (e: any) => e.status === 409,
  );
  assert.equal((await engine.state("sessD")).memberships.includes(space.id), false, "stale join ticket grants no membership");

  // Roundtrip between baseline read and snapshot (unshare then reshare) also invalidates first confirm.
  calls = 0;
  engine.spaceDataVersion = async () => {
    const v = await originalVersion();
    if (++calls === 1) {
      await engine.change("sessA", rA.id, "unshare", space.id);
      await engine.change("sessA", rA.id, "share", space.id);
    }
    return v;
  };
  let roundtrip: any;
  try {
    roundtrip = await starmaps.previewConfirm(input, TAB_A);
  } finally { engine.spaceDataVersion = originalVersion; }
  assert.ok(roundtrip.records.some((r: any) => r.record === rA.id), "dialog shows the consistent post-roundtrip snapshot");
  await assert.rejects(
    () => starmaps.confirmAction({ tab: TAB_A, ticket: roundtrip.ticket, action: roundtrip.action, target: roundtrip.target }, TAB_A),
    (e: any) => e.status === 409,
  );
  assert.equal((await engine.state("sessD")).memberships.includes(space.id), false);

  // A normal stable preview still completes without holding memory.serial across user think time.
  const stable = await starmaps.previewConfirm(input, TAB_A);
  const done = await starmaps.confirmAction({ tab: TAB_A, ticket: stable.ticket, action: stable.action, target: stable.target }, TAB_A);
  assert.equal(done.ok, true);
  assert.ok((await engine.state("sessD")).memberships.includes(space.id));
});

test("revise confirmation acquires engine.inputEditGuard outside write queue and releases in finally", async (t) => {
  const { memory, engine, starmaps, rA } = await fixture(t);
  const originalSerial = memory.serial.bind(memory);
  let inQueue = false;
  memory.serial = async function <T>(fn: () => Promise<T>): Promise<T> {
    const outer = inQueue;
    inQueue = true;
    try { return await originalSerial(fn); }
    finally { inQueue = outer; }
  } as typeof memory.serial;
  const guardCalls: Array<{ id: string; inQueue: boolean }> = [];
  const originalGuard = engine.inputEditGuard;
  try {
    engine.inputEditGuard = (id: string) => {
      guardCalls.push({ id, inQueue });
      if (guardCalls.length === 1) throw new Error("会话正在处理，请结束后排除历史输入");
      let released = false;
      return () => { released = true; };
    };
    const busyPreview = await starmaps.previewConfirm({ action: "revise", session: "sessA", record: rA.id, text: "会话忙时不应写入" }, TAB_A);
    assert.equal(busyPreview.proposedText, "会话忙时不应写入", "preview is allowed while session is busy");
    await assert.rejects(
      () => starmaps.confirmAction({ tab: TAB_A, ticket: busyPreview.ticket, action: busyPreview.action, target: busyPreview.target }, TAB_A),
      (e: any) => e.message === "会话正在处理，请结束后排除历史输入" && !e.status,
    );
    assert.deepEqual(guardCalls[0], { id: "sessA", inQueue: false }, "edit guard must be acquired before entering memory.serial");
    const textAfterBusy = (await engine.state("sessA")).records.find((x: any) => x.id === rA.id).text;
    assert.equal(textAfterBusy, "琥珀色星空投影仪放在书房第二层书架", "busy guard rejection leaves original body untouched");

    // Same tab can re-preview immediately (confirm's busy flag was cleaned up), then a free session confirms and releases guard.
    const retry = await starmaps.previewConfirm({ action: "revise", session: "sessA", record: rA.id, text: "会话空闲后重新提交正文" }, TAB_A);
    const done = await starmaps.confirmAction({ tab: TAB_A, ticket: retry.ticket, action: retry.action, target: retry.target }, TAB_A);
    assert.equal(done.ok, true);
    assert.equal((await engine.state("sessA")).records.find((x: any) => x.id === rA.id).text, "会话空闲后重新提交正文");
    assert.equal(guardCalls.length, 2);
  } finally {
    engine.inputEditGuard = originalGuard;
    memory.serial = originalSerial;
  }
});

test("duplicate refs are deduplicated in suggestions, confirm targets and shared space file", async (t) => {
  const { starmaps, space, rC } = await fixture(t);
  const ref = { session: "sessC", record: rC.id };
  const sg = await starmaps.suggest("sessC", { kind: "share", spaceId: space.id, refs: [ref, ref], reason: "周末整理建议" });
  assert.equal(sg.ok, true);
  const listed = (await starmaps.listSuggestions()).find((s: any) => s.id === sg.id);
  assert.deepEqual(listed!.refs, [ref], "suggestion stores each record reference only once");

  const preview = await starmaps.previewConfirm({ action: "share", spaceId: space.id, refs: [ref, ref, ref] }, TAB_A);
  assert.deepEqual(preview.target.refs, [ref], "preview target refs are deduplicated");
  const shared = await starmaps.confirmAction({ tab: TAB_A, ticket: preview.ticket, action: preview.action, target: preview.target }, TAB_A);
  assert.equal(shared.ok, true);
  const afterShare = (await engineSpaceRefs(starmaps, space.id)).filter((r: any) => r.session === ref.session && r.record === rC.id);
  assert.equal(afterShare.length, 1, "spaces.json holds one copy");
  const overview = await starmaps.getSpaceOverview(space.id);
  assert.equal(overview.entries.filter((e: any) => e.record === rC.id).length, 1, "overview lists one row");

  const repeat = await starmaps.previewConfirm({ action: "share", spaceId: space.id, refs: [ref, ref] }, TAB_A);
  const repeatDone = await starmaps.confirmAction({ tab: TAB_A, ticket: repeat.ticket, action: repeat.action, target: repeat.target }, TAB_A);
  assert.equal(repeatDone.applied, 0, "repeat share of an already-shared ref reports zero actual changes");
  assert.equal(repeatDone.sharedRefsAffected, 0);
  assert.deepEqual(repeatDone.appliedRefs, []);

  const unshare = await starmaps.previewConfirm({ action: "unshare", spaceId: space.id, refs: [ref] }, TAB_A);
  await starmaps.confirmAction({ tab: TAB_A, ticket: unshare.ticket, action: unshare.action, target: unshare.target }, TAB_A);
  assert.equal((await engineSpaceRefs(starmaps, space.id)).filter((r: any) => r.record === rC.id).length, 0, "single unshare fully removes it");
});

test("share preview resolves record bodies via recordsByIds outside memory.serial", async (t) => {
  const { memory, engine, starmaps, space, rA2 } = await fixture(t);
  const originalSerial = memory.serial.bind(memory);
  let inQueue = false;
  memory.serial = async function <T>(fn: () => Promise<T>): Promise<T> {
    const outer = inQueue;
    inQueue = true;
    try { return await originalSerial(fn); }
    finally { inQueue = outer; }
  } as typeof memory.serial;
  const originalRecordsByIds = engine.recordsByIds.bind(engine);
  const calls: boolean[] = [];
  engine.recordsByIds = async (id: string, ids: string[]) => {
    calls.push(inQueue);
    return originalRecordsByIds(id, ids);
  };
  try {
    const preview = await starmaps.previewConfirm({ action: "share", spaceId: space.id, refs: [{ session: "sessA", record: rA2.id }] }, TAB_A);
    assert.ok(calls.length > 0, "share preview still resolves bodies via recordsByIds");
    assert.ok(calls.every((inside) => inside === false), "recordsByIds is never called inside memory.serial during preview");
    assert.equal(preview.records[0]?.text, rA2.text);
  } finally {
    engine.recordsByIds = originalRecordsByIds;
    memory.serial = originalSerial;
  }
});

test("chat originals resolve from the conversation history: share, leave and withdraw succeed without concurrency", async (t) => {
  const { memory, engine, starmaps, space } = await fixture(t);
  const text = "原始聊天消息：周六去北山赏梅";
  await writeChatRows(memory, "sessA", [{ id: "chat_msg_1", type: "message", role: "user", text, ts: "2026-01-01T10:00:00.000Z", session: "sessA" }]);
  const ref = { session: "sessA", record: "chat_msg_1" };

  const sharePreview = await starmaps.previewConfirm({ action: "share", spaceId: space.id, refs: [ref] }, TAB_A);
  assert.equal(sharePreview.records[0]?.text, text, "a plain chat message is listed with its body instead of a missing record");
  assert.equal(sharePreview.records[0]?.status, "active");
  const shared = await starmaps.confirmAction({ tab: TAB_A, ticket: sharePreview.ticket, action: sharePreview.action, target: sharePreview.target }, TAB_A);
  assert.equal(shared.ok, true);
  assert.equal((await engineSpaceRefs(starmaps, space.id)).filter((r: any) => r.record === "chat_msg_1").length, 1);

  const leavePreview = await starmaps.previewConfirm({ action: "leave", spaceId: space.id, sessionIds: ["sessB"] }, TAB_A);
  assert.ok(leavePreview.records.some((r: any) => r.record === "chat_msg_1" && r.text === text), "the shared chat original is listed for the leave preview");
  const left = await starmaps.confirmAction({ tab: TAB_A, ticket: leavePreview.ticket, action: leavePreview.action, target: leavePreview.target }, TAB_A);
  assert.equal(left.ok, true);
  assert.equal((await engine.state("sessB")).memberships.includes(space.id), false);

  const unsharePreview = await starmaps.previewConfirm({ action: "unshare", spaceId: space.id, refs: [ref] }, TAB_A);
  const withdrawn = await starmaps.confirmAction({ tab: TAB_A, ticket: unsharePreview.ticket, action: unsharePreview.action, target: unsharePreview.target }, TAB_A);
  assert.equal(withdrawn.ok, true);
  assert.equal((await engineSpaceRefs(starmaps, space.id)).filter((r: any) => r.record === "chat_msg_1").length, 0, "the chat original is withdrawn");
});

test("a chat original edited after the preview invalidates the confirmation before any write", async (t) => {
  const { memory, starmaps, space } = await fixture(t);
  const text = "原始聊天消息：周六去北山赏梅";
  const row = { id: "chat_msg_2", type: "message", role: "user", text, ts: "2026-01-01T10:00:00.000Z", session: "sessA" };
  await writeChatRows(memory, "sessA", [row]);
  const preview = await starmaps.previewConfirm({ action: "share", spaceId: space.id, refs: [{ session: "sessA", record: "chat_msg_2" }] }, TAB_A);
  assert.equal(preview.records[0]?.text, text);
  await writeChatRows(memory, "sessA", [{ ...row, text: text + "（已被其他窗口改写）" }]);
  await assert.rejects(
    () => starmaps.confirmAction({ tab: TAB_A, ticket: preview.ticket, action: preview.action, target: preview.target }, TAB_A),
    (e: any) => e.status === 409,
  );
  assert.equal((await engineSpaceRefs(starmaps, space.id)).filter((r: any) => r.record === "chat_msg_2").length, 0, "the stale confirmation writes nothing");

  const fresh = await starmaps.previewConfirm({ action: "share", spaceId: space.id, refs: [{ session: "sessA", record: "chat_msg_2" }] }, TAB_A);
  assert.equal(fresh.records[0]?.text, text + "（已被其他窗口改写）", "a fresh preview shows the current body");
  const accepted = await starmaps.confirmAction({ tab: TAB_A, ticket: fresh.ticket, action: fresh.action, target: fresh.target }, TAB_A);
  assert.equal(accepted.ok, true, "the rejection above came from the stale body, not from a permanently broken record");
  assert.equal((await engineSpaceRefs(starmaps, space.id)).filter((r: any) => r.record === "chat_msg_2").length, 1);
});

test("a chat original deleted after the preview invalidates the confirmation instead of being skipped", async (t) => {
  const { memory, starmaps, space } = await fixture(t);
  const row = { id: "chat_msg_3", type: "message", role: "user", text: "原始聊天消息：周六去北山赏梅", ts: "2026-01-01T10:00:00.000Z", session: "sessA" };
  await writeChatRows(memory, "sessA", [row]);
  const preview = await starmaps.previewConfirm({ action: "share", spaceId: space.id, refs: [{ session: "sessA", record: "chat_msg_3" }] }, TAB_A);
  assert.equal(preview.records[0]?.text, row.text);
  await writeChatRows(memory, "sessA", [{ ...row, id: "chat_msg_other" }]);
  await assert.rejects(
    () => starmaps.confirmAction({ tab: TAB_A, ticket: preview.ticket, action: preview.action, target: preview.target }, TAB_A),
    (e: any) => e.status === 409,
  );
  assert.equal((await engineSpaceRefs(starmaps, space.id)).filter((r: any) => r.record === "chat_msg_3").length, 0, "a vanished chat original is not shared");
});
