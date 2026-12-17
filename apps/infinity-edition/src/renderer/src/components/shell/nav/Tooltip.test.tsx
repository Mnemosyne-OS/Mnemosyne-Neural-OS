// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Tooltip.test.tsx — the bubble opens towards the room, and a rail docked on
 * the right edge no longer sends its label off-screen.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { pickTooltipSide, useRailTooltip, railTooltipSide } from './Tooltip';

describe('pickTooltipSide', () => {
  it('a forced side is kept', () => {
    expect(pickTooltipSide('left', { left: 0, right: 40 }, 1000)).toBe('left');
    expect(pickTooltipSide('right', { left: 960, right: 1000 }, 1000)).toBe('right');
  });

  it('auto opens towards the side with more room', () => {
    expect(pickTooltipSide('auto', { left: 0, right: 40 }, 1000)).toBe('right');
    // A rail on the RIGHT edge: opening right would leave the screen.
    expect(pickTooltipSide('auto', { left: 960, right: 1000 }, 1000)).toBe('left');
  });
});

describe('pickTooltipSide — the axis, not only the side', () => {
  // A bubble that opens sideways is right for a COLUMN of icons. On the ROW of
  // a top/bottom rail it is laid straight across the next buttons in the bar,
  // so the label covers the icons it is there to explain (field 2026-09-15).
  const rect = (top: number, bottom: number) => ({ left: 400, right: 440, top, bottom });

  it('auto-y opens upwards for a rail on the BOTTOM edge', () => {
    expect(pickTooltipSide('auto-y', rect(740, 780), 1280, 800)).toBe('top');
  });

  it('auto-y opens downwards for a rail on the TOP edge', () => {
    expect(pickTooltipSide('auto-y', rect(8, 48), 1280, 800)).toBe('bottom');
  });

  it('auto-y with no viewport height opens upwards rather than guessing', () => {
    // Every rail in this app has room above it; inventing a comparison from a
    // height nobody passed would be the fabricated number, not a default.
    expect(pickTooltipSide('auto-y', { left: 400, right: 440 }, 1280)).toBe('top');
  });

  it('a forced vertical side is kept', () => {
    expect(pickTooltipSide('top', rect(8, 48), 1280, 800)).toBe('top');
    expect(pickTooltipSide('bottom', rect(740, 780), 1280, 800)).toBe('bottom');
  });

  it('auto still answers horizontally — the old call sites are untouched', () => {
    expect(pickTooltipSide('auto', rect(740, 780), 1280, 800)).toBe('right');
  });
});

describe('railTooltipSide — the rail answers for its own buttons', () => {
  afterEach(() => { localStorage.removeItem('mnemo_nav_side'); });

  it('a COLUMN rail opens its bubbles sideways', () => {
    localStorage.setItem('mnemo_nav_side', 'left');
    expect(railTooltipSide()).toBe('auto');
    localStorage.setItem('mnemo_nav_side', 'right');
    expect(railTooltipSide()).toBe('auto');
  });

  it('a ROW rail opens them along the other axis', () => {
    localStorage.setItem('mnemo_nav_side', 'bottom');
    expect(railTooltipSide()).toBe('auto-y');
    localStorage.setItem('mnemo_nav_side', 'top');
    expect(railTooltipSide()).toBe('auto-y');
  });

  it('an unset preference is the shipped default, a left column', () => {
    expect(railTooltipSide()).toBe('auto');
  });
});

function Rail({ side }: { side?: 'auto' | 'auto-y' | 'left' | 'right' }) {
  const tip = useRailTooltip(side);
  return (
    <>
      <button
        data-testid="btn"
        onMouseEnter={e => tip.show(e, 'Réglages')}
        onMouseLeave={tip.hide}
      >
        x
      </button>
      {tip.node}
    </>
  );
}

/** One tooltip for buttons that come and go, as a settings page holds one for its whole list. */
function Parent({ shown }: { shown: boolean }) {
  const tip = useRailTooltip('auto');
  return (
    <>
      {shown && <button data-testid="btn" onMouseEnter={e => tip.show(e, 'Réglages')}>x</button>}
      {tip.node}
    </>
  );
}

