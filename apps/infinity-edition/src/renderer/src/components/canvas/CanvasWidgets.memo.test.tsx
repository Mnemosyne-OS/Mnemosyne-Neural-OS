// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CanvasWidgets.memo.test.tsx — the widget layer must skip renders it cannot see.
 *
 * The canvas controller re-renders for plenty of things the open windows have no
 * stake in: a guide line appearing during a drag, the voice assistant opening, a
 * keybinding reload. Before the memo, each of those walked through every visible
 * widget — the Neural Map's three.js scene included.
 *
 * `getOthers` is the probe: CanvasWidgets calls it exactly once per rendered
 * widget, so its call count IS the layer's render count.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { createRef, useState } from 'react';
import CanvasWidgets, { type WidgetState } from './CanvasWidgets';

const TODO: WidgetState = { id: 'todo', x: 10, y: 10, w: 350, h: 460, visible: true, zIndex: 1 };
const ONE_VISIBLE: WidgetState[] = [TODO];

function mount(widgets: WidgetState[] = ONE_VISIBLE) {
  const getOthers = vi.fn(() => []);
  const props = {
    widgets,
    deferredMounts: new Set<string>() as ReadonlySet<string>,
    activeWidgetId: null as string | null,
    soloWidgetId: null as string | null,
    canvasRef: createRef<HTMLDivElement>(),
    onReset: vi.fn(),
    spawnChat: vi.fn(),
    bringToFront: vi.fn(),
    closeWidget: vi.fn(),
    clearFocusedNode: vi.fn(),
    updatePosition: vi.fn(),
    updateSize: vi.fn(),
    showGuides: vi.fn(),
    onWidgetModeChange: vi.fn(),
    getOthers,
    worldKey: 'main',
  };
  let bump: (() => void) | null = null;
  function Parent() {
    const [, setN] = useState(0);
    bump = () => setN(n => n + 1);
    return <CanvasWidgets {...props} />;
  }
  const utils = render(<Parent />);
  return { getOthers, props, bump: () => act(() => bump?.()), ...utils };
}

beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => { cleanup(); });

describe('CanvasWidgets — memoisation', () => {
  it('is a memo component, so an unchanged parent render stops at its boundary', () => {
    expect((CanvasWidgets as unknown as { $$typeof: symbol }).$$typeof)
      .toBe(Symbol.for('react.memo'));
  });

  it('🚨 does not re-render when the controller re-renders with the same props', () => {
    const { getOthers, bump } = mount();
    expect(getOthers).toHaveBeenCalledTimes(1);   // the mount

    bump();
    bump();
    bump();

    // Three controller renders, zero widget-layer renders. Before the memo this
    // was three full passes over every open window.
    expect(getOthers).toHaveBeenCalledTimes(1);
  });

  it('still re-renders when something it actually shows changes', () => {
    const getOthers = vi.fn(() => []);
    const base = {
      deferredMounts: new Set<string>() as ReadonlySet<string>,
      activeWidgetId: null as string | null,
      soloWidgetId: null as string | null,
      canvasRef: createRef<HTMLDivElement>(),
      onReset: vi.fn(), spawnChat: vi.fn(), bringToFront: vi.fn(),
      closeWidget: vi.fn(), clearFocusedNode: vi.fn(), updatePosition: vi.fn(), updateSize: vi.fn(),
      showGuides: vi.fn(), onWidgetModeChange: vi.fn(), getOthers,
      worldKey: 'main',
    };
    const { rerender } = render(<CanvasWidgets {...base} widgets={ONE_VISIBLE} />);
    expect(getOthers).toHaveBeenCalledTimes(1);

    // A window moved: a new widgets array, so the layer must render again.
    rerender(<CanvasWidgets {...base} widgets={[{ ...TODO, x: 300 }]} />);
    expect(getOthers).toHaveBeenCalledTimes(2);

    // The focused window changed: the shells read it, so it must render too.
    rerender(
      <CanvasWidgets {...base} widgets={[{ ...TODO, x: 300 }]} activeWidgetId="todo" />,
    );
    expect(getOthers).toHaveBeenCalledTimes(3);
  });

  it('renders nothing, and calls nothing, for a board with no visible window', () => {
    const { getOthers } = mount([{ ...TODO, visible: false }]);
    expect(getOthers).not.toHaveBeenCalled();
  });
});
