// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * jsdom never moves the focus into a frame on a click, so `activeElement` and
 * `userActivation` are driven by hand here. What Chromium really does was
 * measured in a scratch page (see the header of useFrameFocusRaise.ts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { FRAME_FOCUS_POLL_MS, frameToRaise, frameWidgetId, useFrameFocusRaise } from './useFrameFocusRaise';

function windowWithFrame(id: string): HTMLIFrameElement {
  const shell = document.createElement('div');
  shell.setAttribute('data-widget-id', id);
  const frame = document.createElement('iframe');
  shell.appendChild(frame);
  document.body.appendChild(shell);
  return frame;
}

describe('frameWidgetId / frameToRaise', () => {
  afterEach(() => { document.body.innerHTML = ''; });

  it('names the window holding a frame, and nothing else', () => {
    const frame = windowWithFrame('radio');
    expect(frameWidgetId(frame)).toBe('radio');
    expect(frameWidgetId(frame.parentElement)).toBeNull();
    expect(frameWidgetId(null)).toBeNull();
    const loose = document.createElement('iframe');
    document.body.appendChild(loose);
    expect(frameWidgetId(loose)).toBeNull();
  });

  it('raises on a transition after a gesture only', () => {
    const a = windowWithFrame('a');
    const b = windowWithFrame('b');
    expect(frameToRaise(a, null, true)).toBe('a');
    expect(frameToRaise(b, a, true)).toBe('b');
    expect(frameToRaise(a, a, true)).toBeNull();
    expect(frameToRaise(a, null, false)).toBeNull();
  });
});

describe('useFrameFocusRaise', () => {
  let active: Element | null = null;
  let gesture = true;

  beforeEach(() => {
    vi.useFakeTimers();
    active = null;
    gesture = true;
    vi.spyOn(document, 'activeElement', 'get').mockImplementation(() => active ?? document.body);
    Object.defineProperty(navigator, 'userActivation', {
      configurable: true,
      get: () => ({ isActive: gesture }),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete (navigator as unknown as Record<string, unknown>).userActivation;
    document.body.innerHTML = '';
  });

  const focusFrame = (frame: Element) => {
    active = frame;
    window.dispatchEvent(new Event('blur'));
    vi.advanceTimersByTime(0);
  };

  it('raises the window of a frame clicked from the board', () => {
    const frame = windowWithFrame('radio');
    const raise = vi.fn();
    renderHook(() => useFrameFocusRaise(raise));
    focusFrame(frame);
    expect(raise).toHaveBeenCalledWith('radio');
  });

  it('raises the second frame when the focus goes frame to frame (no event)', () => {
    const a = windowWithFrame('hermes');
    const b = windowWithFrame('radio');
    const raise = vi.fn();
    renderHook(() => useFrameFocusRaise(raise));
    focusFrame(a);
    active = b;
    vi.advanceTimersByTime(FRAME_FOCUS_POLL_MS);
    expect(raise.mock.calls.map(c => c[0])).toEqual(['hermes', 'radio']);
  });

  it('does not raise again while the same frame keeps the focus', () => {
    const frame = windowWithFrame('radio');
    const raise = vi.fn();
    renderHook(() => useFrameFocusRaise(raise));
    focusFrame(frame);
    vi.advanceTimersByTime(FRAME_FOCUS_POLL_MS * 5);
    expect(raise).toHaveBeenCalledTimes(1);
  });

  it('a board press takes the focus back, so the same frame raises again', () => {
    const frame = windowWithFrame('radio');
    const blur = vi.spyOn(frame, 'blur').mockImplementation(() => { active = null; });
    const raise = vi.fn();
    renderHook(() => useFrameFocusRaise(raise));
    focusFrame(frame);
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(blur).toHaveBeenCalledTimes(1);
    focusFrame(frame);
    expect(raise).toHaveBeenCalledTimes(2);
  });

  it('a frame that focuses itself without a gesture waits for the press', () => {
    const frame = windowWithFrame('hermes');
    const raise = vi.fn();
    renderHook(() => useFrameFocusRaise(raise));
    gesture = false;
    focusFrame(frame);
    vi.advanceTimersByTime(FRAME_FOCUS_POLL_MS * 3);
    expect(raise).not.toHaveBeenCalled();
    gesture = true;
    vi.advanceTimersByTime(FRAME_FOCUS_POLL_MS);
    expect(raise).toHaveBeenCalledWith('hermes');
  });

  it('stops listening once unmounted', () => {
    const frame = windowWithFrame('radio');
    const raise = vi.fn();
    const { unmount } = renderHook(() => useFrameFocusRaise(raise));
    unmount();
    focusFrame(frame);
    expect(raise).not.toHaveBeenCalled();
  });
});
