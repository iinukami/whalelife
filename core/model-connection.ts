/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import type { ModelType } from "./model-config.ts";
import type { ReasoningCompatibility } from "./reasoning-compatibility.ts";

/** Public metadata; never contains a credential or connection address. */
export type ModelChoice = {
  id: string;
  name: string;
  model: string;
  type: ModelType;
  provider: string;
  context_window: number | null;
  /** Whether the core dialogue client can execute this entry. */
  callable: boolean;
};

/** A selected configuration snapshot for trusted plugin backend code only. */
export type ModelConnection = {
  readonly id: string;
  readonly name: string;
  readonly model: string;
  readonly type: ModelType;
  readonly provider_id: string;
  readonly provider_name: string;
  readonly protocol: string;
  readonly base_url: string;
  readonly api_key: string;
  readonly timeout_seconds: number;
  readonly proxy_url: string;
  readonly parameters: Record<string, unknown>;
  readonly dimensions: number | null;
  readonly context_window: number | null;
  readonly reasoning_compatibility?: ReasoningCompatibility;
};

export interface ModelsAPI {
  list(type?: ModelType): ModelChoice[];
  /** Explicit configuration ID, never a default or bare provider model name. */
  connection(modelConfigId: string): ModelConnection;
  /**
   * 全局「识图」用途（bindings.vision）当前绑定的模型，返回与 list() 同形的必要信息。
   * 未配置、已解除绑定，或模型 / 提供商停用、存在配置错误时返回 null ——
   * 跟随全局设置的插件据此判断“当前不可用”，不要自行换别的模型或服务商。
   */
  visionBinding?(): ModelChoice | null;
}
