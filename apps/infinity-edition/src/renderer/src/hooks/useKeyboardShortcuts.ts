// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useKeyboardShortcuts — Global keyboard-shortcut dispatcher
 *
 * Listens for keydown on the window, resolves the pressed combo against the
 * user's keybindings, and invokes the matching action handler. Bindings are
 * re-read whenever they change (Settings → Shortcuts).
 *
 * Shortcuts only fire for combos carrying a Ctrl/Alt/Meta modifier, so they
 * stay safe while the user is typing in an input/textarea (a bare letter is
 * never swallowed). The handler decides what each action does.
 *
 * @module hooks/useKeyboardShortcuts
 */
import { useEffect, useRef } from 'react';
import {
  actionForCombo,
  comboHasModifier,
  eventToCombo,
  loadKeybindings,
  KEYBINDINGS_CHANGED_EVENT,
  type Keybindings,
} from '../lib/keybindings';

/** Maps an action id to its handler. Unmapped actions are ignored. */
export type ShortcutDispatch = (actionId: string) => void;

/**
 * Registers a window-level keydown listener that dispatches bound actions.
 *
 * @param dispatch - Invoked with the resolved action id when a binding matches
 * @param enabled  - When false, the listener is inactive (e.g. during onboarding)
 */
export function useKeyboardShortcuts(dispatch: ShortcutDispatch, enabled = true): void {
  // Keep latest dispatch + bindings in refs so the listener stays stable.
  const dispatchRef = useRef(dispatch);
  dispatchRef.current = dispatch;

  const bindingsRef = useRef<Keybindings>(loadKeybindings());

  useEffect(() => {
    const reload = () => { bindingsRef.current = loadKeybindings(); };
    window.addEventListener(KEYBINDINGS_CHANGED_EVENT, reload);
    return () => window.removeEventListener(KEYBINDINGS_CHANGED_EVENT, reload);
  }, []);

  useEffect(() => {
    if (!enabled) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const combo = eventToCombo(e);
      // Only act on modifier combos — never intercept plain typing.
      if (!combo || !comboHasModifier(combo)) return;

      const actionId = actionForCombo(bindingsRef.current, combo);
      if (!actionId) return;

      e.preventDefault();
      e.stopPropagation();
      dispatchRef.current(actionId);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled]);
}
