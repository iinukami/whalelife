/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { createHash } from "node:crypto";

export const STAR_KINDS = ["fact", "event", "conclusion", "message", "diary", "core"] as const;
export type StarKind = (typeof STAR_KINDS)[number];
export const EDGE_KINDS = ["related", "cause", "evolves", "contradicts", "part-of"] as const;
export type StarEdgeKind = (typeof EDGE_KINDS)[number];

export type StarNode = {
  id: string;
  refType: "record" | "manual";
  session: string;
  refId: string;
  label: string;
  text: string;
  kind: StarKind;
  tags: string[];
  weight: number;
  pinned: boolean;
  displayOnly: boolean;
  confirmed: boolean;
  source: "auto" | "manual" | "host";
  createdAt: string;
  updatedAt: string;
};

export type StarEdge = {
  id: string;
  from: string;
  to: string;
  kind: StarEdgeKind;
  confirmed: boolean;
  weight: number;
  note: string;
  source: "auto" | "manual" | "host";
};

export type StarMapDoc = {
  version: 1;
  id: string;
  name: string;
  description: string;
  spaceId: string | null;
  seed: string;
  query?: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
  nodes: StarNode[];
  edges: StarEdge[];
};

export type SeedCandidate = {
  refType: StarNode["refType"];
  session: string;
  refId: string;
  label: string;
  text: string;
  kind: StarKind;
  tags: string[];
  weight: number;
  ts: string;
  status?: string;
  pinned?: boolean;
};

export type ScoredCandidate = SeedCandidate & { matchedTerms?: string[] };

const TOPIC_KEYWORDS: Record<string, string[]> = {
  身份偏好: ["喜欢", "偏好", "习惯", "爱吃", "讨厌", "生日", "称呼", "名字", "人设", "性格"],
  计划约定: ["明天", "下周", "计划", "约定", "提醒", "待办", "准备", "答应", "日程"],
  关系日常: ["哥哥", "朋友", "家人", "一起", "聊天", "晚安", "早安", "陪伴", "旅行"],
  工作学习: ["工作", "学习", "考试", "项目", "代码", "开发", "bug", "部署", "文档", "论文", "会议"],
  情绪感受: ["开心", "难过", "焦虑", "压力", "生气", "感动", "累", "放松", "失眠"],
  兴趣爱好: ["游戏", "电影", "音乐", "动漫", "小说", "画画", "摄影", "猫", "狗", "模型"],
  健康作息: ["吃", "睡", "运动", "生病", "医院", "药", "喝水", "熬夜", "锻炼"],
};

export function inferTopic(text: string, tags: string[] = []): string {
  const own = tags.find((tag) => typeof tag === "string" && tag.trim());
  if (own) return own.slice(0, 24);
  for (const [topic, words] of Object.entries(TOPIC_KEYWORDS)) {
    if (words.some((word) => text.toLowerCase().includes(word.toLowerCase()))) return topic;
  }
  return "生活片段";
}

export function bigrams(text: string): Set<string> {
  const clean = String(text || "").toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
  const chars = Array.from(clean);
  const out = new Set<string>();
  for (let i = 0; i < chars.length - 1; i++) out.add(chars[i] + chars[i + 1]);
  if (chars.length === 1) out.add(chars[0]);
  return out;
}

export function bigramSimilarity(a: string, b: string): number {
  const sa = bigrams(a), sb = bigrams(b);
  if (!sa.size || !sb.size) return 0;
  let overlap = 0;
  for (const item of sa) if (sb.has(item)) overlap++;
  return (2 * overlap) / (sa.size + sb.size);
}

/** Deterministic 32-bit hash for seeds and node keys. */
export function seedHash(input: string): number {
  const digest = createHash("sha256").update(String(input), "utf8").digest();
  return digest.readUInt32BE(0) >>> 0;
}

