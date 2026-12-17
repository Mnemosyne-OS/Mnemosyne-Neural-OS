// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NeuralNodePanels — the single gesture slot, third site of one defect.
 *
 * `onHeaderDown` puts its "stop listening" closure in ONE ref. A second press
 * before the first release overwrote the slot, and the first gesture's
 * `pointermove` and `pointerup` stayed on `window` with nothing left holding a
 * reference to them. The unmount effect above can only call whatever the one
 * slot holds by then, so the orphan outlives the panel it belonged to.
 *
 * Two fingers on a title bar is an ordinary touch gesture, and a missed
 * `pointerup` (the pointer leaving the window, another element capturing it)
 * has exactly the same shape on a mouse.
 *
 * 🪤 What is asserted here is the COUNT of live `pointermove` handlers, not a
 * position on screen. A stranded listener has no other visible signature until
 * something later makes it fire — and its `move` reads a shared `dragRef` that
 * the release nulls, so the panel does not visibly run away on the very next
 * mouse move. It waits for the press after that. The count is the honest
 * measurement; the drift it causes is not reproducible in one clean assertion.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/react';
import NeuralNodePanels, { type NodePanelData } from './NeuralNodePanels';

const REAL_ADD = window.addEventListener;
const REAL_REMOVE = window.removeEventListener;

/** Every `pointermove` handler currently registered on `window`. */
let live: Set<unknown>;

beforeEach(() => {
  live = new Set();
  window.addEventListener = function (type: string, fn: unknown, opts?: unknown) {
    if (type === 'pointermove') live.add(fn);
    return (REAL_ADD as (t: string, f: unknown, o?: unknown) => void).call(window, type, fn, opts);
  } as typeof window.addEventListener;
  window.removeEventListener = function (type: string, fn: unknown, opts?: unknown) {
    if (type === 'pointermove') live.delete(fn);
    return (REAL_REMOVE as (t: string, f: unknown, o?: unknown) => void).call(window, type, fn, opts);
  } as typeof window.removeEventListener;
});

afterEach(() => {
  window.addEventListener = REAL_ADD;
  window.removeEventListener = REAL_REMOVE;
  cleanup();
});

const panel = (key: string): NodePanelData => ({
  key,
  nodeId: 1,
  vaultId: 'C:/vaults/notes',
  title: 'A chronicle',
  spineType: 'note',
  vaultName: 'Notes',
  x: 100, y: 80, z: 10,
  loading: false,
  content: 'body',
});

const labels = { loading: 'Loading', error: 'Error', empty: 'Empty', close: 'Close' };

function mount(keys = ['p1']) {
  return render(
    <NeuralNodePanels
      panels={keys.map(panel)}
      onClose={() => {}}
      onFocus={() => {}}
      labels={labels}
    />,
  );
}

/** The drag handles: each panel's header is the one element with cursor grab. */
function headers(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>('div')].filter(el => el.style.cursor === 'grab');
}

describe('NeuralNodePanels — the gesture slot', () => {
  it('mounts with a drag handle and no window listener of its own', () => {
    const { container } = mount();
    expect(headers(container)).toHaveLength(1);
    expect(live.size).toBe(0);
  });

  it('listens while a drag runs and stops when the pointer is released', () => {
    const { container } = mount();
    const [header] = headers(container);

    fireEvent.pointerDown(header!, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    expect(live.size).toBe(1);

    fireEvent.pointerUp(window, { clientX: 20, clientY: 20, pointerId: 1 });
    expect(live.size).toBe(0);
  });

  it('does NOT strand the first drag when the same header is pressed twice', () => {
    // The regression: the second press took the only cleanup slot, so the
    // FIRST gesture's pointermove was left on window with nothing able to
    // remove it.
    //
    // 🪤 It has to be the SAME header. Each NodePanel is its own component with
    // its own ref, so two panels have two slots and cannot collide — a test
    // written across two headers passes with the bug still in place. The way a
    // person reaches this is one panel and a pointerup that never arrived: the
    // cursor left the window, or a cartridge iframe swallowed the release.
    const { container } = mount();
    const [header] = headers(container);

    fireEvent.pointerDown(header!, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerDown(header!, { button: 0, clientX: 40, clientY: 40, pointerId: 2 });
    fireEvent.pointerUp(window, { clientX: 50, clientY: 50, pointerId: 2 });

    expect(live.size, 'a stranded pointermove drags the panel for the session').toBe(0);
  });

  it('leaves nothing behind when the panel is unmounted mid-drag', () => {
    const { container, unmount } = mount();
    const [header] = headers(container);

    fireEvent.pointerDown(header!, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    expect(live.size).toBe(1);
    unmount();

    expect(live.size).toBe(0);
  });

  it('leaves nothing behind when unmounted after two overlapping presses', () => {
    // The worst shape: the unmount effect can only call ONE slot, so an orphan
    // outlives the panel it belonged to and writes into a dead closure.
    const { container, unmount } = mount();
    const [header] = headers(container);

    fireEvent.pointerDown(header!, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerDown(header!, { button: 0, clientX: 40, clientY: 40, pointerId: 2 });
    unmount();

    expect(live.size).toBe(0);
  });
});
