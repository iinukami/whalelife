/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { AsyncLocalStorage } from "node:async_hooks";

// Correlate a callback with its host entry across RPC and HTTP. This is not
// a tool permission. Only the owning hibernator knows whether it is still live.
export const pluginInvocation = new AsyncLocalStorage<string | undefined>();
