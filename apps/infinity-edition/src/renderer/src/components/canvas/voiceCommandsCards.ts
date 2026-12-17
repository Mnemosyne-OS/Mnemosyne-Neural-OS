// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The « À dire » cards' hidden list, shared by the cards and Settings › Voice
 * (doc 31 §14.14). « Ne plus afficher » on a card hid it for good: nothing
 * brought it back (Tony, 2026-10-16: « je sais pas comment la faire
 * réapparaître »). Settings › Voice now counts the hidden cards and shows them
 * all again; the board's layer hears it and re-reads the list.
 *
 * @module components/canvas/voiceCommandsCards
 */

/** Per app, the cards the person asked never to see again (this window's storage). */
export const VOICE_COMMANDS_HIDDEN_KEY = 'mnemo:voice-commands-hidden';

/** Sent when the hidden list was emptied: the layer re-reads it. */
export const VOICE_COMMANDS_SHOW_ALL_EVENT = 'mnemo:voice-commands-show-all';

/** How many apps' cards are hidden; an unreadable list counts as none (every card shows then). */
export function hiddenVoiceCommandCount(): number {
  try {
    const raw = window.localStorage.getItem(VOICE_COMMANDS_HIDDEN_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string').length : 0;
  } catch (err) {
    console.warn('[voice-commands] hidden list unreadable, counted as none:', err);
    return 0;
  }
}

/** Shows every hidden card again. Says whether the list was really emptied. */
export function showAllVoiceCommandCards(): boolean {
  try {
    window.localStorage.removeItem(VOICE_COMMANDS_HIDDEN_KEY);
  } catch (err) {
    console.warn('[voice-commands] hidden list not cleared, the cards stay hidden:', err);
    return false;
  }
  window.dispatchEvent(new CustomEvent(VOICE_COMMANDS_SHOW_ALL_EVENT));
  return true;
}
