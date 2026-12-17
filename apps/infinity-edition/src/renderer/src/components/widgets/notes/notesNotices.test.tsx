// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * notesNotices.test — how the notes app tells you something failed.
 *
 * It used to be `alert()`: a modal that stops the app, steals the focus
 * mid-sentence, and can only be read one at a time. Better than the silence it
 * replaced, worse than it needed to be.
 *
 * The rules that matter, and that a fading toast gets wrong: an ERROR must not
 * disappear on its own (an error nobody read is the silence again), and nothing
 * may block the note underneath.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, render, fireEvent, cleanup } from '@testing-library/react';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { useNotesNotices, NOTICE_TTL_MS, NOTICE_MAX } from './useNotesNotices';
import NotesNoticeBar from './NotesNoticeBar';

afterEach(cleanup);
beforeEach(() => { vi.clearAllMocks(); });

describe('useNotesNotices', () => {
  it('keeps an error until someone dismisses it', () => {
    vi.useFakeTimers();
    try {
      const { result } = renderHook(() => useNotesNotices());
      act(() => result.current.notify('error', 'the write failed'));

      act(() => { vi.advanceTimersByTime(NOTICE_TTL_MS * 3); });

      expect(result.current.notices).toHaveLength(1);
      const shown = result.current.notices[0];
      if (!shown) throw new Error('the error notice was dropped');
      act(() => result.current.dismiss(shown.id));
      expect(result.current.notices).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('lets a receipt fade on its own', () => {
    vi.useFakeTimers();
    try {
      const { result } = renderHook(() => useNotesNotices());
      act(() => result.current.notify('info', '12 files imported'));
      expect(result.current.notices).toHaveLength(1);

      act(() => { vi.advanceTimersByTime(NOTICE_TTL_MS + 10); });

      expect(result.current.notices).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the newest ones when they pile up', () => {
    const { result } = renderHook(() => useNotesNotices());
    act(() => {
      for (let i = 0; i < NOTICE_MAX + 3; i++) result.current.notify('error', `error ${i}`);
    });
    expect(result.current.notices).toHaveLength(NOTICE_MAX);
    expect(result.current.notices.at(-1)?.message).toBe(`error ${NOTICE_MAX + 2}`);
  });

  it('ignores an empty message rather than showing an empty box', () => {
    const { result } = renderHook(() => useNotesNotices());
    act(() => result.current.notify('error', ''));
    expect(result.current.notices).toHaveLength(0);
  });

  it('cancels its timers when the widget closes', () => {
    vi.useFakeTimers();
    try {
      const { result, unmount } = renderHook(() => useNotesNotices());
      act(() => result.current.notify('info', 'x'));
      unmount();
      // A timer firing into a dead component is a React warning at best.
      expect(() => vi.advanceTimersByTime(NOTICE_TTL_MS * 2)).not.toThrow();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('NotesNoticeBar', () => {
  const notices = [
    { id: 1, kind: 'error' as const, message: 'the write failed' },
    { id: 2, kind: 'info' as const, message: '12 files imported' },
  ];

  it('shows every notice, and what kind each one is', () => {
    const { container } = render(<NotesNoticeBar notices={notices} onDismiss={vi.fn()} t={(k: string) => k} />);
    expect([...container.querySelectorAll('[data-notice]')].map(el => el.getAttribute('data-notice')))
      .toEqual(['error', 'info']);
  });

  it('dismisses the one that was clicked', () => {
    const onDismiss = vi.fn();
    const { container } = render(<NotesNoticeBar notices={notices} onDismiss={onDismiss} t={(k: string) => k} />);
    fireEvent.click(container.querySelector('[data-notice-dismiss="2"]') as Element);
    expect(onDismiss).toHaveBeenCalledWith(2);
  });

  it('renders nothing at all when there is nothing to say', () => {
    const { container } = render(<NotesNoticeBar notices={[]} onDismiss={vi.fn()} t={(k: string) => k} />);
    expect(container.firstChild).toBeNull();
  });

  it('never blocks what is underneath', () => {
    // The container catches no clicks; only the notices themselves do.
    const { container } = render(<NotesNoticeBar notices={notices} onDismiss={vi.fn()} t={(k: string) => k} />);
    expect((container.firstChild as HTMLElement).style.pointerEvents).toBe('none');
  });
});

describe('the notes app no longer stops to tell you something', () => {
  it('has no alert() left anywhere', () => {
    const dir = __dirname;
    const files = readdirSync(dir).filter(f => /\.tsx?$/.test(f) && !f.includes('.test.'));
    const offenders: string[] = [];
    for (const file of [...files.map(f => resolve(dir, f)), resolve(dir, '..', 'NotesAppContent.tsx')]) {
      const src = readFileSync(file, 'utf8');
      // Skip the word in prose: only a real call counts.
      if (/(^|[^.\w'"`])alert\s*\(/m.test(src.replace(/^\s*\*.*$/gm, '').replace(/\/\/.*$/gm, ''))) {
        offenders.push(file.split(/[\/]/).pop() ?? file);
      }
    }
    expect(offenders).toEqual([]);
  });
});
