/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { readFileSync } from "node:fs";
import { validPluginId } from "./plugin-state.ts";
import { compareVersions, parseHostRange } from "./package-host-range.ts";
import { mutableJsonPaths, reviewedRuntimeFields } from "./package-mutable-json.ts";
import { marketMetadata } from "./market-download.ts";
import { networkFetch, type NetworkFetch } from "./network-proxy.ts";
import type { RepositoryMigration, ReviewedCommunityEntry, ReviewedCommunityRelease } from "./community-packages.ts";

const official = JSON.parse(readFileSync(new URL("../market/official-releases.json", import.meta.url), "utf8"));
const reservedIds = new Set<string>();
for (const entry of official.plugins) {
  reservedIds.add(entry.id);
  reservedIds.add(entry.parentId ? entry.parentId + "/" + entry.id : entry.id);
  for (const release of entry.verifiedReleases) for (const id of release.bundledPluginIds ?? []) reservedIds.add(id);
}
export const isReservedPluginId = (id: string) => reservedIds.has(id);
const versionPattern = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
const platforms = new Set(["any", "aix", "darwin", "freebsd", "linux", "openbsd", "sunos", "win32", "android", "netbsd"]);
const arches = new Set(["any", "arm", "arm64", "ia32", "loong64", "mips", "mipsel", "ppc", "ppc64", "riscv64", "s390", "s390x", "x64"]);
const githubRepo = /^https:\/\/github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9_.-]+)\/?$/;
function validRepository(value: unknown): value is string {
  const match = typeof value === "string" && githubRepo.exec(value);
  return !!match && ![".", ".."].includes(match[2]);
}
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function version(value: unknown): value is string {
  return typeof value === "string" && versionPattern.test(value);
}
function pluginId(value: unknown): value is string {
  return validPluginId(value) && value.length <= 200;
}
function idList(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 128 && value.every(pluginId) && new Set(value).size === value.length;
}
class InvalidReview extends Error {
  readonly pluginId: string;
  constructor(pluginId: string, detail: string) {
    super("社区发行包审核记录无效（" + pluginId + "）：" + detail);
    this.pluginId = pluginId;
  }
}
function invalid(context: string, detail: string): never {
  throw new InvalidReview(context, detail);
}

// An old repository identifies an installed package only. It never supplies a download URL.
function reviewedMigrations(value: unknown, id: string, repository: string): RepositoryMigration[] {
  if (!Array.isArray(value) || value.length > 256)
    return invalid(id, "repositoryMigrations 须逐一登记原仓库发行包");
  const key = (url: string) => url.replace(/\/$/, "").toLowerCase();
  const target = key(repository);
  const seen = new Set<string>();
  return value.map(row => {
    if (!record(row) || Object.keys(row).length !== 4 ||
        !validRepository(row.fromRepository) || !validRepository(row.toRepository) ||
        key(row.fromRepository) === target || key(row.toRepository) !== target ||
        !version(row.version) || typeof row.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(row.sha256))
      return invalid(id, "repositoryMigrations 需要原仓库、当前仓库、旧包的确切版本和 SHA-256");
    const source = [key(row.fromRepository), row.version, row.sha256].join(":");
    if (seen.has(source)) return invalid(id, "repositoryMigrations 重复登记了同一原仓库发行包");
    seen.add(source);
    return {fromRepository:row.fromRepository, toRepository:repository, version:row.version, sha256:row.sha256};
  });
}

