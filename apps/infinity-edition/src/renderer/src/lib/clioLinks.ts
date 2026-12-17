// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * clioLinks — the moments of history an answer read, so the chat can open MnemoClio on them
 * (doc 137 §5sedecies, lot E).
 *
 * MnemoClio pours one chronicle per country and moment, each with the `sourceRef`
 * `mnemo-clio:<country Q>:<first year>[:<part>]`. The chat reads that reference off the sources
 * it SHOWS (never the model's prose) and offers « 🕰 1780 in MnemoClio »; a press opens the
 * cartridge with the intent `goto:<country Q>:<year>` through the cockpit's "opened by" path
 * (the cartridge reads it at start, or hears it when already open).
 *
 * Pure, no imports: the chat panel and its side panel both use it.
 */

export const CLIO_ID = '@mnemosyne-plugins/mnemo-clio';
/** At most this many chips under one answer: past that they are noise. */
export const MAX_CLIO_CHIPS = 3;

export interface ClioMoment { country: string; year: number; intent: string }

const REF = /^mnemo-clio:(Q\d+):(-?\d+)(?::\d+)?$/;

/** The distinct moments among the sources shown, in the order they rank, capped. */
export function clioMomentsOf(sources: ReadonlyArray<{ sourceRef?: string }> | null | undefined): ClioMoment[] {
  const out: ClioMoment[] = [];
  const seen = new Set<string>();
  for (const s of sources ?? []) {
    const m = typeof s.sourceRef === 'string' ? REF.exec(s.sourceRef) : null;
    if (!m) continue;
    const country = m[1];
    const year = Number(m[2]);
    if (!country || !Number.isInteger(year) || year === 0) continue;
    const intent = `goto:${country}:${year}`;
    if (seen.has(intent)) continue;
    seen.add(intent);
    out.push({ country, year, intent });
    if (out.length >= MAX_CLIO_CHIPS) break;
  }
  return out;
}
