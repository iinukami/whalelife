/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import type { TestContext } from "node:test";
import type { SessionQueue } from "../core/session-queue.ts";

// Plugin start() acknowledges a local promise, before asynchronous session lookup.
// For first-wins tests, order actual submissions while the holder is still running.
// Observe the real submit (including followers), without waiting for the job to finish.
export function queuedStarter(t: TestContext, queue: SessionQueue, sessionId: string) {
  const submit = queue.submit.bind(queue);
  let arrived: (() => void) | undefined;
  t.mock.method(queue, "submit", (...args: Parameters<SessionQueue["submit"]>) => {
    const result = submit(...args);
    if (args[0] === sessionId && args[3]?.wait) arrived?.();
    return result;
  });
  return async (api: { start(name: string, input: unknown): Promise<unknown> }, name: string, input: unknown) => {
    if (arrived) throw Error("Start queued fixtures sequentially");
    let timer: NodeJS.Timeout | undefined;
    const submitted = new Promise<void>((resolve, reject) => {
      arrived = resolve;
      timer = setTimeout(() => reject(Error("No queued submission for " + name)), 10000);
    });
    try {
      await Promise.all([api.start(name, input), submitted]);
    } finally {
      arrived = undefined;
      clearTimeout(timer);
    }
  };
}
