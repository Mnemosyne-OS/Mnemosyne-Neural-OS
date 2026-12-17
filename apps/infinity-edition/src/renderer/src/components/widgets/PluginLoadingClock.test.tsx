// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PluginLoadingClock from './PluginLoadingClock';

describe('PluginLoadingClock', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-19T22:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('starts at 00:00 and counts the seconds since it mounted', () => {
    render(<PluginLoadingClock />);
    expect(screen.getByTestId('plugin-loading-clock').textContent).toBe('00:00');
    act(() => { vi.advanceTimersByTime(12_000); });
    expect(screen.getByTestId('plugin-loading-clock').textContent).toBe('00:12');
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(screen.getByTestId('plugin-loading-clock').textContent).toBe('01:12');
  });

  it('stops its timer when unmounted', () => {
    const clear = vi.spyOn(window, 'clearInterval');
    const { unmount } = render(<PluginLoadingClock />);
    unmount();
    expect(clear).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
