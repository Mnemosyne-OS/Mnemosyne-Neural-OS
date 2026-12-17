// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { lastLineKey, useLinePulse } from './useLinePulse';

afterEach(() => { vi.restoreAllMocks(); });

describe('useLinePulse', () => {
  it('is still until a line arrives, then swells and fades', () => {
    let now = 1_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const { result, rerender } = renderHook(({ k }: { k: string | null }) => useLinePulse(k), { initialProps: { k: null as string | null } });
    expect(result.current()).toBe(0);
    rerender({ k: 'me:0' });
    expect(result.current()).toBeCloseTo(1, 5);
    now += 2_000;
    expect(result.current()).toBeLessThan(0.05);
  });

  it('🪤 a new line still pulses once the twelve-line tail is full (same length, new last line)', () => {
    let now = 1_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const tail = (from: number) => Array.from({ length: 12 }, (_, i) => ({ track: 'me', startMs: (from + i) * 1000 }));
    const { result, rerender } = renderHook(({ k }: { k: string | null }) => useLinePulse(k), { initialProps: { k: lastLineKey(tail(0)) } });
    now += 5_000;
    expect(result.current()).toBeLessThan(0.01);
    rerender({ k: lastLineKey(tail(1)) });
    expect(result.current()).toBeCloseTo(1, 5);
  });

  it('names the last line of a tail, and nothing for an empty one', () => {
    expect(lastLineKey([{ track: 'me', startMs: 1 }, { track: 'them', startMs: 2 }])).toBe('them:2');
    expect(lastLineKey([])).toBeNull();
    expect(lastLineKey(undefined)).toBeNull();
  });
});
