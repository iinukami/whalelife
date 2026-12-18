/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";

let defaultAvatar: Promise<Buffer> | undefined;
function defaultAvatarBytes(): Promise<Buffer> {
  defaultAvatar ??= readFile(new URL("./ui/default-avatar.png", import.meta.url));
  return defaultAvatar;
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
  async avatar(id: string): Promise<{ bytes: Buffer; revision: string } | null> {
    if (typeof id !== "string" || !Object.hasOwn(this.config.personas ?? {}, id)) return null;
    const entry = this.config.personas[id];
    if (!entry?.avatar) return null;
    try {
      const bytes = await readFile(resolve(this.root, entry.avatar));
      return { bytes, revision: String(entry.avatarRevision ?? createHash("sha256").update(bytes).digest("hex")) };
    } catch {
      return { bytes: await defaultAvatarBytes(), revision: String(entry.avatarRevision ?? "default") };
    }
  }
  async get(id: string) {
    if (typeof id !== "string" || !Object.hasOwn(this.config.personas, id))
      throw Error("人格不存在");
    const prompt = await readFile(
      resolve(this.root, this.config.personas[id].file),
      "utf8",
    );
    return {
      id,
      prompt,
      revision: createHash("sha256").update(prompt).digest("hex"),
    };
  }
}