export function createRng(seed: string): () => number {
  let state = seedHash(seed) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ID_PATTERN = /^[a-z]{2,4}_[A-Za-z0-9_-]{4,64}$/;
const SESSION_PATTERN = /^[a-zA-Z0-9_-]{1,100}$/;

function cleanText(value: unknown, max: number, label: string, allowEmpty = false): string {
  if (typeof value !== "string") throw Error(`${label}格式无效`);
  const text = value.trim();
  if ((!allowEmpty && !text) || Array.from(text).length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text))
    throw Error(`${label}无效或超过${max}字符`);
  return text;
}

function cleanWeight(value: unknown, min: number, max: number, fallback: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max)
    throw Error(`数值需在 ${min}–${max} 之间`);
  return Math.round(value * 100) / 100;
}

export function normalizeStarNode(raw: any, previous?: StarNode): StarNode {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw Error("星点格式无效");
  const now = new Date().toISOString();
  const refType = raw.refType ?? previous?.refType ?? "manual";
  if (!["record", "manual"].includes(refType)) throw Error("星点来源类型无效（仅支持长期记忆 record 或星图内 manual）");
  const session = String(raw.session ?? previous?.session ?? "");
  if (!SESSION_PATTERN.test(session)) throw Error("星点所属会话ID无效");
  const refId = String(raw.refId ?? previous?.refId ?? "");
  if (refId.length > 200 || !/^[A-Za-z0-9_-]*$/.test(refId)) throw Error("星点引用ID无效");
  const kind = raw.kind ?? previous?.kind ?? "event";
  if (!(STAR_KINDS as readonly string[]).includes(kind)) throw Error("星点类型无效");
  const rawTags = raw.tags ?? previous?.tags ?? [];
  if (!Array.isArray(rawTags) || rawTags.length > 6) throw Error("星点标签最多6个");
  const tags = [...new Set(rawTags.map((tag) => cleanText(tag, 24, "标签")))];
  const label = raw.label !== undefined ? cleanText(raw.label, 120, "星点标题") : previous?.label ?? "";
  const text = raw.text !== undefined ? cleanText(raw.text, 16000, "星点正文", true) : previous?.text ?? label;
  const source = raw.source ?? previous?.source ?? "manual";
  if (!["auto", "manual", "host"].includes(source)) throw Error("星点来源无效");
  const bool = (value: unknown, fallback: boolean) => {
    if (value === undefined) return fallback;
    if (typeof value !== "boolean") throw Error("星点开关字段需为布尔值");
    return value;
  };
  return {
    id: previous?.id ?? (typeof raw.id === "string" && ID_PATTERN.test(raw.id) ? raw.id : ""),
    refType,
    session,
    refId,
    label: label || Array.from(text).slice(0, 32).join(""),
    text,
    kind,
    tags,
    weight: cleanWeight(raw.weight, 1, 9, previous?.weight ?? 3),
    pinned: bool(raw.pinned, previous?.pinned ?? false),
    displayOnly: bool(raw.displayOnly, previous?.displayOnly ?? false),
    confirmed: bool(raw.confirmed, previous?.confirmed ?? true),
    source,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
  };
}

export function normalizeStarEdge(raw: any, nodeIds: Set<string>, previous?: StarEdge): StarEdge {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw Error("连线格式无效");
  const from = String(raw.from ?? previous?.from ?? "");
  const to = String(raw.to ?? previous?.to ?? "");
  if (!ID_PATTERN.test(from) || !ID_PATTERN.test(to) || !nodeIds.has(from) || !nodeIds.has(to))
    throw Error("连线端点不属于本星图");
  if (from === to) throw Error("星点不能与自己连线");
  const kind = raw.kind ?? previous?.kind ?? "related";
  if (!(EDGE_KINDS as readonly string[]).includes(kind)) throw Error("连线关系类型无效");
  if (raw.confirmed !== undefined && typeof raw.confirmed !== "boolean") throw Error("连线确认状态需为布尔值");
  const source = raw.source ?? previous?.source ?? "manual";
  if (!["auto", "manual", "host"].includes(source)) throw Error("连线来源无效");
  return {
    id: previous?.id ?? (typeof raw.id === "string" && ID_PATTERN.test(raw.id) ? raw.id : ""),
    from,
    to,
    kind,
    confirmed: raw.confirmed ?? previous?.confirmed ?? true,
    weight: cleanWeight(raw.weight, 0.1, 2, previous?.weight ?? 1),
    note: raw.note === undefined ? previous?.note ?? "" : cleanText(raw.note, 200, "连线备注", true),
    source,
  };
}

