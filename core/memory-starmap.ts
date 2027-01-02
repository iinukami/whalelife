/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { readFile, readdir, mkdir, unlink } from "node:fs/promises";
import { join, dirname } from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { atomic, parseSessionIndex, type Memory } from "./memory.ts";
import { validateMemoryState } from "./memory-engine.ts";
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

type Versions = {
  space: string;
  bodies: Record<string, string>;
  memberships: Record<string, string[]>;
  map?: number;
};

/** Previews' exact authorization scope: initial eligibility and the sessions to change. */
type MembershipPlan = {
  spaceId: string;
  before: Record<string, boolean>;
  change: string[];
};

/** Previewed shared-reference baseline and the refs that actually change for `share`/`unshare`. */
type RefPlan = {
  spaceId: string;
  before: Record<string, boolean>;
  change: Ref[];
};

/** Previewed reader/sharing footprint for `revise`/`archive`/`restore`. */
type RevisionScope = {
  session: string;
  record: string;
  beforeStatus?: string;
  affectedSpaces: string[];
  affectedSessions: string[];
};

type PreviewScope = {
  membershipPlan?: MembershipPlan;
  refPlan?: RefPlan;
  revisionScope?: RevisionScope;
  /** Space members shown in the preview dialog for share/unshare; confirm rejects if it changed. */
  previewMembers?: string[];
  /** Revision of every record shown in the preview dialog, resolved from its real source. */
  recordRevisions?: Record<string, string>;
};

type Ticket = {
  key: string;
  tab: string;
  action: string;
  target: string;
  versions: Versions;
  /** False when a write overlapped preview generation between baseline read and consistent snapshot. */
  previewConsistent: boolean;
  /** Edit-session baseline for `revise`: must match the live body at confirmation time. */
  baseText?: string;
  /** Exact previewed authorization scope: only these changes may be committed. */
  scope?: PreviewScope;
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
  edgeKind?: string;
  reason: string;
  createdAt: string;
  status: "pending" | "applied" | "dismissed";
};

const invalid = () => Object.assign(Error("确认凭据无效或已过期，请重新预览确认"), { status: 409 });
const outdated = () => Object.assign(Error("数据已被其他窗口修改，请重新预览确认"), { status: 409 });
const busyError = () => Object.assign(Error("本页面正在处理上一次操作"), { status: 409 });
const notFound = (message: string) => Object.assign(Error(message), { status: 404 });

