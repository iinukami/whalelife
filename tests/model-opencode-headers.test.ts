/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { withModelResponse } from "../core/model-http.ts";
import { LLM } from "../core/llm.ts";
import { Memory } from "../core/memory.ts";
import { MemoryEngine } from "../core/memory-engine.ts";
import { Sessions } from "../core/session.ts";
import { temporaryDirectory } from "./temporary-directory.ts";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const expectedUserAgent = `whalelife/${pkg.version}`;
const fakeKey = "opencode-fake-key-never-real";

function captureFetch(t: TestContext) {
  const requests: { url: string; headers: Record<string, string> }[] = [];
  t.mock.method(globalThis, "fetch", async (url: any, init: any) => {
    requests.push({ url: String(url), headers: init.headers });
    return Response.json({ choices: [{ message: { content: "OK" } }] });
  });
  return requests;
}

function sse() {
  const body = new TextEncoder().encode(
    'data: {"choices":[{"delta":{"content":"OK"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
  );
  return new Response(new ReadableStream<Uint8Array>({ start(controller) {
    controller.enqueue(body);
    controller.close();
  } }), { headers: { "content-type": "text/event-stream" } });
}

const opencode = { base_url: "https://opencode.ai/inference/go/openai/v1", api_key: fakeKey };

test("opencode.ai chat requests carry a non-empty stable session header and the whalelife user agent", async t => {
  const requests = captureFetch(t);
  await withModelResponse(opencode, "/chat/completions", { model: "deepseek-v4.1-flash", messages: [] }, r => r.json());
  await withModelResponse(opencode, "/chat/completions", { model: "deepseek-v4.1-flash", messages: [] }, r => r.json());

  assert.equal(requests.length, 2);
  assert.equal(requests[0].url, "https://opencode.ai/inference/go/openai/v1/chat/completions");
  assert.equal(requests[0].headers["User-Agent"], expectedUserAgent);
  const session = requests[0].headers["x-opencode-session"];
  assert.ok(typeof session === "string" && session.trim().length > 0, "session header must be non-empty");
  assert.equal(requests[1].headers["x-opencode-session"], session, "the fallback session id must be stable");
});

test("opencode.ai subdomains are treated as OpenCode Go hosts", async t => {
  const requests = captureFetch(t);
  await withModelResponse({ ...opencode, base_url: "https://api.opencode.ai/inference/go/openai/v1" },
    "/chat/completions", {}, r => r.json());
  assert.equal(requests[0].headers["User-Agent"], expectedUserAgent);
  assert.ok(requests[0].headers["x-opencode-session"]);
});

test("opencode.ai embedding requests omit the session header but keep the user agent", async t => {
  const requests = captureFetch(t);
  await withModelResponse(opencode, "/embeddings", { model: "embed", input: "x" }, r => r.json());
  assert.ok(!("x-opencode-session" in requests[0].headers));
  assert.equal(requests[0].headers["User-Agent"], expectedUserAgent);
});

test("an existing conversation session id is forwarded instead of the process fallback", async t => {
  const requests = captureFetch(t);
  await withModelResponse(opencode, "/chat/completions", {}, r => r.json(), undefined, undefined, false, undefined, "sess-existing-123");
  assert.equal(requests[0].headers["x-opencode-session"], "sess-existing-123");
});

test("LLM chat forwards the conversation session id into the OpenCode Go header", async t => {
  const requests: { url: string; headers: Record<string, string> }[] = [];
  t.mock.method(globalThis, "fetch", async (url: any, init: any) => {
    requests.push({ url: String(url), headers: init.headers });
    return sse();
  });
  const llm = new LLM({ info() {}, warn() {}, error() {} } as any);
  const provider = { id: "opencode", model: "deepseek-v4.1-flash", protocol: "openai-compatible", enabled: true, ...opencode };
  await llm.chat({ provider, session_id: "session-abc", messages: [{ role: "user", content: "hi" }] });
  assert.equal(requests[0].headers["x-opencode-session"], "session-abc");
  assert.equal(requests[0].headers["User-Agent"], expectedUserAgent);
});

test("other providers keep exactly the headers they had before", async t => {
  const requests = captureFetch(t);
  const provider = { base_url: "https://models.example.com/v1", api_key: fakeKey };
  await withModelResponse(provider, "/chat/completions", {}, r => r.json());
  await withModelResponse(provider, "/embeddings", {}, r => r.json());
  const expected = { "Content-Type": "application/json", Authorization: `Bearer ${fakeKey}` };
  assert.deepEqual(requests[0].headers, expected);
  assert.deepEqual(requests[1].headers, expected);
});

