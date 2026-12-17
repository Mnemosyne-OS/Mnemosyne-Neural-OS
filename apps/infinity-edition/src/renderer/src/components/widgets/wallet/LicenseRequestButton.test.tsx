// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LicenseRequestButton.test.tsx — sibling of CreditRequestButton.test.tsx: the
 * button survives a persisted offline queue, a daily cooldown, and its own
 * polling interval must not outlive the component.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, screen, act, fireEvent } from '@testing-library/react';
import { LicenseRequestButton } from './LicenseRequestButton';
import { mockMnemo } from '../../../../../test/setup';

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  mockMnemo.licenseRequest.requestStatus.mockResolvedValue({ success: true, data: { status: 'idle' } });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers(); });

describe('reflecting the persisted state on mount', () => {
  it('starts idle and clickable', async () => {
    render(<LicenseRequestButton />);
    const btn = await screen.findByText(/Free License/);
    expect((btn.closest('button') as HTMLButtonElement).disabled).toBe(false);
  });

  it('opens locked into "queued" when a prior request is still queued', async () => {
    mockMnemo.licenseRequest.requestStatus.mockResolvedValue({ success: true, data: { status: 'queued' } });
    render(<LicenseRequestButton />);
    const btn = await screen.findByText(/Queued/);
    expect((btn.closest('button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('opens on cooldown, disabled, with the wait shown', async () => {
    mockMnemo.licenseRequest.requestStatus.mockResolvedValue({
      success: true, data: { status: 'cooldown', retryAfterMs: 30 * 60_000 },
    });
    render(<LicenseRequestButton />);
    const btn = await screen.findByText(/Next ask in/);
    expect(btn.textContent).toContain('30 min');
    expect((btn.closest('button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('logs, never throws, when the status probe fails', async () => {
    mockMnemo.licenseRequest.requestStatus.mockRejectedValue(new Error('offline'));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<LicenseRequestButton />);
    await act(async () => { await Promise.resolve(); });
    expect(errSpy).toHaveBeenCalledWith('[LicenseRequestButton] request status check failed:', expect.any(Error));
    expect((screen.getByText(/Free License/).closest('button') as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('polling cleanup', () => {
  it('stops polling once unmounted', async () => {
    vi.useFakeTimers();
    const { unmount } = render(<LicenseRequestButton />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    const callsBeforeUnmount = mockMnemo.licenseRequest.requestStatus.mock.calls.length;
    unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(10 * 60_000); });
    expect(mockMnemo.licenseRequest.requestStatus.mock.calls.length).toBe(callsBeforeUnmount);
  });
});

describe('opening the form', () => {
  it('opens the modal on click', async () => {
    render(<LicenseRequestButton />);
    const btn = await screen.findByText(/Free License/);
    fireEvent.click(btn);
    expect(screen.getByText(/Request a license/)).toBeTruthy();
  });

  it('a queued button is inert to clicks', async () => {
    mockMnemo.licenseRequest.requestStatus.mockResolvedValue({ success: true, data: { status: 'queued' } });
    render(<LicenseRequestButton />);
    const btn = await screen.findByText(/Queued/);
    fireEvent.click(btn);
    expect(screen.queryByText(/Request a license/)).toBeNull();
  });
});
