// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * windowAttention — ONE taskbar flash, shared by every engine that can ring.
 *
 * `window.mnemo.window.attention(on)` is a single switch on the window. Two
 * alarm engines (the To-do's and the Agenda's) each turning it on and off for
 * their own ringing set would fight over it: the first one to fall silent
 * would clear the flash while the other still rang, and the taskbar would say
 * "nothing" over an alert that was still on screen (sweep A1).
 *
 * So each engine HOLDS attention under its own name; the switch is on while
 * anyone holds it and off when the last holder lets go. The switch is only
 * called when the union actually changes.
 *
 * @module lib/windowAttention
 */

const holders = new Set<string>();
/** What the window was last told. It starts unflashed, so releasing a hold
 *  nobody took sends nothing — an OFF at boot for a state it is already in. */
let applied = false;

/** `source` asks for (or releases) the flash. Idempotent per source. */
export function holdWindowAttention(source: string, on: boolean): void {
  if (on) holders.add(source); else holders.delete(source);
  const want = holders.size > 0;
  if (want === applied) return;
  applied = want;
  try {
    window.mnemo.window.attention(want);
  } catch (err) {
    console.warn('[windowAttention] attention request failed:', err);
  }
}

/** Who is holding the flash right now — for a diagnostics line and the tests. */
export function attentionHolders(): readonly string[] {
  return Array.from(holders);
}

/** Test seam: forget every holder and the last applied state. */
export function resetWindowAttention(): void {
  holders.clear();
  applied = false;
}
