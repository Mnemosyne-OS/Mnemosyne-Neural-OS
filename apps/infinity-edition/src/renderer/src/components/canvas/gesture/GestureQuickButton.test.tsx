// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureQuickButton — shown only on request, and it draws what main answered.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import GestureQuickButton from './GestureQuickButton';

const BASE = {
  enabled: false, cameraId: null, sensitivity: 1,
  assignments: { recenter: 'twoHand', desktopSwitch: 'twoHand', select: 'pinch' },
  calibration: null, quickButton: true,
} as const;

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(window.mnemo.gesture.set).mockClear();
  vi.mocked(window.mnemo.gesture.get).mockResolvedValue({ success: true, data: { ...BASE } as GestureSettings });
  vi.mocked(window.mnemo.gesture.set).mockImplementation(async (s: GestureSettings) => ({ success: true, data: s }));
});

describe('GestureQuickButton', () => {
  it('renders nothing while the option is off', async () => {
    vi.mocked(window.mnemo.gesture.get).mockResolvedValue({ success: true, data: { ...BASE, quickButton: false } as GestureSettings });
    render(<GestureQuickButton />);
    await waitFor(() => expect(window.mnemo.gesture.get).toHaveBeenCalled());
    expect(screen.queryByTestId('gesture-quick-button')).toBeNull();
  });

  it('a press writes enabled through gesture:set, keeping every other field', async () => {
    render(<GestureQuickButton />);
    const btn = await screen.findByTestId('gesture-quick-button');
    expect(btn.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(btn);
    await waitFor(() => expect(btn.getAttribute('aria-checked')).toBe('true'));
    expect(window.mnemo.gesture.set).toHaveBeenCalledWith({ ...BASE, enabled: true });
  });

  it('a refusal shows the state main says is in force, and says it was not saved', async () => {
    vi.mocked(window.mnemo.gesture.set).mockResolvedValue({ success: false, error: 'disk', data: { ...BASE, enabled: false } as GestureSettings });
    render(<GestureQuickButton />);
    const btn = await screen.findByTestId('gesture-quick-button');
    fireEvent.click(btn);
    await screen.findByTestId('gesture-quick-failed');
    expect(btn.getAttribute('aria-checked')).toBe('false');
  });

  it('a drag moves the button, keeps the spot, and does not toggle', async () => {
    render(<GestureQuickButton />);
    const btn = await screen.findByTestId('gesture-quick-button');
    fireEvent.pointerDown(btn, { button: 0, pointerId: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(btn, { pointerId: 1, clientX: 60, clientY: 140 });
    fireEvent.pointerUp(btn, { pointerId: 1, clientX: 60, clientY: 140 });
    fireEvent.click(btn);
    expect(window.mnemo.gesture.set).not.toHaveBeenCalled();
    expect(btn.getAttribute('aria-checked')).toBe('false');
    expect(window.localStorage.getItem('mnemo:gesture-quick-button-pos')).not.toBeNull();
    // The next plain click toggles again.
    fireEvent.click(btn);
    await waitFor(() => expect(window.mnemo.gesture.set).toHaveBeenCalledTimes(1));
  });

  it('a press that barely moves is still a click', async () => {
    render(<GestureQuickButton />);
    const btn = await screen.findByTestId('gesture-quick-button');
    fireEvent.pointerDown(btn, { button: 0, pointerId: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(btn, { pointerId: 1, clientX: 102, clientY: 101 });
    fireEvent.pointerUp(btn, { pointerId: 1, clientX: 102, clientY: 101 });
    fireEvent.click(btn);
    await waitFor(() => expect(window.mnemo.gesture.set).toHaveBeenCalledTimes(1));
    expect(window.localStorage.getItem('mnemo:gesture-quick-button-pos')).toBeNull();
  });

  it('a drag whose closing click never came does not swallow the next real click', async () => {
    render(<GestureQuickButton />);
    const btn = await screen.findByTestId('gesture-quick-button');
    fireEvent.pointerDown(btn, { button: 0, pointerId: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(btn, { pointerId: 1, clientX: 60, clientY: 140 });
    fireEvent.pointerUp(btn, { pointerId: 1, clientX: 60, clientY: 140 });
    // No click after this drag. The next press is a plain click.
    fireEvent.pointerDown(btn, { button: 0, pointerId: 2, clientX: 60, clientY: 140 });
    fireEvent.pointerUp(btn, { pointerId: 2, clientX: 60, clientY: 140 });
    fireEvent.click(btn);
    await waitFor(() => expect(window.mnemo.gesture.set).toHaveBeenCalledTimes(1));
  });
});

describe('the default spot and the rail (mutant X16)', () => {
  afterEach(() => window.localStorage.removeItem('mnemo_nav_side'));

  it('sits further left when the rail is docked on the right', async () => {
    window.localStorage.setItem('mnemo_nav_side', 'right');
    const { unmount } = render(<GestureQuickButton />);
    const btn = await screen.findByTestId('gesture-quick-button');
    const right = Number.parseFloat((btn.closest('[data-testid="gesture-quick-anchor"]') as HTMLElement).style.right);
    unmount();
    window.localStorage.setItem('mnemo_nav_side', 'left');
    render(<GestureQuickButton />);
    const btn2 = await screen.findByTestId('gesture-quick-button');
    const right2 = Number.parseFloat((btn2.closest('[data-testid="gesture-quick-anchor"]') as HTMLElement).style.right);
    expect(right - right2).toBe(52);
  });
});
