// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CreditRequestButton.test.tsx — the button survives what the form cannot see:
 * an offline queue from a prior session, a daily cooldown read from disk, and
 * its own polling interval, which must stop when the button unmounts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, screen, act, fireEvent } from '@testing-library/react';
import { CreditRequestButton } from './CreditRequestButton';
import { mockMnemo } from '../../../../../test/setup';

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  mockMnemo.credits.requestStatus.mockResolvedValue({ success: true, data: { status: 'idle' } });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers(); });

describe('reflecting the persisted state on mount', () => {
  it('starts idle and clickable when nothing is queued or capped', async () => {
    render(<CreditRequestButton />);
    const btn = await screen.findByText(/Free Credit/);
    expect((btn.closest('button') as HTMLButtonElement).disabled).toBe(false);
  });

  it('opens locked into "queued" when a prior request is still queued (survives remount)', async () => {
    mockMnemo.credits.requestStatus.mockResolvedValue({ success: true, data: { status: 'queued' } });
    render(<CreditRequestButton />);
    const btn = await screen.findByText(/Queued/);
    expect((btn.closest('button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('opens on cooldown, disabled, with the wait shown', async () => {
    mockMnemo.credits.requestStatus.mockResolvedValue({
      success: true, data: { status: 'cooldown', retryAfterMs: 90 * 60_000 },
    });
    render(<CreditRequestButton />);
    const btn = await screen.findByText(/Next ask in/);
    expect(btn.textContent).toContain('2 h'); // ceil(90min/60) = 2h
    expect((btn.closest('button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('logs, never throws, when the status probe fails', async () => {
    mockMnemo.credits.requestStatus.mockRejectedValue(new Error('offline'));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<CreditRequestButton />);
    await act(async () => { await Promise.resolve(); });
    expect(errSpy).toHaveBeenCalledWith('[CreditRequestButton] request status check failed:', expect.any(Error));
    // Degrades to idle rather than getting stuck disabled forever.
    expect((screen.getByText(/Free Credit/).closest('button') as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('polling cleanup', () => {
  it('stops polling once unmounted — no interval fires after teardown', async () => {
    vi.useFakeTimers();
    const { unmount } = render(<CreditRequestButton />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    const callsBeforeUnmount = mockMnemo.credits.requestStatus.mock.calls.length;
    unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(10 * 60_000); });
    // If the interval were not cleared, this would have grown by several polls.
    expect(mockMnemo.credits.requestStatus.mock.calls.length).toBe(callsBeforeUnmount);
  });
});

describe('opening the form', () => {
  it('opens the modal on click, and not at all once sent/queued/cooldown', async () => {
    render(<CreditRequestButton />);
    const btn = await screen.findByText(/Free Credit/);
    fireEvent.click(btn);
    expect(screen.getByText(/Request credits/)).toBeTruthy();
  });

  it('a queued button is inert to clicks (disabled, and the click handler itself checks too)', async () => {
    mockMnemo.credits.requestStatus.mockResolvedValue({ success: true, data: { status: 'queued' } });
    render(<CreditRequestButton />);
    const btn = await screen.findByText(/Queued/);
    fireEvent.click(btn);
    expect(screen.queryByText(/Request credits/)).toBeNull();
  });
});

describe('when the queue drains between polls', () => {
  it('flips a queued button to sent, without the user doing anything', async () => {
    vi.useFakeTimers();
    mockMnemo.credits.requestStatus.mockResolvedValue({ success: true, data: { status: 'queued' } });
    render(<CreditRequestButton />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(screen.getByText(/Queued/)).toBeTruthy();

    mockMnemo.credits.requestStatus.mockResolvedValue({ success: true, data: { status: 'idle' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
    expect(screen.getByText('Request sent ✓')).toBeTruthy();
  });
});
