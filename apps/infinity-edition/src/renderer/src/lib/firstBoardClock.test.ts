// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * firstBoardClock.test.ts — the first-launch cards wait their turn from the
 * first board; an install without the mark is never held.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { isFirstBoardSession, markFirstBoard, resetFirstBoardSession, sinceFirstBoard, useAfterFirstBoard } from './firstBoardClock';

beforeEach(() => { localStorage.clear(); resetFirstBoardSession(); vi.useFakeTimers(); });
afterEach(() => vi.useRealTimers());

describe('firstBoardClock', () => {
  it('no mark: every card is due at once', () => {
    expect(sinceFirstBoard()).toBeNull();
    expect(renderHook(() => useAfterFirstBoard(60_000)).result.current).toBe(true);
  });

  it('keeps the first moment on a second mark', () => {
    markFirstBoard(1_000);
    markFirstBoard(5_000);
    expect(sinceFirstBoard(11_000)).toBe(10_000);
  });

  it('a card waits for its delay after the first board, then is due', () => {
    markFirstBoard();
    const { result } = renderHook(() => useAfterFirstBoard(60_000));
    expect(result.current).toBe(false);
    act(() => { vi.advanceTimersByTime(59_000); });
    expect(result.current).toBe(false);
    act(() => { vi.advanceTimersByTime(2_000); });
    expect(result.current).toBe(true);
  });

  it('the session that wrote the mark is the first launch; a later one is not', () => {
    expect(isFirstBoardSession()).toBe(false);
    markFirstBoard();
    expect(isFirstBoardSession()).toBe(true);
    resetFirstBoardSession();
    markFirstBoard();
    expect(isFirstBoardSession()).toBe(false);
  });
});
