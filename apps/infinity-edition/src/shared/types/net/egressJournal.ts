// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/net/egressJournal.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

/** How the request body was read for its hash. */
export type EgressBodyKind = 'none' | 'text' | 'bytes' | 'form' | 'stream' | 'blob' | 'request' | 'unknown';

/** The channels the journal covers (doc 284 §12). */
export type EgressVia = 'fetch' | 'net.fetch' | 'net.request' | 'https' | 'socket' | 'chromium' | 'child';

export interface EgressEntry {
  /** When the request started (ISO). */
  at: string;
  /**
   * Which channel sent it: Node's `fetch`, Electron's `net` module, Node's
   * `https` module, a raw socket (mail, FTP: one line per CONNECTION), a frame
   * or a window of Chromium, or a process the app started (`git`, `pip`,
   * `docker`: one line per RUN, the app does not see its bytes).
   */
  via: EgressVia;
  /** `main`, or `worker` for a worker thread. */
  thread: 'main' | 'worker';
  method: string;
  scheme: string;
  host: string;
  port: number;
  /** The path, secret-looking segments replaced by `:redacted`. */
  path: string;
  /** Names of the query parameters, never their values. */
  queryNames: string[];
  /** Declared reason (`egressDeclaration`), null when nothing matches. */
  reason: string | null;
  /**
   * Who asked, when the app sent for someone else: where an address the person
   * chose came from (`mail`, `feed`), or the cartridge whose frame sent
   * (`cartridge:<id>`). A label, never a value. Absent on lines written before
   * this field existed.
   */
  origin?: string | null;
  /** True when the strict mode refused the request: nothing left the machine. */
  blocked?: boolean;
  /**
   * How many requests this line stands for, when it is more than one: the
   * rest of a burst of Chromium requests to one host (`egressChromium`), its
   * path written `:folded`. Absent = one request.
   */
  count?: number;
  /** The function and file that called, from the stack: a hint, not a proof (the build bundles files). */
  caller: string | null;
  sentBytes: number | null;
  receivedBytes: number | null;
  status: number | null;
  /** The error name when the request failed before an answer (`AbortError`, `TypeError`…). */
  error: string | null;
  bodySha256: string | null;
  bodyKind: EgressBodyKind;
  /** The answer came after redirects; `finalHost` names where it ended. */
  redirected: boolean;
  finalHost: string | null;
  /** Time to the end of the answer, or to the failure. */
  ms: number;
  /** True when the body was not read to its end: `receivedBytes` counts what was read. */
  partial: boolean;
}
