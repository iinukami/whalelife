/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { lstat, readFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep, win32 } from "node:path";
import { createHash } from "node:crypto";

let defaultAvatar: Promise<Buffer> | undefined;
function defaultAvatarBytes(): Promise<Buffer> {
  defaultAvatar ??= readFile(new URL("./ui/default-avatar.png", import.meta.url));
  return defaultAvatar;
}

// The console has always used a lowercase UUID v4 without hyphens. A name alone
// is not enough to identify a managed file, especially in a shared configuration.
export function managedPersonaFile(id: string, memoryRoot = "memory") {
  if (!/^persona_[a-f0-9]{12}4[a-f0-9]{3}[89ab][a-f0-9]{15}$/.test(id) ||
      win32.isAbsolute(memoryRoot) || /^[a-z]:/i.test(memoryRoot)) return;
  const file = join(memoryRoot, "personas", id + ".md");
  if (!file.startsWith(".." + sep)) return file.split(sep).join("/");
}

export function relocatedPersonaFile(root: string, id: string, memoryRoot: string, file: string) {
  const local = managedPersonaFile(id, memoryRoot);
  if (!local || typeof file !== "string" || !win32.isAbsolute(file) || /(?:^|[\\/])\.{1,2}[\\/]/.test(file) ||
      !file.replaceAll("\\", "/").endsWith("/" + local)) return;
  // An explicit path elsewhere within this instance is not a former installation.
  if (isAbsolute(file)) {
    const name = relative(root, file);
    if (!isAbsolute(name) && !name.startsWith(".." + sep) && name !== ".." &&
        name.split(sep).join("/") !== local) return;
  }
  return local;
}

// Managed prompts can be repaired while the console is open. Check the actual
// file again on use, without changing the rules for user-supplied paths.
export async function checkManagedPrompt(root: string, file: string) {
  const info = await lstat(resolve(root, file));
  if (!info.isFile() || info.nlink !== 1)
    throw Error("自定义人格文件不能是链接或特殊文件，请恢复为独立的普通文件：" + file);
}

export async function readPersonaPrompt(root: string, config: any, id: string) {
  const file = config.personas[id].file;
  const managed = file === managedPersonaFile(id, config.memory?.root);
  try {
    if (managed) await checkManagedPrompt(root, file);
    return await readFile(resolve(root, file), "utf8");
  } catch (error: any) {
    if (error.code === "ENOENT" && managed)
      throw Error("本实例缺少自定义人格文件，请从原实例或备份恢复：" + file);
    throw error;
  }
}

export class PersonaFiles {
  root: string;
  config: any;
  constructor(root: string, config: any, _logger?: any) {
    this.root = root;
    this.config = config;
  }
  /**
   * Persona avatar (PNG) bytes.
   * - no persona / no avatar bound: null
   * - avatar bound but the file is missing (e.g. after restoring an older memory backup):
   *   fall back to the repository default avatar so the URL in snapshot() stays renderable.
   */
  async avatar(id: string): Promise<{ bytes: Buffer; revision: string; fallback?: true } | null> {
    if (typeof id !== "string" || !Object.hasOwn(this.config.personas ?? {}, id)) return null;
    const entry = this.config.personas[id];
    if (!entry?.avatar) return null;
    try {
      const target = resolve(this.root, entry.avatar);
      const info = await lstat(target);
      if (!info.isFile() || info.nlink !== 1) throw Error("头像路径必须是独立普通文件");
      const bytes = await readFile(target);
      return { bytes, revision: String(entry.avatarRevision ?? createHash("sha256").update(bytes).digest("hex")) };
    } catch {
      return { bytes: await defaultAvatarBytes(), revision: String(entry.avatarRevision ?? "default"), fallback: true };
    }
  }
  async get(id: string) {
    if (typeof id !== "string" || !Object.hasOwn(this.config.personas, id))
      throw Error("人格不存在");
    const prompt = await readPersonaPrompt(this.root, this.config, id);
    return {
      id,
      prompt,
      revision: createHash("sha256").update(prompt).digest("hex"),
    };
  }
}
