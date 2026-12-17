// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * P2PShared.renderVault, pinned before it is split (CONVENTIONS §4.3).
 *
 * The tab is rendered with vaults that light every part of a card: creator or
 * not, removed, a headline of each shape, my copy uncompared, complete and
 * missing, files not made into memory (deep, wrong type, more than shown),
 * members in the three states with second-hand lines and an invite not
 * delivered, more files than shown (then the « more » button pressed), every
 * proposal status, retired marks, forks, and each reason a file is held. One
 * scenario presses « Sync now » with a call that never ends, so the card
 * shows its busy state. Recorded: the HTML of every vault card.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, beforeEach, afterEach, vi } from 'vitest';
import { join } from 'node:path';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import P2PShared from './P2PShared';
import { setLang } from '../../../i18n/useI18n';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

type Fn = ReturnType<typeof vi.fn>;
const api = () => window.mnemo.p2p as unknown as Record<'status' | 'peers' | 'sharedVaults' | 'sharedInvites' | 'onSharedChanged' | 'syncSharedNow', Fn>;
const captureApi = () => (window.mnemo.capture as unknown as Record<'destinations', Fn>).destinations;

const NOW = Date.parse('2026-12-11T12:00:00.000Z');
const BOB = '12D3KooWFakeBobFakeBobFakeBobFakeBobFakeBobFakeBobAA';
const BOB_W = '0x' + 'ab'.repeat(20);
const ALICE_W = '0x' + 'cd'.repeat(20);
const CHLOE_W = '0x' + 'ef'.repeat(20);
const DAN = '12D3KooWFakeDanFakeDanFakeDanFakeDanFakeDanFakeDanAA';
const DAN_W = '0x' + '12'.repeat(20);

const bob: P2PTrustedPeer = { peerId: BOB, walletAddress: BOB_W, label: 'Bob', addresses: [], addedAt: '2026-09-14' };
const dan: P2PTrustedPeer = { peerId: DAN, walletAddress: DAN_W, label: '', addresses: [], addedAt: '2026-10-01' };

const status: P2PStatus = {
  status: 'ONLINE', peerId: '12D3KooWmeMEmeMEmeMEmeMEmeMEmeMEmeMEmeMEme', walletAddress: ALICE_W, identitySeal: 'sealed',
  listenAddresses: [], connectedPeers: [], authenticatedPeers: [], trustedPeers: 1, peersDropped: 0, peersQuarantined: null,
  publicSpineReady: true, sharedVaults: 0, sharesDropped: 0, sharesQuarantined: null, blocklistWords: 0, heldOutbound: 0,
  unreadInbox: 0, pendingOutbox: 0, messagesDropped: 0, messagesQuarantined: null, messagesTrimmed: 0,
  sharedReplicas: 1, sharedInvites: 0, sharedDropped: 0, sharedQuarantined: null, sharedQuotaRefusals: 0,
};

const member = (over: Partial<P2PMemberSync> = {}): P2PMemberSync => ({
  walletAddress: BOB_W, label: 'Bob', peerId: BOB, state: 'unknown', ageMs: null, missingAtThem: null, missingAtMe: null, forks: null,
  secondHand: [], inviteDeliveredAt: '2026-09-14T22:00:00.000Z', ...over,
});

const file = (relPath: string, over: Partial<P2PSharedFile> = {}): P2PSharedFile => ({
  relPath, hash: '1'.repeat(64), parentHash: null, author: ALICE_W, authorLabel: '', authoredAt: 'x', receivedAt: 'x', fromPeerId: null,
  fork: false, holders: [], compared: 0, ...over,
});

const proposal = (id: string, over: Partial<P2PSharedProposal> = {}): P2PSharedProposal => ({
  id, relPath: `${id}.md`, kind: 'empty', hash: '1'.repeat(64), parentHash: '2'.repeat(64), author: BOB_W, authorLabel: 'Bob',
  authoredAt: '2026-12-02T10:00:00.000Z', fromPeerId: BOB, currentHash: '2'.repeat(64), currentLength: 1200, bodyLength: 0,
  receivedAt: '2026-12-02T10:00:01.000Z', status: 'pending', decidedAt: null, backupPath: null, canUndo: false, ...over,
});

