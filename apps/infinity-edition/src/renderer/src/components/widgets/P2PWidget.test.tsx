// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * P2PWidget.test — the SEAM between the shell and the card, not the card.
 *
 * SynapticP2PSection has its own suites. What is pinned here is what the
 * WINDOW adds or must not add: the title painted once (shell, not card), the
 * body that scrolls, and the one property that matters most for a bridge —
 * opening the window is a look, never a connection.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { setLang } from '../../i18n/useI18n';
import en from '../../i18n/locales/en.json';

vi.mock('./WidgetShell', () => ({
  default: ({ children, title, icon, headerActions }: { children: ReactNode; title: string; icon?: string; headerActions?: ReactNode }) => (
    <div data-testid="shell" data-title={title} data-icon={icon}>
      <h1>{title}</h1>
      {headerActions}
      {children}
    </div>
  ),
}));

import P2PWidget from './P2PWidget';

type Fn = ReturnType<typeof vi.fn>;
const api = () => window.mnemo.p2p as unknown as Record<'status' | 'card' | 'peers' | 'published' | 'start' | 'onInboxChanged' | 'onSharedChanged', Fn>;

const ME = '12D3KooWFakeMeFakeMeFakeMeFakeMeFakeMeFakeMeFakeMeAA';
const WALLET = '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd';

const props = {
  id: 'p2p' as never, initialX: 0, initialY: 0, zIndex: 1,
  canvasRef: { current: null }, others: [],
  onFocus: vi.fn(), onClose: vi.fn(), onDragEnd: vi.fn(), onResizeEnd: vi.fn(), onGuide: vi.fn(),
};

beforeEach(() => {
  cleanup();
  setLang('en');
  vi.clearAllMocks();
  try { localStorage.removeItem('mnemo:p2p_mode'); } catch { /* jsdom has it */ }
  api().status.mockResolvedValue({ success: true, data: {
    status: 'OFFLINE', peerId: ME, walletAddress: WALLET, identitySeal: 'sealed',
    listenAddresses: [], connectedPeers: [], authenticatedPeers: [],
    trustedPeers: 0, peersDropped: 0, peersQuarantined: null, publicSpineReady: true,
  } });
  api().peers.mockResolvedValue({ success: true, data: [] });
  api().published.mockResolvedValue({ success: true, data: [] });
  api().card.mockResolvedValue({ success: true, data: { peerId: ME, walletAddress: WALLET, addresses: [] } });
});