function reviewedRelease(value: unknown, id: string, repository: string, required: string[]): ReviewedCommunityRelease {
  if (record(value) && Object.hasOwn(value, "repositoryMigrations"))
    return invalid(id, "repositoryMigrations 须登记在社区插件条目中");
  if (!record(value) || !version(value.version) || typeof value.hostRange !== "string" || !parseHostRange(value.hostRange) ||
      typeof value.platform !== "string" || !platforms.has(value.platform) ||
      typeof value.arch !== "string" || !arches.has(value.arch))
    return invalid(id, "缺少经过验证的插件版本、宿主版本或运行平台");
  const prefix = repository.replace(/\/$/, "") + "/releases/download/v" + value.version + "/";
  if (typeof value.assetUrl !== "string" || !value.assetUrl.startsWith(prefix) ||
      !/^[A-Za-z0-9_-][A-Za-z0-9._+-]{0,180}\.wlpkg\.gz$/.test(value.assetUrl.slice(prefix.length)) ||
      typeof value.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(value.sha256) ||
      typeof value.sizeBytes !== "number" || !Number.isSafeInteger(value.sizeBytes) || value.sizeBytes < 1 || value.sizeBytes > 2 * 1024 ** 3)
    return invalid(id, "附件须固定到原仓库对应正式版本，并填写确切大小和 SHA-256");
  const deps = value.dependencies;
  if (!record(deps) || Object.keys(deps).length !== required.length ||
      !required.every(key => Object.hasOwn(deps, key) && version(deps[key])))
    return invalid(id, "每项必需插件都要登记已验证的版本");
  const parentCompatibility = value.parentCompatibility;
  if (parentCompatibility !== undefined && (parentCompatibility !== "minimum" || !id.includes("/")))
    return invalid(id, "parentCompatibility 只允许社区子插件为其直接父插件登记 minimum");
  const children = value.bundledPluginIds ?? [];
  if (!idList(children) || children.some(child => !child.startsWith(id + "/")))
    return invalid(id, "包内子插件必须使用归属本插件的完整 ID");
  let mutableJson: string[];
  try { mutableJson = mutableJsonPaths(value.mutableJson); }
  catch { return invalid(id, "mutableJson 必须逐一登记可合并的 JSON 配置相对路径"); }
  let runtime;
  try { runtime = reviewedRuntimeFields(value.runtimePaths, value.webView2DataDirs, mutableJson); }
  catch { return invalid(id, "runtimePaths 和 webView2DataDirs 必须逐一登记独立的运行资料相对路径，不能与配置路径冲突"); }
  return { version: value.version, hostRange: value.hostRange, platform: value.platform, arch: value.arch,
    assetUrl: value.assetUrl, sha256: value.sha256, sizeBytes: value.sizeBytes,
    dependencies: Object.fromEntries(required.map(key => [key, deps[key] as string])), bundledPluginIds: children,
    ...(value.mutableJson !== undefined ? { mutableJson } : {}),
    ...runtime,
    ...(parentCompatibility === "minimum" ? { parentCompatibility } : {}) };
}

const overlaps = (a: string, b: string) => a === b || a === "any" || b === "any";

// Keep the old listing intact for clients which cannot hand bundled files over to new owners.
// Do not let split metadata override the parent's repository, identity or dependencies.
function expandSplit(entry: Record<string, unknown>, id: string) {
  const {split, ...parent} = entry;
  if (!record(split) || Object.keys(split).some(key => !["version","description","installation","verifiedReleases","children"].includes(key)) ||
      !version(split.version) || typeof split.description !== "string" || typeof split.installation !== "string" ||
      !Array.isArray(parent.verifiedReleases) || !parent.verifiedReleases.length ||
      !Array.isArray(split.verifiedReleases) || !split.verifiedReleases.length ||
      split.verifiedReleases.length + parent.verifiedReleases.length > 256 || !Array.isArray(split.children) ||
      !split.children.length || split.children.length > 128)
    return invalid(id, "split 须保留旧包，登记新版父包及独立子插件");
  const splitPluginIds = split.children.map(child => {
    if (!record(child) || !pluginId(child.id) || !child.id.includes("/") || child.id.slice(0, child.id.lastIndexOf("/")) !== id ||
        Object.hasOwn(child, "split") || Object.hasOwn(child, "splitPluginIds"))
      return invalid(id, "拆包子项须为完整的独立插件条目");
    return child.id;
  });
  if (new Set(splitPluginIds).size !== splitPluginIds.length) return invalid(id, "拆包子项重复登记");
  if (!split.verifiedReleases.some(row => record(row) && row.version === split.version))
    return invalid(id, "拆包展示版本没有已审核的父包");
  for (const current of split.verifiedReleases) {
    if (!record(current) || !version(current.version) || typeof current.platform !== "string" || typeof current.arch !== "string")
      return invalid(id, "新版父包登记不完整");
    const bundled = current.bundledPluginIds ?? [];
    if (!idList(bundled) || splitPluginIds.some(child => bundled.includes(child)))
      return invalid(id, "新版父包不能仍携带已拆出的子插件");
    const covered = new Set([...bundled, ...splitPluginIds]);
    for (const old of parent.verifiedReleases) {
      if (!record(old) || typeof old.platform !== "string" || typeof old.arch !== "string" ||
          !overlaps(old.platform, current.platform) || !overlaps(old.arch, current.arch) || !idList(old.bundledPluginIds)) continue;
      for (const child of old.bundledPluginIds) if (!covered.has(child))
        return invalid(id, "旧包中的子插件缺少拆包登记：" + child);
    }
  }
  return [{...parent, version:split.version, description:split.description, installation:split.installation,
    verifiedReleases:[...split.verifiedReleases, ...parent.verifiedReleases], splitPluginIds}, ...split.children];
}

