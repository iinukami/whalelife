/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import type { ModelConfig, ModelType } from "./model-config.ts";
import type { Sessions } from "./session.ts";
import { safeId } from "./memory.ts";
import { pluginOrigin, type OriginDetails } from "./provenance.ts";
import type { Permission } from "./permission.ts";
import type { ModelChoice, ModelsAPI } from "./model-connection.ts";
export type { ModelChoice, ModelConnection, ModelsAPI } from "./model-connection.ts";
import type { PersonaChoice, PersonaCreateInput, PersonaDetail, SessionAPI, SessionQueuedTransientRun } from "./plugin-api.ts";
import type { PersonaFiles } from "./persona-config.ts";
import { transientContext } from "./session-isolation.ts";
import { transientTask } from "./session-task.ts";
import { guardContextRun } from "./session-context-provider.ts";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
export type { PersonaChoice, SessionAPI, SessionRun } from "./plugin-api.ts";

let defaultAvatar: Promise<Buffer> | undefined;
function defaultAvatarBytes(): Promise<Buffer> {
  defaultAvatar ??= readFile(new URL("./ui/default-avatar.png", import.meta.url));
  return defaultAvatar;
}

function personaService(config: any, modelConfig: ModelConfig, sessions: Sessions, memory: any, personaFiles?: PersonaFiles) {
  const list = (): PersonaChoice[] => modelConfig.snapshot().personas;
  if (!personaFiles) return { list };
  const save = (input: any) => {
    if (sessions.memoryMaintenance) throw Error("记忆恢复中，请稍后编辑人格");
    return memory.serial(() => {
      if (sessions.memoryMaintenance) throw Error("记忆恢复中，请稍后编辑人格");
      return modelConfig.savePersona(input);
    });
  };
  const detail = async (id: string): Promise<PersonaDetail> => {
    const got = await personaFiles.get(id);
    const choice = modelConfig.snapshot().personas.find((p: PersonaChoice) => p.id === id);
    const avatar = await personaFiles.avatar(id);
    // 未设置头像时返回仓库里的默认头像（512×768 PNG），方便分享卡用同一张缺省图。
    const bytes = avatar ? avatar.bytes : await defaultAvatarBytes();
    return {
      id, name: choice?.name ?? id, prompt: got.prompt,
      avatarPngBase64: bytes.toString("base64"),
    };
  };
  return {
    list,
    /** Read one persona with its prompt and avatar (PNG base64, or null). */
    async get(id: string): Promise<PersonaDetail> {
      if (typeof id !== "string" || !id) throw Error("人格 ID 无效");
      return detail(id);
    },
    /** Create a persona; avatarPngBase64 is optional (PNG, ≤ 2 MiB). New personas don't change the active chat persona. */
    async create(input: PersonaCreateInput): Promise<PersonaDetail> {
      if (!input || typeof input !== "object") throw Error("缺少人格参数");
      const result = await save({
        name: input.name, prompt: input.prompt, model: null,
        activate: false, configRevision: modelConfig.snapshot().revision,
        ...(input.avatarPngBase64 != null ? { avatarPngBase64: input.avatarPngBase64 } : {}),
      });
      return detail(result.persona.id);
    },
  };
}

