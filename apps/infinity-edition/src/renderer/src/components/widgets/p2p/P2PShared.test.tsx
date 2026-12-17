// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * P2PShared — the CABLE of the « Coffres partagés » tab (doc 107 lot 7).
 *
 * What is pinned: an invite waits for a WHERE before « Accepter » does
 * anything and nothing is written on decline; « nouveau coffre » follows the
 * capture recipe before the accept/create call; the sync line paints three
 * states and an unknown member is never green; « chez n sur m » appears only
 * when someone was compared; a refusal lands by name where the human looks;
 * « Synchroniser » offline refuses without calling main; a push repaints.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import P2PShared from './P2PShared';
import { setLang } from '../../../i18n/useI18n';
import en from '../../../i18n/locales/en.json';

type Fn = ReturnType<typeof vi.fn>;
type P2PMock = Record<
  'status' | 'peers' | 'sharedVaults' | 'sharedInvites' | 'createSharedVault' | 'inviteToSharedVault' | 'revokeFromSharedVault'
  | 'acceptSharedInvite' | 'declineSharedInvite' | 'leaveSharedVault' | 'syncSharedNow' | 'onSharedChanged' | 'answerSharedProposal',
  Fn
>;
const api = () => window.mnemo.p2p as unknown as P2PMock;
const captureApi = () => (window.mnemo.capture as unknown as Record<'destinations', Fn>).destinations;
const vaultApi = () => window.mnemo.vault as unknown as Record<'getConfig' | 'create' | 'setDocWatch' | 'delete', Fn>;
const dialogApi = () => (window.mnemo.dialog as unknown as Record<'selectFolder', Fn>).selectFolder;

const BOB = '12D3KooWFakeBobFakeBobFakeBobFakeBobFakeBobFakeBobAA';
const BOB_W = '0x' + 'ab'.repeat(20);
const ALICE_W = '0x' + 'cd'.repeat(20);
const VID = 'e'.repeat(32);
const bob: P2PTrustedPeer = { peerId: BOB, walletAddress: BOB_W, label: 'Bob', addresses: [], addedAt: '2026-09-14' };

const status = (over: Partial<P2PStatus> = {}): P2PStatus => ({
  status: 'ONLINE', peerId: '12D3KooWmeMEmeMEmeMEmeMEmeMEmeMEmeMEmeMEme', walletAddress: ALICE_W, identitySeal: 'sealed',
  listenAddresses: [], connectedPeers: [], authenticatedPeers: [], trustedPeers: 1, peersDropped: 0, peersQuarantined: null,
  publicSpineReady: true, sharedVaults: 0, sharesDropped: 0, sharesQuarantined: null, blocklistWords: 0, heldOutbound: 0,
  unreadInbox: 0, pendingOutbox: 0, messagesDropped: 0, messagesQuarantined: null, messagesTrimmed: 0,
  sharedReplicas: 1, sharedInvites: 0, sharedDropped: 0, sharedQuarantined: null, sharedQuotaRefusals: 0, ...over,
});

const member = (over: Partial<P2PMemberSync> = {}): P2PMemberSync => ({
  walletAddress: BOB_W, label: 'Bob', peerId: BOB, state: 'unknown', ageMs: null, missingAtThem: null, missingAtMe: null, forks: null,
  secondHand: [], inviteDeliveredAt: '2026-09-14T22:00:00.000Z', ...over,
});

const vault = (over: Partial<P2PSharedVault> = {}): P2PSharedVault => ({
  vaultId: VID, name: 'Résultats', createdBy: ALICE_W, createdAt: '2026-09-14T22:00:00.000Z', isCreator: true, workspaceId: 'C:/vaults/resultats',
  members: [member()], files: [], retired: [], forks: [], held: [],
  line: { mine: { files: 0, missing: null, comparedMembers: 0 }, members: [member()], headline: { total: 1, upToDate: 0, behind: 0, unknown: 1, measuredAgoMs: null } },
  lastScanAt: null, notMemory: null, revokedAt: null, proposals: [], ...over,
});

const invite: P2PSharedInvite = { vaultId: 'f'.repeat(32), name: 'Cours', createdBy: BOB_W, fromPeerId: BOB, members: [{ wallet: BOB_W, label: 'Bob' }, { wallet: ALICE_W, label: '' }], receivedAt: '2026-09-14T22:00:00.000Z' };

