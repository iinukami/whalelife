/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { readFile, readdir, mkdir, unlink } from "node:fs/promises";
import { join, resolve, relative } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { atomic, type Memory } from "./memory.ts";
import { estimateTokens, words, type MemoryEngine } from "./memory-engine.ts";
import { attribution } from "./provenance.ts";
import {
  EDGE_KINDS,
  STAR_KINDS,
  bigramSimilarity,
  layoutStarMap,
  normalizeStarEdge,
  normalizeStarNode,
  selectSeedCandidates,
  suggestStarEdges,
  type StarEdge,
  type StarKind,
  type StarMapDoc,
  type StarNode,
  type ScoredCandidate,
  type SeedCandidate,
} from "./memory-starmap-scene.ts";

export type StarMapConfig = {
  version: 1;
  enabled: boolean;
  defaultRecallMode: "native" | "starmap";
};

type RecallOpts = {
  budget?: number;
  exclude?: string[];
  revision?: string;
  recallMode?: "native" | "starmap";
};

const MAP_ID = /^map_[a-zA-Z0-9]{12,32}$/;
const SESSION_ID = /^[a-zA-Z0-9_-]{1,100}$/;
const DEFAULT_CONFIG: StarMapConfig = { version: 1, enabled: false, defaultRecallMode: "native" };
const MAX_NODES = 2000;
const MAX_EDGES = 6000;

const hash16 = (value: string) => createHash("sha256").update(value, "utf8").digest("hex").slice(0, 20);
const cut = (text: string, n: number) => Array.from(text).slice(0, n).join("");
const notFound = (message: string) => Object.assign(Error(message), { status: 404 });
const conflict = (message: string) => Object.assign(Error(message), { status: 409 });

function nodeIdFor(refType: StarNode["refType"], session: string, refId: string) {
  return refType === "manual" ? "st_" + randomBytes(10).toString("hex") : "st_" + hash16(`${refType}:${session}:${refId}`);
}

function shortLabel(text: string, fallback = "星点") {
  const compact = text.replace(/\s+/g, " ").trim();
  return compact ? cut(compact, 36) : fallback;
}

export class MemoryStarmap {
  private readonly memory: Memory;
  private readonly engine: MemoryEngine;
  private readonly maintenance: () => boolean;
  private readonly updateSessionContext: (id: string, recallMode: "native" | "starmap" | null) => Promise<unknown>;
  private tail: Promise<unknown> = Promise.resolve();
  private cachedConfig: StarMapConfig | undefined;

  constructor(deps: {
    memory: Memory;
    engine: MemoryEngine;
    maintenance?: () => boolean;
    updateSessionContext: (id: string, recallMode: "native" | "starmap" | null) => Promise<unknown>;
  }) {
    this.memory = deps.memory;
    this.engine = deps.engine;
    this.maintenance = deps.maintenance ?? (() => false);
    this.updateSessionContext = deps.updateSessionContext;
  }