describe('P2PWidget', () => {
  it('paints the title once (the shell) and mounts the card without its own header', async () => {
    render(<P2PWidget {...props} />);
    expect(await screen.findByText(en.p2p.reachableOff)).toBeTruthy(); // the card is up
    expect(screen.getByTestId('shell').getAttribute('data-title')).toBe(en.p2p.title);
    expect(screen.getAllByText(en.p2p.title)).toHaveLength(1);
    // Simple mode is the default: its card title is NOT painted under the shell title.
    expect(screen.queryByText(en.p2p.simpleTitle)).toBeNull();
    // The mode switch lives on the card, the shell cannot carry it.
    expect(screen.getByText(en.p2p.mode.pro)).toBeTruthy();
  });

  it('the window wears BÊTA in its title bar, and the shared tab wears EXPÉRIMENTAL', async () => {
    render(<P2PWidget {...props} />);
    expect((await screen.findByTestId('p2p-badge-beta')).textContent).toBe(en.p2p.badge.beta);
    expect(screen.getByRole('tab', { name: new RegExp(en.p2p.shared.tab) }).textContent).toContain(en.p2p.badge.experimental);
  });

  it('opening the window is a look, never a connection', async () => {
    render(<P2PWidget {...props} />);
    await screen.findByText(en.p2p.reachableOff);
    expect(api().status).toHaveBeenCalled();
    expect(api().start).not.toHaveBeenCalled();
  });

  it('the body is the scroll container: the card has no height cap of its own', async () => {
    render(<P2PWidget {...props} />);
    await screen.findByText(en.p2p.reachableOff);
    const body = screen.getByTestId('p2p-widget-body');
    expect(body.style.overflowY).toBe('auto');
    expect(body.style.height).toBe('100%');
    expect(body.contains(screen.getByTestId('synaptic-p2p'))).toBe(true);
  });

  // ── Lot 3: the Messages tab ────────────────────────────────────────────────

  it('the Messages tab swaps the card for the mail screen — one of the two mounted at a time — and is remembered', async () => {
    try { localStorage.removeItem('mnemo:p2p_tab'); } catch { /* jsdom has it */ }
    render(<P2PWidget {...props} />);
    await screen.findByText(en.p2p.reachableOff);
    expect(screen.queryByTestId('p2p-mail')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: en.p2p.mail.tabMail }));
    expect(await screen.findByTestId('p2p-mail')).toBeTruthy();
    expect(screen.queryByTestId('synaptic-p2p')).toBeNull();
    expect(localStorage.getItem('mnemo:p2p_tab')).toBe('mail');

    fireEvent.click(screen.getByRole('tab', { name: en.p2p.mail.tabLink }));
    expect(await screen.findByTestId('synaptic-p2p')).toBeTruthy();
    expect(screen.queryByTestId('p2p-mail')).toBeNull();
  });

  it('the unread count on the tab comes from the status at mount, then from main\'s push', async () => {
    try { localStorage.removeItem('mnemo:p2p_tab'); } catch { /* jsdom has it */ }
    let push: ((p: { unread: number }) => void) | null = null;
    const off = vi.fn();
    (api().onInboxChanged as unknown as ReturnType<typeof vi.fn>).mockImplementation((cb: (p: { unread: number }) => void) => { push = cb; return off; });
    api().status.mockResolvedValue({ success: true, data: {
      status: 'OFFLINE', peerId: ME, walletAddress: WALLET, identitySeal: 'sealed',
      listenAddresses: [], connectedPeers: [], authenticatedPeers: [],
      trustedPeers: 0, peersDropped: 0, peersQuarantined: null, publicSpineReady: true, unreadInbox: 2,
    } });
    const { unmount } = render(<P2PWidget {...props} />);
    expect((await screen.findByTestId('p2p-unread-badge')).textContent).toBe('2');
    push!({ unread: 0 });
    await waitFor(() => expect(screen.queryByTestId('p2p-unread-badge')).toBeNull());
    push!({ unread: 5 });
    expect((await screen.findByTestId('p2p-unread-badge')).textContent).toBe('5');
    unmount();
    expect(off).toHaveBeenCalledTimes(1);
  });

  it('invites to a replicated vault show on the Shared tab from the status, and a shared push re-reads it', async () => {
    try { localStorage.removeItem('mnemo:p2p_tab'); } catch { /* jsdom has it */ }
    let push: (() => void) | null = null;
    const offShared = vi.fn();
    (api().onSharedChanged as unknown as ReturnType<typeof vi.fn>).mockImplementation((cb: () => void) => { push = cb; return offShared; });
    api().status.mockResolvedValue({ success: true, data: {
      status: 'OFFLINE', peerId: ME, walletAddress: WALLET, identitySeal: 'sealed',
      listenAddresses: [], connectedPeers: [], authenticatedPeers: [],
      trustedPeers: 0, peersDropped: 0, peersQuarantined: null, publicSpineReady: true, unreadInbox: 0, sharedInvites: 1,
    } });
    const { unmount } = render(<P2PWidget {...props} />);
    expect((await screen.findByTestId('p2p-invites-badge')).textContent).toBe('1');
    api().status.mockResolvedValue({ success: true, data: {
      status: 'OFFLINE', peerId: ME, walletAddress: WALLET, identitySeal: 'sealed',
      listenAddresses: [], connectedPeers: [], authenticatedPeers: [],
      trustedPeers: 0, peersDropped: 0, peersQuarantined: null, publicSpineReady: true, unreadInbox: 0, sharedInvites: 0,
    } });
    push!();
    await waitFor(() => expect(screen.queryByTestId('p2p-invites-badge')).toBeNull());
    unmount();
    expect(offShared).toHaveBeenCalledTimes(1);
  });
});
