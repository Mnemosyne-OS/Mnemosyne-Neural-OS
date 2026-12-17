// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ToolRail.test.tsx — press runs, hold reveals, and the rail remembers.
 *
 * The interaction Tony asked for in one sentence: "the crop icon that has
 * options, long press shows the others, keep the last one used in quick
 * access". Three ways to get it wrong, all covered here: a long press that
 * ALSO fires the short one on release, a pick that changes the quick tool
 * without running it, and a disabled tool that runs anyway.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import ToolRail from './ToolRail';
import { TOOL_GROUPS, type StudioOp } from './studioTools';
import { LONG_PRESS_MS } from '../../../hooks/useLongPress';

const quickDefaults = (): Record<string, StudioOp> =>
  Object.fromEntries(TOOL_GROUPS.map(g => [g.id, g.variants[0].op]));

function mount(over: Partial<React.ComponentProps<typeof ToolRail>> = {}) {
  const props = {
    quick: quickDefaults(),
    onQuick: vi.fn(),
    onRun: vi.fn(),
    blockedReason: () => '',
    activeOp: null,
    busy: false,
    ...over,
  };
  render(<ToolRail {...props} />);
  return props;
}

beforeEach(() => {
  localStorage.setItem('mnemo_lang', 'en');
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => { vi.useRealTimers(); cleanup(); vi.clearAllMocks(); });

describe('pressing', () => {
  it('runs the remembered variant on a short press', () => {
    const p = mount({ quick: { ...quickDefaults(), frame: 'crop-subject' } });
    const btn = screen.getByTestId('tool-frame');
    fireEvent.pointerDown(btn);
    fireEvent.pointerUp(btn);
    expect(p.onRun).toHaveBeenCalledWith('crop-subject');
  });

  it('opens the group on a long press, and does NOT also run it', () => {
    // The release after a hold must not fire the short press: the menu would
    // open and the old tool would run at the same time.
    const p = mount();
    const btn = screen.getByTestId('tool-cut');
    fireEvent.pointerDown(btn);
    act(() => { vi.advanceTimersByTime(LONG_PRESS_MS + 20); });
    fireEvent.pointerUp(btn);
    expect(screen.getByTestId('tool-menu-cut')).toBeInTheDocument();
    expect(p.onRun).not.toHaveBeenCalled();
  });

  it('remembers what was picked AND runs it', () => {
    const p = mount();
    const btn = screen.getByTestId('tool-cut');
    fireEvent.pointerDown(btn);
    act(() => { vi.advanceTimersByTime(LONG_PRESS_MS + 20); });
    fireEvent.pointerUp(btn);
    fireEvent.click(screen.getByRole('menuitem', { name: /Crop to the subject|subject/i }));
    expect(p.onQuick).toHaveBeenCalledWith('cut', 'crop-subject');
    expect(p.onRun).toHaveBeenCalledWith('crop-subject');
  });

  it('lets a mouse open the group with a right click', () => {
    mount();
    fireEvent.contextMenu(screen.getByTestId('tool-cut'));
    expect(screen.getByTestId('tool-menu-cut')).toBeInTheDocument();
  });

  it('runs nothing on a right click, it only opens the group', () => {
    // Windows fires contextmenu after the release, so a press of any button
    // used to run the quick tool first, then open the menu over its result.
    const p = mount();
    const btn = screen.getByTestId('tool-cut');
    fireEvent.pointerDown(btn, { button: 2 });
    fireEvent.pointerUp(btn, { button: 2 });
    fireEvent.contextMenu(btn);
    expect(screen.getByTestId('tool-menu-cut')).toBeInTheDocument();
    expect(p.onRun).not.toHaveBeenCalled();
  });
});

describe('refusing', () => {
  it('greys a blocked tool and says why in the tooltip', () => {
    const p = mount({ blockedReason: () => 'Pick a plane first' });
    const btn = screen.getByTestId('tool-frame') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    // A greyed button with no reason is indistinguishable from a broken one.
    expect(btn.title).toContain('Pick a plane first');
    fireEvent.pointerDown(btn);
    fireEvent.pointerUp(btn);
    expect(p.onRun).not.toHaveBeenCalled();
  });

  it('still opens the group of a blocked tool on a held press', () => {
    // The group is the way to a variant that CAN run: the remembered
    // "variation" refused for want of a route, "duplicate" beside it free.
    const p = mount({
      quick: { ...quickDefaults(), more: 'variation' },
      blockedReason: op => (op === 'variation' ? 'No route can draw' : ''),
    });
    const btn = screen.getByTestId('tool-more') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    fireEvent.pointerDown(btn);
    act(() => { vi.advanceTimersByTime(LONG_PRESS_MS + 20); });
    fireEvent.pointerUp(btn);
    expect(screen.getByTestId('tool-menu-more')).toBeInTheDocument();
    expect(p.onRun).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('menuitem', { name: /Duplicate/i }));
    expect(p.onRun).toHaveBeenCalledWith('duplicate');
  });

  it('runs nothing while a job is in flight', () => {
    const p = mount({ busy: true });
    const btn = screen.getByTestId('tool-frame');
    fireEvent.pointerDown(btn);
    fireEvent.pointerUp(btn);
    expect(p.onRun).not.toHaveBeenCalled();
  });

  it('cancels the hold when the finger leaves the button', () => {
    // Sliding off is how a press is taken back; the menu must not appear later.
    mount();
    const btn = screen.getByTestId('tool-cut');
    fireEvent.pointerDown(btn);
    fireEvent.pointerLeave(btn);
    act(() => { vi.advanceTimersByTime(LONG_PRESS_MS + 50); });
    expect(screen.queryByTestId('tool-menu-cut')).not.toBeInTheDocument();
  });
});

describe('dismissing the open menu', () => {
  // 🪤 The pan surface calls preventDefault() on its own pointerdown, which
  // suppresses the synthetic mousedown — a bare click on the board must still
  // close the menu, or it is stuck open until a variant is picked.
  it('closes on a pointerdown outside the rail', () => {
    mount();
    fireEvent.contextMenu(screen.getByTestId('tool-cut'));
    expect(screen.getByTestId('tool-menu-cut')).toBeInTheDocument();

    fireEvent.pointerDown(document.body);
    expect(screen.queryByTestId('tool-menu-cut')).not.toBeInTheDocument();
  });

  it('closes on Escape', () => {
    mount();
    fireEvent.contextMenu(screen.getByTestId('tool-cut'));
    expect(screen.getByTestId('tool-menu-cut')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('tool-menu-cut')).not.toBeInTheDocument();
  });

  it('does not close on a pointerdown on the rail itself', () => {
    // The trigger is part of "inside" — otherwise the very click that opens
    // the menu would be read as the click that dismisses it.
    mount();
    fireEvent.contextMenu(screen.getByTestId('tool-cut'));
    expect(screen.getByTestId('tool-menu-cut')).toBeInTheDocument();

    fireEvent.pointerDown(screen.getByTestId('tool-rail'));
    expect(screen.getByTestId('tool-menu-cut')).toBeInTheDocument();
  });
});
