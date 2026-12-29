import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { temporaryDirectory } from "./temporary-directory.ts";
import { boot } from "../core/index.ts";

test("memory V2 routes enforce login, local-fact limits and revisions, and explicit sharing settings", async () => {
  const root = await temporaryDirectory("whale-memory-v2-web-");
  await mkdir(join(root, "config"));
  await mkdir(join(root, "memory"));
  const shared = "# facts\n仅用户维护的共享事实\n";
  await writeFile(join(root, "memory/facts.md"), shared);
  await writeFile(
    join(root, "config/config.json"),
    JSON.stringify({
      web: { host: "127.0.0.1", port: 0, open_browser_on_start: false },
      providers: [],
      personas: {},
      channels: { web: { persona: "none" } },
      memory: { root: "memory" },
    }),
  );
  const app = await boot(root);
  try {
    const base = "http://127.0.0.1:" + (app.web.server.address() as any).port;
    for (const endpoint of ["local-facts", "knowledge", "settings", "spaces"]) {
      assert.equal(
        (await fetch(`${base}/api/memory/${endpoint}?id=one`)).status,
        401,
      );
      assert.equal(
        (
          await fetch(`${base}/api/memory/${endpoint}`, {
            method: "POST",
            body: "{}",
          })
        ).status,
        401,
      );
    }
    const login = await fetch(base + "/api/login", {
      method: "POST",
      body: "{}",
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get("set-cookie")!.split(";")[0];
    const get = (path: string) =>
      fetch(base + path, { headers: { Cookie: cookie } });
    const post = (path: string, value: any) =>
      fetch(base + path, {
        method: "POST",
        headers: { Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify(value),
      });
    const initial = await (await get("/api/memory/local-facts?id=one")).json();
    assert.equal(initial.text, "");
    assert.equal(initial.chars, 0);
    assert.equal(initial.max, 100);
    const full = "鲸".repeat(99) + "🐋";
    const savedResponse = await post("/api/memory/local-facts", {
      id: "one",
      text: full,
      revision: initial.revision,
    });
    assert.equal(savedResponse.status, 200);
    const saved = await savedResponse.json();
    assert.equal(saved.chars, 100);
    assert.equal(saved.text, full);
    const excess = await post("/api/memory/local-facts", {
      id: "one",
      text: full + "\n",
      revision: saved.revision,
    });
    assert.equal(excess.status, 400);
    assert.match((await excess.json()).error, /100/);
    const conflict = await post("/api/memory/local-facts", {
      id: "one",
      text: "过期覆盖",
      revision: initial.revision,
    });
    assert.equal(conflict.status, 409);
    assert.match((await conflict.json()).error, /已变更/);
    const after = await (await get("/api/memory/local-facts?id=one")).json();
    assert.equal(after.text, full);
    assert.equal(after.revision, saved.revision);
    assert.equal(await readFile(join(root, "memory/facts.md"), "utf8"), shared);
    assert.equal(
      (await (await get("/api/memory/local-facts?id=two")).json()).text,
      "",
    );

    const createdResponse = await post("/api/memory/spaces", {
      name: "测试共享空间",
    });
    assert.equal(createdResponse.status, 200);
    const space = await createdResponse.json();
    assert.ok(space.id);
    const settings = {
      enabled: true,
      half_life_days: 30,
      recall_tokens: 800,
      daily_memory_tokens: 0,
    };
    const spaceConflict = await post("/api/memory/settings", {
      id: "one",
      settings,
      memberships: [space.id],
    });
    assert.equal(spaceConflict.status, 409);
    assert.match((await spaceConflict.json()).error, /刷新/);
    const unchanged = await (await get("/api/memory/knowledge?id=one")).json();
    assert.deepEqual(unchanged.memberships, []);
    assert.notEqual(unchanged.settings.daily_memory_tokens, 0);
    const joined = await post("/api/memory/settings", {
      id: "one", membership: { space_id: space.id, joined: true },
    });
    assert.equal(joined.status, 200);
    // A matching legacy snapshot still permits a settings-only update.
    const configured = await post("/api/memory/settings", {
      id: "one", settings, memberships: [space.id],
    });
    assert.equal(configured.status, 200);
    const knowledgeResponse = await get("/api/memory/knowledge?id=one");
    assert.equal(knowledgeResponse.status, 200);
    const knowledge = await knowledgeResponse.json();
    assert.equal(knowledge.settings.daily_memory_tokens, 0);
    assert.equal(knowledge.settings.recall_tokens, 800);
    assert.deepEqual(knowledge.memberships, [space.id]);
    assert.equal(
      knowledge.spaces.find((entry: any) => entry.id === space.id)?.joined,
      true,
    );
    const other = await (await get("/api/memory/knowledge?id=two")).json();
    assert.deepEqual(other.memberships, []);
    assert.equal(
      other.spaces.find((entry: any) => entry.id === space.id)?.joined,
      false,
    );
  } finally {
    await app.close();
  }
});

test("shared recall follows explicit membership across stale saves, concurrent tabs, restore and restart", async t => {
  const root = await temporaryDirectory("whale-shared-settings-");
  await mkdir(join(root, "config"));
  await writeFile(join(root, "config/config.json"), JSON.stringify({
    web: { host: "127.0.0.1", port: 0, open_browser_on_start: false },
    providers: [], personas: {}, channels: { web: { persona: "none" } },
    memory: { root: "memory" }, log: { level: "error" },
  }));
  let app = await boot(root);
  t.after(() => app.close());
  const open = async () => {
    const base = "http://127.0.0.1:" + app.web.server.address().port;
    const auth = await fetch(base + "/api/login", { method: "POST", body: "{}" });
    assert.equal(auth.status, 200);
    const headers = { Cookie: auth.headers.get("set-cookie")!.split(";")[0], "Content-Type": "application/json" };
    return (data: object) => fetch(base + "/api/memory/settings", {
      method: "POST", headers, body: JSON.stringify({ id: "reader", ...data }),
    });
  };
  const editor = await open(), old = await open();
  const engine = app.memoryEngine;
  const shared = await engine.createSpace("共享"), other = await engine.createSpace("其他");
  const membership = (space_id: string, joined: boolean) => ({ membership: { space_id, joined } });
  const note = await engine.record("writer", { kind: "episode", source: "user", text: "蓝莓热茶只在这里" });
  await engine.setMembership("writer", shared.id, true);
  await engine.change("writer", note.id, "share", shared.id);
  const disk = async () => JSON.parse(await readFile(join(root, "memory/sessions/reader/knowledge/state.json"), "utf8"));
  const verify = async (ids: string[], tokens: number) => {
    const state = await disk();
    assert.deepEqual(state.memberships, ids);
    assert.equal(state.settings.recall_tokens, tokens);
    const result = await app.memoryEngine.search("reader", "蓝莓热茶", { manual: true, persistTrace: false });
    assert.equal(result.items.some((row: any) => row.id === note.id && row.text === note.text), ids.includes(shared.id));
  };
  const settings = { enabled: true, half_life_days: 30, recall_tokens: 800 };
  const changed = { ...settings, recall_tokens: 850 };
  const joinSpace = membership(shared.id, true), leave = membership(shared.id, false);
  assert.equal((await editor(joinSpace)).status, 200);
  await verify([shared.id], 800);
  assert.equal((await editor(leave)).status, 200);
  await verify([], 800);
  const before = await disk();
  for (const stale of [changed, settings, { ...changed, unlimited_memory_tokens: true }, changed]) {
    const response = await old({ settings: stale, memberships: [shared.id] });
    assert.equal(response.status, 409);
    assert.match((await response.json()).error, /刷新/);
    assert.deepEqual(await disk(), before);
  }
  assert.equal((await old({ settings: changed })).status, 200);
  await verify([], 850);
  const backup = await app.memoryAdmin.backup();
  assert.equal((await editor(joinSpace)).status, 200);
  assert.equal((await old({ settings, memberships: [] })).status, 409);
  await verify([shared.id], 850);
  // Neither tab can replay stale settings or affect an unrelated space.
  const results = await Promise.all([
    editor(leave), old(membership(other.id, true)), old({ settings: { ...settings, daily_memory_tokens: 0 } }),
  ]);
  assert.deepEqual(results.map(r => r.status), [200, 200, 200]);
  await verify([other.id], 800);
  assert.equal((await disk()).settings.daily_memory_tokens, 0);
  for (const invalid of [
    { ...joinSpace, settings }, { ...leave, memberships: [] }, { membership: null },
    { membership: { space_id: shared.id, joined: "false" } }, membership("unknown", true), { settings, memberships: null },
  ]) {
    assert.equal((await old(invalid)).status, 400);
  }
  await verify([other.id], 800);
  await app.memoryAdmin.restore({ id: backup.id });
  await verify([], 850);
  assert.equal((await old({ settings: changed, memberships: [shared.id] })).status, 409);
  await app.close();
  app = await boot(root);
  await verify([], 850);
  const fresh = await open();
  assert.equal((await fresh(joinSpace)).status, 200);
  await verify([shared.id], 850);
  assert.equal((await fresh(leave)).status, 200);
  await verify([], 850);
});
