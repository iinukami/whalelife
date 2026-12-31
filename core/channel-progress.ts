/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import type { ChannelInputOptions, ChannelProgressUpdate } from "./plugin-api.ts";
import { inToolCall } from "./tool-caller.ts";

type ProgressHandler = NonNullable<ChannelInputOptions["onProgressWithStatus"]>;
type EndStatus = Extract<ChannelProgressUpdate, { type: "end" }>["status"];
const intervalMs = 80;
const maxCharacters = 64 * 1024;
const maxEvents = 256;

/** One optional observer for one generation. No subscriptions or session-wide lookup. */
export class ChannelProgress {
  readonly withStatus: boolean;
  private handler?: ProgressHandler;
  private active: () => boolean;
  private visible?: () => boolean;
  private pending: ChannelProgressUpdate[] = [];
  private characters = 0;
  private timer?: NodeJS.Timeout;
  private busy = false;
  private ended = false;
  private overflow = false;

  constructor({ onProgress, onProgressWithStatus }: ChannelInputOptions, active: () => boolean, visible?: () => boolean) {
    if (typeof onProgressWithStatus === "function") {
      this.withStatus = true;
      this.handler = onProgressWithStatus;
    } else {
      this.withStatus = false;
      // Legacy batches are built without status events. Narrow without copying every batch.
      this.handler = events => {
        if (events.every(event => event.type !== "preview")) return onProgress?.(events);
      };
    }
    this.active = active;
    this.visible = visible;
  }

  push(event: Exclude<ChannelProgressUpdate, { type: "end" }>) {
    if (!this.handler || this.ended || this.overflow) return;
    if (event.type === "reasoning" && !this.visible?.()) return;
    if ("text" in event) {
      if (typeof event.text !== "string") return;
      this.characters += event.text.length;
    }
    if (this.characters > maxCharacters || this.pending.length >= maxEvents) {
      // A stalled display must never build an unbounded queue or block a model.
      this.pending = [{ type: "reset" }];
      this.overflow = true;
    } else {
      const last = this.pending.at(-1);
      if (last?.type === "chunk" && event.type === "chunk" && last.round === event.round)
        last.text += event.text;
      else if (last?.type === "reasoning" && event.type === "reasoning" && last.round === event.round && !event.replace)
        last.text += event.text;
      else this.pending.push(event);
    }
    this.schedule();
  }

  private schedule() {
    if (this.busy || !this.pending.length) return;
    if (this.ended) {
      clearTimeout(this.timer);
      this.flush();
    } else this.timer ??= setTimeout(() => this.flush(), intervalMs).unref();
  }
  private stop() {
    clearTimeout(this.timer);
    this.handler = undefined;
    this.pending = [];
  }
  private flush() {
    this.timer = undefined;
    const handler = this.handler;
    if (!handler || !this.active()) return this.stop();
    const events = this.visible?.() ? this.pending : this.pending.filter(event => event.type !== "reasoning");
    this.pending = [];
    this.characters = 0;
    if (!events.length) return;
    this.busy = true;
    if (this.ended) this.stop();
    try {
      const result = inToolCall(undefined, () => handler(events));
      void Promise.resolve(result).then(() => {
        this.busy = false;
        this.schedule();
      }, () => this.stop());
    } catch { this.stop(); }
  }

  releaseUnused() {
    if (!this.ended) this.stop();
  }

  async observe<T>(signal: AbortSignal, generate: (safeSignal: AbortSignal) => Promise<T>) {
    // An observer may echo a draft or reasoning in its abort reason. Keep it
    // out of tools, execution records and the model request's error path.
    const safe = new AbortController();
    const cancel = () => {
      safe.abort(Error("本轮已取消"));
      this.finish("cancelled");
    };
    if (signal.aborted) cancel();
    else signal.addEventListener("abort", cancel, { once: true });
    try {
      const result = await generate(safe.signal);
      this.finish("completed");
      return result;
    } catch (error) {
      this.finish(signal.aborted ? "cancelled" : "failed");
      throw error;
    } finally { signal.removeEventListener("abort", cancel); }
  }

  private finish(status: EndStatus) {
    if (this.ended || !this.handler) return;
    this.ended = true;
    clearTimeout(this.timer);
    this.timer = undefined;
    if (status !== "completed") this.pending = this.pending.filter(event => event.type === "tool");
    this.pending.push({ type: "end", status });
    // Do not retain an unfinished display while an old turn handle is held.
    if (this.busy) this.timer = setTimeout(() => this.stop(), 1000).unref();
    else this.flush();
  }
}
