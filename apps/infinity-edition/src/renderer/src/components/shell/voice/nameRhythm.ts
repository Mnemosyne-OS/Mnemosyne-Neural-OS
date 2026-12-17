// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * nameRhythm — on which turns the orb may call the person by name.
 *
 * Told « Address the user as Tony » on every turn, she said his name in almost
 * every answer, and each of those answers came back in the history the next
 * turn as one more example to copy (field, 2026-11-10: now and then, not all
 * the time, reads as a person). People say a name at the start,
 * then now and then, at irregular gaps. The decision is made HERE, in code,
 * not left to a « use it rarely » line: on the small local model a system
 * prompt line changed nothing, the line in front of the sentence did
 * (promptBuilders.compactNamesLine).
 *
 * 🚨 Pure and seeded by the history: the silence's prefetch and the turn build
 * the same request from the same history (spokenRequest.parity), so a dice roll
 * here would make them differ.
 *
 * @module components/shell/voice/nameRhythm
 */

interface HistoryLine { role: string; content: string }

/** About one turn in this many may carry the name, after the first. */
export const NAME_ONE_TURN_IN = 4;
/** Her answers looked back on: a name said in one of these makes the next turn go without. */
const RECENT_ANSWERS = 2;

/** FNV-1a, 32 bits: a stable number from a string, no randomness. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function saysName(line: string, name: string): boolean {
  return line.toLocaleLowerCase().includes(name.toLocaleLowerCase());
}

/**
 * May this turn's answer use the person's name?
 *
 * - No name known: no.
 * - The first answer of an opening: one opening in two (the history starts
 *   empty at each opening, so « always on the first turn » greeted by name
 *   every time the orb was called for one question).
 * - Her last answers already said it: no, whatever the draw.
 * - Otherwise about one turn in NAME_ONE_TURN_IN, never on a fixed beat.
 *
 * @param history - The orb's history WITHOUT the sentence being answered
 * @param userName - The person's name, '' when unknown
 * @param seed - Drawn once per opening by the caller; the same at the pause and the turn
 */
export function mayUseName(history: readonly HistoryLine[], userName: string, seed = 0): boolean {
  const name = userName.trim();
  if (!name) return false;
  const turn = history.filter(h => h.role === 'user').length;
  if (turn === 0) return hash(`${name}\u0000open\u0000${seed}`) % 2 === 0;
  const answers = history.filter(h => h.role !== 'user').slice(-RECENT_ANSWERS);
  if (answers.some(a => saysName(a.content, name))) return false;
  return hash(`${name}\u0000${seed}\u0000${turn}`) % NAME_ONE_TURN_IN === 0;
}

/**
 * The line written in front of the sentence about the name, or '' when no name
 * is known. A turn without the name says so: her earlier answers in the history
 * hold it, and left unsaid she copies them.
 */
export function nameTurnLine(history: readonly HistoryLine[], userName: string, seed = 0): string {
  const name = userName.trim();
  if (!name) return '';
  return mayUseName(history, name, seed)
    ? `You may call ${name} by name once in this reply, if it comes naturally.\n`
    : `Do not say ${name}'s name in this reply.\n`;
}