function checkSplit(parent: ReviewedCommunityEntry, children: Map<string, ReviewedCommunityEntry>) {
  const releases = parent.verifiedReleases ?? [];
  for (const id of parent.splitPluginIds ?? []) {
    const child = children.get(id);
    const prior = releases.filter(row => row.bundledPluginIds?.includes(id));
    if (!prior.length || !child?.verifiedReleases?.length)
      invalid(parent.id, "拆包需要旧版随包记录和已审核的独立子包：" + id);
    for (const release of child.verifiedReleases) {
      const required = release.dependencies[parent.id];
      const supports = (row: ReviewedCommunityRelease) => overlaps(row.platform, release.platform) && overlaps(row.arch, release.arch);
      if (!prior.some(row => compareVersions(row.version, required) < 0) ||
          !releases.some(row => supports(row) && row.version === required && !row.bundledPluginIds?.includes(id)) ||
          prior.some(row => supports(row) && (row.version === required ||
            (release.parentCompatibility === "minimum" && compareVersions(row.version, required) > 0))))
        invalid(parent.id, "独立子包必须依赖已经拆出的父包版本：" + id);
    }
  }
}

function reviewedEntry(entry: Record<string, unknown>, id: string, primaryIds: ReadonlySet<string>, includeManual: boolean) {
  const splitPluginIds = entry.splitPluginIds;
  if (splitPluginIds !== undefined && (!idList(splitPluginIds) || !splitPluginIds.length ||
      splitPluginIds.some(child => !child.includes("/") || child.slice(0, child.lastIndexOf("/")) !== id)))
    return invalid(id, "拆包仅允许已审核的直属子插件，不能重复登记");
  if (Object.hasOwn(entry, "parentCompatibility")) return invalid(id, "parentCompatibility 须登记在已审核发行包中");
  if (Object.hasOwn(entry, "mutableJson")) return invalid(id, "mutableJson 须登记在已审核发行包中");
  if (Object.hasOwn(entry, "runtimePaths")) return invalid(id, "runtimePaths 须登记在已审核发行包中");
  if (Object.hasOwn(entry, "webView2DataDirs")) return invalid(id, "webView2DataDirs 须登记在已审核发行包中");
  if (entry.verifiedReleases === undefined && !includeManual && entry.repositoryMigrations === undefined) return;
  const listedReleases = entry.verifiedReleases === undefined ? [] : entry.verifiedReleases;
  if (!validRepository(entry.repository) ||
      typeof entry.name !== "string" || !entry.name.trim() || typeof entry.installation !== "string" ||
      typeof entry.description !== "string" || !idList(entry.dependencies) || entry.dependencies.includes(id) ||
      !Array.isArray(listedReleases) || listedReleases.length > 256)
    return invalid(id, "仓库、依赖或发行版本列表不完整");
  if (id.includes("/") && !entry.dependencies.includes(id.slice(0, id.lastIndexOf("/"))))
    return invalid(id, "子插件需要登记直接父插件依赖");
  const releases: ReviewedCommunityRelease[] = [];
  for (const value of listedReleases) {
    const release = reviewedRelease(value, id, entry.repository, entry.dependencies);
    const minimumHost = parseHostRange(release.hostRange)!.minimum;
    if (releases.some(prev => prev.version === release.version && parseHostRange(prev.hostRange)!.minimum === minimumHost &&
      overlaps(prev.platform, release.platform) && overlaps(prev.arch, release.arch))) return invalid(id, "同版本的平台匹配重复");
    for (const child of release.bundledPluginIds ?? [])
      if (primaryIds.has(child) && !splitPluginIds?.includes(child)) return invalid(id, "包内子插件 ID 已被占用：" + child);
    releases.push(release);
  }
  const migrations = entry.repositoryMigrations === undefined ? undefined :
    reviewedMigrations(entry.repositoryMigrations, id, entry.repository);
  if (migrations?.length && !releases.length) return invalid(id, "repositoryMigrations 需要已审核的新仓库发行包");
  if (releases.length || includeManual) return { id, repository: entry.repository, name: entry.name, description: entry.description,
    ...(migrations ? {repositoryMigrations:migrations} : {}),
    ...(splitPluginIds ? {splitPluginIds:[...splitPluginIds]} : {}),
    ...(version(entry.version) ? {version:entry.version} : {}),
    installation: entry.installation, dependencies: entry.dependencies, verifiedReleases: releases };
}

