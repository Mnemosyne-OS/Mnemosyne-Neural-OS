// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * gestureLearnOffer — the hand gestures wanted at onboarding are not switched
 * on there (Tony, 30/10): the board offers, a little after its first launch,
 * to learn them in Settings › Gestures, where the camera is turned on by the
 * person and the guided tutorial lives.
 *
 * `pending` = asked for at onboarding, not offered yet; `done` = offered and
 * answered (opened or closed). Absent = never asked for.
 *
 * @module lib/gestureLearnOffer
 */

const KEY = 'mnemo:gestures_learn_offer';

export type GestureLearnMark = 'pending' | 'done' | null;

export function readGestureLearnOffer(): GestureLearnMark {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'pending' || v === 'done' ? v : null;
  } catch (err) {
    console.warn('[gesture-learn] mark unreadable:', err);
    return null;
  }
}

export function writeGestureLearnOffer(mark: 'pending' | 'done' | null): void {
  try {
    if (mark === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, mark);
  } catch (err) {
    console.warn(`[gesture-learn] could not write "${mark}":`, err);
  }
}
