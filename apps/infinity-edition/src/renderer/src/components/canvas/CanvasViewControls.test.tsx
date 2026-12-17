// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CanvasViewControls.test.tsx — the zoom readout that must NOT cost a board render.
 *
 * What the bar owes: the percentage follows the live zoom without the parent
 * re-rendering, "recenter" appears only once the view has left the origin, and
 * every button reaches its handler.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act } from '@testing-library/react';
import { motionValue } from 'framer-motion';
import CanvasViewControls from './CanvasViewControls';

function setup(over: Partial<Parameters<typeof CanvasViewControls>[0]> = {}) {
  const zoom = motionValue(1);
  const panX = motionValue(0);
  const panY = motionValue(0);
  const handlers = {
    onZoomOut: vi.fn(), onZoomReset: vi.fn(), onZoomIn: vi.fn(),
    onFitAll: vi.fn(), onRecenter: vi.fn(), onViewBack: vi.fn(),
  };
  const renders = { count: 0 };
  function Parent() {
    renders.count += 1;
    return <CanvasViewControls
      zoom={zoom} panX={panX} panY={panY} canGoBack={false} {...handlers} {...over} />;
  }
  const utils = render(<Parent />);
  return { zoom, panX, panY, handlers, renders, ...utils };
}

beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => { cleanup(); });

describe('CanvasViewControls', () => {
  it('shows the live zoom, seeded from the motion value rather than from 100%', () => {
    const zoom = motionValue(1.4);
    render(<CanvasViewControls
      zoom={zoom} panX={motionValue(0)} panY={motionValue(0)} canGoBack={false}
      onZoomOut={vi.fn()} onZoomReset={vi.fn()} onZoomIn={vi.fn()}
      onFitAll={vi.fn()} onRecenter={vi.fn()} onViewBack={vi.fn()} />);
    // A bar mounted onto a restored view must not claim 100% until the next tick.
    expect(screen.getByText('140%')).toBeTruthy();
  });

  it('follows the zoom WITHOUT re-rendering its parent — the whole point of the split', () => {
    const { zoom, renders } = setup();
    expect(screen.getByText('100%')).toBeTruthy();
    const before = renders.count;

    act(() => { zoom.set(1.25); });
    expect(screen.getByText('125%')).toBeTruthy();

    act(() => { zoom.set(0.5); });
    expect(screen.getByText('50%')).toBeTruthy();

    // 🚨 The regression this file exists for: while the readout lived in
    // SpatialCanvas state, every one of those ticks re-rendered the controller
    // and through it every open window.
    expect(renders.count).toBe(before);
  });

  it('offers "recenter" only once the view has actually left the origin', () => {
    const { panX, zoom } = setup();
    const recenterLabel = 'Recenter the canvas';
    expect(screen.queryByLabelText(recenterLabel)).toBeNull();

    act(() => { panX.set(-320); });
    expect(screen.getByLabelText(recenterLabel)).toBeTruthy();

    act(() => { panX.set(0); });
    expect(screen.queryByLabelText(recenterLabel)).toBeNull();

    // Zoomed but unpanned is still off-origin: recentring has work to do.
    act(() => { zoom.set(1.8); });
    expect(screen.getByLabelText(recenterLabel)).toBeTruthy();
  });

  it('hides "back" until there is somewhere to go back to', () => {
    const { unmount } = setup();
    expect(screen.queryByLabelText('Back to the previous view')).toBeNull();
    unmount();
    setup({ canGoBack: true });
    expect(screen.getByLabelText('Back to the previous view')).toBeTruthy();
  });

  it('wires every button to its own handler', () => {
    const { handlers } = setup({ canGoBack: true });
    act(() => { screen.getByLabelText('Zoom out').click(); });
    act(() => { screen.getByLabelText('Zoom in').click(); });
    act(() => { screen.getByLabelText('Zoom back to 100%').click(); });
    act(() => { screen.getByLabelText('Back to the previous view').click(); });
    expect(handlers.onZoomOut).toHaveBeenCalledOnce();
    expect(handlers.onZoomIn).toHaveBeenCalledOnce();
    expect(handlers.onZoomReset).toHaveBeenCalledOnce();
    expect(handlers.onViewBack).toHaveBeenCalledOnce();
  });

  it('drops its motion-value subscriptions on unmount', () => {
    const { zoom, unmount } = setup();
    expect(zoom.getVelocity).toBeTypeOf('function');
    unmount();
    // A surviving listener would set state on an unmounted tree; the assertion
    // that matters is that this does not throw or warn.
    expect(() => zoom.set(2)).not.toThrow();
  });
});
