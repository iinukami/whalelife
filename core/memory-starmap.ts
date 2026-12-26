/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { readFile, readdir, mkdir, unlink } from "node:fs/promises";
import { join, dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { atomic, type Memory } from "./memory.ts";
import {
  inferTopic, seedHash, normalizeStarNode, normalizeStarEdge,
  selectSeedCandidates, suggestStarEdges, layoutStarMap,
  STAR_KINDS, EDGE_KINDS,
  type StarNode, type StarEdge, type StarMapDoc, type SeedCandidate,
} from "./memory-starmap-scene.ts";

const MAP_ID = /^map_[a-zA-Z0-9]{12,32}$/;
const TAB_PATTERN = /^[a-f0-9]{32}$/;
const TICKET_TTL_MS = 120_000;
export const CONSOLE_VIEWER = "__console__";
const CONFIRM_ACTIONS = new Set(["share", "unshare", "join", "leave", "revise", "archive", "restore"]);
type Ref = { session: string; record: string };

type Ticket = {
  key: string;
  tab: string;
  action: string;
  target: string;
  versions: { space: string; states: Record<string, string>; map?: number };
  expires: number;
  clear: () => void;
};

type Suggestion = {
  id: string;
  mapId?: string;
  fromSession: string;
  kind: "share" | "join" | "revise" | "edge";
  refs: Ref[];
  spaceId?: string;
  sessionIds?: string[];
  reason: string;
  createdAt: string;
  status: "pending" | "applied" | "dismissed";
};

const invalid = () => Object.assign(Error("确认凭据无效或已过期，请重新预览确认"), { status: 409 });
const outdated = () => Object.assign(Error("数据已被其他窗口修改，请重新预览确认"), { status: 409 });
const busyError = () => Object.assign(Error("本页面正在处理上一次操作"), { status: 409 });
const notFound = (message: string) => Object.assign(Error(message), { status: 404 });

/**
 * Phase 1 memory starmap: a pure visualization/organization overlay over native shared spaces.
 * Authorization lives exclusively in `shared/spaces.json` + `memberships`; starmap files contain
 * references and neutral display metadata only, never a cached copy of private memory text.
 */
export class MemoryStarmap {
  private readonly memory: Memory;
  private readonly engine: any;
  private readonly maintenance: (id?: string) => boolean;
  private tail: Promise<any> = Promise.resolve();
  private readonly pending = new Map<string, Ticket>();
  private readonly busy = new Set<string>();

  constructor(opts: { memory: Memory; engine: any; maintenance?: (id?: string) => boolean }) {
    this.memory = opts.memory;
    this.engine = opts.engine;
    this.maintenance = opts.maintenance ?? (() => false);
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.tail.then(fn, fn);
    this.tail = next.catch(() => {});
    return next;
  }
  private guard() {
    if (this.maintenance()) throw Error("记忆维护中，暂不能修改星图");
  }
  private dir() { return join(this.memory.root, "starmaps"); }
  private mapFile(id: string) {
    if (typeof id !== "string" || !MAP_ID.test(id)) throw notFound("星图不存在");
    return join(this.dir(), "maps", `${id}.json`);
  }
  private suggestionsFile() { return join(this.dir(), "suggestions.json"); }
  private async readDoc(id: string): Promise<StarMapDoc> {
    let raw: any;
    try { raw = JSON.parse(await readFile(this.mapFile(id), "utf8")); }
    catch (error: any) { if (error.code === "ENOENT") throw notFound("星图不存在"); throw error; }
    if (raw?.version !== 1 || typeof raw.id !== "string" || typeof raw.spaceId !== "string" || !Array.isArray(raw.nodes) || !Array.isArray(raw.edges))
      throw Error("星图文件损坏或格式无效");
    return raw;
  }
  private async writeDoc(doc: StarMapDoc) {
    if (doc.nodes.length > 2000 || doc.edges.length > 6000) throw Error("星点或连线超出上限");
    const file = this.mapFile(doc.id);
    await mkdir(dirname(file), { recursive: true });
    await atomic(file, JSON.stringify(doc, null, 2));
  }
  private async allDocs(): Promise<StarMapDoc[]> {
    let files: string[];
    try { files = await readdir(join(this.dir(), "maps")); }
    catch (error: any) { if (error.code === "ENOENT") return []; throw error; }
    const out: StarMapDoc[] = [];
    for (const file of files.sort()) {
      if (!file.endsWith(".json") || !MAP_ID.test(file.slice(0, -5))) continue;
      try { out.push(await this.readDoc(file.slice(0, -5))); } catch { /* Ignore a single corrupted map. */ }
    }
    return out;
  }
  private checkRevision(doc: StarMapDoc, revision: unknown) {
    if (revision !== undefined && revision !== doc.revision)
      throw Object.assign(Error("星图已在其他窗口修改，请刷新后重试"), { status: 409 });
  }
  private async nextRevision(doc: StarMapDoc): Promise<StarMapDoc> {
    return { ...doc, revision: doc.revision + 1, updatedAt: new Date().toISOString() };
  }

  /** Phase 1 has no recall switch: native recall always applies. */
  async getConfig() {
    return { version: 1, overlayOnly: true, nativeRecall: true };
  }

  async listSessions() {
    const metas = await this.memory.listSessionMeta();
    return Object.entries<any>(metas)
      .filter(([, meta]) => !meta?.deleted)
      .map(([id, meta]) => ({ id, name: meta?.name || id }));
  }

  private async readSpacesData(): Promise<{ version: number; spaces: Array<{ id: string; name: string; refs: Ref[] }> }> {
    try { return JSON.parse(await readFile(join(this.memory.root, "shared", "spaces.json"), "utf8")); }
    catch { return { version: 1, spaces: [] }; }
  }

  async listSpaces() {
    const sessions = await this.listSessions();
    const memberships = new Map<string, string[]>();
    for (const s of sessions) {
      const state = await this.engine.state(s.id);
      for (const sid of state.memberships || []) {
        if (!memberships.has(sid)) memberships.set(sid, []);
        memberships.get(sid)!.push(s.id);
      }
    }
    const spacesData = await this.readSpacesData();
    const maps = await this.allDocs();
    return spacesData.spaces.map((space: any) => ({
      id: space.id,
      name: space.name,
      refCount: space.refs.length,
      members: memberships.get(space.id) || [],
      maps: maps.filter((m) => m.spaceId === space.id).map((m) => ({ id: m.id, name: m.name, nodeCount: m.nodes.length })),
    }));
  }

  /** Resolve live record bodies only through the viewer's native visibility boundary. */
  private async resolveLive(refs: Ref[], viewer: string): Promise<Map<string, any>> {
    const out = new Map<string, any>();
    if (!refs.length) return out;
    if (viewer !== CONSOLE_VIEWER) {
      try {
        for (const item of await this.engine.authorizedRecords(viewer, refs)) out.set(`${item.session}:${item.id}`, item);
      } catch { /* Invalid viewer -> no records are authorized. */ }
      return out;
    }
    const bySession = new Map<string, string[]>();
    for (const ref of refs) {
      if (!bySession.has(ref.session)) bySession.set(ref.session, []);
      bySession.get(ref.session)!.push(ref.record);
    }
    for (const [session, ids] of bySession) {
      try {
        for (const item of await this.engine.recordsByIds(session, [...new Set(ids)])) out.set(`${session}:${item.id}`, item);
      } catch { /* Deleted session -> missing below. */ }
    }
    return out;
  }

  async listMaps() {
    const spaces = (await this.readSpacesData()).spaces;
    const spaceName = new Map(spaces.map((s) => [s.id, s.name]));
    const docs = await this.allDocs();
    return {
      config: await this.getConfig(),
      maps: docs.map((doc) => ({
        id: doc.id, name: doc.name, description: doc.description, spaceId: doc.spaceId,
        spaceName: spaceName.get(doc.spaceId) || doc.spaceId, seed: doc.seed, query: doc.query,
        revision: doc.revision, nodeCount: doc.nodes.length, edgeCount: doc.edges.length,
        sharedRefCount: (spaces.find((s) => s.id === doc.spaceId)?.refs || []).length,
        createdAt: doc.createdAt, updatedAt: doc.updatedAt,
      })).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    };
  }

  async getMap(id: string, viewer: string = CONSOLE_VIEWER) {
    const doc = await this.readDoc(id);
    const positioned = layoutStarMap(doc);
    const posMap = new Map(positioned.map((n) => [n.id, n]));
    const refs = doc.nodes.map((n) => ({ session: n.session, record: n.refId }));
    const found = await this.resolveLive(refs, viewer);
    const space = await this.engine.spaceRefs(doc.spaceId);
    const sharedKeys = new Set<string>(((space?.refs || []) as Ref[]).map((r: Ref) => `${r.session}:${r.record}`));
    const sessionNames: Record<string, string> = {};
    for (const sid of new Set(doc.nodes.map((n) => n.session))) {
      const meta = await this.memory.sessionMeta(sid).catch(() => undefined);
      sessionNames[sid] = meta?.deleted ? "已删除会话" : meta?.name || sid;
    }
    const live: Record<string, any> = {};
    const nodes = doc.nodes.map((node) => {
      const pos = posMap.get(node.id)!;
      const item = found.get(`${node.session}:${node.refId}`);
      const unauthorized = viewer !== CONSOLE_VIEWER && !item;
      const missing = viewer === CONSOLE_VIEWER && !item;
      const status = item?.status || (missing ? "missing" : unauthorized ? "unauthorized" : "active");
      live[node.id] = {
        ...(item ? { text: item.text } : {}),
        status,
        missing,
        unauthorized,
        sharedInSpace: sharedKeys.has(`${node.session}:${node.refId}`),
        crossSession: viewer !== CONSOLE_VIEWER && node.session !== viewer,
        position: { x: pos.x, y: pos.y, z: pos.z },
        cluster: node.cluster,
      };
      return { ...node, position: live[node.id].position, status, missing, unauthorized, sharedInSpace: live[node.id].sharedInSpace };
    });
    return {
      ...doc,
      space: space ? { id: space.id, name: space.name, refCount: space.refs.length } : null,
      sessionNames,
      live,
      nodes,
      edges: doc.edges,
    };
  }

  /** Complete shared-space list with map display status; powers the graph/list toggle. */
  async getSpaceOverview(spaceId: string, viewer: string = CONSOLE_VIEWER) {
    const space = await this.engine.spaceRefs(spaceId);
    if (!space) throw Error("共享空间不存在");
    const maps = (await this.allDocs()).filter((doc) => doc.spaceId === spaceId);
    const shown = new Map<string, { mapId: string; nodeId: string; position: { x: number; y: number; z: number } }>();
    for (const map of maps) {
      for (const pos of layoutStarMap(map)) {
        const key = `${pos.session}:${pos.refId}`;
        if (!shown.has(key)) shown.set(key, { mapId: map.id, nodeId: pos.id, position: { x: pos.x, y: pos.y, z: pos.z } });
      }
    }
    const found = await this.resolveLive(space.refs, viewer);
    const sessionNames: Record<string, string> = {};
    const sessions = await this.listSessions();
    for (const s of sessions) sessionNames[s.id] = s.name;
    const members: string[] = [];
    for (const s of sessions) {
      const state = await this.engine.state(s.id);
      if ((state.memberships || []).includes(spaceId)) members.push(s.id);
    }
    const entries = (space.refs as Ref[]).map((ref: Ref) => {
      const key = `${ref.session}:${ref.record}`;
      const item = found.get(key);
      const unauthorized = viewer !== CONSOLE_VIEWER && !item;
      return {
        session: ref.session,
        sessionName: sessionNames[ref.session] || ref.session,
        record: ref.record,
        ...(item ? { text: item.text, status: item.status } : { status: viewer === CONSOLE_VIEWER ? "missing" : "unauthorized", missing: viewer === CONSOLE_VIEWER, unauthorized }),
        onMap: shown.has(key),
        ...(shown.has(key) ? { mapId: shown.get(key)!.mapId, nodeId: shown.get(key)!.nodeId, position: shown.get(key)!.position } : {}),
      };
    });
    return {
      space: { id: space.id, name: space.name, refCount: space.refs.length },
      members,
      sessionNames,
      maps: maps.map((m) => ({ id: m.id, name: m.name, revision: m.revision, nodeCount: m.nodes.length, edgeCount: m.edges.length })),
      entries,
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
      if (input?.seed !== undefined) doc.seed = String(input.seed).slice(0, 120);
      const next = await this.nextRevision(doc);
      await this.writeDoc(next);
      return { id: next.id, revision: next.revision };
    });
  }

  private nodeKey(session: string, refId: string) { return `${session}:${refId}`; }
  private stableNodeId(mapId: string, session: string, refId: string) {
    return "st_" + seedHash(`${mapId}|${session}:${refId}`).toString(16).padStart(8, "0")
      + seedHash(refId).toString(16).padStart(8, "0").slice(0, 4);
  }
  private async poolForSpace(spaceId: string): Promise<SeedCandidate[]> {
    const space = await this.engine.spaceRefs(spaceId);
    if (!space) throw Error("共享空间不存在");
    const bySession = new Map<string, string[]>();
    for (const ref of space.refs) {
      if (!bySession.has(ref.session)) bySession.set(ref.session, []);
      bySession.get(ref.session)!.push(ref.record);
    }
    const pool: SeedCandidate[] = [];
    for (const [session, ids] of bySession) {
      let items: any[];
      try { items = await this.engine.recordsByIds(session, [...new Set(ids)]); } catch { continue; }
      for (const item of items) {
        if (item.status !== "active" || (item.kind !== "episode" && item.kind !== "cognition")) continue;
        pool.push({
          refType: "record",
          session,
          refId: item.id,
          label: "",
          text: String(item.text || ""),
          kind: item.kind === "cognition" ? "conclusion" : "event",
          tags: Array.isArray(item.tags) ? item.tags.slice(0, 6) : [],
          weight: item.pinned ? 5 : 3,
          ts: item.ts || "",
          status: item.status,
          pinned: !!item.pinned,
        });
      }
    }
    return pool;
  }
  private candidateToNode(mapId: string, item: SeedCandidate, ordinal: number): StarNode {
    const now = new Date().toISOString();
    const topic = inferTopic(item.text, item.tags);
    return normalizeStarNode({
      id: this.stableNodeId(mapId, item.session, item.refId),
      refType: "record",
      session: item.session,
      refId: item.refId,
      label: `${topic}·${String(ordinal).padStart(2, "0")}`,
      cluster: topic,
      kind: item.kind,
      tags: item.tags,
      weight: item.weight,
      pinned: !!item.pinned,
      source: "auto",
      createdAt: now,
      updatedAt: now,
    });
  }

  /** Create a visualization map bound to an EXISTING shared space; never creates or widens authorization. */
  async createMap(input: any) {
    this.guard();
    const spaceId = String(input?.spaceId || "");
    const space = await this.engine.spaceRefs(spaceId);
    if (!space) throw Error("请选择已有共享空间（星图不自行创建或扩大共享范围）");
    const name = typeof input.name === "string" ? input.name.trim() : space.name;
    if (!name || Array.from(name).length > 60) throw Error("星图名称需为1–60字符");
    const description = typeof input.description === "string" ? input.description.trim().slice(0, 200) : "";
    const seed = String(input.seed || randomUUID().replaceAll("-", "")).slice(0, 120);
    const query = input.query !== undefined ? String(input.query).slice(0, 200) : undefined;
    const targetCount = Math.max(1, Math.min(500, Math.floor(Number(input.targetCount) || Math.min(80, Math.max(1, space.refs.length)))));
    const pool = await this.poolForSpace(spaceId);
    const selected = selectSeedCandidates({ pool, query, seed, targetCount });
    const now = new Date().toISOString();
    const id = "map_" + randomUUID().replaceAll("-", "").slice(0, 20);
    const nodes = selected.candidates.map((item, idx) => this.candidateToNode(id, item, idx + 1));
    const doc: StarMapDoc = {
      version: 1, id, name, description, spaceId, seed, ...(query ? { query } : {}),
      revision: 1, createdAt: now, updatedAt: now, nodes,
      edges: suggestStarEdges(nodes),
    };
    await this.serial(() => this.writeDoc(doc));
    return { id: doc.id, spaceId, revision: doc.revision, nodeCount: doc.nodes.length, edgeCount: doc.edges.length, dedupedCount: selected.dedupedCount };
  }

  /** Regenerate visual nodes from the same bound space's shared refs; never changes space.refs. */
  async regenerateMap(id: string, input: any) {
    this.guard();
    return this.serial(async () => {
      const doc = await this.readDoc(id);
      this.checkRevision(doc, input?.revision);
      const query = input.query !== undefined ? String(input.query).slice(0, 200) : doc.query || "";
      const seed = input.seed !== undefined ? String(input.seed).slice(0, 120) : doc.seed;
      const targetCount = Math.max(1, Math.min(500, Math.floor(Number(input.targetCount) || 80)));
      const pool = await this.poolForSpace(doc.spaceId);
      const selected = selectSeedCandidates({ pool, query, seed, targetCount });
      const custom = doc.nodes.filter((node) => node.source !== "auto");
      const customKeys = new Set(custom.map((n) => this.nodeKey(n.session, n.refId)));
      const merged = [...custom];
      const byId = new Map(merged.map((n) => [n.id, n]));
      const byKey = new Map(merged.map((n) => [this.nodeKey(n.session, n.refId), n]));
      selected.candidates.forEach((item, idx) => {
        const key = this.nodeKey(item.session, item.refId);
        if (customKeys.has(key)) return;
        const fresh = this.candidateToNode(doc.id, item, idx + 1);
        const existing = byId.get(fresh.id) || byKey.get(key);
        if (existing) {
          const at = merged.indexOf(existing);
          merged[at] = { ...fresh, label: input.preserveLabels === false ? fresh.label : existing.label, tags: existing.tags.length ? existing.tags : fresh.tags, createdAt: existing.createdAt };
        } else merged.push(fresh);
      });
      const nodeIds = new Set(merged.map((n) => n.id));
      const keptEdges = doc.edges.filter((e) => nodeIds.has(e.from) && nodeIds.has(e.to) && e.source !== "auto");
      const autoEdges = suggestStarEdges(merged).filter((e) => !keptEdges.some((k) => k.from === e.from && k.to === e.to));
      const next = await this.nextRevision({ ...doc, seed, query: query || undefined, nodes: merged, edges: [...keptEdges, ...autoEdges] });
      await this.writeDoc(next);
      return { id: next.id, revision: next.revision, nodeCount: next.nodes.length, edgeCount: next.edges.length, sharedRefsAffected: 0 };
    });
  }

  /** Add a star for a record that is already explicitly shared in the bound space. */
  async addNode(mapId: string, input: any) {
    this.guard();
    return this.serial(async () => {
      const doc = await this.readDoc(mapId);
      this.checkRevision(doc, input?.revision);
      const space = await this.engine.spaceRefs(doc.spaceId);
      if (!space || !(space.refs as Ref[]).some((r: Ref) => r.session === input?.session && r.record === input?.refId))
        throw Error("该记录尚未共享到本星图绑定的空间，请先在控制台确认共享");
      const existing = doc.nodes.find((n) => n.session === input.session && n.refId === input.refId);
      if (existing) return { id: doc.id, nodeId: existing.id, revision: doc.revision };
      const node = normalizeStarNode({
        id: this.stableNodeId(doc.id, input.session, input.refId),
        refType: "record",
        session: input.session,
        refId: input.refId,
        label: input.label,
        cluster: input.cluster,
        kind: input.kind || "event",
        tags: input.tags || [],
        weight: input.weight,
        pinned: input.pinned,
        source: input.source === "auto" ? "auto" : "manual",
      });
      const next = await this.nextRevision({ ...doc, nodes: [...doc.nodes, node] });
      await this.writeDoc(next);
      return { id: next.id, nodeId: node.id, revision: next.revision };
    });
  }

  /** Edit star display metadata only; original memory body, pin and archive are never touched. */
  async updateNode(mapId: string, nodeId: string, input: any) {
    this.guard();
    return this.serial(async () => {
      const doc = await this.readDoc(mapId);
      this.checkRevision(doc, input?.revision);
      const idx = doc.nodes.findIndex((n) => n.id === nodeId);
      if (idx < 0) throw Error("星点不存在");
      const patch: any = {};
      for (const key of ["label", "cluster", "tags", "weight", "pinned"]) if (input[key] !== undefined) patch[key] = input[key];
      const node = normalizeStarNode(patch, doc.nodes[idx]);
      const nodes = [...doc.nodes];
      nodes[idx] = node;
      const next = await this.nextRevision({ ...doc, nodes });
      await this.writeDoc(next);
      return { id: next.id, revision: next.revision, sharedRefsAffected: 0 };
    });
  }

  /** Remove a star from the graph only; the shared-space reference remains intact. */
  async removeNode(mapId: string, nodeId: string, input: any = {}) {
    this.guard();
    return this.serial(async () => {
      const doc = await this.readDoc(mapId);
      this.checkRevision(doc, input?.revision);
      const nodes = doc.nodes.filter((n) => n.id !== nodeId);
      if (nodes.length === doc.nodes.length) throw Error("星点不存在");
      const ids = new Set(nodes.map((n) => n.id));
      const next = await this.nextRevision({ ...doc, nodes, edges: doc.edges.filter((e) => ids.has(e.from) && ids.has(e.to)) });
      await this.writeDoc(next);
      return { ok: true, revision: next.revision, sharedRefsAffected: 0, impact: "仅移出星图展示，原共享引用保留在完整列表中" };
    });
  }

  /** Double-click / review: increases star weight without touching underlying text. */
  async reviewNode(mapId: string, nodeId: string) {
    this.guard();
    return this.serial(async () => {
      const doc = await this.readDoc(mapId);
      const node = doc.nodes.find((item) => item.id === nodeId);
      if (!node) throw notFound("星点不存在");
      node.weight = Math.min(9, Math.round((node.weight + 0.2) * 10) / 10);
      node.updatedAt = new Date().toISOString();
      const next = await this.nextRevision(doc);
      await this.writeDoc(next);
      return { weight: node.weight };
    });
  }

  /** Deduplicate visual stars by lexical similarity of live text; never alters space refs. */
  async dedupeNodes(mapId: string, input: any = {}) {
    this.guard();
    return this.serial(async () => {
      const doc = await this.readDoc(mapId);
      this.checkRevision(doc, input?.revision);
      const found = await this.resolveLive(doc.nodes.map((n) => ({ session: n.session, record: n.refId })), CONSOLE_VIEWER);
      const kept: StarNode[] = [];
      const seen = new Map<string, Set<string>>();
      let removed = 0;
      for (const node of doc.nodes) {
        const text: string = String(found.get(this.nodeKey(node.session, node.refId))?.text || "");
        const bg = new Set<string>(Array.from(text.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "")));
        let dup: StarNode | undefined;
        for (const prev of kept) {
          const prevBg = seen.get(prev.id)!;
          const inter = [...bg].filter((g) => prevBg.has(g)).length;
          const dice = bg.size && prevBg.size ? (2 * inter) / (bg.size + prevBg.size) : 0;
          if (dice >= 0.82) { dup = prev; break; }
        }
        if (dup) {
          removed++;
          dup.weight = Math.min(9, Math.round((dup.weight + 0.3) * 10) / 10);
          continue;
        }
        kept.push(node);
        seen.set(node.id, bg);
      }
      const ids = new Set(kept.map((n) => n.id));
      const next = await this.nextRevision({ ...doc, nodes: kept, edges: doc.edges.filter((e) => ids.has(e.from) && ids.has(e.to)) });
      await this.writeDoc(next);
      return { ok: true, removed, revision: next.revision, sharedRefsAffected: 0, impact: "仅合并星图星点，原共享引用不变" };
    });
  }

  async addEdge(mapId: string, input: any) {
    this.guard();
    return this.serial(async () => {
      const doc = await this.readDoc(mapId);
      this.checkRevision(doc, input?.revision);
      const ids = new Set(doc.nodes.map((n) => n.id));
      const edge = normalizeStarEdge({ from: input.from, to: input.to, kind: input.edgeKind || input.kind, weight: input.weight, note: input.note, source: input.source === "auto" ? "auto" : "manual" }, ids);
      if (doc.edges.some((e) => (e.from === edge.from && e.to === edge.to) || (e.from === edge.to && e.to === edge.from)))
        return { id: doc.id, revision: doc.revision, impact: "连线仅表示关联，不授予共享权限" };
      const next = await this.nextRevision({ ...doc, edges: [...doc.edges, edge] });
      await this.writeDoc(next);
      return { id: next.id, edgeId: edge.id, revision: next.revision, impact: "连线仅表示关联，不授予共享权限" };
    });
  }

  async updateEdge(mapId: string, edgeId: string, input: any) {
    this.guard();
    return this.serial(async () => {
      const doc = await this.readDoc(mapId);
      this.checkRevision(doc, input?.revision);
      const idx = doc.edges.findIndex((e) => e.id === edgeId);
      if (idx < 0) throw Error("连线不存在");
      const ids = new Set(doc.nodes.map((n) => n.id));
      const edge = normalizeStarEdge({ kind: input.kind, weight: input.weight, note: input.note }, ids, doc.edges[idx]);
      const edges = [...doc.edges];
      edges[idx] = edge;
      const next = await this.nextRevision({ ...doc, edges });
      await this.writeDoc(next);
      return { id: next.id, revision: next.revision };
    });
  }

  async removeEdge(mapId: string, edgeId: string, input: any = {}) {
    this.guard();
    return this.serial(async () => {
      const doc = await this.readDoc(mapId);
      this.checkRevision(doc, input?.revision);
      const edges = doc.edges.filter((e) => e.id !== edgeId);
      if (edges.length === doc.edges.length) throw Error("连线不存在");
      const next = await this.nextRevision({ ...doc, edges });
      await this.writeDoc(next);
      return { ok: true, revision: next.revision, impact: "仅删除关联连线，不影响共享授权" };
    });
  }

  /** Delete the visual map only; bound space, members and shared refs stay untouched. */
  async deleteMap(id: string, input: any = {}) {
    this.guard();
    const doc = await this.readDoc(id);
    this.checkRevision(doc, input?.revision);
    await this.serial(() => unlink(this.mapFile(id)));
    return { ok: true, spaceId: doc.spaceId, sharedRefsAffected: 0, impact: "仅删除星图视图，共享空间与逐条共享引用完整保留" };
  }

  private async readSuggestions(): Promise<Suggestion[]> {
    try { const raw = JSON.parse(await readFile(this.suggestionsFile(), "utf8")); return Array.isArray(raw.suggestions) ? raw.suggestions : []; }
    catch { return []; }
  }
  /** Console-only list of WL proposals (no authorized memory body text stored in suggestions). */
  async listSuggestions() {
    return (await this.readSuggestions()).filter((s) => s.status === "pending");
  }
  async dismissSuggestion(id: string) {
    this.guard();
    return this.serial(async () => {
      const list = await this.readSuggestions();
      const item = list.find((s) => s.id === id);
      if (!item) throw Error("建议不存在");
      item.status = "dismissed";
      await this.writeSuggestions(list);
      return { ok: true };
    });
  }
  private async writeSuggestions(list: Suggestion[]) {
    await mkdir(this.dir(), { recursive: true });
    await atomic(this.suggestionsFile(), JSON.stringify({ version: 1, suggestions: list.slice(-200) }, null, 2));
  }
  /** WL proposes an association or sharing action; contains references + reason only, never memory body text. */
  async suggest(fromSession: string, input: any) {
    this.guard();
    if (!fromSession || !/^[a-zA-Z0-9_-]{1,100}$/.test(fromSession)) throw Error("缺少有效来源会话");
    if (!["share", "join", "revise", "edge"].includes(input?.kind)) throw Error("建议类型无效");
    const refs: Ref[] = Array.isArray(input.refs) ? input.refs.slice(0, 10).map((r: any) => ({ session: String(r?.session || ""), record: String(r?.record || "") })) : [];
    if (!refs.length || refs.some((r) => !r.session || !r.record || r.record.length > 200)) throw Error("建议需包含有效记忆引用");
    const reason = typeof input.reason === "string" ? input.reason.trim().slice(0, 160) : "";
    if (!reason) throw Error("请填写简短建议理由（不要粘贴记忆正文）");
    const item: Suggestion = {
      id: "sg_" + randomUUID().replaceAll("-", "").slice(0, 18),
      ...(input.mapId ? { mapId: String(input.mapId) } : {}),
      fromSession,
      kind: input.kind,
      refs,
      ...(input.spaceId ? { spaceId: String(input.spaceId) } : {}),
      ...(Array.isArray(input.sessionIds) ? { sessionIds: input.sessionIds.slice(0, 10).map(String) } : {}),
      reason,
      createdAt: new Date().toISOString(),
      status: "pending",
    };
    await this.serial(async () => this.writeSuggestions([...(await this.readSuggestions()), item]));
    return { ok: true, id: item.id, impact: "已提交建议，未改变任何共享授权" };
  }

  // ---------- One-time console confirmation tickets (persona-transfer pattern) ----------

  private normalizeTarget(action: string, input: any) {
    if (!CONFIRM_ACTIONS.has(action)) throw Error("不支持的待确认操作");
    const cleanRefs = (value: any): Ref[] => {
      if (!Array.isArray(value) || !value.length || value.length > 500) throw Error("记录引用列表无效");
      return value.map((r: any) => {
        const session = String(r?.session || ""), record = String(r?.record || "");
        if (!/^[a-zA-Z0-9_-]{1,100}$/.test(session) || !/^[A-Za-z0-9_-]{1,200}$/.test(record)) throw Error("记录引用无效");
        return { session, record };
      });
    };
    const cleanSpaceId = () => {
      const sid = String(input?.spaceId || "");
      if (!/^space_[a-f0-9]{32}$/.test(sid)) throw Error("共享空间ID无效");
      return sid;
    };
    const cleanSessions = () => {
      if (!Array.isArray(input?.sessionIds) || !input.sessionIds.length || input.sessionIds.length > 20) throw Error("会话列表无效");
      return [...new Set<string>(input.sessionIds.map((x: any) => String(x)))].filter((x: string) => /^[a-zA-Z0-9_-]{1,100}$/.test(x));
    };
    if (action === "share" || action === "unshare")
      return { spaceId: cleanSpaceId(), refs: cleanRefs(input.refs) };
    if (action === "join" || action === "leave")
      return { spaceId: cleanSpaceId(), sessionIds: cleanSessions() };
    if (action === "revise") {
      const session = String(input?.session || ""), record = String(input?.record || "");
      if (!/^[a-zA-Z0-9_-]{1,100}$/.test(session) || !/^[A-Za-z0-9_-]{1,200}$/.test(record)) throw Error("记录引用无效");
      const text = input?.text;
      if (typeof text !== "string" || !text.trim() || Array.from(text.trim()).length > 500) throw Error("修订正文需为1–500字符");
      return { session, record, text: text.trim() };
    }
    const session = String(input?.session || ""), record = String(input?.record || "");
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(session) || !/^[A-Za-z0-9_-]{1,200}$/.test(record)) throw Error("记录引用无效");
    return { session, record };
  }

  private async versionsFor(target: any, mapId?: string) {
    const sessions = new Set<string>();
    for (const ref of target.refs || []) sessions.add(ref.session);
    if (target.session) sessions.add(target.session);
    for (const sid of target.sessionIds || []) sessions.add(sid);
    const states: Record<string, string> = {};
    for (const sid of sessions) states[sid] = await this.engine.sessionStateVersion(sid);
    const map = mapId && MAP_ID.test(mapId) ? (await this.readDoc(mapId)).revision : undefined;
    return { space: await this.engine.spaceDataVersion(), states, ...(map !== undefined ? { map } : {}) };
  }

  private take(input: any, tab: string) {
    const ticket = this.pending.get(tab);
    if (!ticket || ticket.key !== input?.ticket || ticket.action !== input?.action || ticket.target !== JSON.stringify(input?.target))
      throw invalid();
    ticket.clear();
    if (Date.now() >= ticket.expires) throw invalid();
    return ticket;
  }

  private remember(tab: string, action: string, target: any, versions: any): string {
    if (!TAB_PATTERN.test(tab)) throw Error("控制台标签页标识无效");
    if (this.busy.has(tab)) throw busyError();
    const previous = this.pending.get(tab);
    if (previous) previous.clear();
    if (this.pending.size >= 64) throw Error("待确认操作过多，请先取消后再试");
    const key = randomUUID().replaceAll("-", "");
    const expires = Date.now() + TICKET_TTL_MS;
    const clear = () => {
      clearTimeout(timer);
      this.pending.delete(tab);
    };
    const timer = setTimeout(clear, TICKET_TTL_MS).unref();
    this.pending.set(tab, { key, tab, action, target: JSON.stringify(target), versions, expires, clear });
    return key;
  }

  /** Preview an authorization/memory-changing action and bind a one-time ticket to exact target + versions. */
  async previewConfirm(input: any, tab: string) {
    this.guard();
    if (!TAB_PATTERN.test(tab)) throw Error("控制台标签页标识无效");
    if (this.busy.has(tab)) throw busyError();
    const action = String(input?.action || "");
    const target = this.normalizeTarget(action, input);
    const space = target.spaceId ? await this.engine.spaceRefs(target.spaceId) : null;
    if (target.spaceId && !space) throw Error("共享空间不存在");
    let members: string[] = [];
    if (space) {
      for (const s of await this.listSessions()) {
        const st = await this.engine.state(s.id);
        if ((st.memberships || []).includes(space.id)) members.push(s.id);
      }
    }
    const refs: Ref[] = target.refs || (target.session && target.record ? [{ session: target.session, record: target.record }] : []);
    if (action === "share" && refs.some((ref) => !members.includes(ref.session)))
      throw Error("部分来源会话尚未加入该共享空间，请先确认加入空间");
    const found = await this.resolveLive(refs, CONSOLE_VIEWER);
    const records = refs.map((ref) => {
      const item = found.get(this.nodeKey(ref.session, ref.record));
      return { session: ref.session, record: ref.record, ...(item ? { text: String(item.text).slice(0, 500), status: item.status } : { status: "missing" }) };
    });
    if (records.some((r) => r.status === "missing")) throw Error("部分记录已不存在，请刷新后重新选择");
    const preview: any = {
      action,
      target,
      space: space ? { id: space.id, name: space.name } : null,
      members,
      records,
      ...(target.sessionIds ? { sessionIds: target.sessionIds } : {}),
      ...(target.text !== undefined ? { proposedText: target.text } : {}),
      gainsAccess: action === "share" ? members : action === "join" ? target.sessionIds : [],
      losesAccess: action === "unshare" ? members : action === "leave" ? target.sessionIds : [],
      warning: action === "revise" ? "修改原记忆正文可能使引用它的日记按来源版本规则失效" : action === "archive" ? "归档原记忆会使其退出原生召回，可恢复" : "",
    };
    const versions = await this.versionsFor(target, input?.mapId);
    const ticket = this.remember(tab, action, target, versions);
    return { ticket, ...preview };
  }

  async cancelConfirm(input: any, tab: string) {
    const ticket = this.take(input, tab);
    return { ok: true, action: ticket.action, result: "已取消" };
  }

  /** Consume a one-time ticket synchronously, verify versions, then execute exactly once. */
  async confirmAction(input: any, tab: string) {
    this.guard();
    const ticket = this.take(input, tab);
    if (this.busy.has(tab)) throw busyError();
    this.busy.add(tab);
    try {
      const target = JSON.parse(ticket.target);
      const versions = await this.versionsFor(target, input?.mapId);
      if (versions.space !== ticket.versions.space || JSON.stringify(versions.states) !== JSON.stringify(ticket.versions.states)
        || (ticket.versions.map !== undefined && versions.map !== ticket.versions.map))
        throw outdated();
      const result = await this.executeConfirmed(ticket.action, target);
      if ((ticket.action === "share" || ticket.action === "unshare") && target.spaceId) {
        await this.syncBoundMapsAfterShare(target.spaceId, ticket.action, target.refs);
      }
      return { ok: true, action: ticket.action, ...result };
    } finally {
      this.busy.delete(tab);
    }
  }

  private async executeConfirmed(action: string, target: any) {
    if (action === "share" || action === "unshare") {
      let applied = 0;
      for (const ref of target.refs) {
        try { await this.engine.change(ref.session, ref.record, action, target.spaceId); applied++; }
        catch (e: any) {
          if (action === "unshare")
            throw Object.assign(Error(`撤回共享失败（${ref.session}:${ref.record}）：${e.message}。星图星点已保留，请重试`), { status: 409, retryable: true });
          throw e;
        }
      }
      return { applied, sharedRefsAffected: applied };
    }
    if (action === "join" || action === "leave") {
      let applied = 0;
      for (const sid of target.sessionIds) {
        const s = await this.engine.state(sid);
        const memberships = new Set(s.memberships || []);
        if (action === "join") memberships.add(target.spaceId);
        else memberships.delete(target.spaceId);
        await this.engine.settings(sid, { enabled: s.settings.enabled, half_life_days: s.settings.half_life_days, recall_tokens: s.settings.recall_tokens }, [...memberships]);
        applied++;
      }
      return { applied, membershipsAffected: applied };
    }
    if (action === "revise") {
      await this.engine.revise(target.session, target.record, target.text);
      return { applied: 1, originalMemoryRevised: true };
    }
    await this.engine.change(target.session, target.record, action);
    return { applied: 1, originalMemoryChanged: action };
  }

  /** Best-effort visual sync after confirmed share/unshare; never creates or removes authorization. */
  private async syncBoundMapsAfterShare(spaceId: string, action: "share" | "unshare", refs: Ref[]) {
    const docs = (await this.allDocs()).filter((d) => d.spaceId === spaceId);
    for (const doc of docs) {
      await this.serial(async () => {
        const current = await this.readDoc(doc.id);
        let nodes = current.nodes;
        if (action === "share") {
          const usable = await this.poolForSpace(spaceId);
          const byKey = new Map(usable.map((c) => [this.nodeKey(c.session, c.refId), c]));
          for (const ref of refs) {
            const key = this.nodeKey(ref.session, ref.record);
            const item = byKey.get(key);
            if (!item || nodes.some((n) => this.nodeKey(n.session, n.refId) === key)) continue;
            nodes = [...nodes, this.candidateToNode(current.id, item, nodes.length + 1)];
          }
        }
        const ids = new Set(nodes.map((n) => n.id));
        const next = await this.nextRevision({ ...current, nodes, edges: current.edges.filter((e) => ids.has(e.from) && ids.has(e.to)) });
        await this.writeDoc(next);
      }).catch(() => { /* Sharing already succeeded; visual sync can be retried by regenerate. */ });
    }
  }

  static readonly kinds = STAR_KINDS;
  static readonly edgeKinds = EDGE_KINDS;
}
