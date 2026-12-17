// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useDismissOnOutside.test.ts — the rule four menus had copied.
 *
 * The one that is not obvious: the event has to be `pointerdown`. The canvas
 * pan calls preventDefault() on its own pointerdown, which suppresses the
 * compatibility mouse events, so a `mousedown` listener hears NOTHING when the
 * user clicks the plane — which is exactly where people click to dismiss a menu
 * (field 2026-08-29).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { createRef } from 'react';
import { useDismissOnOutside } from './useDismissOnOutside';

function el(): HTMLDivElement {
  const node = document.createElement('div');
  document.body.appendChild(node);
  return node;
}

beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => { document.body.innerHTML = ''; });

describe('useDismissOnOutside', () => {
  it('dismisses on a pointer press outside', () => {
    const inside = createRef<HTMLElement>();
    (inside as { current: HTMLElement }).current = el();
    const onDismiss = vi.fn();
    renderHook(() => useDismissOnOutside(true, onDismiss, [inside]));

    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('stays put for a press INSIDE, and inside includes a child', () => {
    const inside = createRef<HTMLElement>();
    const host = el();
    const child = document.createElement('button');
    host.appendChild(child);
    (inside as { current: HTMLElement }).current = host;
    const onDismiss = vi.fn();
    renderHook(() => useDismissOnOutside(true, onDismiss, [inside]));

    child.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('treats every ref it is given as inside — the trigger too', () => {
    // Without the trigger in the list, pressing the button that opens the menu
    // would close it and the click would re-open it: it would never appear.
    const menu = createRef<HTMLElement>();
    const trigger = createRef<HTMLElement>();
    (menu as { current: HTMLElement }).current = el();
    const button = el();
    (trigger as { current: HTMLElement }).current = button;
    const onDismiss = vi.fn();
    renderHook(() => useDismissOnOutside(true, onDismiss, [menu, trigger]));

    button.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('dismisses on Escape', () => {
    const inside = createRef<HTMLElement>();
    (inside as { current: HTMLElement }).current = el();
    const onDismiss = vi.fn();
    renderHook(() => useDismissOnOutside(true, onDismiss, [inside]));

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('ignores any other key', () => {
    const inside = createRef<HTMLElement>();
    (inside as { current: HTMLElement }).current = el();
    const onDismiss = vi.fn();
    renderHook(() => useDismissOnOutside(true, onDismiss, [inside]));

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('listens to NOTHING while it is closed', () => {
    const inside = createRef<HTMLElement>();
    (inside as { current: HTMLElement }).current = el();
    const onDismiss = vi.fn();
    renderHook(() => useDismissOnOutside(false, onDismiss, [inside]));

    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('stops listening when it closes, and when it unmounts', () => {
    const inside = createRef<HTMLElement>();
    (inside as { current: HTMLElement }).current = el();
    const onDismiss = vi.fn();
    const { rerender, unmount } = renderHook(
      ({ open }) => useDismissOnOutside(open, onDismiss, [inside]),
      { initialProps: { open: true } },
    );

    rerender({ open: false });
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(onDismiss).not.toHaveBeenCalled();

    rerender({ open: true });
    unmount();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('calls the CURRENT callback, not the one it mounted with', () => {
    // The callback and the ref list are read at event time on purpose: inline
    // arrows and inline arrays are new objects every render, and depending on
    // them would tear the listeners down and re-subscribe on each one.
    const inside = createRef<HTMLElement>();
    (inside as { current: HTMLElement }).current = el();
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = renderHook(
      ({ cb }) => useDismissOnOutside(true, cb, [inside]),
      { initialProps: { cb: first } },
    );

    rerender({ cb: second });
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('survives a ref that points at nothing', () => {
    const empty = createRef<HTMLElement>();
    const onDismiss = vi.fn();
    renderHook(() => useDismissOnOutside(true, onDismiss, [empty]));

    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
