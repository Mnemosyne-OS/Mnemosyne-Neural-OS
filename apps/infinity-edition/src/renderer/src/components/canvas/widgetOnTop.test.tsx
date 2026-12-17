// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * widgetOnTop — « keep this window on top » from inside a window (doc 156
 * lot 2). Pinned: the request flips the window's flag AND marks the layout
 * dirty (or the choice is gone at the next boot); a request that is not one is
 * ignored; the canvas publishes the real state and a menu follows it.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import WidgetOnTopBridge from './WidgetOnTopBridge';
import { requestWidgetOnTop, useWidgetOnTop, WIDGET_ON_TOP_EVENT } from './widgetOnTop';
import type { WidgetState } from './CanvasWidgets';

const W = (id: string): WidgetState => ({ id, x: 0, y: 0, w: 100, h: 100, visible: true, zIndex: 1 });

function Host({ markDirty, seen }: { markDirty: () => void; seen: (w: WidgetState[]) => void }) {
  const [widgets, setWidgets] = useState<WidgetState[]>([W('chat'), W('notes')]);
  seen(widgets);
  return <WidgetOnTopBridge widgets={widgets} setWidgets={setWidgets} markDirty={markDirty} />;
}

describe('WidgetOnTopBridge', () => {
  it('keeps the asked window on top, marks the layout dirty, and lets it go again', () => {
    const markDirty = vi.fn();
    let last: WidgetState[] = [];
    render(<Host markDirty={markDirty} seen={w => { last = w; }} />);
    act(() => requestWidgetOnTop('chat', true));
    expect(last.find(w => w.id === 'chat')?.onTop).toBe(true);
    expect(last.find(w => w.id === 'notes')?.onTop).toBeUndefined();
    expect(markDirty).toHaveBeenCalledTimes(1);
    act(() => requestWidgetOnTop('chat', false));
    expect(last.find(w => w.id === 'chat')?.onTop).toBeUndefined();
  });

  it('ignores a request that is not one', () => {
    const markDirty = vi.fn();
    render(<Host markDirty={markDirty} seen={() => {}} />);
    act(() => { window.dispatchEvent(new CustomEvent(WIDGET_ON_TOP_EVENT, { detail: { id: 'chat', onTop: 'yes' } })); });
    act(() => { window.dispatchEvent(new CustomEvent(WIDGET_ON_TOP_EVENT, { detail: null })); });
    expect(markDirty).not.toHaveBeenCalled();
  });

  it('publishes the real state, and a menu follows it', () => {
    render(<Host markDirty={() => {}} seen={() => {}} />);
    const { result } = renderHook(() => useWidgetOnTop('chat'));
    expect(result.current).toBe(false);
    act(() => requestWidgetOnTop('chat', true));
    expect(result.current).toBe(true);
  });
});