/** Validation tools fail closed on any error. Runtime readers can report and omit individual plugins. */
export function reviewedCommunityEntries(catalog: unknown,
    onInvalid: (error: InvalidReview) => void = error => { throw error; }, includeManual = false): ReviewedCommunityEntry[] {
  if (!record(catalog) || !Array.isArray(catalog.community) || !Array.isArray(catalog.official))
    return invalid("catalog", "目录结构不完整");
  const primaryIds = new Set(reservedIds);
  for (const entry of catalog.official) {
    if (!record(entry) || !pluginId(entry.id)) return invalid("official", "无效的官方条目");
    primaryIds.add(entry.id);
  }
  const entries: unknown[] = [];
  for (const entry of catalog.community) {
    try {
      if (record(entry) && Object.hasOwn(entry, "splitPluginIds"))
        invalid(pluginId(entry.id) ? entry.id : "catalog", "公开目录须使用 split 声明拆包");
      if (record(entry) && pluginId(entry.id) && Object.hasOwn(entry, "split")) entries.push(...expandSplit(entry, entry.id));
      else entries.push(entry);
    } catch (error) {
      if (!(error instanceof InvalidReview)) throw error;
      onInvalid(error);
    }
  }
  return checkEntries(entries, primaryIds, onInvalid, includeManual);
}

/** Recheck the normalized records, including all ownership transfers, before planning an installation. */
export function recheckCommunityEntries(records: readonly ReviewedCommunityEntry[]) {
  return checkEntries(records, new Set(reservedIds), error => { throw error; }, false);
}

function checkEntries(entries: readonly unknown[], primaryIds: Set<string>, onInvalid: (error: InvalidReview) => void,
    includeManual: boolean): ReviewedCommunityEntry[] {
  const duplicates = new Set<string>();
  for (const entry of entries) {
    if (!record(entry) || !pluginId(entry.id)) continue;
    if (primaryIds.has(entry.id)) duplicates.add(entry.id);
    primaryIds.add(entry.id);
  }
  const reviewed: ReviewedCommunityEntry[] = [];
  const groups: [string,string[]][] = [];
  const owners = new Map<string, string>();
  const conflicts = new Map<string, string>();
  for (const entry of entries) {
    try {
      if (!record(entry) || !pluginId(entry.id)) invalid("catalog", "插件 ID 无效或重名");
      if (idList(entry.splitPluginIds)) groups.push([entry.id, entry.splitPluginIds]);
      if (duplicates.has(entry.id)) invalid(entry.id, "插件 ID 无效或重名");
      const plugin = reviewedEntry(entry, entry.id, primaryIds, includeManual);
      if (!plugin) continue;
      for (const child of plugin.verifiedReleases.flatMap(release => release.bundledPluginIds ?? [])) {
        const owner = owners.get(child);
        if (owner && owner !== plugin.id) {
          conflicts.set(owner, child);
          conflicts.set(plugin.id, child);
        } else owners.set(child, plugin.id);
      }
      reviewed.push(plugin);
    } catch (err) {
      if (!(err instanceof InvalidReview)) throw err;
      onInvalid(err);
    }
  }
  const unique = reviewed.filter(plugin => {
    const child = conflicts.get(plugin.id);
    if (!child) return true;
    onInvalid(new InvalidReview(plugin.id, "包内子插件 ID 已被占用：" + child));
    return false;
  });
  const valid = new Map(unique.map(plugin => [plugin.id,plugin]));
  for (const [id, childIds] of groups) {
    const parent = valid.get(id);
    if (parent) {
      try { checkSplit(parent, valid); continue; }
      catch (error) {
        if (!(error instanceof InvalidReview)) throw error;
        onInvalid(error);
      }
    }
    valid.delete(id);
    for (const child of childIds) valid.delete(child);
  }
  return [...valid.values()];
}

export async function readPublishedCommunityReviews(shutdown: AbortSignal, request: NetworkFetch = networkFetch,
    onInvalid: (error: InvalidReview) => void = error => console.warn(error.message), includeManual = false) {
  const catalog = await marketMetadata("catalog.json", shutdown, request);
  return reviewedCommunityEntries(JSON.parse(catalog.toString("utf8")), onInvalid, includeManual);
}
