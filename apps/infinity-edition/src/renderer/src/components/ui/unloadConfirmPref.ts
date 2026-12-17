// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * unloadConfirmPref — whether dropping an engine still asks first.
 *
 * The glyph row in the distant diagnostics view turned into a one-click unload,
 * and one click from across the board is easy to land by accident. So it asks —
 * with the box that stops it asking, because the answer is the same every time
 * for whoever has decided it is.
 *
 * The default is ASK, and it is the default in the safe direction: only the
 * exact stored word turns the question off, so a key left over from anything
 * else, an unreadable store or a half-written value all fall back to asking.
 * Silence is never taken for consent here.
 *
 * @module components/ui/unloadConfirmPref
 */

const LS_KEY = 'mnemo:runtime_unload_confirm';
/** The one value that means "stop asking". */
const SKIP = 'skip';

/** True when the human has said not to ask again. */
export function skipsUnloadConfirm(): boolean {
  try {
    return localStorage.getItem(LS_KEY) === SKIP;
  } catch {
    // A denied store is not a decision. Ask.
    return false;
  }
}

/** Remember the choice made in the dialog's checkbox. */
export function setSkipUnloadConfirm(skip: boolean): void {
  try {
    if (skip) localStorage.setItem(LS_KEY, SKIP);
    else localStorage.removeItem(LS_KEY);
  } catch {
    // The choice still holds for this click; only the memory of it is lost.
  }
}