const { templatesFor, inferTemplate, renderModels } = await import(
  new URL("../core/ui/models.js", import.meta.url).href
);

test("the chat templates include an OpenCode Go connection with the documented endpoint", () => {
  const template = templatesFor("chat").find((t: any) => t.id === "opencode-go");
  assert.ok(template, "OpenCode Go must be a selectable chat template");
  assert.equal(template.protocol, "openai-compatible");
  assert.equal(template.base_url, "https://opencode.ai/inference/go/openai/v1");
  assert.equal(template.example, "deepseek-v4.1-flash");
  assert.ok(template.note.includes("OpenCode Go"));
  assert.ok(template.note.includes("编码代理"), "template note should mention coding agent traffic");
  assert.ok(!templatesFor("embedding").some((t: any) => t.id === "opencode-go"));
});

test("inferTemplate recognizes OpenCode Go hosts for chat connections only", () => {
  assert.equal(inferTemplate({ protocol: "openai-compatible", base_url: "https://opencode.ai/inference/go/openai/v1" }, "chat"), "opencode-go");
  assert.equal(inferTemplate({ protocol: "openai-compatible", base_url: "https://api.opencode.ai/inference/go/openai/v1" }, "chat"), "opencode-go");
  assert.equal(inferTemplate({ protocol: "openai-compatible", base_url: "https://opencode.ai/inference/go/openai/v1" }, "embedding"), "custom");
  assert.notEqual(inferTemplate({ protocol: "openai-compatible", base_url: "https://notopencode.ai/v1" }, "chat"), "opencode-go");
});

test("an existing OpenCode Go connection renders the matching selected template", () => {
  const config = {
    revision: "rev",
    providers: [{ id: "oc", name: "OpenCode Go", base_url: "https://opencode.ai/inference/go/openai/v1",
      protocol: "openai-compatible", enabled: true, has_key: true, timeout_seconds: 120, proxy_url: "" }],
    models: [{ id: "oc-chat", provider: "oc", type: "chat", name: "OpenCode Go 对话", model: "deepseek-v4.1-flash",
      enabled: true, parameters: {}, context_window: null, configuration_error: null }],
    bindings: { chat: "oc-chat" },
    personas: [],
  };
  const html = renderModels({ state: { config, modelFilter: "chat", modelDraft: null, modelSelection: "oc-chat" } });
  assert.match(html, /<option value="opencode-go" selected>/);
  assert.match(html, /https:\/\/opencode\.ai\/inference\/go\/openai\/v1/);
});

test("version-prefixed embedding paths still omit the session header", async t => {
  const requests = captureFetch(t);
  await withModelResponse({ ...opencode, base_url: "https://opencode.ai/inference/go/openai" },
    "/v1/embeddings", {}, r => r.json());
  assert.ok(!("x-opencode-session" in requests[0].headers));
  assert.equal(requests[0].headers["User-Agent"], expectedUserAgent);
});

test("trailing-dot OpenCode hosts are normalized for transport and template inference", async t => {
  const requests = captureFetch(t);
  await withModelResponse({ ...opencode, base_url: "https://opencode.ai./inference/go/openai/v1" },
    "/chat/completions", {}, r => r.json());
  assert.equal(requests[0].headers["User-Agent"], expectedUserAgent);
  assert.ok(requests[0].headers["x-opencode-session"]);
  assert.equal(inferTemplate({ protocol: "openai-compatible", base_url: "https://opencode.ai./inference/go/openai/v1" }, "chat"), "opencode-go");
});

