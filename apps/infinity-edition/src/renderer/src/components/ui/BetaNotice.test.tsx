// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BetaNotice.test.tsx — the Beta pill and the note it opens.
 *
 * Pins: the pill opens the note (host-held state), the GitHub button opens the
 * Ideas discussion through openExternal, a refused open shows the address
 * instead of failing silently, and a backdrop click does not bubble to the
 * host (My Day closes on a click of its empty area).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { BetaNoticeBadge, BetaNoticeDialog } from './BetaNotice';

afterEach(() => { cleanup(); vi.mocked(window.mnemo.openExternal).mockReset(); });

const IDEAS = 'https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/discussions/categories/ideas';

function Host({ onHostClick }: { onHostClick?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div data-testid="host" onClick={onHostClick}>
      <BetaNoticeBadge onOpen={() => setOpen(true)} />
      {open && <BetaNoticeDialog feature="My Day" onClose={() => setOpen(false)} />}
    </div>
  );
}

describe('BetaNotice', () => {
  it('the pill opens the note, Escape closes it', () => {
    render(<Host />);
    expect(screen.queryByTestId('beta-notice-dialog')).toBeNull();
    fireEvent.click(screen.getByTestId('beta-notice-badge'));
    expect(screen.getByTestId('beta-notice-dialog')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('beta-notice-dialog')).toBeNull();
  });

  it('the GitHub button opens the Ideas discussion', async () => {
    vi.mocked(window.mnemo.openExternal).mockResolvedValue({ success: true });
    render(<Host />);
    fireEvent.click(screen.getByTestId('beta-notice-badge'));
    fireEvent.click(screen.getByTestId('beta-notice-github'));
    await waitFor(() => expect(window.mnemo.openExternal).toHaveBeenCalledWith(IDEAS));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a refused open shows the address rather than nothing', async () => {
    vi.mocked(window.mnemo.openExternal).mockResolvedValue({ success: false, error: 'URL_REFUSED' });
    render(<Host />);
    fireEvent.click(screen.getByTestId('beta-notice-badge'));
    fireEvent.click(screen.getByTestId('beta-notice-github'));
    expect(await screen.findByRole('alert')).toHaveTextContent(IDEAS);
  });

  it('a backdrop click closes the note without reaching the host', () => {
    const onHostClick = vi.fn();
    render(<Host onHostClick={onHostClick} />);
    fireEvent.click(screen.getByTestId('beta-notice-badge'));
    onHostClick.mockClear();
    fireEvent.click(screen.getByTestId('beta-notice-backdrop'));
    expect(screen.queryByTestId('beta-notice-dialog')).toBeNull();
    expect(onHostClick).not.toHaveBeenCalled();
  });
});
