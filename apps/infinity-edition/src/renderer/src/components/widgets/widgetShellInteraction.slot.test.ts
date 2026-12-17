// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The single gesture slot, in the module every window's drag and resize go
 * through.
 *
 * This is the fourth and fifth site of one defect. `OrnamentFrame` had it,
 * `OrnamentChip` next door had it, `NeuralNodePanels` had it, and both hooks
 * here have it: a `cleanupRef` that is ASSIGNED a new "stop listening" closure
 * without calling the one it replaces. A second press before the first release
 * then leaves the first gesture's `pointermove` and `pointerup` on `window`
 * with nothing left holding a reference to them.
 *
 * That is not a quiet leak in this file. The orphaned `pointermove` is the drag
 * handler, so the window follows the pointer on every mouse move for the rest
 * of the session; the orphaned `pointerup` still calls `onEnd`, which COMMITS a
 * position. And both outlive the unmount effect, which can only call whatever
 * the one slot holds by then.
 *
 * 🪤 The unfixed code does NOT leak both gestures — it leaks the FIRST one. The
 * two `pointerup` handlers both fire, the older one runs first and calls the
 * slot, which by then holds the YOUNGER gesture's closure: the second gesture is
 * cleaned up twice and the first one never. So the count to assert on is the
 * count of surviving `pointermove` handlers, not "did cleanup run".
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useRef } from 'react';
import type { MotionValue } from 'framer-motion';
import { useDrag, useResize } from './widgetShellInteraction';

const REAL_ADD = window.addEventListener;
const REAL_REMOVE = window.removeEventListener;

/**
 * Every gesture handler currently registered on `window`.
 *
 * 🪤 `pointercancel` is counted here, not just `pointermove`. A leaked cancel
 * handler is not inert: it calls the restore path, so a later cancelled gesture
 * ANYWHERE would snap this window back to a position it left long ago. The
 * first version of this file tracked only `pointermove` and a mutant that added
 * the cancel listener without ever removing it survived.
 */
const TRACKED = ['pointermove', 'pointercancel'];
let live: Set<unknown>;

beforeEach(() => {
  live = new Set();
  window.addEventListener = function (type: string, fn: unknown, opts?: unknown) {
    if (TRACKED.includes(type)) live.add(fn);
    return (REAL_ADD as (t: string, f: unknown, o?: unknown) => void).call(window, type, fn, opts);
  } as typeof window.addEventListener;
  window.removeEventListener = function (type: string, fn: unknown, opts?: unknown) {
    if (TRACKED.includes(type)) live.delete(fn);
    return (REAL_REMOVE as (t: string, f: unknown, o?: unknown) => void).call(window, type, fn, opts);
  } as typeof window.removeEventListener;
});

afterEach(() => {
  window.addEventListener = REAL_ADD;
  window.removeEventListener = REAL_REMOVE;
});

/** A press on an element that accepts pointer capture and is not a control. */
function press(clientX = 10, clientY = 10, pointerId = 1): React.PointerEvent {
  const el = document.createElement('div');
  (el as unknown as { setPointerCapture(id: number): void }).setPointerCapture = () => {};
  (el as unknown as { releasePointerCapture(id: number): void }).releasePointerCapture = () => {};
  return {
    button: 0, clientX, clientY, pointerId,
    currentTarget: el, target: el,
    preventDefault: () => {}, stopPropagation: () => {},
  } as unknown as React.PointerEvent;
}

/**
 * Travel past `DRAG_THRESHOLD_PX`. The drag only counts as a drag — and only
 * calls `onEnd` — once a `pointermove` has been seen, so a test about what gets
 * COMMITTED has to move the pointer, not just release it.
 */
function move(clientX = 200, clientY = 200): void {
  window.dispatchEvent(new MouseEvent('pointermove', { clientX, clientY }));
}

function release(clientX = 200, clientY = 200): void {
  window.dispatchEvent(new MouseEvent('pointerup', { clientX, clientY }));
}

/**
 * The browser taking the pointer back: a touch promoted to a scroll, the window
 * losing system focus, a `touch-action` giving way. 🚨 No `pointerup` follows
 * this one, ever — which is the whole reason it has to be handled.
 */
function cancel(): void {
  window.dispatchEvent(new MouseEvent('pointercancel'));
}

