// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * callCeiling — a studio call that never answers still ends.
 *
 * The main process bounds its own network calls, but the renderer waits on the
 * bridge: if the answer never comes back, a loader would turn forever and the
 * studio would stay busy. The ceiling turns "never" into a named failure.
 *
 * @module studio/callCeiling
 */

/**
 * Longest a layer split may take before the studio gives up waiting.
 *
 * Main allows 15 s for the catalogue plus 180 s for the call itself
 * (`IMAGE_DOOR_TIMEOUT_MS`); this is those two and a margin, so the ceiling
 * only ever catches a bridge that went silent, never a slow model.
 */
export const LAYERS_CEILING_MS = 210_000;

/**
 * A short host call (a catalogue, a gauge, a staging write, a save into a
 * vault): main answers in well under a second, so 20 s only ever catches a
 * bridge that went silent (rule 9).
 */
export const STUDIO_CALL_CEILING_MS = 20_000;
/** Writing an exported picture: a large file through the bridge. */
export const EXPORT_CEILING_MS = 120_000;
/** The code a short call's ceiling rejects with. */
export const STUDIO_CALL_TIMEOUT = 'STUDIO_CALL_TIMEOUT';

/**
 * Rejects with `new Error(code)` if `promise` has not settled within `ms`.
 * The timer is cleared on every path, so a finished call leaves nothing behind.
 */
export function withCeiling<T>(promise: Promise<T>, ms: number, code: string): Promise<T> {
  let handle: ReturnType<typeof setTimeout> | undefined;
  const ceiling = new Promise<never>((_, reject) => {
    handle = setTimeout(() => reject(new Error(code)), ms);
  });
  return Promise.race([promise, ceiling]).finally(() => {
    if (handle !== undefined) clearTimeout(handle);
  });
}
