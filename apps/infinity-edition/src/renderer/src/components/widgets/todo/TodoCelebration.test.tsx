// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoCelebration.test.tsx — the reward must never become a punishment.
 *
 * Three things are asserted, and all three are about what the celebration must
 * NOT do: swallow the click after it (the person who just checked one thing off
 * is usually about to check off the next), crash on a machine with no 2D
 * context, and insist on particles when the user asked the system to calm down.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import TodoCelebration from './TodoCelebration';
import { emitCheer, makeCheer, resetCheerHistory } from './todoCheer';

function reducedMotion(reduce: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: reduce && query.includes('reduce'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      onchange: null,
      dispatchEvent: () => false,
    }),
  });
}

beforeEach(() => {
  resetCheerHistory();
  localStorage.clear();
  localStorage.setItem('mnemo_perf_mode', 'off');
  reducedMotion(false);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('TodoCelebration', () => {
  it('shows nothing until something is finished', () => {
    const { container } = render(<TodoCelebration />);
    expect(container.firstChild).toBeNull();
  });

  it('praises the task by name when a cheer arrives', () => {
    render(<TodoCelebration />);
    act(() => { emitCheer(makeCheer('Write the release notes')); });
    expect(screen.getByText('Write the release notes')).toBeTruthy();
  });

  it('never captures pointer events', () => {
    // An overlay that ate two seconds of input after every completed task would
    // be a punishment dressed as a reward.
    const { container } = render(<TodoCelebration />);
    act(() => { emitCheer(makeCheer('done')); });
    const root = container.firstElementChild as HTMLElement | null;
    expect(root?.style.pointerEvents).toBe('none');
  });

  it('survives a canvas that cannot give a 2D context', () => {
    // jsdom has none, and neither does a machine with a broken GPU stack. The
    // praise still has to land.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    render(<TodoCelebration />);
    act(() => { emitCheer(makeCheer('resilient')); });
    expect(screen.getByText('resilient')).toBeTruthy();
  });

  it('drops the particles, not the message, under reduced motion', () => {
    reducedMotion(true);
    const { container } = render(<TodoCelebration />);
    act(() => { emitCheer(makeCheer('calm')); });
    expect(screen.getByText('calm')).toBeTruthy();
    expect(container.querySelector('canvas')).toBeNull();
  });

  it('drops the particles, not the message, in light mode', () => {
    localStorage.setItem('mnemo_perf_mode', 'on');
    const { container } = render(<TodoCelebration />);
    act(() => { emitCheer(makeCheer('lite')); });
    expect(screen.getByText('lite')).toBeTruthy();
    expect(container.querySelector('canvas')).toBeNull();
  });
});

describe('stage clear (doc 96 §15)', () => {
  beforeEach(() => { resetCheerHistory(); });

  it('an ordinary cheer is the small banner', () => {
    render(<TodoCelebration />);
    act(() => { emitCheer(makeCheer('Palette')); });
    expect(screen.getByTestId('todo-cheer')).toBeTruthy();
    expect(screen.queryByTestId('todo-stage-clear')).toBeNull();
  });

  it('a stage clear is the big banner, naming the list and what it held', () => {
    render(<TodoCelebration />);
    act(() => {
      emitCheer(makeCheer('Palette', undefined, Math.random, { listKey: 'wip', color: '#00e5ff', count: 3 }));
    });
    const banner = screen.getByTestId('todo-stage-clear');
    expect(banner).toBeTruthy();
    // The list's own colour on the frame, its name resolved at draw time.
    // 🪤 jsdom normalises hex to rgb(): compare the channels, never the string.
    expect(banner.style.border).toMatch(/2px solid (rgb\(0, 229, 255\)|#00e5ff)/);
    expect(screen.getByTestId('todo-stage-list').textContent).toMatch(/WIP|En cours|todo\.tabs\.wip/);
    expect(banner.textContent).toContain('3');
    expect(banner.textContent).toContain('Palette');
  });
});
