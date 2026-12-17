// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * freeMemory.ts — the « Free memory » action of the palette and its shortcut.
 *
 * One call to the sweep the Diagnostics panel already offers
 * (`runtime:unloadIdle`, models/runtimeRegistry): every resident engine that is
 * not working leaves memory. It never forces: an engine in flight (a dictation,
 * an index pass, a sentence being spoken) stays, and is counted as kept.
 *
 * The action is fired from a key, with no panel on screen, so the answer rides
 * a window event that the shell's corner toast shows ({@link FREE_MEMORY_EVENT}).
 *
 * @module lib/freeMemory
 */

/** Fired on `window` with a {@link FreeMemoryOutcome} once the sweep answered. */
export const FREE_MEMORY_EVENT = 'mnemo:free-memory';

/** How long the sweep may take before the toast says it did not answer. */
export const FREE_MEMORY_TIMEOUT_MS = 15_000;

/** What the sweep did, as the toast reads it. */
export type FreeMemoryOutcome =
  | { ok: true; unloaded: number; kept: number }
  | { ok: false; error: string };

let inFlight: Promise<FreeMemoryOutcome> | null = null;

async function sweep(timeoutMs: number): Promise<FreeMemoryOutcome> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`runtime.unloadIdle did not answer within ${timeoutMs / 1000} s`)), timeoutMs);
    });
    const res = await Promise.race([window.mnemo.runtime.unloadIdle(), timeout]);
    if (!res?.success || !res.data) return { ok: false, error: res?.error ?? 'runtime.unloadIdle returned no data' };
    return { ok: true, unloaded: res.data.unloaded.length, kept: res.data.skipped.length };
  } catch (err) {
    console.error('[free-memory] sweep failed:', err);
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Unloads every idle engine and announces the outcome on {@link FREE_MEMORY_EVENT}.
 * A second press while a sweep runs joins it: one sweep, one toast.
 *
 * @param timeoutMs - Safety timeout of the IPC call.
 * @returns The outcome, also carried by the event.
 */
export function freeMemory(timeoutMs: number = FREE_MEMORY_TIMEOUT_MS): Promise<FreeMemoryOutcome> {
  if (inFlight) return inFlight;
  inFlight = sweep(timeoutMs)
    .then(outcome => {
      window.dispatchEvent(new CustomEvent<FreeMemoryOutcome>(FREE_MEMORY_EVENT, { detail: outcome }));
      return outcome;
    })
    .finally(() => { inFlight = null; });
  return inFlight;
}

/** The outcome carried by a {@link FREE_MEMORY_EVENT}, or null when the event carries none. */
export function freeMemoryOutcomeFromEvent(e: Event): FreeMemoryOutcome | null {
  const d = (e as CustomEvent<Partial<{ ok: boolean; unloaded: number; kept: number; error: string }> | null>).detail;
  if (d?.ok === true && typeof d.unloaded === 'number' && typeof d.kept === 'number') return { ok: true, unloaded: d.unloaded, kept: d.kept };
  if (d?.ok === false && typeof d.error === 'string') return { ok: false, error: d.error };
  return null;
}
