// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import ZoomHint from './ZoomHint';
import { notePress, isCutOff, BURST_PRESSES, DISMISS_GRACE_MS, ZOOM_HINT_OFF_KEY } from './zoomHintModel';

describe('notePress', () => {
  it('needs BURST_PRESSES presses close together in space and time', () => {
    let h: ReturnType<typeof notePress>['history'] = [];
    for (let i = 0; i < BURST_PRESSES - 1; i++) {
      const r = notePress(h, { t: i * 200, x: 100, y: 100 });
      expect(r.burst).toBe(false);
      h = r.history;
    }
    expect(notePress(h, { t: 1000, x: 105, y: 98 }).burst).toBe(true);
  });

  it('ignores presses far apart on screen', () => {
    let h: ReturnType<typeof notePress>['history'] = [];
    let burst = false;
    for (let i = 0; i < BURST_PRESSES + 2; i++) {
      const r = notePress(h, { t: i * 100, x: i * 300, y: 100 });
      burst ||= r.burst;
      h = r.history;
    }
    expect(burst).toBe(false);
  });

  it('ignores presses spread out in time', () => {
    let h: ReturnType<typeof notePress>['history'] = [];
    let burst = false;
    for (let i = 0; i < BURST_PRESSES + 2; i++) {
      const r = notePress(h, { t: i * 1000, x: 100, y: 100 });
      burst ||= r.burst;
      h = r.history;
    }
    expect(burst).toBe(false);
  });
});

describe('isCutOff', () => {
  const view = { left: 0, top: 50, right: 1000, bottom: 700 };
  it('is false for a window inside the canvas, or just past the margin', () => {
    expect(isCutOff({ left: 10, top: 60, right: 900, bottom: 690 }, view)).toBe(false);
    expect(isCutOff({ left: -20, top: 40, right: 1020, bottom: 720 }, view)).toBe(false);
  });
  it('is true when any side spills past the canvas', () => {
    expect(isCutOff({ left: -100, top: 60, right: 900, bottom: 690 }, view)).toBe(true);
    expect(isCutOff({ left: 10, top: -40, right: 900, bottom: 690 }, view)).toBe(true);
    expect(isCutOff({ left: 10, top: 60, right: 1200, bottom: 690 }, view)).toBe(true);
    expect(isCutOff({ left: 10, top: 60, right: 900, bottom: 900 }, view)).toBe(true);
  });
});

const box = (left: number, top: number, right: number, bottom: number) =>
  ({ left, top, right, bottom, x: left, y: top, width: right - left, height: bottom - top, toJSON: () => ({}) }) as DOMRect;

describe('ZoomHint', () => {
  let now = 0;
  const canvas = document.createElement('div');
  canvas.getBoundingClientRect = () => box(0, 0, 1000, 700);
  const view = { current: canvas };
  beforeEach(() => {
    localStorage.removeItem(ZOOM_HINT_OFF_KEY);
    now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
  });
  afterEach(() => vi.restoreAllMocks());

  const burst = (target: Element = document.body) => {
    for (let i = 0; i < BURST_PRESSES; i++) {
      now += 150;
      fireEvent.pointerDown(target, { button: 0, clientX: 50, clientY: 50 });
    }
  };

  it('shows after a burst and a later click hides it', () => {
    render(<ZoomHint canvasRef={view} />);
    burst();
    expect(screen.getByTestId('zoom-hint')).toBeTruthy();
    // A click still part of the burst does not hide it.
    now += 100;
    fireEvent.pointerDown(document.body, { button: 0, clientX: 50, clientY: 50 });
    expect(screen.queryByTestId('zoom-hint')).toBeTruthy();
    now += DISMISS_GRACE_MS;
    act(() => { fireEvent.pointerDown(document.body, { button: 0, clientX: 50, clientY: 50 }); });
    expect(screen.queryByTestId('zoom-hint')).toBeNull();
  });

  it('stays quiet inside the arcade game', () => {
    const arcade = document.createElement('div');
    arcade.setAttribute('data-arcade-active', '');
    document.body.appendChild(arcade);
    render(<ZoomHint canvasRef={view} />);
    burst(arcade);
    expect(screen.queryByTestId('zoom-hint')).toBeNull();
    arcade.remove();
  });

  it('counts presses relayed from a cartridge iframe, and only those', () => {
    let relay: ((p: { x: number; y: number }) => void) | undefined;
    vi.mocked(window.mnemo.canvas.onFramePress).mockImplementation((cb) => { relay = cb; return () => {}; });
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    const atPoint = vi.fn((): Element | null => frame);
    document.elementFromPoint = atPoint;
    render(<ZoomHint canvasRef={view} />);
    // Relayed presses that landed on the host page are already heard by its own listener.
    atPoint.mockReturnValue(document.body);
    for (let i = 0; i < BURST_PRESSES; i++) { now += 150; act(() => relay!({ x: 50, y: 50 })); }
    expect(screen.queryByTestId('zoom-hint')).toBeNull();
    atPoint.mockReturnValue(frame);
    for (let i = 0; i < BURST_PRESSES; i++) { now += 150; act(() => relay!({ x: 50, y: 50 })); }
    expect(screen.getByTestId('zoom-hint')).toBeTruthy();
    frame.remove();
  });

  it('one click in a window cut off by the canvas edge shows it, once per window', () => {
    const shell = document.createElement('div');
    shell.dataset.widgetId = 'founders';
    shell.getBoundingClientRect = () => box(200, -150, 1400, 600);
    const inner = document.createElement('button');
    shell.appendChild(inner);
    document.body.appendChild(shell);
    render(<ZoomHint canvasRef={view} />);
    now += 100;
    fireEvent.pointerDown(inner, { button: 0, clientX: 300, clientY: 300 });
    expect(screen.getByTestId('zoom-hint')).toBeTruthy();
    now += DISMISS_GRACE_MS;
    act(() => { fireEvent.pointerDown(inner, { button: 0, clientX: 300, clientY: 300 }); });
    expect(screen.queryByTestId('zoom-hint')).toBeNull();
    now += 5000;
    fireEvent.pointerDown(inner, { button: 0, clientX: 300, clientY: 300 });
    expect(screen.queryByTestId('zoom-hint')).toBeNull();
    shell.remove();
  });

  it('a click in a window fully in view stays quiet', () => {
    const shell = document.createElement('div');
    shell.dataset.widgetId = 'notes';
    shell.getBoundingClientRect = () => box(100, 100, 600, 500);
    document.body.appendChild(shell);
    render(<ZoomHint canvasRef={view} />);
    now += 100;
    fireEvent.pointerDown(shell, { button: 0, clientX: 300, clientY: 300 });
    expect(screen.queryByTestId('zoom-hint')).toBeNull();
    shell.remove();
  });

  it('"don\'t show again" is remembered', () => {
    render(<ZoomHint canvasRef={view} />);
    burst();
    fireEvent.click(screen.getByRole('button'));
    expect(screen.queryByTestId('zoom-hint')).toBeNull();
    expect(localStorage.getItem(ZOOM_HINT_OFF_KEY)).toBe('1');
    burst();
    expect(screen.queryByTestId('zoom-hint')).toBeNull();
  });
});
