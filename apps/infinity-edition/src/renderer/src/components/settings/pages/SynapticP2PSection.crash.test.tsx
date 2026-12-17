// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SynapticP2PSection.crash.test.tsx — a dialog chunk that does not arrive
 * costs the dialog, and nothing else.
 *
 * 🪤 This file exists because a first attempt did NOT prove it. It made the
 * dialog's first IPC call throw, which lands in a promise nobody awaits — an
 * unhandled rejection, not a render error — so no boundary was ever involved
 * and removing the boundary left the test green. The failure a boundary
 * actually catches is the lazy import REJECTING, which is the shape of the
 * 2026-09-12 Notes crash (doc: `lazyBoundaryDrift.test.ts`).
 *
 * The window-level boundary is kept in the tree exactly so the test can assert
 * it is never the one that catches.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import SynapticP2PSection from './SynapticP2PSection';
import { setLang } from '../../../i18n/useI18n';
import en from '../../../i18n/locales/en.json';

// The chunk never arrives. Everything else on the page is fine.
vi.mock('./VaultShareDialog', () =>
  Promise.reject(new TypeError('Failed to fetch dynamically imported module: VaultShareDialog.tsx')));

type Fn = ReturnType<typeof vi.fn>;
const api = () => window.mnemo.p2p as unknown as Record<'status' | 'card' | 'peers' | 'published' | 'vaults' | 'grants' | 'blocklist' | 'scanVault', Fn>;

const ME = '12D3KooWFakeMeFakeMeFakeMeFakeMeFakeMeFakeMeFakeMeAA';
const BOB = '12D3KooWFakeBobFakeBobFakeBobFakeBobFakeBobFakeBobAA';
const WALLET = '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd';

beforeEach(() => {
  setLang('en');
  vi.clearAllMocks();
  try { localStorage.removeItem('mnemo:p2p_mode'); } catch { /* jsdom has it */ }
  vi.spyOn(console, 'error').mockImplementation(() => {});
  api().status.mockResolvedValue({ success: true, data: {
    status: 'OFFLINE', peerId: ME, walletAddress: WALLET, identitySeal: 'sealed',
    listenAddresses: [], connectedPeers: [], authenticatedPeers: [],
    trustedPeers: 1, peersDropped: 0, peersQuarantined: null, publicSpineReady: true,
    sharedVaults: 0, sharesDropped: 0, sharesQuarantined: null, blocklistWords: 0, heldOutbound: 0,
  } });
  api().card.mockResolvedValue({ success: true, data: { peerId: ME, walletAddress: WALLET, addresses: [] } });
  api().peers.mockResolvedValue({ success: true, data: [{ peerId: BOB, walletAddress: WALLET, label: 'Bob', addresses: [], addedAt: 'x' }] });
  api().published.mockResolvedValue({ success: true, data: [] });
  api().vaults.mockResolvedValue({ success: true, data: [
    { workspaceId: 'ws-cours', displayName: 'Cours', kind: 'MINE', app: null, chronicleCount: 42, eligible: true, reason: null },
    { workspaceId: 'ws-journal', displayName: 'Journal', kind: 'MINE', app: null, chronicleCount: 7, eligible: false, reason: 'MAXIMUM' },
  ] });
  api().grants.mockResolvedValue({ success: true, data: [] });
  api().blocklist.mockResolvedValue({ success: true, data: [] });
});

describe('a share dialog that will not load', () => {
  it('takes the dialog down, not the P2P screen, and not the window', async () => {
    render(
      <ErrorBoundary fallbackLabel="Settings" surface="widget:settings">
        <SynapticP2PSection />
      </ErrorBoundary>,
    );
    expect(await screen.findByText('Cours')).toBeTruthy();
    await userEvent.click(screen.getByText(en.p2p.share.give));

    // The dialog's own boundary caught it…
    await waitFor(() => expect(screen.getByText(/VaultShareDialog/)).toBeTruthy());
    // …and everything the page was showing is still there.
    expect(screen.getByText('Cours')).toBeTruthy();
    expect(screen.getByText('Journal')).toBeTruthy();
    expect(screen.getByTitle(en.p2p.share.reason.maximum)).toBeTruthy();
    expect(screen.getByText(en.p2p.reachableOff)).toBeTruthy();
    // The window-level boundary never had to catch anything.
    expect(screen.queryByText(/^Settings$/)).toBeNull();
  });
});
