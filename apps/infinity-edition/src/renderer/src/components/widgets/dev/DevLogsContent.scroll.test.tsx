// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DevLogsContent.scroll.test.tsx — the log panel scrolls ITSELF, never the canvas.
 *
 * Field bug (2026-08-25): opening the runtime-logs panel slid the whole spatial
 * canvas up, left a dead black band at the bottom that could not be dragged,
 * and switching the level selector (All / Warn+ / Errors) did it again. Cause:
 * the follow-the-tail effect called `scrollIntoView()`, which walks up to EVERY
 * scrollable ancestor — including the canvas viewport. Pan math is
 * `screen = world * zoom + pan` (canvasPan.ts) with no term for scrollTop, so
 * the plane and the pointer stopped agreeing on where anything was.
 *
 * These specs pin the rule, not the symptom: this panel must never call
 * scrollIntoView, and an ancestor that scrolls must stay where it was.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, cleanup, screen } from '@testing-library/react';
import DevLogsContent from './DevLogsContent';
import { mockMnemo } from '../../../../../test/setup';

type LogEntry = { ts: number; level: 'log' | 'info' | 'warn' | 'error' | 'debug'; text: string };

const seed: LogEntry[] = [
  { ts: 1, level: 'log', text: 'boot ok' },
  { ts: 2, level: 'warn', text: 'embedder cold' },
  { ts: 3, level: 'error', text: 'sidecar died' },
];

/** jsdom has no layout, so the window is one panel wide: ask for the stream. */
const STREAM_FIRST = JSON.stringify({ order: ['map', 'processes', 'problems', 'stream'], off: [], lanes: false, font: 1 });

describe('DevLogsContent — scroll containment', () => {
  // jsdom does not implement scrollIntoView at all — which is exactly why no
  // test caught this: in the suite the call was a silent no-op, and only the
  // real canvas paid for it. Install a spy so the call becomes observable.
  const scrollIntoView = vi.fn();

  beforeEach(() => {
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      value: scrollIntoView, writable: true, configurable: true,
    });
    scrollIntoView.mockClear();
    localStorage.setItem('mnemo:log-tower:prefs', STREAM_FIRST);
    mockMnemo.logs.getRecent.mockResolvedValue({ success: true, data: seed });
    mockMnemo.logs.onEntry.mockReturnValue(() => {});
  });

  afterEach(() => {
    cleanup();
    localStorage.removeItem('mnemo:log-tower:prefs');
    delete (Element.prototype as unknown as Record<string, unknown>).scrollIntoView;
    vi.restoreAllMocks();
  });

  it('never calls scrollIntoView — not on mount, not on a filter change', async () => {
    render(<DevLogsContent far={false} />);
    expect(await screen.findByText(/sidecar died/)).toBeTruthy();

    // The exact gesture that froze the canvas in the field: the level selector,
    // now three buttons.
    fireEvent.click(screen.getByRole('button', { name: 'Errors' }));
    fireEvent.click(screen.getByRole('button', { name: 'Warn+' }));
    expect(screen.queryByText(/boot ok/)).toBeNull();
    expect(screen.getByText(/embedder cold/)).toBeTruthy();

    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('follows the tail by scrolling its own stream box', async () => {
    // jsdom has no layout: scrollHeight is always 0 and a scrollTop write is
    // silently clamped back to 0, so "did it scroll?" has no answer here.
    // Watch the WRITE instead — which element the component reaches for is the
    // whole point, and that is observable.
    const writes: Array<{ el: HTMLElement; top: number }> = [];
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
      configurable: true, get: () => 500,
    });
    Object.defineProperty(HTMLElement.prototype, 'scrollTop', {
      configurable: true,
      get: () => 0,
      set(this: HTMLElement, top: number) { writes.push({ el: this, top }); },
    });
    try {
      render(<DevLogsContent far={false} />);
      const line = await screen.findByText(/sidecar died/);
      // findByText lands on the <span>; the line div is its parent, the
      // scrolling stream box its grandparent.
      const stream = line.parentElement?.parentElement as HTMLElement;
      expect(stream.hasAttribute('data-lt-stream')).toBe(true);

      const last = writes[writes.length - 1];
      expect(last?.el).toBe(stream);
      expect(last?.top).toBe(500); // pinned to the bottom of its own content
    } finally {
      delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollHeight;
      delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollTop;
    }
  });

  it('stops following when asked, and writes no scroll position after that', async () => {
    const writes: number[] = [];
    Object.defineProperty(HTMLElement.prototype, 'scrollTop', {
      configurable: true,
      get: () => 0,
      set(this: HTMLElement, top: number) { writes.push(top); },
    });
    try {
      render(<DevLogsContent far={false} />);
      await screen.findByText(/sidecar died/);
      fireEvent.click(screen.getByRole('button', { name: 'Auto-scroll' }));
      const before = writes.length;
      fireEvent.click(screen.getByRole('button', { name: 'Errors' }));
      expect(writes.length).toBe(before);
    } finally {
      delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollTop;
    }
  });
});