let n = 0;
const vault = (over: Partial<P2PSharedVault> = {}): P2PSharedVault => {
  n += 1;
  const members = over.members ?? [member()];
  return {
    vaultId: String(n).padStart(32, 'v'), name: `Coffre ${n}`, createdBy: ALICE_W, createdAt: '2026-09-14T22:00:00.000Z', isCreator: true,
    workspaceId: `C:/vaults/${n}`, members, files: [], retired: [], forks: [], held: [],
    line: { mine: { files: 0, missing: null, comparedMembers: 0 }, members, headline: { total: members.length, upToDate: 0, behind: 0, unknown: members.length, measuredAgoMs: null } },
    lastScanAt: null, notMemory: null, revokedAt: null, proposals: [], ...over,
  };
};

interface Scenario { name: string; vaults: () => P2PSharedVault[]; peers?: P2PTrustedPeer[]; act?: 'more' | 'sync' }

const SCENARIOS: Scenario[] = [
  { name: 'creator, one member never compared', vaults: () => [vault()] },
  {
    name: 'measured: up to date, behind, stale, second-hand, invite not delivered, holders',
    peers: [bob, dan],
    vaults: () => {
      const up = member({ state: 'upToDate', ageMs: 240_000, missingAtThem: 0, missingAtMe: 0, forks: 0 });
      const behind = member({ walletAddress: CHLOE_W, label: 'Chloé', peerId: null, state: 'behind', ageMs: 3_700_000, missingAtThem: 2, missingAtMe: 1, forks: 1, inviteDeliveredAt: null });
      const stale = member({ walletAddress: DAN_W, label: 'Dan', peerId: DAN, state: 'unknown', ageMs: 90_000_000, secondHand: [
        { via: BOB_W, viaLabel: 'Bob', ageMs: 120_000, matchesMine: true, fileCount: 2 },
        { via: CHLOE_W, viaLabel: 'Chloé', ageMs: 7_200_000, matchesMine: false, fileCount: 1 },
      ] });
      return [vault({
        members: [up, behind, stale],
        files: [file('plan.md', { holders: [BOB_W], compared: 2 }), file('notes/b.md', { authorLabel: 'Bob', fork: true, compared: 0 })],
        line: { mine: { files: 2, missing: 1, comparedMembers: 2 }, members: [up, behind, stale], headline: { total: 3, upToDate: 1, behind: 1, unknown: 1, measuredAgoMs: 240_000 } },
        lastScanAt: '2026-12-11T11:58:00.000Z',
      })];
    },
  },
  {
    name: 'not the creator, removed, all up to date, my copy complete, files not made into memory',
    vaults: () => {
      const up = member({ state: 'upToDate', ageMs: 30_000, missingAtThem: 0, missingAtMe: 0, forks: 0 });
      return [vault({
        isCreator: false, createdBy: BOB_W, revokedAt: '2026-12-10T09:00:00.000Z', members: [up],
        line: { mine: { files: 4, missing: 0, comparedMembers: 1 }, members: [up], headline: { total: 1, upToDate: 1, behind: 0, unknown: 0, measuredAgoMs: 30_000 } },
        lastScanAt: '2026-12-09T12:00:00.000Z',
        notMemory: { depth: 2, extensions: ['.md'], count: 5, sample: [{ relPath: 'a/b/c/deep.md', reason: 'DEPTH' }, { relPath: 'photo.png', reason: 'EXTENSION' }, { relPath: 'README', reason: 'EXTENSION' }] },
      })];
    },
  },
  {
    name: 'no members at all, nothing measured, no file not made into memory',
    vaults: () => [vault({
      isCreator: false, createdBy: CHLOE_W, members: [],
      notMemory: { depth: -1, extensions: ['.md'], count: 0, sample: [] },
    })],
  },
  {
    name: 'more files than shown, then the more button',
    act: 'more',
    vaults: () => [vault({ files: Array.from({ length: 33 }, (_, i) => file(`f${String(i).padStart(2, '0')}.md`, { compared: i % 2, holders: i % 4 === 1 ? [BOB_W] : [] })) })],
  },
  {
    name: 'every proposal status, retired, forks, each held reason',
    vaults: () => [vault({
      proposals: [
        proposal('p1'),
        proposal('p2', { kind: 'shrink', bodyLength: 40 }),
        proposal('p3', { status: 'accepted', canUndo: true, backupPath: 'C:/u/b.md' }),
        proposal('p4', { status: 'refused' }),
        proposal('p5', { status: 'undone' }),
      ],
      retired: [{ relPath: 'old.md', hash: '3'.repeat(64), by: BOB_W, byLabel: 'Bob', at: 'x' }, { relPath: 'mine.md', hash: '4'.repeat(64), by: ALICE_W, byLabel: '', at: 'x' }],
      forks: [{ relPath: 'plan.md', keptAs: 'plan (Bob).md', author: BOB_W, at: 'x' }, { relPath: 'plan.md', keptAs: 'plan (Bob).md', author: BOB_W, at: 'y' }],
      held: [
        { relPath: 'keys.md', hash: '5'.repeat(64), reason: 'HELD: api key, blocked word, blocked word', at: 'x' },
        { relPath: 'words.md', hash: '5'.repeat(64), reason: 'HELD: blocked word', at: 'x' },
        { relPath: 'empty.md', hash: '5'.repeat(64), reason: 'HELD:', at: 'x' },
        { relPath: 'big.md', hash: '5'.repeat(64), reason: 'TOO_LARGE: 1911241 bytes', at: 'x' },
        { relPath: 'bin.md', hash: '5'.repeat(64), reason: 'NOT_UTF8', at: 'x' },
        { relPath: 'odd.md', hash: '5'.repeat(64), reason: 'WEIRD_CODE: something', at: 'x' },
      ],
    })],
  },
  {
    name: 'only decided proposals: no hint',
    vaults: () => [vault({ proposals: [proposal('q1', { status: 'refused' })] })],
  },
  {
    name: 'synchronizing: the card is busy',
    act: 'sync',
    vaults: () => [vault(), vault({ isCreator: false, createdBy: BOB_W })],
  },
];