beforeEach(() => {
  setLang('en');
  vi.clearAllMocks();
  api().status.mockResolvedValue({ success: true, data: status() });
  api().peers.mockResolvedValue({ success: true, data: [bob] });
  api().sharedVaults.mockResolvedValue({ success: true, data: [vault()] });
  api().sharedInvites.mockResolvedValue({ success: true, data: [] });
  api().onSharedChanged.mockImplementation(() => () => {});
  captureApi().mockResolvedValue({ success: true, data: { vaults: [{ workspaceId: 'C:/vaults/cours', name: 'Cours', extensions: ['.md', '.txt'] }, { workspaceId: 'C:/vaults/pics', name: 'Photos', extensions: ['.png'] }] } });
  dialogApi().mockResolvedValue('C:/Users/x/Documents/partage');
  vaultApi().getConfig.mockResolvedValue({ rootPath: 'C:/root' });
  vaultApi().create.mockResolvedValue({ success: true, manifest: { absolutePath: 'C:/root/Partagé · Cours' } });
  vaultApi().setDocWatch.mockResolvedValue({ success: true });
});

describe('a wipe another member sent (pentest 2026-12, P2P-05)', () => {
  const proposal = (over: Partial<P2PSharedProposal> = {}): P2PSharedProposal => ({
    id: 'a1b2c3d4e5f60718', relPath: 'plan.md', kind: 'empty', hash: '1'.repeat(64), parentHash: '2'.repeat(64), author: BOB_W, authorLabel: 'Bob',
    authoredAt: '2026-12-02T10:00:00.000Z', fromPeerId: BOB, currentHash: '2'.repeat(64), currentLength: 1200, bodyLength: 0,
    receivedAt: '2026-12-02T10:00:01.000Z', status: 'pending', decidedAt: null, backupPath: null, canUndo: false, ...over,
  });

  it('says who wants to empty which file, that nothing changes before the answer, and sends the answer', async () => {
    api().sharedVaults.mockResolvedValue({ success: true, data: [vault({ proposals: [proposal()] })] });
    api().answerSharedProposal.mockResolvedValue({ success: true, data: vault() });
    render(<P2PShared />);
    const line = en.p2p.shared.proposals.empty.replace('{{name}}', 'Bob').replace('{{path}}', 'plan.md').replace('{{before}}', '1200');
    expect(await screen.findByText(line)).toBeTruthy();
    expect(screen.getByText(en.p2p.shared.proposals.hint)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: en.p2p.shared.proposals.refuse }));
    await waitFor(() => expect(api().answerSharedProposal).toHaveBeenCalledWith(VID, 'a1b2c3d4e5f60718', 'refuse'));
    await userEvent.click(screen.getByRole('button', { name: en.p2p.shared.proposals.accept }));
    await waitFor(() => expect(api().answerSharedProposal).toHaveBeenCalledWith(VID, 'a1b2c3d4e5f60718', 'accept'));
  });

  it('an accepted wipe the file still holds offers Undo; a stale answer is said in words', async () => {
    api().sharedVaults.mockResolvedValue({ success: true, data: [vault({ proposals: [proposal({ status: 'accepted', backupPath: 'C:/u/b.md', canUndo: true })] })] });
    api().answerSharedProposal.mockResolvedValue({ success: false, error: 'PROPOSAL_STALE' });
    render(<P2PShared />);
    await userEvent.click(await screen.findByRole('button', { name: en.p2p.shared.proposals.undo }));
    await waitFor(() => expect(api().answerSharedProposal).toHaveBeenCalledWith(VID, 'a1b2c3d4e5f60718', 'undo'));
    expect(await screen.findByText(en.p2p.shared.refusal.proposalStale)).toBeTruthy();
  });

  it('my own wipe waiting at a member, or refused by one, is said in the sync report', async () => {
    api().syncSharedNow.mockResolvedValue({ success: true, data: { vaults: 1, exchanged: 1, unreachable: [], refused: [], revoked: [], filesSent: 0, held: 0, quotaReached: [], awaitingApproval: ['Bob'], wipeRefused: ['Chloé'] } });
    render(<P2PShared />);
    await screen.findByText('Résultats');
    await userEvent.click(screen.getByTitle(en.p2p.shared.sync.button));
    const expected = en.p2p.shared.sync.report.replace('{{exchanged}}', '1').replace('{{files}}', '0').replace('{{held}}', '0')
      + ' · ' + en.p2p.shared.sync.awaitingApproval.replace('{{names}}', 'Bob')
      + ' · ' + en.p2p.shared.sync.wipeRefused.replace('{{names}}', 'Chloé');
    expect(await screen.findByText(expected)).toBeTruthy();
  });
});

