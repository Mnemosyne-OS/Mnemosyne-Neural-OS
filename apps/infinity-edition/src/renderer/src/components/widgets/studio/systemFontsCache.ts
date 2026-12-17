// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * systemFontsCache — the machine's font families, asked of main ONCE per window
 * (doc 92 §22). Main caches its own listing too; this saves the bridge a trip
 * every time a text plane is picked.
 *
 * A failure is not cached: the next panel asks again.
 *
 * @module studio/systemFontsCache
 */
import { withCeiling } from './callCeiling';

export type SystemFonts =
  | { phase: 'loading' }
  | { phase: 'ready'; families: string[] }
  | { phase: 'failed'; error: string };

/** Main answers within 20 s even cold (lib/systemFonts); a silent bridge must not hold the panel longer. */
const FONTS_CEILING_MS = 25_000;

let pending: Promise<SystemFonts> | null = null;

export function readSystemFonts(): Promise<SystemFonts> {
  if (pending) return pending;
  const ask = withCeiling(window.mnemo.theia.systemFonts(), FONTS_CEILING_MS, 'FONTS_TIMEOUT')
    .then((res): SystemFonts => (res?.success && res.data
      ? { phase: 'ready', families: res.data.families }
      : { phase: 'failed', error: res?.error ?? 'FONTS_UNAVAILABLE' }))
    .catch((err: unknown): SystemFonts => {
      console.error('[STUDIO] system fonts unreadable:', err);
      return { phase: 'failed', error: err instanceof Error ? err.message : 'FONTS_UNAVAILABLE' };
    });
  pending = ask;
  void ask.then(r => { if (r.phase === 'failed' && pending === ask) pending = null; });
  return ask;
}

/** Forgets the answer (tests). */
export function forgetSystemFontsCache(): void {
  pending = null;
}
