// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * UpdateDownloadCard.test.tsx — the card that replaced the silence between
 * "Download" and "Update ready".
 *
 * What it owes: nothing on screen until a download exists; a percentage only
 * when a total was reported; a failure left to the native dialog rather than
 * told twice; and a finished download that does not reappear on every reload
 * for the rest of the session.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act, waitFor } from '@testing-library/react';
import UpdateDownloadCard from './UpdateDownloadCard';

type Snap = UpdateDownload;

const downloading = (over: Partial<Snap> = {}): Snap => ({
  version: '1.4.3', phase: 'downloading',
  pct: 25, transferred: 40 * 1024 * 1024, total: 160 * 1024 * 1024,
  bytesPerSecond: 4 * 1024 * 1024, etaSeconds: 30, ...over,
});

/** Mount with a captured push channel — the test plays main's role. */
function mountWithChannel(): (p: Snap) => void {
  let push: ((p: Snap) => void) | null = null;
  vi.mocked(window.mnemo.update.onProgress).mockImplementation((cb) => { push = cb; return () => {}; });
  render(<UpdateDownloadCard />);
  expect(push).not.toBeNull();
  return (p) => act(() => { push!(p); });
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('UpdateDownloadCard', () => {
  it('renders NOTHING while no update is downloading', () => {
    const { container } = render(<UpdateDownloadCard />);
    expect(container.innerHTML).toBe('');
  });

  it('shows the version, the percentage and the measured size', () => {
    const push = mountWithChannel();
    push(downloading());
    expect(screen.getByText(/1\.4\.3/)).toBeTruthy();
    expect(screen.getByText('25%')).toBeTruthy();
    expect(screen.getByText(/40\.0 MB.*160\.0 MB/)).toBeTruthy();
  });

  it('an unreported total shows what arrived, and NO percentage', () => {
    const push = mountWithChannel();
    push(downloading({ pct: null, total: null, etaSeconds: null }));
    expect(screen.queryByText(/%$/)).toBeNull();
    expect(screen.getByText(/40\.0 MB/)).toBeTruthy();
    // The bar sweeps instead of sitting at a position it cannot know.
    expect(document.querySelector('.mnemo-indeterminate')).toBeTruthy();
  });

  it('a failure takes the card down — the native dialog owns that sentence', () => {
    const push = mountWithChannel();
    push(downloading());
    expect(screen.getByText(/1\.4\.3/)).toBeTruthy();
    push({ ...downloading(), phase: 'failed', blocked: true });
    expect(screen.queryByText(/1\.4\.3/)).toBeNull();
  });

  it('a reload mid-download comes back to the card', async () => {
    vi.mocked(window.mnemo.update.state).mockResolvedValue({ success: true, data: downloading() });
    render(<UpdateDownloadCard />);
    await waitFor(() => expect(screen.getByText('25%')).toBeTruthy());
  });

  it('a download that ALREADY finished does not reopen on every reload', async () => {
    vi.mocked(window.mnemo.update.state).mockResolvedValue({
      success: true, data: { ...downloading(), phase: 'downloaded', pct: 100 },
    });
    const { container } = render(<UpdateDownloadCard />);
    await act(async () => { await Promise.resolve(); });
    expect(container.innerHTML).toBe('');
  });

  it('the close button hides the card without pretending the download stopped', () => {
    const push = mountWithChannel();
    push(downloading());
    fireEvent.click(screen.getByRole('button'));
    expect(screen.queryByText('25%')).toBeNull();
    // Main keeps sending: the next snapshot brings it back, nothing was cancelled.
    push(downloading({ pct: 60 }));
    expect(screen.getByText('60%')).toBeTruthy();
  });
});