function tokensOf(text: string): Set<string> {
  // Lightweight deterministic lexical tokens: latin/digit runs and CJK bigrams.
  const lower = text.toLowerCase().normalize("NFKC");
  const out = new Set<string>();
  for (const match of lower.matchAll(/[a-z0-9]{2,}/g)) out.add(match[0]);
  const cjk = lower.match(/[\u3400-\u9fff]+/g) || [];
  for (const run of cjk) {
    for (let i = 0; i < run.length - 1; i++) out.add(run.slice(i, i + 2));
    if (run.length <= 4) out.add(run);
  }
  return out;
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let hit = 0;
  for (const item of a) if (b.has(item)) hit++;
  return hit / (a.size + b.size - hit);
}

function diceSets(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let overlap = 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  for (const item of small) if (large.has(item)) overlap++;
  return (2 * overlap) / (a.size + b.size);
}

export type StarSelection = {
  candidates: ScoredCandidate[];
  usedQuery: boolean;
  dedupedCount: number;
};

/**
 * Deterministically select pool entries from (seed, query).
 * With query: seed lexical anchors and grow outward along lexical similarity.
 * Without query: stratified deterministic sampling by topic and recency.
 */
export function selectSeedCandidates(input: {
  pool: ScoredCandidate[];
  query?: string;
  seed: string;
  targetCount?: number;
  dedupeThreshold?: number;
}): StarSelection {
  const query = (input.query || "").trim();
  const target = Math.max(1, Math.min(500, Math.floor(input.targetCount || 80)));
  const threshold = input.dedupeThreshold ?? 0.82;
  const rng = createRng(`${input.seed}::selection`);
  const jitter = new Map<string, number>();
  for (const item of input.pool) {
    const key = `${item.session}:${item.refId}`;
    if (!jitter.has(key)) jitter.set(key, rng());
  }
  const clean = input.pool.filter((item) => {
    if (item.status && item.status !== "active") return false;
    if (!item.text || Array.from(item.text.trim()).length < 4) return false;
    if (item.text.length > 4000) return false;
    return true;
  });
  // Deterministic input order before dedupe (independent of caller pool order).
  clean.sort((a, b) => (a.ts || "").localeCompare(b.ts || "") || (a.session + ":" + a.refId).localeCompare(b.session + ":" + b.refId));
  type Kept = ScoredCandidate & { tokens: Set<string>; bg: Set<string>; relScore: number; tieScore: number };
  const kept: Kept[] = [];
  const queryTokens = tokensOf(query);
  const queryBg = bigrams(query);
  const byBigram = new Map<string, number[]>();
  let dedupedCount = 0;
  for (const item of clean) {
    const tokens = tokensOf(item.text);
    const bg = bigrams(item.text);
    const near = new Set<number>();
    for (const g of bg) for (const idx of byBigram.get(g) || []) near.add(idx);
    let duplicate: Kept | undefined;
    for (const idx of [...near].sort((a, b) => a - b)) {
      const prev = kept[idx];
      if (prev.text === item.text || diceSets(prev.bg, bg) >= threshold || jaccard(prev.tokens, tokens) >= threshold) {
        duplicate = prev;
        break;
      }
    }
    if (duplicate) {
      dedupedCount++;
      duplicate.weight = Math.min(9, Math.round((duplicate.weight + 0.3) * 10) / 10);
      continue;
    }
    const idx = kept.length;
    for (const g of bg) {
      if (!byBigram.has(g)) byBigram.set(g, []);
      byBigram.get(g)!.push(idx);
    }
    kept.push({
      ...item, tokens, bg,
      relScore: queryTokens.size ? jaccard(queryTokens, tokens) + diceSets(queryBg, bg) * 0.5 : 0,
      tieScore: seedHash(`${input.seed}|${item.session}:${item.refId}`) / 4294967296,
    });
  }
  const rel = (item: Kept) => item.relScore;
  const tie = (item: Kept) => item.tieScore;

  let chosen: Kept[] = [];
  if (queryTokens.size) {
    const byRel = [...kept].sort((a, b) => (rel(b) - rel(a)) || (tie(a) - tie(b)));
    const seeds = byRel.filter((item) => rel(item) > 0).slice(0, Math.min(5, Math.max(1, Math.floor(target / 8))));
    if (!seeds.length) return { candidates: [], usedQuery: true, dedupedCount };
    chosen = [...seeds];
    const chosenKeys = new Set(chosen.map((item) => `${item.session}:${item.refId}`));
    while (chosen.length < target && chosen.length < kept.length) {
      let best: (typeof kept)[number] | undefined;
      let bestScore = -1;
      for (const candidate of kept) {
        const key = `${candidate.session}:${candidate.refId}`;
        if (chosenKeys.has(key)) continue;
        let maxLink = 0;
        for (const anchor of chosen) {
          const link = Math.max(jaccard(anchor.tokens, candidate.tokens), diceSets(anchor.bg, candidate.bg));
          if (link > maxLink) maxLink = link;
        }
        const score = maxLink * 0.6 + rel(candidate) * 0.4 + tie(candidate) * 0.08;
        if (score > bestScore) { bestScore = score; best = candidate; }
      }
      if (!best) break;
      chosenKeys.add(`${best.session}:${best.refId}`);
      chosen.push(best);
    }
  } else {
    const byTopic = new Map<string, Array<typeof kept[number]>>();
    for (const item of kept) {
      const topic = inferTopic(item.text, item.tags);
      if (!byTopic.has(topic)) byTopic.set(topic, []);
      byTopic.get(topic)!.push(item);
    }
    for (const group of byTopic.values()) {
      group.sort((a, b) => (jitter.get(`${a.session}:${a.refId}`)! - jitter.get(`${b.session}:${b.refId}`)!));
    }
    const topics = [...byTopic.keys()].sort((a, b) => tie(byTopic.get(a)![0]) - tie(byTopic.get(b)![0]) || a.localeCompare(b));
    let cursor = 0;
    while (chosen.length < target && topics.some((t) => byTopic.get(t)!.length)) {
      const topic = topics[cursor % topics.length];
      const next = byTopic.get(topic)!.shift();
      if (next) chosen.push(next);
      cursor++;
      if (cursor > kept.length * 3) break;
    }
  }
  return {
    candidates: chosen.map(({ tokens: _tokens, ...rest }) => rest),
    usedQuery: !!queryTokens.size,
    dedupedCount,
  };
}