describe('useRailTooltip', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('a button against the right edge gets a bubble anchored by its right side', () => {
    vi.useFakeTimers();
    Object.defineProperty(window, 'innerWidth', { value: 1000, configurable: true });
    render(<Rail />);
    const btn = screen.getByTestId('btn');
    btn.getBoundingClientRect = () => ({ left: 960, right: 1000, top: 100, bottom: 130, height: 30, width: 40, x: 960, y: 100, toJSON: () => ({}) });
    fireEvent.mouseEnter(btn);
    act(() => { vi.advanceTimersByTime(300); });
    const bubble = screen.getByRole('tooltip');
    expect(bubble.style.left).toBe('950px');
    expect(bubble.style.transform).toContain('translateX(-100%)');
  });

  it('places the bubble from the box the button has when it shows, not when the pointer came in', () => {
    // A dock icon swells under the pointer during the 300 ms wait (doc 59
    // §8.1): placed from its rest box, the bubble touched the swollen icon.
    vi.useFakeTimers();
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    render(<Rail side="auto-y" />);
    const btn = screen.getByTestId('btn');
    btn.getBoundingClientRect = () => ({ left: 400, right: 436, top: 750, bottom: 786, height: 36, width: 36, x: 400, y: 750, toJSON: () => ({}) });
    fireEvent.mouseEnter(btn);
    // Swollen to x1.35 about its centre: 48.6 px, top at 743.7.
    btn.getBoundingClientRect = () => ({ left: 393.7, right: 442.3, top: 743.7, bottom: 792.3, height: 48.6, width: 48.6, x: 393.7, y: 743.7, toJSON: () => ({}) });
    act(() => { vi.advanceTimersByTime(300); });
    expect(parseFloat(screen.getByRole('tooltip').style.top)).toBeCloseTo(733.7, 5);
  });

  it('shows nothing for a button that left the page before its bubble was due', () => {
    // The hook lives in the parent, so its timer outlives the button: measured
    // then, a detached button reports a 0 x 0 box at the window's corner.
    vi.useFakeTimers();
    const { rerender } = render(<Parent shown />);
    fireEvent.mouseEnter(screen.getByTestId('btn'));
    rerender(<Parent shown={false} />);
    act(() => { vi.advanceTimersByTime(300); });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('a bubble above a horizontal rail is centred on the button, not beside it', () => {
    vi.useFakeTimers();
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    render(<Rail side="auto-y" />);
    const btn = screen.getByTestId('btn');
    btn.getBoundingClientRect = () => ({ left: 400, right: 440, top: 750, bottom: 786, height: 36, width: 40, x: 400, y: 750, toJSON: () => ({}) });
    fireEvent.mouseEnter(btn);
    act(() => { vi.advanceTimersByTime(300); });
    const bubble = screen.getByRole('tooltip');
    // Centred on the button (420) and anchored by its own bottom edge, 10px above it.
    expect(bubble.style.left).toBe('420px');
    expect(bubble.style.top).toBe('740px');
    expect(bubble.style.transform).toContain('translateX(-50%)');
    expect(bubble.style.transform).toContain('translateY(-100%)');
  });

  it('a button against the left edge opens to the right, as before', () => {
    vi.useFakeTimers();
    Object.defineProperty(window, 'innerWidth', { value: 1000, configurable: true });
    render(<Rail />);
    const btn = screen.getByTestId('btn');
    btn.getBoundingClientRect = () => ({ left: 0, right: 40, top: 100, bottom: 130, height: 30, width: 40, x: 0, y: 100, toJSON: () => ({}) });
    fireEvent.mouseEnter(btn);
    act(() => { vi.advanceTimersByTime(300); });
    const bubble = screen.getByRole('tooltip');
    expect(bubble.style.left).toBe('50px');
    expect(bubble.style.transform).not.toContain('translateX');
  });
});