test("a conversation request sends its own session id on the OpenCode Go wire header", async t => {
  const requests: { url: string; headers: Record<string, string> }[] = [];
  t.mock.method(globalThis, "fetch", async (url: any, init: any) => {
    requests.push({ url: String(url), headers: init.headers });
    return sse();
  });
  const root = await temporaryDirectory("whale-opencode-session-");
  const logger: any = { info() {}, warn() {}, error() {} };
  const memory = new Memory(join(root, "memory"), logger), engine = new MemoryEngine(memory);
  let sessions: Sessions | undefined;
  t.after(async () => { await sessions?.close(); await memory.queue; });
  await memory.init();
  await writeFile(join(root, "p.md"), "人格：鲸。");
  const config: any = {
    providers: [{ id: "oc", name: "OpenCode Go", protocol: "openai-compatible", enabled: true,
      base_url: "https://opencode.ai/inference/go/openai/v1", api_key: fakeKey }],
    models: [{ id: "chat", name: "Chat", provider: "oc", model: "deepseek-v4.1-flash", type: "chat",
      enabled: true, context_window: 100000, parameters: {} }],
    model_bindings: { chat: "chat" },
    personas: { p: { name: "鲸", file: "p.md", model: "chat" } },
    channels: { web: { persona: "p", permission: "off" } },
    memory: { diary_enabled: false },
  };
  const tools: any = { list: () => [], call: async () => ({ ok: true, result: "已完成" }) };
  const llm = new LLM(logger);
  const services: any = { memory, memoryEngine: engine, tools, logger, llm };
  sessions = new Sessions(root, config, services);
  await memory.saveSessionMeta("conversation-42", {});
  await sessions.chat("conversation-42", "你好", () => {});
  assert.equal(requests.length, 1);
  assert.equal(requests[0].headers["x-opencode-session"], "conversation-42");
  assert.equal(requests[0].headers["User-Agent"], expectedUserAgent);
});

test("plain OpenCode Console URLs keep custom template and untouched headers", async t => {
  const requests = captureFetch(t);
  const consoleUrl = "https://opencode.ai/inference/openai/v1";
  const provider = { base_url: consoleUrl, api_key: fakeKey };
  await withModelResponse(provider, "/chat/completions", {}, r => r.json());
  await withModelResponse(provider, "/embeddings", {}, r => r.json());
  const expected = { "Content-Type": "application/json", Authorization: `Bearer ${fakeKey}` };
  assert.deepEqual(requests[0].headers, expected);
  assert.deepEqual(requests[1].headers, expected);
  assert.equal(inferTemplate({ protocol: "openai-compatible", base_url: consoleUrl }, "chat"), "custom");

  const config = {
    revision: "rev",
    providers: [{ id: "oc-console", name: "OpenCode Console", base_url: consoleUrl,
      protocol: "openai-compatible", enabled: true, has_key: true, timeout_seconds: 120, proxy_url: "" }],
    models: [{ id: "oc-console-chat", provider: "oc-console", type: "chat", name: "OpenCode Console 对话",
      model: "gpt-4o-mini", enabled: true, parameters: {}, context_window: null, configuration_error: null }],
    bindings: { chat: "oc-console-chat" },
    personas: [],
  };
  const html = renderModels({ state: { config, modelFilter: "chat", modelDraft: null, modelSelection: "oc-console-chat" } });
  assert.match(html, /<option value="custom" selected>/);
  assert.doesNotMatch(html, /<option value="opencode-go" selected>/);
});

test("transport headers and template inference agree on the OpenCode Go URL scope", async t => {
  const cases: { base_url: string; isGo: boolean }[] = [
    { base_url: "https://opencode.ai/inference/go/openai/v1", isGo: true },
    { base_url: "https://opencode.ai/inference/go", isGo: true },
    { base_url: "https://api.opencode.ai/inference/go/openai/v1", isGo: true },
    { base_url: "https://opencode.ai./inference/go/openai/v1", isGo: true },
    { base_url: "https://opencode.ai/inference/openai/v1", isGo: false },
    { base_url: "https://api.opencode.ai/inference/openai/v1", isGo: false },
    { base_url: "https://opencode.ai/inference/go2/openai/v1", isGo: false },
    { base_url: "https://opencode.ai/v1", isGo: false },
    { base_url: "https://notopencode.ai/inference/go/openai/v1", isGo: false },
  ];
  const requests = captureFetch(t);
  for (const { base_url, isGo } of cases) {
    const before = requests.length;
    await withModelResponse({ base_url, api_key: fakeKey }, "/chat/completions", {}, r => r.json());
    const headers = requests[before].headers;
    const template = inferTemplate({ protocol: "openai-compatible", base_url }, "chat");
    if (isGo) {
      assert.equal(headers["User-Agent"], expectedUserAgent, `expected UA for ${base_url}`);
      assert.ok(headers["x-opencode-session"], `expected session header for ${base_url}`);
      assert.equal(template, "opencode-go", `expected opencode-go template for ${base_url}`);
    } else {
      assert.deepEqual(headers, { "Content-Type": "application/json", Authorization: `Bearer ${fakeKey}` },
        `expected default headers for ${base_url}`);
      assert.equal(template, "custom", `expected custom template for ${base_url}`);
    }
  }
});
