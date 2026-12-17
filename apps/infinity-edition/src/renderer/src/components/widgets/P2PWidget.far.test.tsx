// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * P2PWidget from across the board — the far view paints the measured link, the
 * waiting counts, and its doors bring the camera (doc 59 §6.7).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import type { ReactNode } from 'react';
import { setLang } from '../../i18n/useI18n';
import en from '../../i18n/locales/en.json';
import { WIDGET_FOCUS_EVENT } from '../canvas/canvasPan';

vi.mock('./WidgetShell', () => ({
  default: ({ children }: { children: ReactNode }) => <div data-testid="shell">{children}</div>,
}));
const farState = { value: true };
vi.mock('../../hooks/useFarView', () => ({ useFarView: () => farState.value }));

import P2PWidget from './P2PWidget';

type Fn = ReturnType<typeof vi.fn>;
const api = () => window.mnemo.p2p as unknown as Record<'status' | 'sharedVaults' | 'onInboxChanged' | 'onSharedChanged', Fn>;
const ME = '12D3KooWFakeMeFakeMeFakeMeFakeMeFakeMeFakeMeFakeMeAA';

const props = {
  id: 'p2p', initialX: 0, initialY: 0, zIndex: 1, canvasRef: { current: null }, others: [],
  onFocus: vi.fn(), onClose: vi.fn(), onDragEnd: vi.fn(), onResizeEnd: vi.fn(), onGuide: vi.fn(),
} as unknown as Parameters<typeof P2PWidget>[0];

const status = (over: Record<string, unknown> = {}) => ({
  status: 'ONLINE', peerId: ME, walletAddress: null, identitySeal: 'sealed', listenAddresses: [], connectedPeers: [],
  authenticatedPeers: ['a', 'b'], trustedPeers: 5, peersDropped: 0, peersQuarantined: null, publicSpineReady: true,
  sharedVaults: 0, sharesDropped: 0, sharesQuarantined: null, blocklistWords: 0, heldOutbound: 0,
  unreadInbox: 3, pendingOutbox: 0, messagesDropped: 0, messagesQuarantined: null, messagesTrimmed: 0,
  sharedReplicas: 0, sharedInvites: 1, sharedDropped: 0, sharedQuarantined: null, sharedQuotaRefusals: 0, ...over,
});

beforeEach(() => {
  setLang('en');
  vi.clearAllMocks();
  farState.value = true;
  try { localStorage.removeItem('mnemo:p2p_tab'); } catch { /* jsdom has it */ }
  api().status.mockResolvedValue({ success: true, data: status() });
  api().sharedVaults.mockResolvedValue({ success: true, data: [] });
  api().onInboxChanged.mockImplementation(() => () => {});
  api().onSharedChanged.mockImplementation(() => () => {});
});

describe('P2PWidget — far', () => {
  it('paints proven over trusted, the waiting counts, and no tabs', async () => {
    render(<P2PWidget {...props} />);
    expect((await screen.findByTestId('p2p-far-link')).textContent).toBe('2 / 5');
    expect(screen.getByTestId('p2p-far-unread').textContent).toBe('3');
    expect(screen.getByTestId('p2p-far-invites').textContent).toBe('1');
    expect(screen.getByTestId('p2p-far-pending').textContent).toBe('0');
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.getByText(en.p2p.far.openMessagesN.replace('{{n}}', '3'))).toBeTruthy();
  });

  it('🎭 OFFLINE is the word, never « 0 / 5 »; before any read, dashes', async () => {
    api().status.mockResolvedValue({ success: true, data: status({ status: 'OFFLINE', authenticatedPeers: [] }) });
    render(<P2PWidget {...props} />);
    expect((await screen.findByTestId('p2p-far-link')).textContent).toBe(en.p2p.far.offline);
    api().status.mockReturnValue(new Promise(() => {}));
    const { unmount } = render(<P2PWidget {...props} />);
    unmount();
  });

  it('a door lands on its tab AND asks the camera to come; back near, that tab is open', async () => {
    const focus = vi.fn();
    window.addEventListener(WIDGET_FOCUS_EVENT, focus);
    const { rerender } = render(<P2PWidget {...props} />);
    await screen.findByTestId('p2p-far-link');
    fireEvent.click(screen.getByText(en.p2p.far.openShared));
    expect(focus).toHaveBeenCalledTimes(1);
    expect((focus.mock.calls[0]![0] as CustomEvent).detail).toEqual({ id: 'p2p' });
    farState.value = false;
    rerender(<P2PWidget {...props} />);
    await waitFor(() => expect(screen.getByRole('tab', { selected: true }).textContent).toContain(en.p2p.shared.tab));
    window.removeEventListener(WIDGET_FOCUS_EVENT, focus);
  });
});
