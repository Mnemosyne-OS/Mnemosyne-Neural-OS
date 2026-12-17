// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import FloatingPanel from './FloatingPanel';

beforeEach(() => { localStorage.setItem('mnemo_lang', 'en'); });
afterEach(cleanup);

function show(onBox = vi.fn(), onDock = vi.fn()) {
  render(
    <FloatingPanel title="Layers" box={{ x: 10, y: 10, w: 300, h: 400 }} room={() => ({ w: 1000, h: 800 })}
      onBox={onBox} onDock={onDock}>
      <div>inside</div>
    </FloatingPanel>,
  );
  return { onBox, onDock };
}

describe('FloatingPanel', () => {
  it('moves by its title bar, and hands the box back when the gesture ends', () => {
    const { onBox } = show();
    const bar = screen.getByTestId('floating-panel-bar');
    fireEvent.pointerDown(bar, { button: 0, clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(bar, { clientX: 150, clientY: 130, pointerId: 1 });
    expect(screen.getByTestId('floating-panel').style.left).toBe('60px');
    expect(onBox).not.toHaveBeenCalled();
    fireEvent.pointerUp(bar, { clientX: 150, clientY: 130, pointerId: 1 });
    expect(onBox).toHaveBeenCalledWith({ x: 60, y: 40, w: 300, h: 400 });
  });

  it('sizes by its corner, never smaller than readable', () => {
    const { onBox } = show();
    const corner = screen.getByTestId('floating-panel-corner');
    fireEvent.pointerDown(corner, { button: 0, clientX: 0, clientY: 0, pointerId: 1 });
    fireEvent.pointerMove(corner, { clientX: -1000, clientY: -1000, pointerId: 1 });
    fireEvent.pointerUp(corner, { clientX: -1000, clientY: -1000, pointerId: 1 });
    const box = onBox.mock.calls[0]![0] as { w: number; h: number };
    expect(box.w).toBeGreaterThanOrEqual(220);
    expect(box.h).toBeGreaterThanOrEqual(200);
  });

  it('cannot be dragged out of reach', () => {
    const { onBox } = show();
    const bar = screen.getByTestId('floating-panel-bar');
    fireEvent.pointerDown(bar, { button: 0, clientX: 0, clientY: 0, pointerId: 1 });
    fireEvent.pointerMove(bar, { clientX: 5000, clientY: -5000, pointerId: 1 });
    fireEvent.pointerUp(bar, { pointerId: 1 });
    expect(onBox).toHaveBeenCalledWith({ x: 700, y: 0, w: 300, h: 400 });
  });

  it('goes back into the palette from its title bar', () => {
    const { onDock, onBox } = show();
    fireEvent.click(screen.getByLabelText('Back into the palette'));
    expect(onDock).toHaveBeenCalledTimes(1);
    expect(onBox).not.toHaveBeenCalled();
  });
});

describe('FloatingPanel at rest', () => {
  it('brings a saved box that no longer fits back inside the room, on mount', () => {
    const onBox = vi.fn();
    render(
      <FloatingPanel title="Layers" box={{ x: 1400, y: 900, w: 300, h: 400 }} room={() => ({ w: 800, h: 600 })}
        onBox={onBox} onDock={vi.fn()}>
        <div />
      </FloatingPanel>,
    );
    expect(onBox).toHaveBeenCalledWith({ x: 500, y: 200, w: 300, h: 400 });
  });

  it('leaves a box that fits alone', () => {
    const onBox = vi.fn();
    render(
      <FloatingPanel title="Layers" box={{ x: 10, y: 10, w: 300, h: 400 }} room={() => ({ w: 800, h: 600 })}
        onBox={onBox} onDock={vi.fn()}>
        <div />
      </FloatingPanel>,
    );
    expect(onBox).not.toHaveBeenCalled();
  });
});