describe('the sync line on screen', () => {
  it('🚨 a member never compared is « unknown », never green, and the headline is the shape, not « all up to date »', async () => {
    render(<P2PShared />);
    expect(await screen.findByText('Résultats')).toBeTruthy();
    expect(screen.getByTestId('member-state').textContent).toBe(en.p2p.shared.state.unknown);
    expect(screen.getByText(en.p2p.shared.detail.never)).toBeTruthy();
    expect(screen.getByTestId('shared-headline').textContent).toContain(en.p2p.shared.headline.shape.replace('{{upToDate}}', '0').replace('{{behind}}', '0').replace('{{unknown}}', '1').replace('{{total}}', '1'));
    // No member compared: my copy has no verdict, and no file says « chez n sur m ».
    expect(screen.getByTestId('shared-mine').textContent).toContain(en.p2p.shared.mine.uncompared.replace('{{files}}', '0'));
  });

  it('measured: up to date with its age, behind with the side, a second-hand line under the member it is ABOUT, holders per file', async () => {
    const chloe = member({ walletAddress: '0x' + 'ef'.repeat(20), label: 'Chloé', peerId: null, state: 'unknown', ageMs: null, secondHand: [{ via: BOB_W, viaLabel: 'Bob', ageMs: 120_000, matchesMine: true, fileCount: 2 }] });
    const bobUp = member({ state: 'upToDate', ageMs: 240_000, missingAtThem: 0, missingAtMe: 0, forks: 0 });
    api().sharedVaults.mockResolvedValue({ success: true, data: [vault({
      members: [bobUp, chloe],
      files: [{ relPath: 'plan.md', hash: '1'.repeat(64), parentHash: null, author: ALICE_W, authorLabel: '', authoredAt: 'x', receivedAt: 'x', fromPeerId: null, fork: false, holders: [BOB_W], compared: 1 }],
      line: { mine: { files: 1, missing: 0, comparedMembers: 1 }, members: [bobUp, chloe], headline: { total: 2, upToDate: 1, behind: 0, unknown: 1, measuredAgoMs: 240_000 } },
    })] });
    render(<P2PShared />);
    expect(await screen.findByText('plan.md')).toBeTruthy();
    const states = screen.getAllByTestId('member-state').map((e) => e.textContent);
    expect(states).toEqual([en.p2p.shared.state.upToDate, en.p2p.shared.state.unknown]);
    expect(screen.getByText(en.p2p.shared.ago.minutes.replace('{{n}}', '4'))).toBeTruthy();
    expect(screen.getByText(en.p2p.shared.secondHand.replace('{{via}}', 'Bob').replace('{{verdict}}', en.p2p.shared.secondHandMatch).replace('{{ago}}', en.p2p.shared.ago.minutes.replace('{{n}}', '2')))).toBeTruthy();
    expect(screen.getByText(en.p2p.shared.holders.replace('{{n}}', '1').replace('{{m}}', '1'))).toBeTruthy();
    expect(screen.getByTestId('shared-headline').textContent).toContain(en.p2p.shared.measured.replace('{{ago}}', en.p2p.shared.ago.minutes.replace('{{n}}', '4')));
  });
});

