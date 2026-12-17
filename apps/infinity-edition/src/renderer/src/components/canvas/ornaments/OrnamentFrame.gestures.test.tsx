// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrnamentFrame — the single gesture slot, and what happens when two gestures
 * reach it.
 *
 * `startGesture` puts its "stop listening" closure in ONE ref, and its comment
 * states the invariant it relies on: "one gesture at a time (resize OR rotate)
 * — a single cleanup slot". Nothing enforced it. A second press before the
 * first released overwrote the slot, and the first gesture's `pointermove` and
 * `pointerup` stayed on `window` with nobody left holding a reference to them.
 *
 * That is not a quiet leak. The orphaned `pointermove` is the resize (or
 * rotate) handler: it keeps firing on every mouse move for the rest of the
 * session, growing or turning the sticker under a pointer that is not touching
 * it — and it survives the ornament's own unmount, because the unmount cleanup
 * can only call the ONE slot, which by then holds the other gesture's closure.
 *
 * Two pointers on two handles is an ordinary touch gesture. It is also what a
 * missed `pointerup` produces on a mouse — which is exactly why
 * `setPointerCapture` sits in a try/catch here.
 *
 * `selectOnClick`, ten lines below, already released its previous listener
 * before installing a new one. This file holds `startGesture` to the same rule.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/react';
import ImageOrnament from './ImageOrnament';
import { mockMnemo } from '../../../../../test/setup';
import { setSelectedOrnament } from './ornamentSelection';
import { setPlanePressHandler, resetPlanePress } from '../canvasPan';

const baseProps = {
  id: 'sticker-1',
  kind: 'sticker' as const,
  path: 'C:/pics/logo.png',
  x: 40, y: 60, w: 120, rot: 0,
  locked: false,
  tint: null as string | null,
  origPath: null as string | null,
  flipX: false, flipY: false,
  onMove: vi.fn(), onResize: vi.fn(), onRotate: vi.fn(),
  onToggleLock: vi.fn(), onTint: vi.fn(), onFlip: vi.fn(),
  onBgApplied: vi.fn(), onBgRestore: vi.fn(), onRemove: vi.fn(),
};

/**
 * Every `pointermove` handler currently registered on `window`.
 *
 * Counted by wrapping the two registration calls rather than by reading any
 * state of the component: a stranded listener has no other visible signature
 * until it starts moving something.
 */
let live: Set<unknown>;
type Listen = typeof window.addEventListener;
let realAdd: Listen;
let realRemove: typeof window.removeEventListener;

beforeEach(() => {
  vi.clearAllMocks();
  setSelectedOrnament(null);
  resetPlanePress();
  setPlanePressHandler(null);
  localStorage.setItem('mnemo_lang', 'en');
  mockMnemo.stickers.imageData.mockResolvedValue({ success: true, data: 'data:image/png;base64,AA' });

  live = new Set();
  realAdd = window.addEventListener.bind(window) as Listen;
  realRemove = window.removeEventListener.bind(window) as typeof window.removeEventListener;
  window.addEventListener = ((type: string, fn: unknown, opts?: unknown) => {
    if (type === 'pointermove') live.add(fn);
    (realAdd as (t: string, f: unknown, o?: unknown) => void)(type, fn, opts);
  }) as Listen;
  window.removeEventListener = ((type: string, fn: unknown, opts?: unknown) => {
    if (type === 'pointermove') live.delete(fn);
    (realRemove as (t: string, f: unknown, o?: unknown) => void)(type, fn, opts);
  }) as typeof window.removeEventListener;
});

afterEach(() => {
  window.addEventListener = realAdd;
  window.removeEventListener = realRemove;
  cleanup();
});

/** The rotate and resize grips, in DOM order. */
function handles(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>('div[role="presentation"]')]
    .filter(el => el.style.cursor === 'grab' || el.style.cursor === 'nwse-resize');
}

function mountSelected() {
  const view = render(<ImageOrnament {...baseProps} />);
  // Handles are only hit-testable on a selected (or hovered) ornament.
  setSelectedOrnament('sticker-1');
  view.rerender(<ImageOrnament {...baseProps} />);
  return view;
}

describe('OrnamentFrame gestures', () => {
  it('mounts with both grips and no window listener of its own', () => {
    const { container } = mountSelected();
    expect(handles(container)).toHaveLength(2);
    expect(live.size).toBe(0);
  });

  it('listens while a gesture runs and stops when the pointer is released', () => {
    const { container } = mountSelected();
    const [rotate] = handles(container);

    fireEvent.pointerDown(rotate!, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    expect(live.size).toBe(1);

    fireEvent.pointerUp(window, { clientX: 20, clientY: 20, pointerId: 1 });
    expect(live.size).toBe(0);
  });

  it('does NOT strand the first gesture when a second one starts on the other grip', () => {
    // The regression: the second press overwrote the only cleanup slot, so the
    // first gesture's pointermove was never removed by anything, ever.
    const { container } = mountSelected();
    const [rotate, resize] = handles(container);

    fireEvent.pointerDown(rotate!, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerDown(resize!, { button: 0, clientX: 30, clientY: 30, pointerId: 2 });
    fireEvent.pointerUp(window, { clientX: 40, clientY: 40, pointerId: 2 });

    expect(live.size, 'a stranded pointermove keeps resizing the sticker for the session').toBe(0);
  });

  it('leaves nothing behind when the ornament is unmounted mid-gesture', () => {
    const { container, unmount } = mountSelected();
    const [rotate] = handles(container);

    fireEvent.pointerDown(rotate!, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    expect(live.size).toBe(1);
    unmount();

    expect(live.size).toBe(0);
  });

  it('leaves nothing behind when unmounted after two overlapping gestures', () => {
    // The worst shape: the unmount cleanup can only call ONE slot, so an
    // orphan outlives the ornament it belonged to and writes into a dead
    // closure on every mouse move.
    const { container, unmount } = mountSelected();
    const [rotate, resize] = handles(container);

    fireEvent.pointerDown(rotate!, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerDown(resize!, { button: 0, clientX: 30, clientY: 30, pointerId: 2 });
    unmount();

    expect(live.size).toBe(0);
  });
});
