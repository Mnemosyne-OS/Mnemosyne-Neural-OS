// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useKeyboardShortcuts.test.ts — the global keydown dispatcher.
 *
 * Two things this owes, both easy to break silently: it must never swallow a
 * bare letter someone is typing into a text field (only modifier combos fire),
 * and its listener must always call the CURRENT dispatch/bindings — it lives
 * for the whole app session, so a stale closure here would freeze whichever
 * handler happened to be mounted first.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useKeyboardShortcuts } from './useKeyboardShortcuts';
import { saveKeybindings, DEFAULT_KEYBINDINGS, KEYBINDINGS_CHANGED_EVENT } from '../lib/keybindings';

function press(init: Partial<KeyboardEventInit> & { key: string }): void {
  window.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
}

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  localStorage.clear();
});

describe('useKeyboardShortcuts — dispatch', () => {
  it('dispatches the bound action for a modifier combo', () => {
    const dispatch = vi.fn();
    renderHook(() => useKeyboardShortcuts(dispatch));

    press({ key: '1', ctrlKey: true }); // DEFAULT_KEYBINDINGS['chat'] = 'Ctrl+1'
    expect(dispatch).toHaveBeenCalledWith('chat');
  });

  it('never swallows a bare key — only modifier combos fire', () => {
    const dispatch = vi.fn();
    renderHook(() => useKeyboardShortcuts(dispatch));

    press({ key: 'a' });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('ignores a modifier combo with no bound action', () => {
    const dispatch = vi.fn();
    renderHook(() => useKeyboardShortcuts(dispatch));

    press({ key: 'z', ctrlKey: true, shiftKey: true, altKey: true });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('does nothing while disabled', () => {
    const dispatch = vi.fn();
    renderHook(() => useKeyboardShortcuts(dispatch, false));

    press({ key: '1', ctrlKey: true });
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe('useKeyboardShortcuts — cleanup', () => {
  it('stops dispatching once unmounted', () => {
    const dispatch = vi.fn();
    const { unmount } = renderHook(() => useKeyboardShortcuts(dispatch));

    unmount();
    press({ key: '1', ctrlKey: true });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('removes its listener when disabled, and re-adds it when re-enabled', () => {
    const dispatch = vi.fn();
    const { rerender } = renderHook(
      ({ enabled }) => useKeyboardShortcuts(dispatch, enabled),
      { initialProps: { enabled: true } },
    );

    rerender({ enabled: false });
    press({ key: '1', ctrlKey: true });
    expect(dispatch).not.toHaveBeenCalled();

    rerender({ enabled: true });
    press({ key: '1', ctrlKey: true });
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
});

describe('useKeyboardShortcuts — stale-closure guard', () => {
  it('always calls the CURRENT dispatch, not the one it mounted with', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = renderHook(
      ({ dispatch }) => useKeyboardShortcuts(dispatch),
      { initialProps: { dispatch: first } },
    );

    rerender({ dispatch: second });
    press({ key: '1', ctrlKey: true });

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith('chat');
  });

  it('picks up a rebind pushed via KEYBINDINGS_CHANGED_EVENT without remounting', () => {
    const dispatch = vi.fn();
    renderHook(() => useKeyboardShortcuts(dispatch));

    // Move 'chat' off Ctrl+1 and onto a combo no default action already owns,
    // exactly as the Shortcuts page does.
    saveKeybindings({ ...DEFAULT_KEYBINDINGS, chat: 'Ctrl+Shift+9' });

    press({ key: '1', ctrlKey: true });
    expect(dispatch).not.toHaveBeenCalled();

    press({ key: '9', ctrlKey: true, shiftKey: true });
    expect(dispatch).toHaveBeenCalledWith('chat');
  });

  it('stops reloading bindings once unmounted (no leaked event listener)', () => {
    const dispatch = vi.fn();
    const { unmount } = renderHook(() => useKeyboardShortcuts(dispatch));
    unmount();

    // A rebind after unmount must not throw, and must have no observable effect —
    // the listener that would have reacted to it is gone.
    expect(() => saveKeybindings({ ...DEFAULT_KEYBINDINGS, chat: 'Ctrl+Shift+9' })).not.toThrow();
    window.dispatchEvent(new CustomEvent(KEYBINDINGS_CHANGED_EVENT));
    press({ key: '9', ctrlKey: true, shiftKey: true });
    expect(dispatch).not.toHaveBeenCalled();
  });
});
