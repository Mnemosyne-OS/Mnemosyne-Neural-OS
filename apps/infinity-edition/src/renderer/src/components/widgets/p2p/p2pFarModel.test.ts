// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * p2pFarModel — the far view's figures: measured or absent, never a confident zero.
 */
import { describe, it, expect } from 'vitest';
import { p2pFarFigures, farCount } from './p2pFarModel';

const status = (over: Partial<P2PStatus> = {}): P2PStatus => ({
  status: 'ONLINE', peerId: 'p', walletAddress: null, identitySeal: 'sealed', listenAddresses: [], connectedPeers: [],
  authenticatedPeers: ['a', 'b'], trustedPeers: 5, peersDropped: 0, peersQuarantined: null, publicSpineReady: true,
  sharedVaults: 0, sharesDropped: 0, sharesQuarantined: null, blocklistWords: 0, heldOutbound: 0,
  unreadInbox: 3, pendingOutbox: 1, messagesDropped: 0, messagesQuarantined: null, messagesTrimmed: 0,
  sharedReplicas: 2, sharedInvites: 1, sharedDropped: 0, sharedQuarantined: null, sharedQuotaRefusals: 0, ...over,
});
const vault = (upToDate: number, total: number): P2PSharedVault => ({
  vaultId: 'v', name: 'x', createdBy: '0x', createdAt: '', isCreator: true, workspaceId: 'w', members: [], files: [], retired: [], forks: [], held: [],
  line: { mine: { files: 0, missing: null, comparedMembers: 0 }, members: [], headline: { total, upToDate, behind: 0, unknown: total - upToDate, measuredAgoMs: null } },
  lastScanAt: null, notMemory: null, revokedAt: null, proposals: [],
});

describe('p2pFarFigures', () => {
  it('ONLINE: proven over trusted; the waiting counts; replicas and how many are not in step', () => {
    expect(p2pFarFigures(status(), [vault(2, 2), vault(1, 3), vault(0, 0)])).toEqual({
      link: { kind: 'online', proven: 2, trusted: 5 }, unread: 3, invites: 1, pending: 1, shared: { replicas: 3, notInStep: 1 },
    });
  });

  it('🎭 OFFLINE is the word, never « 0 / 5 »; nothing read is unknown with dashes; a list not read is absent, not « none »', () => {
    expect(p2pFarFigures(status({ status: 'OFFLINE', authenticatedPeers: [] }), null).link).toEqual({ kind: 'offline', trusted: 5 });
    expect(p2pFarFigures(null, null)).toEqual({ link: { kind: 'unknown' }, unread: null, invites: null, pending: null, shared: null });
    expect(farCount(null)).toBe('—');
    expect(farCount(0)).toBe('0');
  });
});