let nowSpy: ReturnType<typeof vi.spyOn> | null = null;

beforeEach(() => {
  setLang('en');
  nowSpy = vi.spyOn(Date, 'now').mockReturnValue(NOW);
  api().status.mockResolvedValue({ success: true, data: status });
  api().sharedInvites.mockResolvedValue({ success: true, data: [] });
  api().onSharedChanged.mockImplementation(() => () => {});
  captureApi().mockResolvedValue({ success: true, data: { vaults: [] } });
});

afterEach(() => {
  nowSpy?.mockRestore();
});

async function play(s: Scenario): Promise<unknown> {
  n = 0;
  const vaults = s.vaults();
  api().peers.mockResolvedValue({ success: true, data: s.peers ?? [bob] });
  api().sharedVaults.mockResolvedValue({ success: true, data: vaults });
  api().syncSharedNow.mockImplementation(() => new Promise(() => {}));
  const { container } = render(<P2PShared />);
  await screen.findByText(vaults[0]?.name ?? '');
  await waitFor(() => { if (!container.querySelector('option')) throw new Error('peers not loaded'); });
  const cards = () => [...container.querySelectorAll('[data-testid^="shared-vault-"]')].map((e) => e.outerHTML);
  const before = cards();
  let after: string[] | null = null;
  if (s.act === 'more') {
    fireEvent.click(screen.getByRole('button', { name: /more/i }));
    after = cards();
  } else if (s.act === 'sync') {
    fireEvent.click(screen.getAllByTitle('Sync now')[0] as HTMLElement);
    await waitFor(() => { if (!container.querySelector('.animate-spin')) throw new Error('not busy'); });
    after = cards();
  }
  cleanup();
  return { before, after };
}

describe('P2PShared.renderVault, pinned (golden)', () => {
  it('every vault card reads exactly as before the split', async () => {
    checkGolden(join(__dirname, 'P2PShared.renderVault.golden.json'), await playTwice(SCENARIOS, play));
  });
});