  private rootDir() {
    const target = resolve(this.memory.root, "starmaps");
    const rel = relative(resolve(this.memory.root), target);
    if (rel.startsWith("..") || rel.includes(":")) throw Error("星图目录越界");
    return target;
  }
  private configFile() {
    return join(this.rootDir(), "config.json");
  }
  private mapFile(id: string) {
    if (typeof id !== "string" || !MAP_ID.test(id)) throw notFound("星图不存在");
    return join(this.rootDir(), "maps", `${id}.json`);
  }
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.tail.then(fn);
    this.tail = next.catch(() => {});
    return next;
  }
  private guard() {
    if (this.maintenance()) throw conflict("记忆维护或恢复进行中，请稍后重试");
  }

  async getConfig(): Promise<StarMapConfig> {
    if (this.cachedConfig) return { ...this.cachedConfig };
    try {
      const raw = JSON.parse(await readFile(this.configFile(), "utf8"));
      this.cachedConfig = {
        version: 1,
        enabled: raw.enabled === true,
        defaultRecallMode: raw.defaultRecallMode === "starmap" ? "starmap" : "native",
      };
    } catch (error: any) {
      if (error.code !== "ENOENT") throw error;
      this.cachedConfig = { ...DEFAULT_CONFIG };
    }
    return { ...this.cachedConfig };
  }

  async setConfig(input: any): Promise<StarMapConfig> {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw Error("星图设置格式无效");
    const current = await this.getConfig();
    const next: StarMapConfig = {
      version: 1,
      enabled: input.enabled === undefined ? current.enabled : (() => {
        if (typeof input.enabled !== "boolean") throw Error("星图总开关必须为布尔值");
        return input.enabled;
      })(),
      defaultRecallMode: input.defaultRecallMode === undefined
        ? current.defaultRecallMode
        : input.defaultRecallMode === "native" || input.defaultRecallMode === "starmap"
          ? input.defaultRecallMode
          : (() => { throw Error("默认召回规则需为 native 或 starmap"); })(),
    };
    return this.serial(async () => {
      this.guard();
      await mkdir(this.rootDir(), { recursive: true });
      await atomic(this.configFile(), JSON.stringify(next, null, 2));
      this.cachedConfig = next;
      return { ...next };
    });
  }

  private async readDoc(id: string): Promise<StarMapDoc> {
    try {
      return JSON.parse(await readFile(this.mapFile(id), "utf8")) as StarMapDoc;
    } catch (error: any) {
      if (error.code === "ENOENT") throw notFound("星图不存在");
      throw error;
    }
  }

  private async writeDoc(doc: StarMapDoc) {
    this.guard();
    if (doc.nodes.length > MAX_NODES || doc.edges.length > MAX_EDGES)
      throw Error(`星点或连线超出上限（最多${MAX_NODES}颗星、${MAX_EDGES}条连线）`);
    await mkdir(join(this.rootDir(), "maps"), { recursive: true });
    await atomic(this.mapFile(doc.id), JSON.stringify(doc, null, 2));
  }

  private async allDocs(): Promise<StarMapDoc[]> {
    let names: string[] = [];
    try {
      names = await readdir(join(this.rootDir(), "maps"));
    } catch (error: any) {
      if (error.code === "ENOENT") return [];
      throw error;
    }
    const docs: StarMapDoc[] = [];
    for (const name of names.sort()) {
      if (!name.endsWith(".json")) continue;
      try {
        docs.push(JSON.parse(await readFile(join(this.rootDir(), "maps", name), "utf8")));
      } catch { /* Ignore unreadable file here; direct getMap reports corruption. */ }
    }
    return docs;
  }

  private checkRevision(doc: StarMapDoc, revision: unknown) {
    if (revision !== undefined && revision !== doc.revision) throw conflict("星图已被其他操作修改，请刷新后重试");
  }

  async listMaps() {
    const docs = await this.allDocs();
    return {
      config: await this.getConfig(),
      maps: docs.map((doc) => ({
        id: doc.id,
        name: doc.name,
        description: doc.description,
        spaceId: doc.spaceId,
        seed: doc.seed,
        revision: doc.revision,
        nodeCount: doc.nodes.length,
        edgeCount: doc.edges.length,
        confirmedEdgeCount: doc.edges.filter((edge) => edge.confirmed).length,
        sessionCount: new Set(doc.nodes.map((node) => node.session)).size,
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
      })).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    };
  }

  async listSessions(mapId?: string) {
    const doc = mapId ? await this.readDoc(mapId) : undefined;
    const metas = await this.memory.listSessionMeta();
    const items: Array<{ id: string; name: string; updatedAt: string; joined: boolean }> = [];
    for (const [id, meta] of Object.entries<any>(metas)) {
      if (meta?.deleted) continue;
      let joined = false;
      if (doc?.spaceId) {
        try { joined = (await this.engine.state(id)).memberships.includes(doc.spaceId); }
        catch { joined = false; }
      }
      items.push({ id, name: meta?.name || id, updatedAt: meta?.updatedAt || meta?.createdAt || "", joined });
    }
    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  private async assertLiveSessions(ids: string[]) {
    if (!Array.isArray(ids) || !ids.length || ids.length > 50) throw Error("需要指定1–50个来源会话");
    for (const id of ids) {
      if (!SESSION_ID.test(id) || (await this.memory.sessionMeta(id))?.deleted)
        throw Error("会话不存在或已删除：" + id);
    }
  }

  /** Pool of native recall-eligible long-term records (episode/cognition) from explicit sessions. */
  private async collectPool(sessionIds: string[]): Promise<SeedCandidate[]> {
    await this.assertLiveSessions(sessionIds);
    const pool: SeedCandidate[] = [];
    for (const session of [...new Set(sessionIds)]) {
      // Reuse native recall candidates (stored episode/cognition records plus full dialogue
      // episodes projected by native candidates(); excludes legacy delivery summaries,
      // tool_trace projections and context_excluded items) so every star is recallable & shareable.
      const eligibleRecords = await this.engine.recallableRecords(session);
      for (const record of eligibleRecords as any[]) {
        if (record.status !== "active" || !record.text || Array.from(record.text.trim()).length < 4) continue;
        pool.push({
          refType: "record",
          session,
          refId: record.id,
          label: shortLabel(record.text),
          text: record.text,
          kind: record.kind === "cognition" ? "fact" : "event",
          tags: [],
          weight: record.pinned ? 6 : 3,
          ts: record.ts || "",
          status: record.status,
          pinned: !!record.pinned,
        });
      }
    }
    return pool;
  }

  private nodesFromCandidates(candidates: Array<ScoredCandidate & { pinned?: boolean }>, actor: "auto" | "manual" | "host"): StarNode[] {
    const now = new Date().toISOString();
    return candidates.map((item) => ({
      ...normalizeStarNode({
        refType: item.refType,
        session: item.session,
        refId: item.refId,
        label: item.label,
        text: item.text,
        kind: item.kind,
        tags: item.tags,
        weight: item.weight,
        pinned: !!item.pinned,
        displayOnly: false,
        confirmed: true,
        source: actor,
      }),
      id: nodeIdFor(item.refType, item.session, item.refId),
      createdAt: now,
      updatedAt: now,
    }));
  }

  private ensureCapacity(nodes: StarNode[], extra = 0) {
    if (nodes.length + extra > MAX_NODES) throw Error(`单张星图最多容纳 ${MAX_NODES} 颗星`);
  }

  private async ensureSpaceMembership(sessionId: string, spaceId: string, joined: boolean) {
    const state = await this.engine.state(sessionId);
    const current: string[] = state.memberships || [];
    const has = current.includes(spaceId);
    if (joined === has) return;
    const next = joined ? [...current, spaceId] : current.filter((id) => id !== spaceId);
    await this.engine.settings(sessionId, state.settings, next);
  }

  private async shareNodeToSpace(doc: StarMapDoc, node: StarNode) {
    if (node.refType !== "record") throw Error("纯星图星点未写入长期记忆，不能跨会话分享；请先勾选写入长期记忆");
    if (!doc.spaceId || !node.refId) return;
    const eligible = await this.engine.recordsByIds(node.session, [node.refId]);
    if (!eligible.length)
      throw Error("该星点对应的记录按主干规则不参与召回或分享（可能为已投递短摘要、上下文排除项或已删除内容），未写入共享空间");
    await this.ensureSpaceMembership(node.session, doc.spaceId, true);
    await this.engine.change(node.session, node.refId, "share", doc.spaceId);
  }

  private freshEdgeId() {
    return "se_" + randomBytes(10).toString("hex");
  }

  async createMap(input: any) {
    this.guard();
    if (!input || typeof input !== "object" || Array.isArray(input)) throw Error("新建星图参数无效");
    const name = typeof input.name === "string" ? input.name.trim() : "";
    if (!name || Array.from(name).length > 60) throw Error("星图名称需为1–60字符");
    const description = input.description === undefined ? "" : String(input.description).trim();
    if (Array.from(description).length > 200) throw Error("星图描述最多200字符");
    const seed = input.seed === undefined ? "默认" : String(input.seed).slice(0, 120);
    const targetCount = Math.max(1, Math.min(500, Math.floor(Number(input.targetCount) || 80)));
    const sourceSessions: string[] = input.sessionIds ?? (input.sessionId ? [input.sessionId] : []);
    const pool = await this.collectPool(sourceSessions);
    const selected = selectSeedCandidates({ pool, query: input.query, seed, targetCount });
    const nodes = this.nodesFromCandidates(selected.candidates, "auto");
    this.ensureCapacity(nodes);
    const edges = suggestStarEdges(nodes);
    // The backing shared space is created by the engine; never inside starmap's own file queue.
    const spaceId = typeof input.spaceId === "string" && input.spaceId
      ? input.spaceId
      : (await this.engine.createSpace(("星图·" + name).slice(0, 58))).id;
    const now = new Date().toISOString();
    const doc: StarMapDoc & { ownedSpace?: boolean } = {
      version: 1,
      id: "map_" + randomBytes(9).toString("hex"),
      name,
      description,
      spaceId,
      ownedSpace: !input.spaceId,
      seed,
      query: input.query ? String(input.query).slice(0, 200) : "",
      revision: 1,
      createdAt: now,
      updatedAt: now,
      nodes,
      edges,
    };
    if (Array.isArray(input.joinSessions) && input.joinSessions.length) {
      for (const sid of new Set<string>(input.joinSessions)) {
        await this.assertLiveSessions([sid]);
        await this.ensureSpaceMembership(sid, spaceId, true);
      }
    }
    await this.serial(async () => {
      this.guard();
      await this.writeDoc(doc);
    });
    return this.getMap(doc.id);
  }

  async getMap(id: string, options: { viewerSession?: string; layoutSeed?: string } = {}) {
    const doc = await this.readDoc(id);
    const positioned = layoutStarMap(doc, options.layoutSeed);
    const posMap = new Map(positioned.map((node) => [node.id, node]));
    const refsBySession = new Map<string, string[]>();
    for (const node of doc.nodes) {
      if (node.refType !== "record" || !node.refId) continue;
      if (!refsBySession.has(node.session)) refsBySession.set(node.session, []);
      refsBySession.get(node.session)!.push(node.refId);
    }
    const found = new Map<string, any>();
    for (const [session, ids] of refsBySession) {
      try {
        for (const item of await this.engine.recordsByIds(session, [...new Set(ids)])) found.set(`${session}:${item.id}`, item);
      } catch { /* Deleted session -> nodes become missing below. */ }
    }
    const space = doc.spaceId ? await this.engine.spaceRefs(doc.spaceId) : null;
    const sharedKeys = new Set((space?.refs || []).map((ref) => `${ref.session}:${ref.record}`));
    const sessionIds = [...new Set(doc.nodes.map((node) => node.session))];
    const sessionNames: Record<string, string> = {};
    for (const session of sessionIds) {
      const meta = await this.memory.sessionMeta(session).catch(() => undefined);
      sessionNames[session] = meta?.deleted ? "已删除会话" : meta?.name || session;
    }
    const live: Record<string, any> = {};
    for (const node of doc.nodes) {
      const pos = posMap.get(node.id)!;
      let liveText = node.text, status = "active", missing = false;
      if (node.refType === "record") {
        const item = found.get(`${node.session}:${node.refId}`);
        if (!item) { missing = true; status = "missing"; }
        else { liveText = item.text; status = item.status; }
      }
      live[node.id] = {
        text: liveText,
        status,
        missing,
        stale: !missing && node.refType === "record" && liveText !== node.text,
        sharedInSpace: sharedKeys.has(`${node.session}:${node.refId}`),
        crossSession: options.viewerSession ? node.session !== options.viewerSession : false,
        position: { x: pos.x, y: pos.y, z: pos.z },
        cluster: pos.cluster,
      };
    }
    return {
      ...doc,
      layoutSeed: options.layoutSeed ?? doc.seed,
      live,
      sessionNames,
      spaceAuthorized: space ? space.refs.length : 0,
      nodes: doc.nodes.map((node) => ({ ...node, liveText: live[node.id].text, position: live[node.id].position, cluster: live[node.id].cluster })),
    };
  }

  async updateMap(id: string, input: any) {
    this.guard();
    return this.serial(async () => {
      const doc = await this.readDoc(id);
      this.checkRevision(doc, input?.revision);
      if (input?.name !== undefined) {
        const name = String(input.name).trim();
        if (!name || Array.from(name).length > 60) throw Error("星图名称需为1–60字符");
        doc.name = name;
      }
      if (input?.description !== undefined) {
        const description = String(input.description).trim();
        if (Array.from(description).length > 200) throw Error("星图描述最多200字符");
        doc.description = description;
      }
      if (input?.seed !== undefined) {
        const seed = String(input.seed).slice(0, 120);
        doc.seed = seed;
      }
      doc.revision++;
      doc.updatedAt = new Date().toISOString();
      await this.writeDoc(doc);
      return { id: doc.id, revision: doc.revision };
    });
  }

  async deleteMap(id: string) {
    this.guard();
    await this.readDoc(id);
    await this.serial(() => unlink(this.mapFile(id)));
    return { ok: true };
  }

  /** Seed regeneration preserves manual nodes and non-auto edges whose endpoints survive. */
  async regenerateMap(id: string, input: any) {
    this.guard();
    const doc = await this.readDoc(id);
    this.checkRevision(doc, input?.revision);
    const query = input.query !== undefined ? String(input.query) : doc.query || "";
    const seed = input.seed !== undefined ? String(input.seed).slice(0, 120) : doc.seed;
    const targetCount = Math.max(1, Math.min(500, Math.floor(Number(input.targetCount) || 80)));
    const keepManual = input.keepManual !== false;
    const sessionIds: string[] = input.sessionIds?.length
      ? input.sessionIds
      : [...new Set(doc.nodes.map((node) => node.session))];
    const pool = await this.collectPool(sessionIds);
    const selected = selectSeedCandidates({ pool, query, seed, targetCount });
    const autoNodes = this.nodesFromCandidates(selected.candidates, "auto");
    const manualNodes = keepManual ? doc.nodes.filter((node) => node.source === "manual") : [];
    const manualKeys = new Set(manualNodes.map((node) => `${node.refType}:${node.session}:${node.refId}`));
    const merged = [...manualNodes];
    const byKey = new Map(merged.map((node) => [`${node.refType}:${node.session}:${node.refId}`, node]));
    const byId = new Map(merged.map((node) => [node.id, node]));
    for (const node of autoNodes) {
      const key = `${node.refType}:${node.session}:${node.refId}`;
      if (manualKeys.has(key)) continue;
      const existing = byId.get(node.id) || byKey.get(key);
      if (existing) {
        const idx = merged.indexOf(existing);
        merged[idx] = { ...node, label: input.preserveLabels === false ? node.label : existing.label, tags: existing.tags.length ? existing.tags : node.tags, createdAt: existing.createdAt };
      } else {
        merged.push(node);
      }
      byKey.set(key, node);
    }
    this.ensureCapacity(merged);
    const nodeIds = new Set(merged.map((node) => node.id));
    const keptEdges = doc.edges.filter((edge) => nodeIds.has(edge.from) && nodeIds.has(edge.to) && (edge.source !== "auto" || input.keepAutoEdges === true));
    const existingPairs = new Set(keptEdges.map((edge) => [edge.from, edge.to].sort().join("|")));
    const autoEdges = suggestStarEdges(merged).filter((edge) => !existingPairs.has([edge.from, edge.to].sort().join("|")));
    const edges = [...keptEdges, ...autoEdges];
    if (edges.length > MAX_EDGES) throw Error("连线数量超出上限");

    const saved = await this.serial(async () => {
      const fresh = await this.readDoc(id);
      this.checkRevision(fresh, doc.revision);
      const next: StarMapDoc = {
        ...fresh,
        seed,
        query: query.slice(0, 200),
        revision: fresh.revision + 1,
        updatedAt: new Date().toISOString(),
        nodes: merged,
        edges,
      };
      await this.writeDoc(next);
      return next;
    });
    return { id: saved.id, revision: saved.revision, nodeCount: saved.nodes.length, edgeCount: saved.edges.length };
  }

  async addNode(mapId: string, input: any, actor: "manual" | "host" = "manual") {
    this.guard();
    const doc = await this.readDoc(mapId);
    this.checkRevision(doc, input?.revision);
    const session = String(input.session || "");
    await this.assertLiveSessions([session]);
    let refType = input.refType as StarNode["refType"] | undefined;
    let refId = typeof input.refId === "string" ? input.refId : "";
    let text = input.text !== undefined ? String(input.text) : "";
    if (input.syncRecord === true) {
      if (!text.trim() || Array.from(text.trim()).length > 500) throw Error("写入长期记忆的正文需为1–500字符");
      const record = await this.engine.record(session, {
        kind: "episode",
        text: text.trim(),
        source: actor === "host" ? "assistant" : "user",
      });
      refType = "record";
      refId = record.id;
      text = record.text;
    } else {
      refType ??= refId ? "record" : "manual";
      if (refId && refType !== "record") throw Error("关联已有长期记忆时 refType 必须为 record");
      if (!refId) refType = "manual";
      if (!text.trim() && !input.label) throw Error("星点正文或标题不能为空");
    }
    const id = nodeIdFor(refType, session, refId);
    if (doc.nodes.some((node) => node.id === id)) throw conflict("这条记忆已经在本星图中");
    const node = normalizeStarNode({
      refType, session, refId,
      label: input.label ?? shortLabel(text || "星点"),
      text: text || String(input.label || ""),
      kind: input.kind ?? (refType === "manual" ? "core" : "event"),
      tags: input.tags ?? [],
      weight: input.weight ?? 3,
      pinned: input.pinned ?? false,
      displayOnly: input.displayOnly ?? false,
      confirmed: true,
      source: actor,
    });
    node.id = id;
    if (input.shareToSpace === true) await this.shareNodeToSpace({ ...doc }, node);
    if (node.pinned && node.refId && node.refType === "record") await this.engine.change(node.session, node.refId, "pin");
    this.ensureCapacity(doc.nodes, 1);
    const saved = await this.serial(async () => {
      const fresh = await this.readDoc(mapId);
      this.checkRevision(fresh, doc.revision);
      if (fresh.nodes.some((item) => item.id === node.id)) throw conflict("这条记忆已经在本星图中");
      const nextNode = { ...node, id: node.id };
      fresh.nodes.push(nextNode);
      fresh.revision++;
      fresh.updatedAt = new Date().toISOString();
      await this.writeDoc(fresh);
      return nextNode;
    });
    return this.getMap(mapId);
  }

  async updateNode(mapId: string, nodeId: string, input: any, actor?: "manual" | "host") {
    this.guard();
    const doc = await this.readDoc(mapId);
    const current = doc.nodes.find((node) => node.id === nodeId);
    if (!current) throw notFound("星点不存在");
    this.checkRevision(doc, input?.revision);
    const syncedRecord = input.syncText === true && input.text !== undefined;
    if (input.text !== undefined && input.text !== current.text) {
      if (current.refType === "record" && !syncedRecord)
        throw Error("关联长期记忆的星点修改正文需确认同步修改原记忆（syncText: true）");
      if (syncedRecord && current.refType !== "record")
        throw Error("只有关联长期记忆的星点支持同步修改原记录正文");
    }
    if (syncedRecord) await this.engine.revise(current.session, current.refId, String(input.text));
    if (input.pinned !== undefined && input.pinned !== current.pinned && current.refId)
      await this.engine.change(current.session, current.refId, input.pinned ? "pin" : "unpin");
    const updated = normalizeStarNode({ ...input, text: input.text !== undefined ? input.text : current.text, source: actor ?? current.source }, current);
    updated.id = current.id;
    updated.createdAt = current.createdAt;
    await this.serial(async () => {
      const fresh = await this.readDoc(mapId);
      const index = fresh.nodes.findIndex((node) => node.id === nodeId);
      if (index < 0) throw notFound("星点不存在");
      fresh.nodes[index] = updated;
      fresh.revision++;
      fresh.updatedAt = new Date().toISOString();
      await this.writeDoc(fresh);
      return updated;
    });
    if (input.shareToSpace === true) await this.shareNodeToSpace(doc, updated);
    else if (input.shareToSpace === false && doc.spaceId && current.refId && current.refType === "record") {
      await this.engine.change(current.session, current.refId, "unshare", doc.spaceId);
    }
    return this.getMap(mapId);
  }

  async removeNode(mapId: string, nodeId: string, input: any = {}) {
    this.guard();
    const doc = await this.readDoc(mapId);
    const target = doc.nodes.find((node) => node.id === nodeId);
    if (!target) throw notFound("星点不存在");
    if (input.archiveRecord === true && target.refId)
      await this.engine.change(target.session, target.refId, "archive");
    if (input.revokeShare !== false && target.refId && doc.spaceId && target.refType === "record") {
      try { await this.engine.change(target.session, target.refId, "unshare", doc.spaceId); }
      catch { /* Membership already removed or ref missing; cross-session recall is already closed. */ }
    }
    await this.serial(async () => {
      const fresh = await this.readDoc(mapId);
      fresh.nodes = fresh.nodes.filter((node) => node.id !== nodeId);
      fresh.edges = fresh.edges.filter((edge) => edge.from !== nodeId && edge.to !== nodeId);
      fresh.revision++;
      fresh.updatedAt = new Date().toISOString();
      await this.writeDoc(fresh);
    });
    return this.getMap(mapId);
  }

  /** Double-click / review: increases star weight without touching underlying text. */
  async reviewNode(mapId: string, nodeId: string) {
    this.guard();
    return this.serial(async () => {
      const doc = await this.readDoc(mapId);
      const node = doc.nodes.find((item) => item.id === nodeId);
      if (!node) throw notFound("星点不存在");
      if (node.kind !== "core" || node.weight < 9) node.weight = Math.min(9, Math.round((node.weight + 0.2) * 10) / 10);
      node.updatedAt = new Date().toISOString();
      doc.revision++;
      doc.updatedAt = new Date().toISOString();
      await this.writeDoc(doc);
      return { weight: node.weight };
    });
  }

  async dedupeNodes(mapId: string) {
    this.guard();
    return this.serial(async () => {
      const doc = await this.readDoc(mapId);
      const keep: StarNode[] = [];
      const remap = new Map<string, string>();
      const sorted = [...doc.nodes].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.weight - a.weight || a.createdAt.localeCompare(b.createdAt));
      for (const node of sorted) {
        const twin = keep.find((other) => bigramSimilarity(other.text, node.text) >= 0.82 && !node.pinned);
        if (twin) {
          remap.set(node.id, twin.id);
          twin.weight = Math.min(9, Math.round((twin.weight + 0.3) * 10) / 10);
        } else keep.push({ ...node });
      }
      if (remap.size) {
        doc.nodes = keep;
        const pairs = new Set<string>();
        const edges: StarEdge[] = [];
        for (const edge of doc.edges) {
          const from = remap.get(edge.from) || edge.from;
          const to = remap.get(edge.to) || edge.to;
          if (from === to) continue;
          const key = [from, to].sort().join("|");
          if (pairs.has(key)) continue;
          pairs.add(key);
          edges.push({ ...edge, from, to });
        }
        doc.edges = edges;
        doc.revision++;
        doc.updatedAt = new Date().toISOString();
        await this.writeDoc(doc);
      }
      return { merged: remap.size, map: await this.getMap(mapId) };
    });
  }

  async addEdge(mapId: string, input: any, actor: "manual" | "host" = "manual") {
    this.guard();
    const doc = await this.readDoc(mapId);
    const edge = normalizeStarEdge({ ...input, source: actor, confirmed: input?.confirmed ?? true }, new Set(doc.nodes.map((node) => node.id)));
    edge.id = this.freshEdgeId();
    if (doc.edges.some((item) => (item.from === edge.from && item.to === edge.to) || (item.from === edge.to && item.to === edge.from)))
      throw conflict("这两个星点之间已有连线");
    const from = doc.nodes.find((node) => node.id === edge.from)!;
    const to = doc.nodes.find((node) => node.id === edge.to)!;
    if (input.authorize === true && edge.confirmed && from.session !== to.session) {
      await this.shareNodeToSpace(doc, from);
      await this.shareNodeToSpace(doc, to);
    }
    await this.serial(async () => {
      const fresh = await this.readDoc(mapId);
      fresh.edges.push(edge);
      fresh.revision++;
      fresh.updatedAt = new Date().toISOString();
      await this.writeDoc(fresh);
    });
    return this.getMap(mapId);
  }

  async updateEdge(mapId: string, edgeId: string, input: any) {
    this.guard();
    const doc = await this.readDoc(mapId);
    const index = doc.edges.findIndex((edge) => edge.id === edgeId);
    if (index < 0) throw notFound("连线不存在");
    const updated = normalizeStarEdge({ ...input, source: input.source ?? doc.edges[index].source }, new Set(doc.nodes.map((node) => node.id)), doc.edges[index]);
    updated.id = edgeId;
    const from = doc.nodes.find((node) => node.id === updated.from)!;
    const to = doc.nodes.find((node) => node.id === updated.to)!;
    if (input.authorize === true && updated.confirmed && from.session !== to.session) {
      await this.shareNodeToSpace(doc, from);
      await this.shareNodeToSpace(doc, to);
    }
    await this.serial(async () => {
      const fresh = await this.readDoc(mapId);
      const current = fresh.edges.findIndex((edge) => edge.id === edgeId);
      if (current < 0) throw notFound("连线不存在");
      fresh.edges[current] = updated;
      fresh.revision++;
      fresh.updatedAt = new Date().toISOString();
      await this.writeDoc(fresh);
    });
    return this.getMap(mapId);
  }

  async removeEdge(mapId: string, edgeId: string) {
    this.guard();
    await this.readDoc(mapId);
    await this.serial(async () => {
      const fresh = await this.readDoc(mapId);
      fresh.edges = fresh.edges.filter((edge) => edge.id !== edgeId);
      fresh.revision++;
      fresh.updatedAt = new Date().toISOString();
      await this.writeDoc(fresh);
    });
    return this.getMap(mapId);
  }

  async setSessionSpaceMembership(mapId: string, sessionId: string, joined: boolean) {
    this.guard();
    if (typeof joined !== "boolean") throw Error("加入状态必须为布尔值");
    const doc = await this.readDoc(mapId);
    if (!doc.spaceId) throw Error("星图未绑定共享空间");
    await this.assertLiveSessions([sessionId]);
    await this.ensureSpaceMembership(sessionId, doc.spaceId, joined);
    return { ok: true, joined };
  }

  async setSessionRecallMode(sessionId: string, mode: "native" | "starmap" | null) {
    this.guard();
    if (mode !== null && mode !== "native" && mode !== "starmap") throw Error("召回规则需为 native、starmap 或 null");
    await this.assertLiveSessions([sessionId]);
    return this.updateSessionContext(sessionId, mode);
  }

  /**
   * Spreading activation recall along confirmed (solid) edges, hooked into MemoryEngine.
   * Returns null to fall back to native recall when switch/mode/membership is off.
   */
  async recall(id: string, query: string, opts: RecallOpts = {}): Promise<{ items: any[]; trace: any } | null> {
    const config = await this.getConfig();
    if (!config.enabled) return null;
    const effectiveMode = opts.recallMode ?? config.defaultRecallMode;
    if (effectiveMode !== "starmap") return null;
    const state = await this.engine.state(id);
    const memberships: string[] = state.memberships || [];
    if (!memberships.length) return null;
    const docs = (await this.allDocs()).filter((doc) => doc.spaceId && memberships.includes(doc.spaceId));
    if (!docs.length) return null;

    // Authorization: cross-session refs come only from native spaces this session has joined.
    const allowedByMap = new Map<string, Set<string>>();
    const spaceNameById = new Map<string, string>();
    for (const doc of docs) {
      const space = doc.spaceId ? await this.engine.spaceRefs(doc.spaceId) : null;
      allowedByMap.set(doc.id, new Set((space?.refs || []).map((ref) => `${ref.session}:${ref.record}`)));
      if (space) spaceNameById.set(doc.id, space.name);
    }

    const nodeMap = new Map<string, StarNode>();
    const edgeMap = new Map<string, StarEdge>();
    const nodeMapIds = new Map<string, string[]>(); // nodeId -> joined map ids containing it
    for (const doc of docs) {
      for (const node of doc.nodes) {
        nodeMap.set(node.id, node);
        if (!nodeMapIds.has(node.id)) nodeMapIds.set(node.id, []);
        nodeMapIds.get(node.id)!.push(doc.id);
      }
      for (const edge of doc.edges) {
        const key = `${edge.id}:${edge.confirmed ? 1 : 0}`;
        if (!edgeMap.has(key)) edgeMap.set(key, edge);
      }
    }

    const refsBySession = new Map<string, string[]>();
    for (const node of nodeMap.values()) {
      if (node.refType !== "record" || !node.refId) continue;
      if (!refsBySession.has(node.session)) refsBySession.set(node.session, []);
      refsBySession.get(node.session)!.push(node.refId);
    }
    const backing = new Map<string, any>();
    for (const [session, ids] of refsBySession) {
      try {
        for (const item of await this.engine.recordsByIds(session, [...new Set(ids)])) backing.set(`${session}:${item.id}`, item);
      } catch { /* Deleted session. */ }
    }

    const exclude = new Set(opts.exclude || []);
    const halfLife = state.settings.half_life_days || 30;
    const historical = /以前|过去|当时|去年|上个月|曾经|\d{4}[-年]/.test(query);
    const queryTerms = words(query);
    const now = Date.now();
    const candidates: Array<{ node: StarNode; item: any; text: string; own: boolean; spaceName?: string; reasonHits: string[]; baseScore: number; contextExcluded?: boolean }> = [];
    const indexed = [...nodeMap.values()].map((node) => {
      const item = node.refType === "record" ? backing.get(`${node.session}:${node.refId}`) : undefined;
      const text = item?.text ?? node.text;
      return { node, item, text, terms: words(text + " " + node.label + " " + node.tags.join(" ")) };
    });
    const freq = new Map<string, number>();
    for (const entry of indexed) for (const term of entry.terms) freq.set(term, (freq.get(term) || 0) + 1);

    const crossSpaceFor = (node: StarNode): { ok: boolean; spaceName?: string } => {
      for (const mapId of nodeMapIds.get(node.id) || []) {
        if (allowedByMap.get(mapId)?.has(`${node.session}:${node.refId}`)) {
          const doc = docs.find((d) => d.id === mapId)!;
          return { ok: true, spaceName: doc.spaceId ? spaceNameById.get(doc.spaceId) || doc.name : doc.name };
        }
      }
      return { ok: false };
    };

    for (const { node, item, text, terms } of indexed) {
      if (!text) continue;
      // Context-excluded nodes are not injected again, but still seed/bridge graph diffusion.
      const contextExcluded = exclude.has(text) || exclude.has(node.text);
      const own = node.session === id;
      let spaceName: string | undefined;
      if (own) {
        if (item) {
          if (item.status !== "active") continue;
          if (opts.revision && (item.persona_revision || item.delivery_id) && item.persona_revision !== opts.revision) continue;
        } else if (node.refType !== "manual" || !node.confirmed) continue;
      } else {
        if (node.refType !== "record") continue;
        if (item && !["episode", "cognition"].includes(item.kind)) continue;
        if (!item || item.status !== "active") continue;
        const grant = crossSpaceFor(node);
        if (!grant.ok) continue;
        spaceName = grant.spaceName;
      }
      const hits = queryTerms.filter((term) => terms.includes(term));
      const relevance = hits.reduce((sum, term) =>
        sum + Math.log(1 + (indexed.length + 1) / ((freq.get(term) || 0) + 0.5)), 0) / Math.sqrt(1 + terms.length / 40);
      const freshness = node.pinned ? 1 : Math.pow(0.5, Math.max(0, now - (Date.parse(item?.ts || node.createdAt) || now)) / (86400000 * halfLife));
      const score = relevance * (historical ? 1 : 0.2 + 0.8 * freshness) * (node.pinned ? 1.3 : 1) + (node.label && queryTerms.some((t) => node.label.includes(t)) ? relevance * 0.2 : 0);
      candidates.push({ node, item, text, own, spaceName, reasonHits: hits, baseScore: score, contextExcluded });
    }

    const visibleIds = new Set(candidates.map((c) => c.node.id));
    const adjacency = new Map<string, Array<{ to: string; weight: number }>>();
    for (const edge of edgeMap.values()) {
      if (!edge.confirmed || !visibleIds.has(edge.from) || !visibleIds.has(edge.to)) continue;
      const w = Math.min(1.5, Math.max(0.2, edge.weight));
      if (!adjacency.has(edge.from)) adjacency.set(edge.from, []);
      if (!adjacency.has(edge.to)) adjacency.set(edge.to, []);
      adjacency.get(edge.from)!.push({ to: edge.to, weight: w });
      adjacency.get(edge.to)!.push({ to: edge.from, weight: w });
    }

    const byNodeId = new Map(candidates.map((c) => [c.node.id, c]));
    const anchors = candidates.filter((c) => c.baseScore > 0).sort((a, b) => b.baseScore - a.baseScore || a.node.id.localeCompare(b.node.id)).slice(0, 16);
    const active = new Map<string, { score: number; hop: number }>();
    for (const anchor of anchors) active.set(anchor.node.id, { score: anchor.baseScore, hop: 0 });
    // Best-first propagation up to 2 hops; displayOnly nodes bridge activation but are not injected.
    const frontier: Array<{ id: string; score: number; hop: number }> = anchors.map((a) => ({ id: a.node.id, score: a.baseScore, hop: 0 }));
    frontier.sort((a, b) => b.score - a.score);
    while (frontier.length) {
      const current = frontier.shift()!;
      if (current.hop >= 2) continue;
      const factor = current.hop === 0 ? 0.65 : 0.42;
      for (const next of adjacency.get(current.id) || []) {
        const score = current.score * factor * next.weight;
        const prev = active.get(next.to);
        if (!prev || score > prev.score + 1e-9) {
          active.set(next.to, { score, hop: current.hop + 1 });
          frontier.push({ id: next.to, score, hop: current.hop + 1 });
          frontier.sort((a, b) => b.score - a.score);
        }
      }
    }

    const ranked = [...active.entries()]
      .filter(([nodeId]) => {
        const candidate = byNodeId.get(nodeId)!;
        return !candidate.node.displayOnly && !candidate.contextExcluded && candidate.node.confirmed !== false;
      })
      .map(([nodeId, info]) => ({ candidate: byNodeId.get(nodeId)!, info }))
      .sort((a, b) => b.info.score - a.info.score || a.candidate.node.id.localeCompare(b.candidate.node.id));

    const budget = Math.max(0, Math.min(opts.budget ?? state.settings.recall_tokens, 4000));
    let used = 0;
    const selected: any[] = [];
    for (const { candidate, info } of ranked) {
      if (selected.length >= 24) break;
      const positions = queryTerms.map((term) => candidate.text.toLowerCase().indexOf(term)).filter((pos) => pos >= 0);
      const offset = positions.length ? Math.max(0, Math.min(...positions) - 100) : 0;
      const reason = info.hop === 0
        ? `星图命中：${candidate.reasonHits.join("、") || "种子关联"}`
        : `星图联想：沿实线 ${info.hop} 跳扩散关联`;
      const snippet: any = {
        id: candidate.item?.id || candidate.node.id,
        kind: candidate.item?.kind || (candidate.node.kind === "fact" ? "cognition" : "episode"),
        source: candidate.item?.source || "user",
        ...(candidate.own && candidate.item?.speaker ? { speaker: candidate.item.speaker } : {}),
        ...(candidate.item ? attribution(candidate.item) : {}),
        ts: candidate.item?.ts || candidate.node.createdAt,
        ...(candidate.item?.occurred_at ? { occurred_at: candidate.item.occurred_at } : {}),
        text: (offset ? "…" : "") + cut(candidate.text.slice(offset), 500),
        outcome: candidate.item?.outcome || undefined,
        ...(!candidate.own && candidate.spaceName ? { shared_space: candidate.spaceName } : {}),
        ...(!candidate.own ? { from_session: (await this.sessionLabel(candidate.node.session)) } : {}),
      };
      if (snippet.kind === "cognition") snippet.uncertain = candidate.item?.uncertain ?? true;
      const size = estimateTokens(JSON.stringify(snippet));
      if (used + size > budget) continue;
      selected.push({ ...snippet, score: info.score, reason });
      used += size;
    }
    const trace = {
      query: cut(query, 200),
      mode: "starmap",
      starmaps: docs.map((doc) => doc.id),
      selected: selected.map((item) => ({ id: item.id, reason: item.reason, score: item.score })),
      estimated_tokens: used,
      candidates: candidates.length,
      omitted: ranked.length - selected.length,
    };
    return { items: selected, trace };
  }

  private async sessionLabel(sessionId: string): Promise<string> {
    try {
      const meta = await this.memory.sessionMeta(sessionId);
      return meta?.name ? `${meta.name}（${sessionId}）` : sessionId;
    } catch { return sessionId; }
  }

  // Types re-exported for tool & HTTP layers.
  static readonly kinds = STAR_KINDS;
  static readonly edgeKinds = EDGE_KINDS;
  static readonly edgeKindLabels: Record<StarEdge["kind"], string> = {
    related: "相关",
    cause: "因果",
    evolves: "演变",
    contradicts: "矛盾",
    "part-of": "组成",
  };
}
