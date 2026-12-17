// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * P2PSettings — the page paints the title once, and the card under it does
 * not paint it again (field 2026-09-15: the card moved out of Governance).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import P2PSettings from './P2PSettings';
import SynapticP2PSection from './SynapticP2PSection';
import { setLang } from '../../../i18n/useI18n';
import en from '../../../i18n/locales/en.json';

type Fn = ReturnType<typeof vi.fn>;
const api = () => window.mnemo.p2p as unknown as Record<'status' | 'card' | 'peers' | 'published', Fn>;

const ME = '12D3KooWFakeMeFakeMeFakeMeFakeMeFakeMeFakeMeFakeMeAA';
const WALLET = '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd';

beforeEach(() => {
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

describe('P2PSettings', () => {
  it('paints the title and the promise ONCE, and mounts the card without its own header', async () => {
    render(<P2PSettings />);
    expect(await screen.findByText(en.p2p.reachableOff)).toBeTruthy(); // the card is up
    expect(screen.getAllByText(en.p2p.title)).toHaveLength(1);
    expect(screen.getAllByText(en.p2p.hint)).toHaveLength(1);
    // Simple mode is the default: its card title is NOT painted under the page title.
    expect(screen.queryByText(en.p2p.simpleTitle)).toBeNull();
    // The mode switch still lives on the card: the header cannot carry it.
    expect(screen.getByText(en.p2p.mode.pro)).toBeTruthy();
  });

  it('in pro mode the card still paints neither the title nor the promise a second time', async () => {
    render(<P2PSettings />);
    expect(await screen.findByText(en.p2p.reachableOff)).toBeTruthy();
    fireEvent.click(screen.getByText(en.p2p.mode.pro));
    expect(await screen.findByText(en.p2p.mode.simple)).toBeTruthy(); // switched
    expect(screen.getAllByText(en.p2p.title)).toHaveLength(1);
    expect(screen.getAllByText(en.p2p.hint)).toHaveLength(1);
  });

  it('the card on its own (no page) keeps its self-contained header', async () => {
    render(<SynapticP2PSection />);
    expect(await screen.findByText(en.p2p.reachableOff)).toBeTruthy();
    expect(screen.getByText(en.p2p.simpleTitle)).toBeTruthy();
    expect(screen.getByText(en.p2p.simpleHint)).toBeTruthy();
  });
});