function motion(v = 0): MotionValue<number> {
  return { get: () => v, set: vi.fn() } as unknown as MotionValue<number>;
}

// ── The drag ─────────────────────────────────────────────────────────────────

function dragHook(onEnd = vi.fn(), x = motion(), y = motion()) {
  return renderHook(() => {
    const canvasRef = useRef<HTMLDivElement>(null);
    return useDrag(
      x, y,
      () => ({ w: 200, h: 150 }),
      canvasRef,
      () => [],
      onEnd,
      vi.fn(),
    );
  });
}

/** The value a motion mock was last told to take. */
function lastSet(m: MotionValue<number>): unknown {
  const calls = (m.set as unknown as ReturnType<typeof vi.fn>).mock.calls;
  return calls.length ? calls[calls.length - 1]![0] : undefined;
}

describe('useDrag — the gesture slot', () => {
  it('listens while a drag runs and stops on release', () => {
    const { result } = dragHook();

    act(() => result.current.onPointerDown(press()));
    expect(live.size, 'a live gesture holds a move AND a cancel handler').toBe(2);

    act(() => release());
    expect(live.size).toBe(0);
  });

  it('does NOT strand the first drag when a second press arrives', () => {
    // The regression: the second press took the only cleanup slot, so the FIRST
    // drag's pointermove was left on window with nothing able to remove it —
    // the window then follows the pointer for the rest of the session.
    const { result } = dragHook();

    act(() => result.current.onPointerDown(press(10, 10, 1)));
    act(() => result.current.onPointerDown(press(40, 40, 2)));
    act(() => release());

    expect(live.size, 'a stranded pointermove drags the window all session').toBe(0);
  });

  it('leaves nothing behind when the widget unmounts mid-drag', () => {
    const { result, unmount } = dragHook();

    act(() => result.current.onPointerDown(press()));
    expect(live.size, 'a live gesture holds a move AND a cancel handler').toBe(2);
    unmount();

    expect(live.size).toBe(0);
  });

  it('leaves nothing behind after two overlapping presses then unmount', () => {
    // The worst shape: the unmount effect can only call ONE slot, so the orphan
    // outlives the window it belonged to — and its pointerup still commits a
    // position through onEnd.
    const { result, unmount } = dragHook();

    act(() => result.current.onPointerDown(press(10, 10, 1)));
    act(() => result.current.onPointerDown(press(40, 40, 2)));
    unmount();

    expect(live.size).toBe(0);
  });

  it('stops committing positions once the gesture is over', () => {
    // The orphaned pointerup is not inert — it calls onEnd, which is what the
    // shell PERSISTS. 🪤 But not during the release that strands it: the older
    // handler runs first and its cleanup removes the younger one mid-dispatch,
    // so a single synchronous pointerup still commits exactly once either way.
    // The symptom lands on the NEXT release anywhere in the app, when the
    // orphan is the only handler left and writes a position computed from a
    // gesture that ended long ago.
    const onEnd = vi.fn();
    const { result } = dragHook(onEnd);

    act(() => result.current.onPointerDown(press(10, 10, 1)));
    act(() => result.current.onPointerDown(press(40, 40, 2)));
    act(() => move());
    act(() => release());
    expect(onEnd).toHaveBeenCalledTimes(1);

    act(() => release(500, 500));

    expect(onEnd, 'a later click anywhere re-commits a stale position').toHaveBeenCalledTimes(1);
  });

  it('a cancelled drag commits NOTHING and puts the window back', () => {
    // 🚨 `pointercancel` is not `pointerup` under another name. The browser took
    // the pointer back, so the human never finished the gesture — writing the
    // position they were mid-way through would persist a placement nobody chose.
    const onEnd = vi.fn();
    const x = motion(100);
    const y = motion(80);
    const { result } = dragHook(onEnd, x, y);

    act(() => result.current.onPointerDown(press(10, 10, 1)));
    act(() => move(400, 300));
    act(() => cancel());

    expect(onEnd, 'a cancelled drag reached the layout file').not.toHaveBeenCalled();
    expect(lastSet(x), 'the window stayed where the cancelled drag left it').toBe(100);
    expect(lastSet(y)).toBe(80);
  });

  it('a cancelled drag stops listening — there is no pointerup coming', () => {
    const { result } = dragHook();

    act(() => result.current.onPointerDown(press()));
    expect(live.size, 'a live gesture holds a move AND a cancel handler').toBe(2);
    act(() => cancel());

    expect(live.size, 'the window would follow the pointer for the session').toBe(0);
  });

  it('a press that never moved cancels without touching anything', () => {
    // Below the drag threshold it was a click, not a gesture: there is no
    // position to restore and nothing to undo.
    const onEnd = vi.fn();
    const x = motion(100);
    const { result } = dragHook(onEnd, x);

    act(() => result.current.onPointerDown(press()));
    act(() => cancel());

    expect(onEnd).not.toHaveBeenCalled();
    expect((x.set as unknown as ReturnType<typeof vi.fn>)).not.toHaveBeenCalled();
    expect(live.size).toBe(0);
  });
});