describe('invites', () => {
  it('« Accepter » does nothing until a WHERE is chosen; then main is called with that vault; « Refuser » writes nothing', async () => {
    api().sharedInvites.mockResolvedValue({ success: true, data: [invite] });
    api().acceptSharedInvite.mockResolvedValue({ success: true, data: vault({ vaultId: invite.vaultId, name: 'Cours', isCreator: false }) });
    api().declineSharedInvite.mockResolvedValue({ success: true, data: { declined: true } });
    render(<P2PShared />);
    expect(await screen.findByText(en.p2p.shared.invites.from.replace('{{vault}}', 'Cours').replace('{{name}}', 'Bob').replace('{{n}}', '2'))).toBeTruthy();
    const accept = screen.getByText(en.p2p.shared.invites.accept).closest('button')!;
    expect(accept.disabled).toBe(true);
    fireEvent.click(accept);
    expect(api().acceptSharedInvite).not.toHaveBeenCalled();

    // Only vaults that accept Markdown are offered — Photos is not.
    const where = screen.getByLabelText(en.p2p.shared.create.where, { selector: `#p2p-invite-where-${invite.vaultId}` });
    expect(Array.from((where as HTMLSelectElement).options).map((o) => o.textContent)).toEqual([en.p2p.shared.create.where, 'Cours', en.p2p.shared.create.newVault]);
    await userEvent.selectOptions(where, 'C:/vaults/cours');
    await userEvent.click(accept);
    await waitFor(() => expect(api().acceptSharedInvite).toHaveBeenCalledWith(invite.vaultId, 'C:/vaults/cours'));
    expect(vaultApi().create).not.toHaveBeenCalled();
  });

  it('« nouveau coffre » follows the recipe (folder → create → watch) BEFORE the accept; a cancelled folder accepts nothing and says so', async () => {
    api().sharedInvites.mockResolvedValue({ success: true, data: [invite] });
    api().acceptSharedInvite.mockResolvedValue({ success: true, data: vault({ vaultId: invite.vaultId, name: 'Cours', isCreator: false }) });
    render(<P2PShared />);
    await screen.findByText(en.p2p.shared.invites.accept);
    const where = screen.getByLabelText(en.p2p.shared.create.where, { selector: `#p2p-invite-where-${invite.vaultId}` });
    await userEvent.selectOptions(where, '--new--');

    dialogApi().mockResolvedValueOnce(null);
    await userEvent.click(screen.getByText(en.p2p.shared.invites.accept));
    expect(await screen.findByText(en.p2p.shared.cancelled)).toBeTruthy();
    expect(api().acceptSharedInvite).not.toHaveBeenCalled();

    await userEvent.click(screen.getByText(en.p2p.shared.invites.accept));
    await waitFor(() => expect(api().acceptSharedInvite).toHaveBeenCalledWith(invite.vaultId, 'C:/root/Partagé · Cours'));
    expect(vaultApi().create).toHaveBeenCalledWith(expect.objectContaining({ parentDir: 'C:/root', displayName: 'Shared · Cours' }));
    expect(vaultApi().setDocWatch).toHaveBeenCalledWith('C:/root/Partagé · Cours', expect.objectContaining({ path: 'C:/Users/x/Documents/partage', extensions: ['.md', '.txt'] }));
  });

  it('a watcher that cannot be set rolls the new vault back and refuses BY NAME — nothing accepted', async () => {
    api().sharedInvites.mockResolvedValue({ success: true, data: [invite] });
    vaultApi().setDocWatch.mockResolvedValue({ success: false, error: 'WATCH_DENIED' });
    vaultApi().delete.mockResolvedValue({ success: true });
    render(<P2PShared />);
    await screen.findByText(en.p2p.shared.invites.accept);
    await userEvent.selectOptions(screen.getByLabelText(en.p2p.shared.create.where, { selector: `#p2p-invite-where-${invite.vaultId}` }), '--new--');
    await userEvent.click(screen.getByText(en.p2p.shared.invites.accept));
    expect(await screen.findByText('WATCH_DENIED')).toBeTruthy();
    expect(vaultApi().delete).toHaveBeenCalledWith({ path: 'C:/root/Partagé · Cours', deleteDocs: false });
    expect(api().acceptSharedInvite).not.toHaveBeenCalled();
  });
});

describe('what the file read had to say', () => {
  it('a quarantined shared-vaults file is SAID on the tab — never an emptier list', async () => {
    api().status.mockResolvedValue({ success: true, data: status({ sharedQuarantined: 'C:/x/synaptic-shared-vaults.json.corrupt-1', sharedDropped: 2, sharedReplicas: 0 }) });
    api().sharedVaults.mockResolvedValue({ success: true, data: [] });
    render(<P2PShared />);
    expect((await screen.findByTestId('shared-quarantined')).textContent).toBe(en.p2p.shared.quarantined.replace('{{path}}', 'C:/x/synaptic-shared-vaults.json.corrupt-1'));
    expect(screen.getByText(en.p2p.shared.dropped.replace('{{n}}', '2'))).toBeTruthy();
    // And the scope is said before any choice is made.
    expect(screen.getByText(en.p2p.shared.scopeHint)).toBeTruthy();
  });
});