/**
 * Build candidate edges from shared lexical content. Auto edges default to dashed
 * (confirmed: false) so visual suggestions never grant cross-session recall by themselves.
 */
export function suggestStarEdges(
  nodes: StarNode[],
  options: { threshold?: number; maxPerNode?: number; includeExisting?: boolean } = {},
): StarEdge[] {
  const threshold = options.threshold ?? 0.18;
  const maxPerNode = Math.max(0, Math.min(8, options.maxPerNode ?? 2));
  const tokens = new Map(nodes.map((node) => [node.id, tokensOf(node.text + " " + node.tags.join(" "))]));
  const pairs: Array<{ a: StarNode; b: StarNode; score: number }> = [];
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j];
      const score = jaccard(tokens.get(a.id)!, tokens.get(b.id)!) + bigramSimilarity(a.text, b.text) * 0.25;
      if (score >= threshold) pairs.push({ a, b, score });
    }
  }
  pairs.sort((x, y) => y.score - x.score || (x.a.id + x.b.id).localeCompare(y.a.id + y.b.id));
  const degree = new Map<string, number>();
  const edges: StarEdge[] = [];
  const linked = new Set<string>();
  for (const { a, b, score } of pairs) {
    if ((degree.get(a.id) || 0) >= maxPerNode || (degree.get(b.id) || 0) >= maxPerNode) continue;
    const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
    if (linked.has(key)) continue;
    linked.add(key);
    degree.set(a.id, (degree.get(a.id) || 0) + 1);
    degree.set(b.id, (degree.get(b.id) || 0) + 1);
    edges.push({
      id: "se_" + seedHash("edge-a:" + key).toString(16).padStart(8, "0") + seedHash("edge-b:" + key).toString(16).padStart(8, "0").slice(0, 6),
      from: a.id,
      to: b.id,
      kind: "related",
      confirmed: false,
      weight: Math.round(Math.min(1.6, 0.5 + score * 3) * 100) / 100,
      note: "",
      source: "auto",
    });
  }
  return edges.slice(0, Math.max(maxPerNode * nodes.length, 0));
}

