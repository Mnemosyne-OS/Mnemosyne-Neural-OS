// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrnamentChip — the drag slot, and what happens when two presses reach it.
 *
 * `onPointerDown` puts its "stop listening" closure in ONE `cleanupRef`, and
 * nothing enforced that only one drag could be running. A second press before
 * the first `pointerup` overwrote the slot, and the first drag's `pointermove`
 * and `pointerup` stayed on `window` with nobody holding a reference to them.
 *
 * That is worse here than it was on the frame's handles, which is where this
 * defect was found and fixed (`OrnamentFrame.gestures.test.tsx`): the orphaned
 * `pointerup` calls `onMove`, so the stranded drag does not merely move the
 * sticker under a pointer that is not touching it — it PERSISTS that position
 * to the ornaments store on every click, anywhere in the app, for the rest of
 * the session, and it outlives the ornament's own unmount because the unmount
 * cleanup can only call the one slot.
 *
 * Two fingers on one sticker is an ordinary touch gesture. A mouse whose
 * `pointerup` never arrives has the same shape — which is why
 * `setPointerCapture` sits in a try/catch in that file.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/react';
import { OrnamentChip } from './OrnamentChip';
import { setSelectedOrnament } from './ornamentSelection';
import { setPlanePressHandler, resetPlanePress } from '../canvasPan';

/**
 * Every `pointermove` handler currently on `window`.
 *
 * Counted by wrapping the registration calls rather than by reading component
 * state: a stranded listener has no other visible signature until it starts
 * moving something.
 */
let live: Set<unknown>;
type Listen = typeof window.addEventListener;
let realAdd: Listen;
let realRemove: typeof window.removeEventListener;

const onMove = vi.fn();

function mountSelected() {
  const view = render(
    <OrnamentChip id="chip-1" x={40} y={60} onMove={onMove}><span>body</span></OrnamentChip>,
  );
  // A chip only keeps a press while it is the one being worked on.
  setSelectedOrnament('chip-1');
  return { ...view, chip: view.container.firstElementChild as HTMLElement };
}

beforeEach(() => {
  vi.clearAllMocks();
  setSelectedOrnament(null);
  resetPlanePress();
  // No plane handler: `forwardPlanePress` answers false, so the chip keeps
  // presses that are not its own instead of handing them to a pan.
  setPlanePressHandler(null);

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
  setSelectedOrnament(null);
  cleanup();
});

describe('OrnamentChip drags', () => {
  it('mounts with no window listener of its own', () => {
    mountSelected();
    expect(live.size).toBe(0);
  });

  it('listens while a drag runs and stops when the pointer is released', () => {
    const { chip } = mountSelected();
    fireEvent.pointerDown(chip, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    expect(live.size).toBe(1);
    fireEvent.pointerUp(window, { clientX: 20, clientY: 20, pointerId: 1 });
    expect(live.size).toBe(0);
  });

  it('does NOT strand the first drag when a second press lands before the release', () => {
    const { chip } = mountSelected();
    fireEvent.pointerDown(chip, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerDown(chip, { button: 0, clientX: 30, clientY: 30, pointerId: 2 });
    fireEvent.pointerUp(window, { clientX: 40, clientY: 40, pointerId: 2 });
    expect(live.size, 'a stranded pointermove drags the sticker for the rest of the session').toBe(0);
  });

  it('a click AFTER two overlapping presses no longer writes a position to the store', () => {
    // The orphaned `pointerup` is the one that calls `onMove` — it fired on
    // every later click, anywhere, and persisted wherever the cursor was.
    const { chip } = mountSelected();
    fireEvent.pointerDown(chip, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(window, { clientX: 200, clientY: 200, pointerId: 1 });
    fireEvent.pointerDown(chip, { button: 0, clientX: 30, clientY: 30, pointerId: 2 });
    fireEvent.pointerUp(window, { clientX: 40, clientY: 40, pointerId: 2 });
    onMove.mockClear();
    // Something else entirely, later: a click that has nothing to do with this
    // sticker.
    fireEvent.pointerMove(window, { clientX: 900, clientY: 900 });
    fireEvent.pointerUp(window, { clientX: 900, clientY: 900 });
    expect(onMove).not.toHaveBeenCalled();
  });

  it('leaves nothing behind when the ornament is unmounted mid-drag', () => {
    const { chip, unmount } = mountSelected();
    fireEvent.pointerDown(chip, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    expect(live.size).toBe(1);
    unmount();
    expect(live.size).toBe(0);
  });

  it('leaves nothing behind when unmounted after two overlapping presses', () => {
    const { chip, unmount } = mountSelected();
    fireEvent.pointerDown(chip, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerDown(chip, { button: 0, clientX: 30, clientY: 30, pointerId: 2 });
    unmount();
    expect(live.size).toBe(0);
  });
});
