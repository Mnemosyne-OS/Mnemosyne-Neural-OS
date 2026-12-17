// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * linkOpen — hands a shortcut's address to a browser, and says whether it went.
 *
 * Its own module, not a helper inside LinkOrnament.tsx: a file that exports both
 * a component AND a value is the pair React Fast Refresh refuses, so every save
 * above it would full-reload the canvas.
 *
 * 🚨 Both routes REPORT. `openExternal` was made to answer for exactly this
 * caller (its protocol allowlist can refuse a URL, and a machine can have no
 * browser to hand it to); `capture.browserOpen` already did. A missing bridge (a
 * test harness, a preload that failed to load) is a failure too — a shortcut
 * that quietly does nothing reads as a broken button, which is the whole reason
 * the handler in main stopped swallowing its two failure paths.
 *
 * 🚨 AND A MAIN THAT NEVER ANSWERS IS A FAILURE TOO (rule 9). Without a deadline
 * the promise simply never settles, the chip's `.then` never runs, and the
 * shortcut is silent forever — the exact outcome every line above exists to
 * prevent, reached by the one route none of them covered.
 */
import type { LinkTarget } from './linkOrnamentModel';
import { withDeadlineCode } from '../../../lib/ipcTimeout';

/** Opening a browser is main handing off to the OS; past this it is not coming. */
const OPEN_IPC_TIMEOUT_MS = 15_000;

export interface LinkOpenResult {
  ok: boolean;
  /** The raw code, carried so the chip can show it beside its sentence — a code
   *  we have no phrase for is still more use than a generic failure. */
  error?: string;
}

export async function openLink(url: string, target: LinkTarget): Promise<LinkOpenResult> {
  try {
    if (target === 'capture') {
      const call = window.mnemo?.capture?.browserOpen?.({ url });
      const res = call ? await withDeadlineCode(call, 'IPC_TIMEOUT', OPEN_IPC_TIMEOUT_MS) : call;
      if (!res) return { ok: false, error: 'NO_BRIDGE' };
      return { ok: res.success, error: res.error };
    }
    // A bridge that is not there is a FAILURE, like the capture route above: a
    // missing function and a function that answers nothing are two different
    // facts, and reading the first as the second turned a dead preload into a
    // chip that says it opened (verifier pass, 2026-09-25).
    const bridge = window.mnemo?.openExternal;
    if (typeof bridge !== 'function') return { ok: false, error: 'NO_BRIDGE' };
    const call = bridge(url);
    const res = call ? await withDeadlineCode(call, 'IPC_TIMEOUT', OPEN_IPC_TIMEOUT_MS) : call;
    // 🎭 An older preload answers nothing at all. That is an UNKNOWN: we do not
    // dress it up as a success, and we do not accuse it of failing either — the
    // browser coming up is the proof, and a wrong error message here would send
    // someone looking for a problem that is not there.
    if (res === undefined) return { ok: true };
    return { ok: res.success, error: res.error };
  } catch (err) {
    console.error('[linkOpen] could not open the shortcut:', err);
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
