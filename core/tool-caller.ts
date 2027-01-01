/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import type { ChannelToolReply } from "./plugin-api.ts";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

// Only this opaque reference crosses RPC. It is not a tool argument or a permission.
type Scope = { id?: string; end?: () => void };
const toolCall = new AsyncLocalStorage<Scope | undefined>();
export const currentToolCall = () => toolCall.getStore()?.id;

// Each delegated invocation ends independently. A callback it scheduled may
// outlive it even while the parent tool is still running.
export function inToolCall<T>(id: string | undefined, invoke: () => T, end?: () => void): T {
  if (!id) return toolCall.run(undefined, invoke);
  const scope: Scope = { id };
  const release = () => { scope.id = undefined; end?.(); };
  let result: T;
  try { result = toolCall.run(scope, invoke); }
  catch (error) { release(); throw error; }
  if (result instanceof Promise) void result.then(release, release);
  else release();
  return result;
}

// Only the root handler may expire the host registration. A delegated service
// can outlive it while Tools is still archiving or reporting the result.
export function runToolHandler<T>(invoke: () => T): T {
  const root = toolCall.getStore();
  return inToolCall(root?.id, invoke, root?.end);
}

type Sender = { persona_id: string; persona_name: string; persona_revision: string; timezone: string };

type ConfirmReply = (adapter: AbortSignal, receipt: ChannelToolReply) => boolean;

/** One registry per host. Detached tasks cannot reuse an earlier tool's sender. */
export class ToolCallers {
  private active = new Map<string, { sessionId: string; sender: Sender; confirmReply?: ConfirmReply }>();
  async run<T>(sessionId: string, sender: Sender, invoke: () => T, confirmReply?: ConfirmReply) {
    const id = randomUUID();
    this.active.set(id, { sessionId, sender, confirmReply });
    const root: Scope = { id, end: () => {
      this.active.delete(id);
      root.id = undefined;
      root.end = undefined;
    } };
    try { return await toolCall.run(root, invoke); }
    finally { root.end?.(); }
  }
  current() {
    const id = currentToolCall();
    return id ? this.active.get(id) : undefined;
  }
}