/** Detect any 8-character continuous fragment of a memory body inside a short reason. */
function containsBodyFragment(reason: string, body: string): boolean {
  const clean = (s: string) => String(s || "").toLowerCase().replace(/\s+/g, "");
  const hay = clean(reason), text = clean(body), size = 8;
  if (text.length < size) return text.length >= 4 && hay.includes(text);
  for (let i = 0; i + size <= text.length; i++) if (hay.includes(text.slice(i, i + size))) return true;
  return false;
}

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
  private confirmTail: Promise<any> = Promise.resolve();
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
  /** Global confirmation queue: no two tabs may interleave version checks and writes. */
  private confirmSerial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.confirmTail.then(fn, fn);
    this.confirmTail = next.catch(() => {});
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

  private async viewerMemberships(viewer: string): Promise<Set<string>> {
    if (viewer === CONSOLE_VIEWER) return new Set();
    try { return new Set<string>((await this.engine.state(viewer)).memberships || []); }
    catch { return new Set(); }
  }

  /** Console sees management metadata; a session only ever sees its own native visibility range. */
  async listMaps(viewer: string = CONSOLE_VIEWER) {
    const isConsole = viewer === CONSOLE_VIEWER;
    const memberships = await this.viewerMemberships(viewer);
    const spaces = (await this.readSpacesData()).spaces;
    const spaceName = new Map(spaces.map((s) => [s.id, s.name]));
    const docs = (await this.allDocs()).filter((doc) => isConsole || memberships.has(doc.spaceId));
    const maps = [];
    for (const doc of docs) {
      const visible = isConsole ? null : await this.getMap(doc.id, viewer);
      maps.push({
        id: doc.id, name: doc.name, spaceId: doc.spaceId,
        spaceName: spaceName.get(doc.spaceId) || doc.spaceId,
        ...(isConsole ? { description: doc.description, seed: doc.seed, query: doc.query } : {}),
        revision: doc.revision,
        nodeCount: visible ? visible.nodes.length : doc.nodes.length,
        edgeCount: visible ? visible.edges.length : doc.edges.length,
        sharedRefCount: isConsole || memberships.has(doc.spaceId) ? (spaces.find((s) => s.id === doc.spaceId)?.refs || []).length : 0,
        createdAt: doc.createdAt, updatedAt: doc.updatedAt,
      });
    }
    return {
      config: await this.getConfig(),
      maps: maps.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    };
  }

  async getMap(id: string, viewer: string = CONSOLE_VIEWER) {
    const doc = await this.readDoc(id);
    const isConsole = viewer === CONSOLE_VIEWER;
    const memberships = await this.viewerMemberships(viewer);
    const isMember = isConsole || memberships.has(doc.spaceId);
    if (!isMember) {
      // Map annotations belong to the map's owning space, not to visibility of the
      // underlying records through another space. Keep the console out of this branch.
      const space = await this.engine.spaceRefs(doc.spaceId).catch(() => null);
      return {
        id: doc.id, name: "共享空间星图", description: "", spaceId: doc.spaceId,
        space: space ? { id: space.id, name: "共享空间", refCount: 0 } : null,
        seed: "", query: undefined, revision: doc.revision,
        sessionNames: {} as Record<string, string>, live: {} as Record<string, any>, nodes: [], edges: [],
        hiddenNodeCount: doc.nodes.length, hiddenEdgeCount: doc.edges.length,
        restricted: true,
      };
    }
    const positioned = layoutStarMap(doc);
    const posMap = new Map(positioned.map((n) => [n.id, n]));
    const refs = doc.nodes.map((n) => ({ session: n.session, record: n.refId }));
    const found = await this.resolveLive(refs, viewer);
    // Non-console viewers never receive unauthorized nodes, edge endpoints, labels or session names.
    const visibleDocs = isConsole ? doc.nodes : doc.nodes.filter((n) => found.has(`${n.session}:${n.refId}`));
    const visibleIds = new Set(visibleDocs.map((n) => n.id));
    const visibleEdges = isConsole ? doc.edges : doc.edges.filter((e) => visibleIds.has(e.from) && visibleIds.has(e.to));
    const space = await this.engine.spaceRefs(doc.spaceId);
    const sharedKeys = new Set<string>(((space?.refs || []) as Ref[]).map((r: Ref) => `${r.session}:${r.record}`));
    const sessionNames: Record<string, string> = {};
    for (const sid of new Set(visibleDocs.map((n) => n.session))) {
      const meta = await this.memory.sessionMeta(sid).catch(() => undefined);
      sessionNames[sid] = meta?.deleted ? "已删除会话" : meta?.name || sid;
    }
    const live: Record<string, any> = {};
    const nodes = visibleDocs.map((node) => {
      const pos = posMap.get(node.id)!;
      const item = found.get(`${node.session}:${node.refId}`);
      const missing = isConsole && !item;
      const status = item?.status || (missing ? "missing" : "active");
      live[node.id] = {
        ...(item ? { text: item.text } : {}),
        status,
        missing,
        sharedInSpace: sharedKeys.has(`${node.session}:${node.refId}`),
        crossSession: !isConsole && node.session !== viewer,
        position: { x: pos.x, y: pos.y, z: pos.z },
        cluster: node.cluster,
      };
      return { ...node, position: live[node.id].position, status, missing, sharedInSpace: live[node.id].sharedInSpace };
    });
    return {
      ...doc,
      space: space ? { id: space.id, name: space.name, refCount: space.refs.length } : null,
      sessionNames,
      live,
      nodes,
      edges: visibleEdges,
      ...(isConsole ? {} : { hiddenNodeCount: doc.nodes.length - nodes.length, hiddenEdgeCount: doc.edges.length - visibleEdges.length }),
    };
  }

  /** Complete shared-space list with map display status; powers the graph/list toggle. */
  async getSpaceOverview(spaceId: string, viewer: string = CONSOLE_VIEWER) {
    const space = await this.engine.spaceRefs(spaceId);
    if (!space) throw Error("共享空间不存在");
    const isConsole = viewer === CONSOLE_VIEWER;
    const memberships = await this.viewerMemberships(viewer);
    const isMember = isConsole || memberships.has(spaceId);
    if (!isMember) {
      return {
        space: { id: space.id, name: "共享空间", refCount: 0 },
        members: [], sessionNames: {} as Record<string, string>, maps: [], entries: [],
        restricted: true,
      };
    }
    const maps = (await this.allDocs()).filter((doc) => doc.spaceId === spaceId);
    const shown = new Map<string, { mapId: string; nodeId: string; position: { x: number; y: number; z: number } }>();
    for (const map of maps) {
      for (const pos of layoutStarMap(map)) {
        const key = `${pos.session}:${pos.refId}`;
        if (!shown.has(key)) shown.set(key, { mapId: map.id, nodeId: pos.id, position: { x: pos.x, y: pos.y, z: pos.z } });
      }
    }
    const found = await this.resolveLive(space.refs, viewer);
    const refs = (space.refs as Ref[]).filter((ref) => isConsole || found.has(`${ref.session}:${ref.record}`));
    const sessionNames: Record<string, string> = {};
    const sessions = await this.listSessions();
    for (const s of sessions) {
      if (isConsole || refs.some((r) => r.session === s.id) || s.id === viewer) sessionNames[s.id] = s.name;
    }
    const members: string[] = [];
    for (const s of sessions) {
      const state = await this.engine.state(s.id);
      if ((state.memberships || []).includes(spaceId)) members.push(s.id);
    }
    const entries = refs.map((ref: Ref) => {
      const key = `${ref.session}:${ref.record}`;
      const item = found.get(key);
      return {
        session: ref.session,
        sessionName: sessionNames[ref.session] || ref.session,
        record: ref.record,
        ...(item ? { text: item.text, status: item.status, ...(item.kind ? { kind: item.kind } : {}) } : { status: "missing", missing: true }),
        onMap: shown.has(key),
        ...(shown.has(key) ? { mapId: shown.get(key)!.mapId, nodeId: shown.get(key)!.nodeId, position: shown.get(key)!.position } : {}),
      };
    });
    return {
      space: { id: space.id, name: isMember ? space.name : "共享空间", refCount: isMember ? space.refs.length : 0 },
      members: isConsole ? members : members.filter((id) => id === viewer),
      sessionNames,
      maps: isConsole ? maps.map((m) => ({ id: m.id, name: m.name, revision: m.revision, nodeCount: m.nodes.length, edgeCount: m.edges.length })) : [],
      entries,
      ...(isConsole ? {} : { hiddenEntryCount: space.refs.length - entries.length }),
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
    const rawRefs: Ref[] = Array.isArray(input.refs) ? input.refs.slice(0, 10).map((r: any) => ({ session: String(r?.session || ""), record: String(r?.record || "") })) : [];
    const seenRefs = new Set<string>();
    const refs: Ref[] = rawRefs.filter((r) => {
      const key = `${r.session}\u0000${r.record}`;
      if (seenRefs.has(key)) return false;
      seenRefs.add(key);
      return true;
    });
    if (refs.some((r) => !r.session || !r.record || r.record.length > 200)) throw Error("记忆引用无效");
    if (input.kind !== "join" && !refs.length) throw Error("建议需包含有效记忆引用");
    const reason = typeof input.reason === "string" ? input.reason.trim().slice(0, 160) : "";
    if (!reason) throw Error("请填写简短建议理由（不要粘贴记忆正文）");
    // Check every referenced record against the proposing session's native visibility range.
    // Own unshared records stay eligible so WL can propose sharing its own session's memories.
    const readable = await this.resolveLive(refs, fromSession);
    if (refs.some((r) => !readable.has(`${r.session}:${r.record}`)))
      throw Error("来源会话无权读取所引用的记忆，不能提交建议");
    const bodies = [...readable.values()].map((item) => String(item.text || ""));
    if (input.kind === "join" && !refs.length) {
      // Without explicit refs, still reject body fragments from records this session can read.
      try {
        const state = await this.engine.state(fromSession);
        const own = (state.records || []).map((r: any) => ({ session: fromSession, record: r.id }));
        const shared = (await this.readSpacesData()).spaces
          .filter((s: any) => (state.memberships || []).includes(s.id))
          .flatMap((s: any) => s.refs || []);
        const all = await this.engine.authorizedRecords(fromSession, [...own, ...shared].slice(0, 2000));
        bodies.push(...all.map((item: any) => String(item.text || "")));
      } catch { /* Unreadable sessions have no extra bodies to check. */ }
    }
    if (bodies.some((text) => containsBodyFragment(reason, text)))
      throw Error("建议理由不能包含记忆正文片段，请只写简短说明");
    const item: Suggestion = {
      id: "sg_" + randomUUID().replaceAll("-", "").slice(0, 18),
      ...(input.mapId ? { mapId: String(input.mapId) } : {}),
      fromSession,
      kind: input.kind,
      refs,
      ...(input.spaceId ? { spaceId: String(input.spaceId) } : {}),
      ...(Array.isArray(input.sessionIds) ? { sessionIds: input.sessionIds.slice(0, 10).map(String) } : {}),
      ...(input.edgeKind ? { edgeKind: String(input.edgeKind) } : {}),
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
      const out: Ref[] = [];
      const seen = new Set<string>();
      for (const r of value) {
        const session = String(r?.session || ""), record = String(r?.record || "");
        if (!/^[a-zA-Z0-9_-]{1,100}$/.test(session) || !/^[A-Za-z0-9_-]{1,200}$/.test(record)) throw Error("记录引用无效");
        const key = `${session}\u0000${record}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ session, record });
      }
      return out;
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

  /** Digest of a session state EXCLUDING memberships: detects record-body/settings writes. */
  private async stateBodyVersion(id: string): Promise<string> {
    try {
      const parsed = JSON.parse(await readFile(this.stateFile(id), "utf8"));
      const { memberships: _memberships, ...rest } = parsed;
      return createHash("sha256").update(JSON.stringify(rest)).digest("hex").slice(0, 32);
    } catch (error: any) {
      if (error?.code === "ENOENT" || /ENOENT|no such file/i.test(String(error?.message)))
        return "__missing__";
      throw error;
    }
  }
  private async spaceVersionOrEmpty(): Promise<string> {
    try { return await this.engine.spaceDataVersion(); }
    catch (error: any) {
      if (error?.code === "ENOENT" || /ENOENT|no such file/i.test(String(error?.message)))
        return "__empty__";
      throw error;
    }
  }
  /** Session IDs read directly from index.json; safe inside memory.serial (no nested queue). */
  private async rawSessionIds(): Promise<string[]> {
    try {
      const index = parseSessionIndex(await readFile(join(this.memory.root, "index.json"), "utf8"));
      return Object.keys(index.sessions).filter((id) => !index.sessions[id]?.deleted);
    } catch (error: any) {
      if (error?.code === "ENOENT" || /ENOENT|no such file/i.test(String(error?.message))) return [];
      throw error;
    }
  }
  /** Snapshot spaces.json, per-session record bodies and per-session memberships. */
  private async versionsFor(target: any, mapId?: string, sessionIds?: string[]): Promise<Versions> {
    const sessions = new Set<string>();
    for (const id of sessionIds ?? (await this.listSessions()).map((s) => s.id)) sessions.add(id);
    for (const ref of target.refs || []) sessions.add(ref.session);
    if (target.session) sessions.add(target.session);
    for (const sid of target.sessionIds || []) sessions.add(sid);
    const bodies: Record<string, string> = {};
    const memberships: Record<string, string[]> = {};
    for (const sid of [...sessions].sort()) {
      bodies[sid] = await this.stateBodyVersion(sid);
      try { memberships[sid] = [...((await this.engine.state(sid)).memberships || [])].sort(); }
      catch { memberships[sid] = []; }
    }
    const map = mapId && MAP_ID.test(mapId) ? (await this.readDoc(mapId)).revision : undefined;
    return { space: await this.spaceVersionOrEmpty(), bodies, memberships, ...(map !== undefined ? { map } : {}) };
  }
  private versionDigest(value: unknown) { return JSON.stringify(value); }
  /**
   * A preview stays valid only if its decision inputs did not change:
   * record bodies and shared-space content are always immutable; audience/membership
   * checks are scoped to the spaces this action actually depends on, so two
   * independent membership changes on different spaces can merge safely.
   */
  private versionsMatch(expected: Versions, actual: Versions, action: string, target: any): boolean {
    if (expected.space !== actual.space) return false;
    if (this.versionDigest(expected.bodies) !== this.versionDigest(actual.bodies)) return false;
    if (expected.map !== undefined && expected.map !== actual.map) return false;
    if (action === "join" || action === "leave") {
      for (const sid of target.sessionIds || []) {
        const was = (expected.memberships[sid] || []).includes(target.spaceId);
        const now = (actual.memberships[sid] || []).includes(target.spaceId);
        if (was !== now) return false;
      }
      return true;
    }
    if (action === "share" || action === "unshare") {
      for (const sid of Object.keys(expected.memberships)) {
        const was = (expected.memberships[sid] || []).includes(target.spaceId);
        const now = (actual.memberships[sid] || []).includes(target.spaceId);
        if (was !== now) return false;
      }
      return true;
    }
    return this.versionDigest(expected.memberships) === this.versionDigest(actual.memberships);
  }
  private async membersOfSpace(spaceId: string): Promise<string[]> {
    const members: string[] = [];
    for (const s of await this.listSessions()) {
      const st = await this.engine.state(s.id);
      if ((st.memberships || []).includes(spaceId)) members.push(s.id);
    }
    return members;
  }
  private stateFile(session: string) {
    return join(this.memory.root, "sessions", session, "knowledge", "state.json");
  }
  /** Apply one space membership delta to the latest state; caller must hold memory.serial.
   *  Only target-space eligibility matters: unrelated duplicate IDs (accepted by backup/restore)
   *  are preserved and never counted as a change, so rollback can neither grant nor revoke access
   *  by deduplicating an unrelated entry. */
  private async setSpaceMembership(session: string, spaceId: string, joined: boolean): Promise<boolean> {
    const s = await this.engine.state(session);
    const before: string[] = s.memberships || [];
    if (before.includes(spaceId) === joined) return false;
    s.memberships = joined ? [...before, spaceId] : before.filter((id) => id !== spaceId);
    const file = this.stateFile(session);
    await mkdir(dirname(file), { recursive: true });
    await atomic(file, JSON.stringify(s, null, 2));
    return true;
  }

  private take(input: any, tab: string) {
    const ticket = this.pending.get(tab);
    if (!ticket || ticket.key !== input?.ticket || ticket.action !== input?.action || ticket.target !== JSON.stringify(input?.target))
      throw invalid();
    ticket.clear();
    if (Date.now() >= ticket.expires) throw invalid();
    return ticket;
  }

  private remember(tab: string, action: string, target: any, versions: Versions, baseText?: string, scope?: PreviewScope, previewConsistent = true): string {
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
    this.pending.set(tab, {
      key, tab, action, target: JSON.stringify(target), versions, previewConsistent,
      ...(baseText !== undefined ? { baseText } : {}),
      ...(scope !== undefined ? { scope } : {}),
      expires, clear,
    });
    return key;
  }

  /**
   * Resolve one session's records from their real source: knowledge state file records plus
   * records projected from the conversation history. Plain chat messages have no state file
   * entry (only their status lives in event-state records), so a state-file-only lookup would
   * mistake an ordinary message for a missing record. Pure file reads, safe inside memory.serial.
   */
  private async sourceRecords(sid: string, stateRecords: any[]): Promise<Map<string, any>> {
    const out = new Map<string, any>();
    const events = new Map(stateRecords.filter((x: any) => x?.kind === "event-state").map((x: any) => [String(x.id), x]));
    for (const item of stateRecords) {
      if (!item?.id || item.kind === "event-state" || item.context_excluded || item.tool_trace) continue;
      out.set(String(item.id), item);
    }
    let rows: any[] = [];
    try { rows = await this.engine.contextRows(sid); } catch { /* Missing session: no conversation rows. */ }
    for (const row of rows) {
      if (row?.type !== "message" || !row.text) continue;
      const rid = String(row.id || createHash("sha256").update(JSON.stringify(row)).digest("hex").slice(0, 32));
      const muted = events.get(rid);
      out.set(rid, { id: rid, kind: "episode", text: String(row.text), ts: row.ts, status: muted?.status || "active", pinned: !!muted?.pinned });
    }
    return out;
  }

  /** Revision of a record as the user sees it: body, status and kind from its real source. */
  private recordRevision(item: any): string {
    return createHash("sha256")
      .update(JSON.stringify([String(item?.id ?? ""), String(item?.kind ?? ""), item?.ts ?? "", String(item?.text ?? ""), String(item?.status ?? "")]))
      .digest("hex").slice(0, 32);
  }

  /**
   * Read spaces.json, each session state file and index.json inside memory.serial so versions,
   * members, record bodies and plans all describe ONE consistent snapshot. Pure file reads only:
   * never call engine.spaceDataVersion/listSessions/state here (hooks may enter memory.serial).
   */
  private async snapshotInQueue(target: any, mapId: string | undefined, baseIds: string[]) {
    const spaceRaw = await readFile(join(this.memory.root, "shared", "spaces.json"), "utf8").catch((error: any) => {
      if (error?.code === "ENOENT" || /ENOENT|no such file/i.test(String(error?.message))) return undefined;
      throw error;
    });
    const space = spaceRaw === undefined ? "__empty__" : createHash("sha256").update(spaceRaw).digest("hex").slice(0, 32);
    const spacesData = spaceRaw === undefined ? { version: 1, spaces: [] } : JSON.parse(spaceRaw);
    const sessions = new Set<string>(baseIds);
    for (const ref of target.refs || []) sessions.add(ref.session);
    if (target.session) sessions.add(target.session);
    for (const sid of target.sessionIds || []) sessions.add(sid);
    const bodies: Record<string, string> = {};
    const memberships: Record<string, string[]> = {};
    const stateRecords = new Map<string, any[]>();
    for (const sid of [...sessions].sort()) {
      const raw = await readFile(this.stateFile(sid), "utf8").catch((error: any) => {
        if (error?.code === "ENOENT" || /ENOENT|no such file/i.test(String(error?.message))) return undefined;
        throw error;
      });
      if (raw === undefined) {
        bodies[sid] = "__missing__";
        memberships[sid] = [];
        stateRecords.set(sid, []);
        continue;
      }
      const parsed = JSON.parse(raw);
      const { memberships: m, ...rest } = parsed;
      bodies[sid] = createHash("sha256").update(JSON.stringify(rest)).digest("hex").slice(0, 32);
      memberships[sid] = [...(m || [])].sort();
      stateRecords.set(sid, Array.isArray(parsed.records) ? parsed.records : []);
    }
    // Records shown in the dialog are resolved from their real source, so a plain chat message
    // is never read as a missing record and a changed body is still detected.
    const sourceItems = new Map<string, any>();
    for (const [sid, records] of stateRecords) {
      for (const item of records) {
        if (!item?.id || item.kind === "event-state" || item.context_excluded || item.tool_trace) continue;
        sourceItems.set(this.nodeKey(sid, String(item.id)), item);
      }
    }
    const targetSpace = spacesData.spaces.find((s: any) => s.id === target.spaceId);
    const displayedRefs: Ref[] = target.refs?.length ? (target.refs as Ref[])
      : targetSpace ? ((targetSpace.refs || []) as Ref[])
      : (target.session ? [{ session: String(target.session), record: String(target.record) }] : []);
    const chatSessions = new Set<string>();
    for (const ref of displayedRefs) {
      if (!sourceItems.has(this.nodeKey(ref.session, ref.record))) chatSessions.add(ref.session);
    }
    for (const sid of [...chatSessions].sort()) {
      for (const [rid, item] of await this.sourceRecords(sid, stateRecords.get(sid) || [])) {
        sourceItems.set(this.nodeKey(sid, rid), item);
      }
    }
    const map = mapId && MAP_ID.test(mapId) ? (await this.readDoc(mapId)).revision : undefined;
    const versions: Versions = { space, bodies, memberships, ...(map !== undefined ? { map } : {}) };
    const liveIds = await this.rawSessionIds();
    return { versions, spacesData, memberships, liveIds, sourceItems };
  }

  /** Preview an authorization/memory-changing action and bind a one-time ticket to exact target + versions. */
  async previewConfirm(input: any, tab: string) {
    this.guard();
    if (!TAB_PATTERN.test(tab)) throw Error("控制台标签页标识无效");
    if (this.busy.has(tab)) throw busyError();
    const action = String(input?.action || "");
    const target = this.normalizeTarget(action, input);
    const spaceId = target.spaceId || (typeof input?.spaceId === "string" ? input.spaceId : "");
    const baseIds = await this.rawSessionIds();
    // Baseline read OUTSIDE memory.serial: any write overlapping preview generation differs
    // from the consistent snapshot below and marks the ticket as overlapped. Also keeps
    // spaceDataVersion hooks (which may themselves await writes) from deadlocking the queue.
    const before = await this.versionsFor(target, input?.mapId, baseIds);
    // Body resolution (engine.recordsByIds) must stay OUTSIDE memory.serial: hooks or slow
    // readers here must never hold the shared write queue. The in-queue rawItems cross-check
    // below proves the resolved bodies equal the exact state.json snapshot we hashed.
    const preSpaceRaw = spaceId ? await readFile(join(this.memory.root, "shared", "spaces.json"), "utf8").catch(() => undefined) : undefined;
    const preSpace = preSpaceRaw ? (JSON.parse(preSpaceRaw).spaces || []).find((s: any) => s.id === spaceId) : undefined;
    const preRefs: Ref[] = action === "share" || action === "unshare" ? (target.refs as Ref[])
      : action === "join" || action === "leave" ? ((preSpace?.refs || []) as Ref[])
      : [{ session: String(target.session), record: String(target.record) }];
    const found = await this.resolveLive(preRefs, CONSOLE_VIEWER);
    const snap = await this.memory.serial(async () => {
      await this.guard();
      const data = await this.snapshotInQueue(target, input?.mapId, baseIds);
      const space = spaceId ? (data.spacesData.spaces.find((s: any) => s.id === spaceId) || null) : null;
      if (spaceId && !space) throw Error("共享空间不存在");
      const members = space ? data.liveIds.filter((sid: string) => (data.memberships[sid] || []).includes(space.id)) : [];
      const refs: Ref[] = action === "share" || action === "unshare" ? (target.refs as Ref[])
        : action === "join" || action === "leave" ? (space ? (space.refs as Ref[]) : [])
        : [{ session: String(target.session), record: String(target.record) }];
      if (action === "share" && refs.some((ref) => !members.includes(ref.session)))
        throw Error("部分来源会话尚未加入该共享空间，请先确认加入空间");
      const preKeys = preRefs.map((r) => this.nodeKey(r.session, r.record)).sort();
      const curKeys = refs.map((r) => this.nodeKey(r.session, r.record)).sort();
      const recordsConsistent = preKeys.join("\u0000") === curKeys.join("\u0000") && refs.every((ref) => {
        const key = this.nodeKey(ref.session, ref.record);
        const item = found.get(key);
        const rawItem = data.sourceItems.get(key);
        if (!rawItem) return !item;
        return Boolean(item) && String(item.text) === String(rawItem.text) && String(item.status ?? "") === String(rawItem.status ?? "");
      });
      const records = refs.map((ref) => {
        const item = found.get(this.nodeKey(ref.session, ref.record));
        return { session: ref.session, record: ref.record, ...(item ? { text: String(item.text).slice(0, 500), status: item.status } : { status: "missing" }) };
      });
      if (action !== "join" && action !== "leave" && records.some((r) => r.status === "missing"))
        throw Error("部分记录已不存在，请刷新后重新选择");
      if (action === "revise") {
        const current = found.get(this.nodeKey(String(target.session), String(target.record))) as any;
        if (current?.kind === "cognition" && Array.from(String(target.text)).length > 80)
          throw Error("认知记录正文最多80个字符");
      }
      const baseText = action === "revise" && typeof input?.baseText === "string" ? input.baseText : undefined;
      const currentText = action === "revise"
        ? String((found.get(this.nodeKey(String(target.session), String(target.record))) as any)?.text ?? "")
        : undefined;
      const conflict = baseText !== undefined && baseText !== currentText;
      const affectedSpaces = action === "revise" || action === "archive" || action === "restore"
        ? data.spacesData.spaces.filter((s: any) => (s.refs || []).some((r: Ref) => r.session === target.session && r.record === target.record))
        : space ? [space] : [];
      const affectedSessions = action === "revise" || action === "archive" || action === "restore"
        ? [...new Set(affectedSpaces.flatMap((s: any) => data.liveIds.filter((sid: string) => (data.memberships[sid] || []).includes(s.id))))] as string[]
        : [];
      const membershipTargets: string[] = action === "join" || action === "leave" ? (target.sessionIds || []) : [];
      const spaceTarget = String(target.spaceId || "");
      const hasAccess = membershipTargets.map((sid) => (data.memberships[sid] || []).includes(spaceTarget));
      const membershipPlan: MembershipPlan | undefined = membershipTargets.length
        ? {
            spaceId: String(target.spaceId),
            before: Object.fromEntries(membershipTargets.map((sid, i) => [sid, hasAccess[i]])),
            change: membershipTargets.filter((_, i) => (action === "join" ? !hasAccess[i] : hasAccess[i])),
          }
        : undefined;
      const refPlan: RefPlan | undefined = action === "share" || action === "unshare"
        ? (() => {
            const keys = new Set((space?.refs || []).map((r: Ref) => this.nodeKey(r.session, r.record)));
            const beforeMap: Record<string, boolean> = {};
            for (const ref of refs) beforeMap[this.nodeKey(ref.session, ref.record)] = keys.has(this.nodeKey(ref.session, ref.record));
            return {
              spaceId: String(target.spaceId), before: beforeMap,
              change: refs.filter((ref) => (action === "share" ? !beforeMap[this.nodeKey(ref.session, ref.record)] : beforeMap[this.nodeKey(ref.session, ref.record)])),
            };
          })()
        : undefined;
      const revisionScope: RevisionScope | undefined = action === "revise" || action === "archive" || action === "restore"
        ? {
            session: String(target.session), record: String(target.record),
            beforeStatus: records[0]?.status,
            affectedSpaces: affectedSpaces.map((s: any) => s.id).sort(),
            affectedSessions: [...affectedSessions].sort(),
          }
        : undefined;
      const previewMembers = (action === "share" || action === "unshare") && space ? [...members].sort() : undefined;
      // Bind the records the dialog lists to the body and status they were resolved from, so a
      // confirmation applies to exactly those records even when they come from chat history.
      const recordRevisions: Record<string, string> = {};
      for (const ref of refs) {
        const key = this.nodeKey(ref.session, ref.record);
        const item = data.sourceItems.get(key);
        if (!item) continue;
        recordRevisions[key] = this.recordRevision(item);
      }
      const scope: PreviewScope = {
        ...(membershipPlan ? { membershipPlan } : {}),
        ...(refPlan ? { refPlan } : {}),
        ...(revisionScope ? { revisionScope } : {}),
        ...(previewMembers ? { previewMembers } : {}),
        ...(Object.keys(recordRevisions).length ? { recordRevisions } : {}),
      };
      const preview: any = {
        action,
        target,
        space: space ? { id: space.id, name: space.name } : null,
        members,
        records,
        affectedSpaces: affectedSpaces.map((s: any) => ({ id: s.id, name: s.name })),
        affectedSessions,
        ...(target.sessionIds ? { sessionIds: target.sessionIds } : {}),
        ...(target.text !== undefined ? { proposedText: target.text, oldText: currentText ?? (records[0] as any)?.text } : {}),
        ...(conflict ? { conflict: true, baseText } : {}),
        gainsAccess: action === "share" ? members : action === "join" ? (membershipPlan?.change || []) : [],
        losesAccess: action === "unshare" ? members : action === "leave" ? (membershipPlan?.change || []) : [],
        warning: conflict ? "开始编辑后原记忆正文已被其他窗口修改：本次确认已失效，草稿已保留；请点击「载入最新正文并重新编辑」，对照差异补回修改后再保存"
          : action === "revise" ? "修改原记忆正文可能使引用它的日记按来源版本规则失效" : action === "archive" ? "归档原记忆会使其退出原生召回，可恢复" : "",
      };
      return { versions: data.versions, baseText, scope, preview, recordsConsistent };
    });
    const previewConsistent = this.versionDigest(before) === this.versionDigest(snap.versions) && snap.recordsConsistent;
    const ticket = this.remember(tab, action, target, snap.versions, snap.baseText, snap.scope, previewConsistent);
    return { ticket, ...snap.preview };
  }

  async cancelConfirm(input: any, tab: string) {
    const ticket = this.take(input, tab);
    return { ok: true, action: ticket.action, result: "已取消" };
  }

  /** Consume a one-time ticket, verify its previewed authorization scope in the shared write queue, then write. */
  async confirmAction(input: any, tab: string): Promise<Record<string, any>> {
    this.guard();
    const ticket = this.take(input, tab);
    if (this.busy.has(tab)) throw busyError();
    this.busy.add(tab);
    try {
      const target = JSON.parse(ticket.target);
      return await this.confirmSerial(async () => {
        // Early check outside the shared queue: preserves existing version diagnostics and
        // gives concurrent clients a chance to land before our authoritative queue check.
        if (ticket.baseText !== undefined) {
          const ref = { session: String(target.session), record: String(target.record) };
          const now = await this.resolveLive([ref], CONSOLE_VIEWER);
          const currentText = String((now.get(this.nodeKey(ref.session, ref.record)) as any)?.text ?? "");
          if (currentText !== ticket.baseText)
            throw Object.assign(Error("开始编辑后原记忆正文已被修改，本次预览已失效，请载入最新正文并重新编辑（草稿仍保留）"), { status: 409, retryable: true });
        }
        const early = await this.versionsFor(target, input?.mapId);
        if (!this.versionsMatch(ticket.versions, early, ticket.action, target)) throw outdated();
        // Metadata and names must be prepared outside the queue because saveSessionMeta and
        // listSessionMeta both enter memory.serial, as engine.update does.
        let sessionNames: any;
        if (ticket.action === "join" || ticket.action === "leave") {
          for (const sid of target.sessionIds) {
            if (!(await this.memory.sessionMeta(sid)))
              await this.memory.saveSessionMeta(sid, {});
          }
          sessionNames = await this.memory.listSessionMeta().catch(() => ({}));
        }
        // Final scope check and write share the same queue with /api/memory/settings,
        // /api/memory/knowledge and native memory writes: no check/write gap for B to slip in.
        // Session edit guard is acquired OUTSIDE memory.serial (same order as engine.revise)
        // so a busy chat never gets its in-flight record overwritten mid-round.
        const writeInQueue = () => this.memory.serial(async () => {
          await this.guard();
          if (!ticket.previewConsistent) throw outdated();
          const liveSnap = await this.snapshotInQueue(target, input?.mapId, await this.rawSessionIds());
          const live = liveSnap.versions;
          if (!this.versionsMatch(ticket.versions, live, ticket.action, target)) throw outdated();
          if (ticket.baseText !== undefined) {
            const parsed = JSON.parse(await readFile(this.stateFile(String(target.session)), "utf8").catch(() => "{}"));
            const item = (parsed?.records || []).find((x: any) => x.id === String(target.record));
            if (!item || String(item.text ?? "") !== ticket.baseText) throw outdated();
          }
          const scope = ticket.scope;
          if (scope?.recordRevisions) {
            // The dialog listed these records with the body and status resolved from their real
            // source. A record changed since the preview (chat original edited, status moved)
            // invalidates the confirmation, so the batch is rejected before any write.
            for (const [key, revision] of Object.entries(scope.recordRevisions)) {
              const item = liveSnap.sourceItems.get(key);
              if (!item || this.recordRevision(item) !== revision) throw outdated();
            }
          }
          if ((ticket.action === "share" || ticket.action === "unshare") && scope?.previewMembers) {
            const sp = liveSnap.spacesData.spaces.find((s: any) => s.id === target.spaceId);
            const nowMembers = sp ? liveSnap.liveIds.filter((sid: string) => (liveSnap.memberships[sid] || []).includes(sp.id)).sort() : [];
            if (this.versionDigest(nowMembers) !== this.versionDigest(scope.previewMembers)) throw outdated();
          }
          if (scope?.revisionScope) {
            const rs = scope.revisionScope;
            const affectedSpaceObjs = liveSnap.spacesData.spaces.filter((s: any) => (s.refs || []).some((r: Ref) => r.session === rs.session && r.record === rs.record));
            const affectedSpaceIds = affectedSpaceObjs.map((s: any) => s.id).sort();
            const affectedSessions = [...new Set(affectedSpaceObjs.flatMap((s: any) => liveSnap.liveIds.filter((sid: string) => (liveSnap.memberships[sid] || []).includes(s.id))))] as string[];
            if (this.versionDigest(affectedSpaceIds) !== this.versionDigest(rs.affectedSpaces) ||
                this.versionDigest(affectedSessions.sort()) !== this.versionDigest(rs.affectedSessions)) throw outdated();
          }
          return await this.executeConfirmed(ticket.action, target, scope, sessionNames);
        });
        let result: Record<string, any>;
        if (ticket.action === "revise") {
          const release = this.engine.inputEditGuard(String(target.session));
          try { result = await writeInQueue(); }
          finally { release(); }
        } else {
          result = await writeInQueue();
        }
        if ((ticket.action === "share" || ticket.action === "unshare") && target.spaceId) {
          result.visualSync = await this.syncBoundMapsAfterShare(target.spaceId, ticket.action, result.appliedRefs || target.refs);
        }
        await this.markSuggestionsApplied(ticket.action, target);
        return { ok: true, action: ticket.action, ...result };
      });
    } finally {
      this.busy.delete(tab);
    }
  }

  /** Apply a previewed ref batch as one atomic spaces.json write; caller must hold memory.serial. */
  private async applyRefBatchInQueue(action: "share" | "unshare", spaceId: string, refs: Ref[], refPlan?: RefPlan) {
    if (refPlan && (refPlan.spaceId !== spaceId || refPlan.change.length !== refs.length ||
        refPlan.change.some((r, i) => r.session !== refs[i].session || r.record !== refs[i].record)))
      throw outdated();
    const file = join(this.memory.root, "shared", "spaces.json");
    const data = JSON.parse(await readFile(file, "utf8").catch((error: any) =>
      error?.code === "ENOENT" ? '{"version":1,"spaces":[]}' : Promise.reject(error)));
    const space = data.spaces.find((s: any) => s.id === spaceId);
    if (!space) throw Error("共享空间不存在");
    const liveKeys = new Set((space.refs || []).map((r: Ref) => this.nodeKey(r.session, r.record)));
    if (refPlan && Object.entries(refPlan.before).some(([key, was]) => (liveKeys.has(key) !== was)))
      throw outdated();
    const appliedList: Ref[] = [];
    if (action === "share") {
      for (const ref of refs) {
        const rows = await this.engine.recordsByIds(ref.session, [ref.record]).catch(() => []);
        if (!rows.length)
          throw Object.assign(Error(`记录不存在或不属于会话（${ref.session}:${ref.record}），整批未生效`), { status: 409, retryable: true });
        const st = await this.engine.state(ref.session);
        if (!(st.memberships || []).includes(spaceId))
          throw Object.assign(Error(`会话 ${ref.session} 尚未加入空间，整批未生效`), { status: 409, retryable: true });
      }
      for (const ref of refs) {
        const key = this.nodeKey(ref.session, ref.record);
        if (!liveKeys.has(key)) {
          liveKeys.add(key);
          space.refs.push({ session: ref.session, record: ref.record });
          appliedList.push({ session: ref.session, record: ref.record });
        }
      }
    } else {
      const wanted = new Set(refs.map((ref) => this.nodeKey(ref.session, ref.record)));
      space.refs = (space.refs || []).filter((r: Ref) => {
        if (!wanted.has(this.nodeKey(r.session, r.record))) return true;
        appliedList.push({ session: r.session, record: r.record });
        return false;
      });
    }
    if (appliedList.length) await atomic(file, JSON.stringify(data, null, 2));
    return {
      applied: appliedList.length,
      sharedRefsAffected: appliedList.length,
      appliedRefs: appliedList,
      failedRefs: [],
      ...(refs.length > 1 ? { atomic: true } : {}),
    };
  }

  /** Execute the previewed scope inside memory.serial; never call queue-entering APIs from here. */
  private async executeConfirmed(action: string, target: any, scope?: PreviewScope, sessionNames?: any): Promise<Record<string, any>> {
    if (action === "share" || action === "unshare") {
      try {
        const res = await this.applyRefBatchInQueue(action, target.spaceId, scope?.refPlan?.change ?? target.refs, scope?.refPlan);
        return { ...res, ...(target.refs.length > 1 ? { atomic: true } : {}) };
      } catch (e: any) {
        if (action === "unshare" && !(e?.status === 409 && /数据已被其他窗口修改/.test(String(e?.message))))
          throw Object.assign(Error(`撤回共享失败（${target.refs.map((r: Ref) => `${r.session}:${r.record}`).join("、")}）：${e?.message || e}。星图星点已保留，请重试`), { status: 409, retryable: true });
        throw e;
      }
    }
    if (action === "join" || action === "leave") {
      const membershipPlan = scope?.membershipPlan;
      // Merge only the target space into the latest state inside the shared write queue.
      // A full state/settings writeback would clobber concurrent /api/memory/settings
      // saves (recall settings or other spaces) and a snapshot rollback would undo them.
      {
        await this.guard();
        const spaces = await this.engine.spaceData();
        if (!spaces.spaces.some((space: any) => space.id === target.spaceId))
          throw Error("共享空间不存在");
        // Snapshot each target's membership BEFORE this batch inside the shared write queue,
        // and re-verify against the previewed baseline: another window's /api/memory/settings
        // may have landed between the initial version check and entering this queue.
        const targetIds = [...new Set(target.sessionIds as string[])];
        const before: Record<string, boolean> = {};
        for (const sid of targetIds) {
          const s = await this.engine.state(sid);
          const has = (s.memberships || []).includes(target.spaceId);
          if (membershipPlan && (membershipPlan.spaceId !== target.spaceId ||
              !(sid in membershipPlan.before) || membershipPlan.before[sid] !== has))
            throw outdated();
          before[sid] = has;
        }
        // Only sessions whose eligibility actually changes in the preview are written;
        // already-at-target sessions are never touched, so a stale list cannot override
        // another window's choice on them.
        const writeIds = [...new Set(membershipPlan ? membershipPlan.change : targetIds)];
        const changed: string[] = [];
        try {
          for (const sid of writeIds) {
            if (await this.setSpaceMembership(sid, target.spaceId, action === "join"))
              changed.push(sid);
          }
          return {
            applied: changed.length,
            membershipsAffected: changed.length,
            appliedSessions: changed,
            failedSessions: [],
            atomic: true,
          };
        } catch (e: any) {
          // Undo only this batch's target-space change; concurrent edits stay intact.
          const failedRollback: string[] = [];
          for (const sid of changed) {
            try { await this.setSpaceMembership(sid, target.spaceId, action !== "join"); }
            catch { failedRollback.push(sid); }
          }
          // Read back every target and compare with its own pre-batch permission, instead of
          // comparing with a single rollback goal: a failed write may still have landed, a
          // rollback write that threw may still have restored access, and untouched pre-existing
          // members must never be reported as newly granted access.
          const after: Record<string, boolean> = {};
          const restored: string[] = [];
          const residual: string[] = [];
          const unknown: string[] = [];
          for (const sid of targetIds) {
            try {
              const s = await this.engine.state(sid);
              const has = (s.memberships || []).includes(target.spaceId);
              after[sid] = has;
              if (has === before[sid]) restored.push(sid);
              else residual.push(sid);
            } catch { unknown.push(sid); }
          }
          if (!residual.length && !unknown.length)
            throw Object.assign(Error(`成员变更未全部生效，已回滚：${e?.message || e}`), { status: 409, retryable: true });
          const label = (sid: string) => {
            const name = (sessionNames as any)[sid]?.name;
            return name ? `${sid}（${name}）` : sid;
          };
          const list = (ids: string[]) => ids.map(label).join("、");
          const withAccess = targetIds.filter((sid) => after[sid] === true);
          const withoutAccess = targetIds.filter((sid) => after[sid] === false);
          const facts = [
            withAccess.length ? `${list(withAccess)} 仍有该共享空间的读取权限` : "",
            withoutAccess.length ? `${list(withoutAccess)} ${action === "leave" ? "已退出" : "尚未加入"}，无读取权限` : "",
            residual.length ? `其中 ${list(residual)} 与本次操作前不一致` : "",
            unknown.length ? `${list(unknown)} 状态读取失败，无法确认` : "",
          ].filter(Boolean).join("；");
          // Only a session confirmed to have gained access in this batch is named for exit.
          // A rollback write that threw after landing may already have restored access; when
          // its state cannot be read back, ask the user to check first and exit only if still
          // authorized. Pre-existing members always get a neutral check hint, never an exit hint.
          const joinResidual = action === "join" ? targetIds.filter((sid) => after[sid] === true && !before[sid]) : [];
          const lostPreexisting = action === "join" ? residual.filter((sid) => before[sid] && !after[sid]) : [];
          const unknownNew = unknown.filter((sid) => !before[sid]);
          const unknownOld = unknown.filter((sid) => before[sid]);
          const parts: string[] = [];
          if (action === "join") {
            if (joinResidual.length)
              parts.push(`请重新预览并确认退出 ${list(joinResidual)}，核对退出后再重试本次加入`);
            if (lostPreexisting.length)
              parts.push(`请重新预览并确认加入 ${list(lostPreexisting)}，恢复操作前权限后再重试本次加入`);
            if (unknownNew.length)
              parts.push(`请逐个核对 ${list(unknownNew)} 在该共享空间的成员状态，仍有权限的成员请重新预览并确认退出后再重试本次加入`);
            if (unknownOld.length)
              parts.push(`请逐个核对 ${list(unknownOld)} 在该共享空间的成员状态`);
          } else {
            if (withAccess.length) parts.push(`请重新预览并确认退出 ${list(withAccess)}`);
            if (residual.length) parts.push(`请核对 ${list(residual)} 在该共享空间的成员状态`);
            if (unknown.length) parts.push(`请逐个核对 ${list(unknown)} 在该共享空间的成员状态`);
          }
          throw Object.assign(
            Error(`成员变更未全部生效，回滚未完成，状态待核对：${e?.message || e}。已核对本批目标：${facts}。${parts.join("；")}`),
            { status: 409, retryable: true, failedRollback, unconfirmedSessions: [...new Set([...residual, ...unknown])] },
          );
        }
      }
    }
    const revisionScope = scope?.revisionScope;
    if (revisionScope && (revisionScope.session !== String(target.session) ||
        revisionScope.record !== String(target.record))) throw outdated();
    if (action === "revise") {
      if (typeof target.record !== "string" || !target.record || target.record.length > 200) throw Error("记录ID无效");
      if (typeof target.text !== "string" || !target.text.trim() || Array.from(target.text).length > 500 ||
          /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(target.text))
        throw Error("记录正文需为1–500个字符且不含控制字符");
      const s = await this.engine.state(String(target.session));
      const item: any = (s.records || []).find((x: any) => x.id === target.record);
      if (!item) throw Error("只有长期记忆记录支持修改正文，原始聊天消息不可改写");
      if (!["episode", "cognition"].includes(item.kind) || item.tool_trace)
        throw Error("仅支持修改普通经历或认知记录正文");
      if (revisionScope && revisionScope.beforeStatus !== undefined && item.status !== revisionScope.beforeStatus)
        throw outdated();
      const limit = item.kind === "cognition" ? 80 : 500;
      if (Array.from(target.text.trim()).length > limit) throw Error(`正文最多${limit}个字符`);
      item.text = target.text.trim();
      item.edited_at = new Date().toISOString();
      validateMemoryState(s);
      await atomic(this.stateFile(String(target.session)), JSON.stringify(s, null, 2));
      this.memory.notify("memory/updated", { session: String(target.session) });
      return { applied: 1, originalMemoryRevised: true };
    }
    const s = await this.engine.state(String(target.session));
    let item: any = (s.records || []).find((x: any) => x.id === target.record);
    if (!item) {
      item = { id: target.record, kind: "event-state", status: "active", pinned: false };
      s.records.push(item);
    }
    if (revisionScope && revisionScope.beforeStatus !== undefined && item.status !== revisionScope.beforeStatus)
      throw outdated();
    if (item.superseded_by) throw Error("该认知已被替代；请在新认知上撤回修订");
    if (action === "restore" && item.reverted_at) throw Error("已撤回的修订不能直接恢复，请根据新证据重新整理");
    item.status = action === "archive" ? "archived" : "active";
    if (action === "restore" && item.review) {
      item.review_resolved = { ...item.review, at: new Date().toISOString(), by: "user" };
      delete item.review;
    }
    validateMemoryState(s);
    await atomic(this.stateFile(String(target.session)), JSON.stringify(s, null, 2));
    this.memory.notify("memory/updated", { session: String(target.session) });
    return { applied: 1, originalMemoryChanged: action };
  }

  /** Keep pending WL suggestions in sync after a user-approved action. */
  private async markSuggestionsApplied(action: string, target: any) {
    try {
      await this.serial(async () => {
        const list = await this.readSuggestions();
        let changed = false;
        for (const item of list) {
          if (item.status !== "pending") continue;
          const sameRefs = !!target.refs && item.refs.length > 0 && item.refs.every((r: Ref) =>
            target.refs.some((t: Ref) => t.session === r.session && t.record === r.record));
          const match = (item.kind === action && item.spaceId === target.spaceId && (sameRefs || (item.kind === "join" && item.sessionIds?.includes(target.sessionIds?.[0]))))
            || ((item.kind === "revise" || item.kind === "edge") && action === "revise" && item.refs.some((r: Ref) => r.session === target.session && r.record === target.record))
            || (item.kind === "revise" && action === "unshare" && sameRefs && item.spaceId === target.spaceId);
          if (match) { item.status = "applied"; changed = true; }
        }
        if (changed) await this.writeSuggestions(list);
      });
    } catch { /* Suggestion bookkeeping never blocks an approved action. */ }
  }

  /** Best-effort visual sync after confirmed share/unshare; never creates or removes authorization. */
  private async syncBoundMapsAfterShare(spaceId: string, action: "share" | "unshare", refs: Ref[]) {
    const docs = (await this.allDocs()).filter((d) => d.spaceId === spaceId);
    const warnings: string[] = [];
    for (const doc of docs) {
      try {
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
          const space = await this.engine.spaceRefs(spaceId);
          const keys = new Set(((space?.refs || []) as Ref[]).map((r) => this.nodeKey(r.session, r.record)));
          nodes = nodes.filter((n) => keys.has(this.nodeKey(n.session, n.refId)));
          const ids = new Set(nodes.map((n) => n.id));
          const edges = current.edges.filter((e) => ids.has(e.from) && ids.has(e.to));
          if (JSON.stringify([nodes, edges]) === JSON.stringify([current.nodes, current.edges])) return;
          const next = await this.nextRevision({ ...current, nodes, edges });
          await this.writeDoc(next);
        });
      } catch (e: any) { warnings.push(e.message); }
    }
    return { syncedMaps: docs.length - warnings.length, ...(warnings.length ? { warnings } : {}) };
  }

  static readonly kinds = STAR_KINDS;
  static readonly edgeKinds = EDGE_KINDS;
}