export function pluginServices(config: any, modelConfig: ModelConfig, sessions: Sessions, memory: any, personaFiles?: PersonaFiles) {
  return {
    models: { list(type?: ModelType): ModelChoice[] {
      const snapshot = modelConfig.snapshot();
      return snapshot.models.filter((m: any) => (!type || m.type === type) && m.enabled && !m.configuration_error && snapshot.providers.find((p: any) => p.id === m.provider)?.enabled !== false)
        .map((m: any) => ({ id: m.id, name: m.name, model: m.model, type: m.type, provider: m.provider, context_window: m.context_window,
          callable: m.type === "chat" && snapshot.providers.find((p: { id: string; protocol: string }) => p.id === m.provider)?.protocol === "openai-compatible" }));
    }, connection(id: string) { return modelConfig.connection(id); } } satisfies ModelsAPI,
    personas: personaService(config, modelConfig, sessions, memory, personaFiles),
    sessions: { plugin(owner: string, signal: AbortSignal): SessionAPI {
      const queueScope = {};
      const isolatedQueueScope = {};
      const taskQueueScope = {};
      const check = () => signal.throwIfAborted();
      const route = (id: string, persona: string, permission?: Permission, origin?: OriginDetails, extra?: AbortSignal) => {
        check(); safeId(id);
        const p = config.personas?.[persona];
        if (!p) throw Error("请明确选择存在的人格");
        if (permission && !["off", "ask", "full"].includes(permission)) throw Error("权限无效");
        return { channel: "plugin", account: owner, peer: id, persona, permission: permission ?? p.permission ?? "off",
          origin: pluginOrigin(owner, origin), signal: extra ? AbortSignal.any([signal, extra]) : signal };
      };
      const run = guardContextRun(async (input: SessionQueuedTransientRun, transient: boolean = false, queued: boolean = false) => {
        check();
        const task = transientTask(input.task, transient);
        input = { ...input, origin: input.origin ? { ...input.origin } : undefined,
          context: transientContext(input.context, transient) };
        if (queued && (input.context || task) && input.key !== undefined) {
          if (typeof input.key !== "string" || !input.key.trim() || input.key.length > 128)
            throw Error("队列去重键须为 1–128 字符");
          if (!task) input.key = createHash("sha256").update(JSON.stringify([[...input.context!.tools!].sort(), input.key])).digest("hex");
        }
        const receivedAt = new Date().toISOString();
        const requestSignal = input.signal ? AbortSignal.any([signal, input.signal]) : signal;
        requestSignal.throwIfAborted();
        const persona = input.persona ?? config.channels.web.persona;
        const captured = sessions.captureRoute(input.sessionId ?? "current", route(input.sessionId ?? "current", persona, input.permission, input.origin, requestSignal));
        if (queued && task && input.key !== undefined) input.key = createHash("sha256").update(JSON.stringify([
          input.key, input.text, persona, captured.permission, captured.origin,
          input.context ? [...input.context.tools!].sort() : null, task.json, [...task.excludeTools].sort(),
        ])).digest("hex");
        const id = input.sessionId ?? await sessions.current({}, requestSignal);
        const resolved = { ...captured, peer: id, receivedAt };
        const meta = await memory.sessionMeta(id);
        if (!meta || meta.deleted) throw Error("请先创建或选择有效会话");
        return sessions.chat(id, input.text, input.onChunk ?? (() => {}), undefined, persona, resolved, transient,
          queued ? { wait: true, priority: input.priority, key: input.key, beforeRun: input.beforeRun,
            scope: task ? taskQueueScope : input.context ? isolatedQueueScope : queueScope } : undefined,
          undefined, input.context, task, undefined);
      });
      return {
        isolatedContext: true,
        transientTaskData: true,
        async list() { check(); return Object.entries<any>(await memory.listSessionMeta()).filter(([, s]) => !s.deleted).map(([id, s]) => ({ id, name: s.name || id, updatedAt: s.updatedAt })); },
        create(name = "") { check(); return sessions.create(name, signal); },
        current() { check(); return sessions.current({}, signal); },
        appendContext(input) { check(); return sessions.appendContext(owner, input, signal); },
        registerContextProvider(provider) { check(); return sessions.contextProviders.register(owner, signal, provider); },
        async currentPersona() {
          check();
          const persona = config.channels.web.persona;
          if (typeof persona !== "string" || !config.personas?.[persona]) throw Error("请先选择有效人格");
          return persona;
        },
        context(id, persona) { return sessions.contextStatus(id, route(id, persona)); },
        run: (input) => run(input),
        runTransient: (input) => run(input, true),
        enqueue: (input) => run(input, false, true),
        enqueueTransient: (input) => run(input, true, true),
      };
    } },
  };
}
