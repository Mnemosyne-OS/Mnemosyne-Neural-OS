// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoCheer — what happens on screen the moment a task is checked off.
 *
 * A completion is the one event in this widget worth celebrating, so it is not
 * one animation played over and over: a kind is drawn at random from six, and a
 * line of praise from ten. The variety is the feature — a single confetti burst
 * stops being noticed by the third day.
 *
 * The picker refuses to repeat the LAST kind. True randomness happily plays the
 * same burst four times running, which reads as "it only has one" — exactly the
 * impression the variety exists to avoid.
 *
 * Everything here is pure and clock-free (the caller passes `rand`), so the
 * choice can be tested without watching pixels.
 */

export type CheerKind = 'confetti' | 'fireworks' | 'stars' | 'emoji' | 'rings' | 'spiral';

export const CHEER_KINDS: CheerKind[] = ['confetti', 'fireworks', 'stars', 'emoji', 'rings', 'spiral'];

/** How many `todo.cheer.N` lines exist in every locale. Keep in step with the
 *  JSON — a picker reaching past the last key would render the key itself. */
export const CHEER_LINES = 10;

/** The glyphs the 'emoji' kind rains. */
export const CHEER_EMOJI = ['🎉', '✨', '🏆', '💪', '🔥', '⭐', '🚀', '💎'];

/** Paper colours. Literals on purpose: confetti that follows the theme accent is
 *  monochrome confetti, which is just falling dust. */
export const CHEER_COLORS = [
  '#ff3355', '#ff9900', '#ffdd00', '#00e5ff',
  '#00ff88', '#a855f7', '#ff66cc', '#66aaff',
];

export interface Cheer {
  /** Unique per burst, so React remounts the overlay even on two fast wins. */
  id: string;
  kind: CheerKind;
  /** 1-based index into the `todo.cheer.N` locale keys. */
  line: number;
  /** Screen point the burst radiates from, when the caller knows one. Absent =
   *  centre of the viewport. */
  at?: { x: number; y: number };
  /** What was just finished, echoed under the praise. */
  taskText: string;
  /**
   * Present when this completion emptied its list — a STAGE CLEAR (doc 96
   * §15). Carries the list by KEY: the overlay resolves the localised name at
   * draw time, so the three originals keep following the app's language.
   */
  stage?: { listKey: string; color: string; count: number };
}

let lastKind: CheerKind | null = null;

/** Test seam — the "never twice running" rule is module state. */
export function resetCheerHistory(): void {
  lastKind = null;
}

function pickFrom<T>(list: T[], rand: () => number, fallback: T): T {
  const r = rand();
  // A rand() that returns exactly 1 (or something out of range) must not index
  // past the end and hand back undefined — and an EMPTY pool must not either,
  // which is why the fallback is required rather than assumed away with a `!`.
  const i = Math.min(list.length - 1, Math.max(0, Math.floor(r * list.length)));
  return list[i] ?? fallback;
}

export function pickCheerKind(rand: () => number = Math.random): CheerKind {
  const pool = lastKind ? CHEER_KINDS.filter(k => k !== lastKind) : CHEER_KINDS;
  const kind = pickFrom(pool, rand, 'confetti');
  lastKind = kind;
  return kind;
}

export function pickCheerLine(rand: () => number = Math.random): number {
  return Math.min(CHEER_LINES, Math.max(1, Math.floor(rand() * CHEER_LINES) + 1));
}

let seq = 0;

export function makeCheer(
  taskText: string,
  at?: { x: number; y: number },
  rand: () => number = Math.random,
  stage?: Cheer['stage'],
): Cheer {
  seq += 1;
  return {
    id: `cheer-${seq}`,
    // A stage clear is always fireworks: the one burst that reads as "the
    // whole thing", and the reason it is kept out of the per-task rotation's
    // "never twice running" memory — the next ordinary tick may be fireworks too.
    kind: stage ? 'fireworks' : pickCheerKind(rand),
    line: pickCheerLine(rand),
    taskText,
    ...(at ? { at } : {}),
    ...(stage ? { stage } : {}),
  };
}

// ── The bus ──────────────────────────────────────────────────────────────────
//
// A completion can be triggered from the widget OR from a card on the canvas,
// and the overlay that draws the burst is mounted at the canvas root in neither
// of them. So the cheer travels as an event, the same way the ornament selection
// and the canvas view do.

const CHEER_EVENT = 'mnemo:todo-cheer';

let pending: Cheer | null = null;

export function emitCheer(cheer: Cheer): void {
  pending = cheer;
  window.dispatchEvent(new Event(CHEER_EVENT));
}

export function readPendingCheer(): Cheer | null {
  return pending;
}

export function subscribeCheer(fn: () => void): () => void {
  window.addEventListener(CHEER_EVENT, fn);
  return () => window.removeEventListener(CHEER_EVENT, fn);
}