export type PositionedStar = StarNode & { x: number; y: number; z: number; cluster: string; text: string };

/**
 * Deterministic 3D layout. Same (map.id, seed) always yields identical positions,
 * independent of array ordering of nodes/edges.
 */
export function layoutStarMap(
  map: Pick<StarMapDoc, "id" | "seed" | "nodes" | "edges">,
  seedOverride?: string,
): PositionedStar[] {
  const seed = seedOverride !== undefined ? seedOverride : map.seed;
  const ordered = [...map.nodes].sort((a, b) => a.id.localeCompare(b.id));
  const clusters = new Map<string, StarNode[]>();
  for (const node of ordered) {
    const cluster = inferTopic(node.text, node.tags);
    if (!clusters.has(cluster)) clusters.set(cluster, []);
    clusters.get(cluster)!.push(node);
  }
  const names = [...clusters.keys()].sort();
  const total = Math.max(1, names.length);
  const centers = new Map<string, { x: number; y: number; z: number; radius: number }>();
  names.forEach((name, index) => {
    const y = total === 1 ? 0 : 1 - (2 * (index + 0.5)) / total;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = index * Math.PI * (3 - Math.sqrt(5));
    const jitterRng = createRng(`${map.id}|${seed}|cluster|${name}`);
    const shell = 165 + jitterRng() * 35;
    centers.set(name, {
      x: Math.cos(theta) * r * shell,
      y: y * shell * 0.85,
      z: Math.sin(theta) * r * shell,
      radius: Math.min(95, 26 + Math.sqrt(clusters.get(name)!.length) * 13),
    });
  });
  const out: PositionedStar[] = [];
  for (const node of ordered) {
    const cluster = inferTopic(node.text, node.tags);
    const center = centers.get(cluster)!;
    const rng = createRng(`${map.id}|${seed}|node|${node.id}`);
    const u = rng() * 2 - 1;
    const phi = rng() * Math.PI * 2;
    const s = Math.sqrt(Math.max(0, 1 - u * u));
    // Heavier and pinned stars sit closer to their cluster's core.
    const shellFactor = node.pinned ? 0.12 : node.displayOnly ? 0.95 : Math.max(0.2, 1 - (node.weight - 1) / 14);
    const radius = center.radius * shellFactor * (0.45 + rng() * 0.55);
    out.push({
      ...node,
      x: Math.round((center.x + Math.cos(phi) * s * radius) * 100) / 100,
      y: Math.round((center.y + u * radius * 0.8) * 100) / 100,
      z: Math.round((center.z + Math.sin(phi) * s * radius) * 100) / 100,
      cluster,
    });
  }
  return out;
}