// ── The resize ───────────────────────────────────────────────────────────────

describe('useResize — the same slot, the same rule', () => {
  function resizeHook(
    onResizeEnd = vi.fn(),
    onDragEnd = vi.fn(),
    box = { x: motion(), y: motion(), w: motion(300), h: motion(200) },
  ) {
    return renderHook(() => {
      const canvasRef = useRef<HTMLDivElement>(null);
      return useResize(
        box.x, box.y, box.w, box.h,
        100, 80,
        canvasRef,
        onResizeEnd,
        onDragEnd,
      );
    });
  }

  it('listens while a resize runs and stops on release', () => {
    const { result } = resizeHook();

    act(() => result.current.onPointerDown(press(), 'se'));
    expect(live.size, 'a live gesture holds a move AND a cancel handler').toBe(2);

    act(() => release());
    expect(live.size).toBe(0);
  });

  it('does NOT strand the first resize when a second press arrives', () => {
    const { result } = resizeHook();

    act(() => result.current.onPointerDown(press(10, 10, 1), 'se'));
    act(() => result.current.onPointerDown(press(40, 40, 2), 'se'));
    act(() => release());

    expect(live.size).toBe(0);
  });

  it('leaves nothing behind after two overlapping presses then unmount', () => {
    const { result, unmount } = resizeHook();

    act(() => result.current.onPointerDown(press(10, 10, 1), 'se'));
    act(() => result.current.onPointerDown(press(40, 40, 2), 'se'));
    unmount();

    expect(live.size).toBe(0);
  });

  it('stops committing sizes once the gesture is over', () => {
    // Same shape as the drag: the stranded pointerup survives its own release
    // and rewrites the window's size on the next one, anywhere.
    const onResizeEnd = vi.fn();
    const { result } = resizeHook(onResizeEnd);

    act(() => result.current.onPointerDown(press(10, 10, 1), 'se'));
    act(() => result.current.onPointerDown(press(40, 40, 2), 'se'));
    act(() => release());
    expect(onResizeEnd).toHaveBeenCalledTimes(1);

    act(() => release(500, 500));

    expect(onResizeEnd, 'a later click anywhere resizes the window').toHaveBeenCalledTimes(1);
  });

  it('a cancelled resize commits nothing and restores the box, corner included', () => {
    // 🚨 x/y matter as much as w/h: the north and west handles MOVE the origin
    // as they resize, so a cancelled north-west drag that only restored the size
    // would leave the window the right shape in the wrong place.
    const onResizeEnd = vi.fn();
    const onDragEnd = vi.fn();
    const box = { x: motion(40), y: motion(60), w: motion(300), h: motion(200) };
    const { result } = resizeHook(onResizeEnd, onDragEnd, box);

    act(() => result.current.onPointerDown(press(10, 10, 1), 'nw'));
    act(() => move(300, 250));
    act(() => cancel());

    expect(onResizeEnd, 'a cancelled resize reached the layout file').not.toHaveBeenCalled();
    expect(onDragEnd, 'a cancelled resize moved the window in the layout file').not.toHaveBeenCalled();
    expect(lastSet(box.w)).toBe(300);
    expect(lastSet(box.h)).toBe(200);
    expect(lastSet(box.x), 'the corner stayed where the cancelled resize left it').toBe(40);
    expect(lastSet(box.y)).toBe(60);
    expect(live.size).toBe(0);
  });
});
