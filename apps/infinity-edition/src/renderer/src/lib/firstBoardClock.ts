// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * firstBoardClock — when this install first reached the board, so the
 * first-launch cards come one at a time instead of all at once (Tony, 30/10:
 * « trop de pop au premier lancement »). The onboarding writes the moment;
 * a card asks how long it has been and waits for its own turn.
 *
 * An install that never went through this onboarding has no mark: every card
 * is due at once there, as before.
 *
 * @module lib/firstBoardClock
 */
import { useEffect, useState } from 'react';

const KEY = 'mnemo:first_board_at';
/** True in the window session that wrote the mark: the very first launch, until a reload. */
let firstSession = false;

/** Written once, when the onboarding hands over to the board. A second call keeps the first moment. */
export function markFirstBoard(now: number = Date.now()): void {
  try {
    if (localStorage.getItem(KEY) === null) {
      localStorage.setItem(KEY, String(now));
      firstSession = true;
    }
  } catch (err) {
    console.warn('[first-board] could not keep the moment, the first-launch cards come at once:', err);
  }
}

/**
 * The first launch itself, right after the onboarding: the board stays clear
 * (Tony, 30/10: no orb resting in the middle with its cards). False again
 * after a reload or on the next launch.
 */
export function isFirstBoardSession(): boolean {
  return firstSession;
}

/** For tests: forget the session flag. */
export function resetFirstBoardSession(): void {
  firstSession = false;
}

/** Milliseconds since the first board, or null when there is no mark (or it is unreadable). */
export function sinceFirstBoard(now: number = Date.now()): number | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return null;
    const at = Number(raw);
    return Number.isFinite(at) ? Math.max(0, now - at) : null;
  } catch (err) {
    console.warn('[first-board] moment unreadable, the first-launch cards come at once:', err);
    return null;
  }
}

/** True once `delayMs` have passed since the first board (at once without a mark). */
export function useAfterFirstBoard(delayMs: number): boolean {
  const [due, setDue] = useState(() => {
    const since = sinceFirstBoard();
    return since === null || since >= delayMs;
  });
  useEffect(() => {
    if (due) return;
    const since = sinceFirstBoard() ?? delayMs;
    const timer = setTimeout(() => setDue(true), Math.max(0, delayMs - since));
    return () => clearTimeout(timer);
  }, [due, delayMs]);
  return due;
}