describe('create, invite, sync, leave', () => {
  it('create needs a name AND a where; a refusal from main lands by name with its raw code', async () => {
    api().createSharedVault.mockResolvedValue({ success: false, error: 'VAULT_ALREADY_REPLICATED' });
    render(<P2PShared />);
    await screen.findByText('Résultats');
    const create = screen.getByText(en.p2p.shared.create.button).closest('button')!;
    expect(create.disabled).toBe(true);
    await userEvent.type(screen.getByLabelText(en.p2p.shared.create.name), 'Labo');
    expect(create.disabled).toBe(true);
    await userEvent.selectOptions(screen.getByLabelText(en.p2p.shared.create.where, { selector: '#p2p-shared-new-where' }), 'C:/vaults/cours');
    expect(create.disabled).toBe(false);
    await userEvent.click(create);
    await waitFor(() => expect(api().createSharedVault).toHaveBeenCalledWith('Labo', 'C:/vaults/cours'));
    expect(await screen.findByText(en.p2p.shared.refusal.alreadyReplicated)).toBeTruthy();
    expect(screen.getByText('VAULT_ALREADY_REPLICATED')).toBeTruthy();
  });

  it('the creator invites a contact who is not yet a member; a member already in is not offered', async () => {
    const chloe: P2PTrustedPeer = { peerId: '12D3KooWchloeCHLOEchloeCHLOEchloeCHLOEchloe', walletAddress: '0x' + 'ef'.repeat(20), label: 'Chloé', addresses: [], addedAt: 'x' };
    api().peers.mockResolvedValue({ success: true, data: [bob, chloe] });
    api().inviteToSharedVault.mockResolvedValue({ success: true, data: vault() });
    render(<P2PShared />);
    await screen.findByText('Résultats');
    const select = screen.getByLabelText(en.p2p.shared.invite.select) as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual([en.p2p.shared.invite.select, 'Chloé']);
    await userEvent.selectOptions(select, chloe.peerId);
    await userEvent.click(screen.getByText(en.p2p.shared.invite.button));
    await waitFor(() => expect(api().inviteToSharedVault).toHaveBeenCalledWith(VID, chloe.peerId));
    expect(await screen.findByText(en.p2p.shared.invite.done.replace('{{name}}', 'Chloé'))).toBeTruthy();
  });

  it('« Synchroniser » offline refuses without calling main; online it reports the COUNTS and names the unreachable', async () => {
    api().status.mockResolvedValue({ success: true, data: status({ status: 'OFFLINE' }) });
    render(<P2PShared />);
    await screen.findByText('Résultats');
    await userEvent.click(screen.getByTitle(en.p2p.shared.sync.button));
    expect(await screen.findByText(en.p2p.shared.refusal.offline)).toBeTruthy();
    expect(api().syncSharedNow).not.toHaveBeenCalled();
  });

  it('online: the report line', async () => {
    api().syncSharedNow.mockResolvedValue({ success: true, data: { vaults: 1, exchanged: 1, unreachable: ['Chloé'], refused: [], revoked: [], filesSent: 3, held: 1, quotaReached: [] } });
    render(<P2PShared />);
    await screen.findByText('Résultats');
    await userEvent.click(screen.getByTitle(en.p2p.shared.sync.button));
    await waitFor(() => expect(api().syncSharedNow).toHaveBeenCalledWith(VID));
    const expected = en.p2p.shared.sync.report.replace('{{exchanged}}', '1').replace('{{files}}', '3').replace('{{held}}', '1') + ' · ' + en.p2p.shared.sync.unreachable.replace('{{names}}', 'Chloé');
    expect(await screen.findByText(expected)).toBeTruthy();
  });

  it('🚨 a member who ANSWERED with a refusal, a quota that stopped the push, and my own removal are each said apart from « unreachable »', async () => {
    api().syncSharedNow.mockResolvedValue({ success: true, data: { vaults: 1, exchanged: 0, unreachable: [], refused: [{ name: 'Alice', code: 'NOT_A_MEMBER' }], revoked: ['Résultats'], filesSent: 0, held: 0, quotaReached: ['Bob'] } });
    render(<P2PShared />);
    await screen.findByText('Résultats');
    await userEvent.click(screen.getByTitle(en.p2p.shared.sync.button));
    const expected = en.p2p.shared.sync.report.replace('{{exchanged}}', '0').replace('{{files}}', '0').replace('{{held}}', '0')
      + ' · ' + en.p2p.shared.sync.refused.replace('{{names}}', 'Alice (NOT_A_MEMBER)')
      + ' · ' + en.p2p.shared.sync.quotaReached.replace('{{names}}', 'Bob')
      + ' · ' + en.p2p.shared.sync.revoked;
    expect(await screen.findByText(expected)).toBeTruthy();
    expect(screen.queryByText(new RegExp(en.p2p.shared.sync.unreachable.replace('{{names}}', '')))).toBeNull();
  });

  it('🚨 a vault the creator removed me from says so first; a member past its daily quota is said; a held file says why in words', async () => {
    api().status.mockResolvedValue({ success: true, data: status({ sharedQuotaRefusals: 4 }) });
    api().sharedVaults.mockResolvedValue({ success: true, data: [vault({
      isCreator: false, createdBy: ALICE_W, revokedAt: '2026-09-15T10:00:00.000Z',
      held: [{ relPath: 'notes.md', hash: 'h', reason: 'NOT_UTF8', at: '2026-09-15T10:00:00.000Z' }],
    })] });
    render(<P2PShared />);
    expect((await screen.findByTestId('shared-revoked')).textContent).toContain(en.p2p.shared.revokedMe.split('{{name}}')[1]!.trim().slice(0, 20));
    expect((await screen.findByTestId('shared-quota-refusals')).textContent).toBe(en.p2p.shared.quotaRefusals.replace('{{n}}', '4'));
    expect(screen.getByText(`notes.md · ${en.p2p.shared.heldReason.notUtf8}`)).toBeTruthy();
    expect(screen.queryByText(/NOT_UTF8/)).toBeNull();
  });

  // 🚨 Synced is not remembered: the files the local watcher ignores are named, with why.
  it('names the synced files that make no memory here, and how many more', async () => {
    api().sharedVaults.mockResolvedValue({ success: true, data: [vault({
      notMemory: {
        depth: 1, extensions: ['.md'], count: 5,
        sample: [{ relPath: 'a/b/two.md', reason: 'DEPTH' }, { relPath: 'plain.txt', reason: 'EXTENSION' }],
      },
    })] });
    render(<P2PShared />);
    const box = await screen.findByTestId('shared-not-memory');
    expect(box.textContent).toContain(en.p2p.shared.notMemory.line.replace('{{n}}', '5'));
    expect(box.textContent).toContain(en.p2p.shared.notMemory.deep.replace('{{path}}', 'a/b/two.md').replace('{{depth}}', '1'));
    expect(box.textContent).toContain(en.p2p.shared.notMemory.ext.replace('{{path}}', 'plain.txt').replace('{{ext}}', '.txt'));
    expect(box.textContent).toContain(en.p2p.shared.notMemory.more.replace('{{n}}', '3'));
  });

  it.each([
    ['not measured', null],
    ['measured, every file read', { depth: 5, extensions: ['.md'], count: 0, sample: [] }],
  ])('says nothing about memory when %s', async (_what, notMemory) => {
    api().sharedVaults.mockResolvedValue({ success: true, data: [vault({ notMemory })] });
    render(<P2PShared />);
    await screen.findByTestId('shared-headline');
    expect(screen.queryByTestId('shared-not-memory')).toBeNull();
  });

  it('a vault I still belong to carries no removal line, and no quota line when nothing was refused', async () => {
    render(<P2PShared />);
    await screen.findByText('Résultats');
    expect(screen.queryByTestId('shared-revoked')).toBeNull();
    expect(screen.queryByTestId('shared-quota-refusals')).toBeNull();
  });

  it('leave asks first, and a push from main repaints the list', async () => {
    let push: (() => void) | null = null;
    api().onSharedChanged.mockImplementation((cb: () => void) => { push = cb; return () => {}; });
    api().leaveSharedVault.mockResolvedValue({ success: true, data: { left: true } });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<P2PShared />);
    await screen.findByText('Résultats');
    await userEvent.click(screen.getByTitle(en.p2p.shared.leave));
    expect(confirm).toHaveBeenCalledWith(en.p2p.shared.leaveConfirm.replace('{{vault}}', 'Résultats'));
    expect(api().leaveSharedVault).not.toHaveBeenCalled();

    api().sharedVaults.mockResolvedValue({ success: true, data: [] });
    push!();
    expect(await screen.findByText(en.p2p.shared.list.empty)).toBeTruthy();
    confirm.mockRestore();
  });
});
