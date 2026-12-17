// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, act, cleanup } from '@testing-library/react';
import InfinityLoader from './InfinityLoader';

afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('InfinityLoader', () => {
  it('counts the seconds since the job started, and keeps counting', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(100_000));
    render(<InfinityLoader startedAt={100_000 - 65_000} label="Working" />);
    expect(screen.getByTestId('infinity-clock').textContent).toBe('1:05');
    act(() => { vi.advanceTimersByTime(3000); });
    expect(screen.getByTestId('infinity-clock').textContent).toBe('1:08');
  });

  it('never shows a percentage: nothing measures how far the model is', () => {
    render(<InfinityLoader startedAt={Date.now()} label="Working" detail="Model · Door" />);
    expect(screen.getByTestId('infinity-loader').textContent).not.toMatch(/%/);
  });

  it('stops its clock when it leaves the screen', () => {
    vi.useFakeTimers();
    const clear = vi.spyOn(window, 'clearInterval');
    const { unmount } = render(<InfinityLoader startedAt={Date.now()} label="Working" />);
    unmount();
    expect(clear).toHaveBeenCalled();
  });
});
