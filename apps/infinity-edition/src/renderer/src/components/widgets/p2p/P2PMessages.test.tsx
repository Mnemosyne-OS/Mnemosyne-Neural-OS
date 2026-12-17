// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * P2PMessages.test — the chat view: what it SAYS about main's answers, the
 * bubble that appears before main answers, the keys of the composer, the push
 * that replaces the poll, and the lot-6 gestures (reply, delete, archive) kept.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent, within, act } from '@testing-library/react';
import { setLang } from '../../../i18n/useI18n';
import en from '../../../i18n/locales/en.json';
import P2PMessages from './P2PMessages';

type Fn = ReturnType<typeof vi.fn>;
const api = () => window.mnemo.p2p as unknown as Record<'status' | 'peers' | 'inbox' | 'outbox' | 'sendMessage' | 'markRead' | 'deleteMessage' | 'peerAlias' | 'onInboxChanged', Fn>;

const ALICE = '12D3KooWaliceALICEaliceALICEaliceALICEaliceAL';
/** Literal key, not Record<string, …>: the index signature would make the lookup possibly-undefined. */
const archiveApi = () => (window.mnemo.p2p as unknown as Record<'archiveConversation', Fn>).archiveConversation;
const ALICE_WALLET = '0x' + 'ab'.repeat(20);
const IN_ID = '11111111-1111-4111-8111-111111111111';
const OUT_ID = '22222222-2222-4222-8222-222222222222';

const status = (over: Partial<P2PStatus> = {}): P2PStatus => ({
  status: 'OFFLINE', peerId: '12D3KooWmeMEmeMEmeMEmeMEmeMEmeMEmeMEmeMEme', walletAddress: '0x' + 'cd'.repeat(20), identitySeal: 'sealed',
  listenAddresses: [], connectedPeers: [], authenticatedPeers: [], trustedPeers: 1, peersDropped: 0, peersQuarantined: null,
  publicSpineReady: true, sharedVaults: 0, sharesDropped: 0, sharesQuarantined: null, blocklistWords: 0, heldOutbound: 0,
  unreadInbox: 1, pendingOutbox: 0, messagesDropped: 0, messagesQuarantined: null, messagesTrimmed: 0,
  sharedReplicas: 0, sharedInvites: 0, sharedDropped: 0, sharedQuarantined: null, sharedQuotaRefusals: 0, ...over,
});

const inbound = (over: Partial<P2PMessage> = {}): P2PMessage => ({
  id: IN_ID, direction: 'in', peerId: ALICE, walletAddress: ALICE_WALLET, subject: 'sprint 12', body: 'the tunnel opened\non the 14th',
  createdAt: '2026-09-15T10:00:00.000Z', sentAt: '2026-09-15T09:59:00.000Z', deliveredAt: null, readAt: null, attempts: 0, lastError: null, ...over,
});
const outbound = (over: Partial<P2PMessage> = {}): P2PMessage => ({
  id: OUT_ID, direction: 'out', peerId: ALICE, walletAddress: ALICE_WALLET, subject: '', body: 'read this when back',
  createdAt: '2026-09-15T11:00:00.000Z', sentAt: null, deliveredAt: null, readAt: null, attempts: 1, lastError: 'NOT_CONNECTED', ...over,
});

let inboxListener: ((p: { unread: number }) => void) | null = null;
const unsubscribe = vi.fn();

/** Opens Alice's conversation from the list (a narrow jsdom window shows the list first). */
async function openAlice(name = 'Alice') {
  const list = await screen.findByTestId('p2p-chat-threads');
  fireEvent.click(within(list).getByText(name));
  return screen.getByTestId('p2p-chat-thread');
}

const composer = () => screen.getByLabelText(en.p2p.mail.body) as HTMLTextAreaElement;

beforeEach(() => {
  cleanup();
  setLang('en');
  vi.clearAllMocks();
  try { localStorage.removeItem('mnemo:p2p_mode'); } catch { /* jsdom has it */ }
  inboxListener = null;
  api().status.mockResolvedValue({ success: true, data: status() });
  api().peers.mockResolvedValue({ success: true, data: [{ peerId: ALICE, walletAddress: ALICE_WALLET, label: 'Alice', addresses: [], addedAt: 'x' }] });
  api().inbox.mockResolvedValue({ success: true, data: [inbound()] });
  api().outbox.mockResolvedValue({ success: true, data: [outbound()] });
  api().markRead.mockResolvedValue({ success: true, data: { read: true } });
  api().deleteMessage.mockResolvedValue({ success: true, data: { deleted: true } });
  api().peerAlias.mockResolvedValue({ success: true, data: { alias: 'dream-weaver', source: 'registry' } });
  api().onInboxChanged.mockImplementation((cb: (p: { unread: number }) => void) => { inboxListener = cb; return unsubscribe; });
});

afterEach(() => { vi.restoreAllMocks(); });

describe('P2PMessages — the chat view', () => {
  it('lists one conversation per contact with its last line and unread count', async () => {
    render(<P2PMessages />);
    const list = await screen.findByTestId('p2p-chat-threads');
    const row = within(list).getByText('Alice').closest('button')!;
    expect(row.getAttribute('data-unread')).toBe('true');
    // The newest line is mine (the outbound record is newer): said as « You: ».
    expect(row.textContent).toContain('You: read this when back');
    expect(row.textContent).toContain('1');
    // Nothing is marked read until the conversation is OPEN.
    expect(api().markRead).not.toHaveBeenCalled();
  });

  it('opening it shows bubbles oldest first, a received one as TEXT with its provenance, marks it read, asks the registry for the PROVEN wallet', async () => {
    render(<P2PMessages />);
    const thread = await openAlice();
    const bubbles = within(thread).getAllByTestId('p2p-chat-bubble');
    expect(bubbles.map((b) => b.getAttribute('data-mine'))).toEqual(['false', 'true']);
    const body = within(thread).getByTestId('p2p-mail-body');
    expect(body.textContent).toBe('sprint 12the tunnel opened\non the 14th');
    expect(body.querySelectorAll('*').length).toBe(1); // the subject line, nothing else: text, never markup
    expect(within(thread).getByText(en.p2p.mail.untrusted)).toBeTruthy();
    await waitFor(() => expect(api().markRead).toHaveBeenCalledWith(IN_ID));
    await waitFor(() => expect(screen.getByTestId('p2p-mail-alias').textContent).toContain('dream-weaver'));
    expect(api().peerAlias).toHaveBeenCalledWith(ALICE_WALLET);
  });

  it('a markRead that fails is SAID and not retried in a loop while the message still reads unread', async () => {
    api().markRead.mockResolvedValue({ success: false, error: 'ENOSPC' });
    render(<P2PMessages />);
    await openAlice();
    expect((await screen.findByTestId('p2p-chat-action-error')).textContent).toContain('ENOSPC');
    // Let the re-reads that follow settle: the inbox mock still says unread every time.
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(api().markRead.mock.calls.filter(([id]) => id === IN_ID)).toHaveLength(1);
  });

  it('🎭 a registry that could not be asked is "not checked", never "no pseudonym"', async () => {
    api().peerAlias.mockResolvedValue({ success: false, error: 'P2P_UNAVAILABLE' });
    render(<P2PMessages />);
    await openAlice();
    await waitFor(() => expect(screen.getByTestId('p2p-mail-alias').textContent).toBe(en.p2p.mail.aliasUnverified));
    expect(screen.queryByText(en.p2p.mail.aliasNone)).toBeNull();
  });

  it('Enter sends at once as a « sending » bubble; Shift+Enter does not send; the answer turns it into the real record', async () => {
    let answer!: (v: unknown) => void;
    api().sendMessage.mockReturnValue(new Promise((r) => { answer = r; }));
    render(<P2PMessages />);
    const thread = await openAlice();
    fireEvent.change(composer(), { target: { value: 'are you there?' } });
    fireEvent.keyDown(composer(), { key: 'Enter', shiftKey: true });
    expect(api().sendMessage).not.toHaveBeenCalled();
    fireEvent.keyDown(composer(), { key: 'Enter' });
    expect(api().sendMessage).toHaveBeenCalledWith(ALICE, '', 'are you there?');
    // Before main answers: the bubble is there, said as sending, and the composer is empty.
    const sending = within(thread).getAllByTestId('p2p-chat-bubble').at(-1)!;
    expect(sending.getAttribute('data-state')).toBe('sending');
    expect(sending.textContent).toContain(en.p2p.chat.state.sending);
    expect(composer().value).toBe('');

    const NEW_ID = '33333333-3333-4333-8333-333333333333';
    const written = outbound({ id: NEW_ID, body: 'are you there?', attempts: 0, lastError: null, createdAt: '2026-09-15T12:00:00.000Z' });
    // Main's box holds it from now on: the read that follows the answer finds it there too.
    api().outbox.mockResolvedValue({ success: true, data: [written, outbound()] });
    await act(async () => {
      answer({ success: true, data: { message: written, delivered: false, error: null } });
    });
    await waitFor(() => expect(within(thread).queryByText(en.p2p.chat.state.sending, { exact: false })).toBeNull());
    const bubbles = within(thread).getAllByTestId('p2p-chat-bubble');
    // Written, not delivered: « waiting », never « delivered » — and shown ONCE.
    expect(bubbles.filter((b) => b.textContent!.includes('are you there?'))).toHaveLength(1);
    expect(bubbles.at(-1)!.getAttribute('data-state')).toBe('pending');
  });

  it('an Enter that ends an input-method composition never sends', async () => {
    render(<P2PMessages />);
    await openAlice();
    fireEvent.change(composer(), { target: { value: '你好' } });
    fireEvent.keyDown(composer(), { key: 'Enter', keyCode: 229 });
    expect(api().sendMessage).not.toHaveBeenCalled();
  });

  it('a message the guard held is refused BY NAME with what was held, the bubble goes, and the words come back', async () => {
    api().sendMessage.mockResolvedValue({ success: false, error: 'MESSAGE_HELD: GITHUB_TOKEN' });
    render(<P2PMessages />);
    const thread = await openAlice();
    fireEvent.change(composer(), { target: { value: 'ghp_secret' } });
    fireEvent.keyDown(composer(), { key: 'Enter' });
    const note = await screen.findByTestId('p2p-mail-send-note');
    expect(note.textContent).toContain(en.p2p.mail.sendHeld);
    expect(note.textContent).toContain('GITHUB_TOKEN');
    expect(composer().value).toBe('ghp_secret');
    expect(within(thread).queryByText('ghp_secret', { selector: '.p2p-chat__bubble' })).toBeNull();
  });

  it('says plainly where the contact stands: offline here, away, or reachable', async () => {
    const { unmount } = render(<P2PMessages />);
    await openAlice();
    expect(screen.getByTestId('p2p-chat-presence').textContent).toBe(en.p2p.chat.presence.nodeOffline.replace('{{name}}', 'Alice'));
    unmount();

    api().status.mockResolvedValue({ success: true, data: status({ status: 'ONLINE' }) });
    const second = render(<P2PMessages />);
    await openAlice();
    expect(screen.getByTestId('p2p-chat-presence').textContent).toBe(en.p2p.chat.presence.away.replace('{{name}}', 'Alice'));
    second.unmount();

    api().status.mockResolvedValue({ success: true, data: status({ status: 'ONLINE', authenticatedPeers: [ALICE] }) });
    render(<P2PMessages />);
    await openAlice();
    expect(screen.getByTestId('p2p-chat-presence').getAttribute('data-presence')).toBe('reachable');
  });

  it('a held or refused message of mine says so under its bubble, with what was held', async () => {
    api().outbox.mockResolvedValue({ success: true, data: [outbound({ lastError: 'MESSAGE_HELD: blocked word' })] });
    render(<P2PMessages />);
    const thread = await openAlice();
    const mine = within(thread).getAllByTestId('p2p-chat-bubble').at(-1)!;
    expect(mine.getAttribute('data-state')).toBe('held');
    expect(within(mine).getByTestId('p2p-chat-delivery').textContent).toContain('MESSAGE_HELD: blocked word');
  });

  it('main\'s push re-reads the box, a burst of pushes is coalesced, and no timer polls; the subscription is released on unmount', async () => {
    const intervals = vi.spyOn(globalThis, 'setInterval');
    const { unmount } = render(<P2PMessages />);
    const thread = await openAlice();
    expect(inboxListener).not.toBeNull();
    api().inbox.mockResolvedValue({ success: true, data: [inbound({ readAt: 'x' }), inbound({ id: '44444444-4444-4444-8444-444444444444', subject: '', body: 'a second one', createdAt: '2026-09-15T12:00:00.000Z' })] });
    const before = api().inbox.mock.calls.length;
    act(() => { for (let i = 0; i < 5; i += 1) inboxListener!({ unread: 1 }); });
    expect(await within(thread).findByText('a second one')).toBeTruthy();
    // One read in flight + one trailing, never five.
    expect(api().inbox.mock.calls.length - before).toBeLessThanOrEqual(3);
    // The new message arrived in the OPEN conversation: it is read.
    await waitFor(() => expect(api().markRead).toHaveBeenCalledWith('44444444-4444-4444-8444-444444444444'));
    expect(intervals.mock.calls.filter(([, ms]) => typeof ms === 'number' && ms >= 1000)).toEqual([]);
    unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('with no contact and an empty box it says so, and there is nothing to write into', async () => {
    api().peers.mockResolvedValue({ success: true, data: [] });
    api().inbox.mockResolvedValue({ success: true, data: [] });
    api().outbox.mockResolvedValue({ success: true, data: [] });
    render(<P2PMessages />);
    expect(await screen.findByText(en.p2p.mail.noContacts)).toBeTruthy();
    expect(screen.queryByLabelText(en.p2p.mail.body)).toBeNull();
  });

  // ── Lot 6, kept: reply, delete, archive ───────────────────────────────────

  it('Reply names what it answers and sends nothing; the next line carries « Re: » once', async () => {
    api().sendMessage.mockResolvedValue({ success: true, data: { message: outbound({ id: '55555555-5555-4555-8555-555555555555', subject: 'Re: sprint 12', body: 'yes' }), delivered: false, error: null } });
    render(<P2PMessages />);
    const thread = await openAlice();
    const received = within(thread).getAllByTestId('p2p-chat-bubble')[0]!;
    fireEvent.click(within(received).getByLabelText(en.p2p.mail.reply));
    expect(screen.getByTestId('p2p-chat-reply').textContent).toContain('sprint 12');
    expect(api().sendMessage).not.toHaveBeenCalled();
    fireEvent.change(composer(), { target: { value: 'yes' } });
    fireEvent.keyDown(composer(), { key: 'Enter' });
    await waitFor(() => expect(api().sendMessage).toHaveBeenCalledWith(ALICE, 'Re: sprint 12', 'yes'));
    expect(screen.queryByTestId('p2p-chat-reply')).toBeNull();
  });

  it('deleting a pending message asks with « it never will » and deletes it by direction', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<P2PMessages />);
    const thread = await openAlice();
    const mine = within(thread).getAllByTestId('p2p-chat-bubble').at(-1)!;
    fireEvent.click(within(mine).getByLabelText(en.p2p.mail.delete));
    expect(confirm).toHaveBeenCalledWith(en.p2p.mail.deletePendingConfirm);
    await waitFor(() => expect(api().deleteMessage).toHaveBeenCalledWith(OUT_ID, 'out'));
  });

  it('🚨 a contact removed from the trust list keeps a readable, archivable conversation, named as removed, with no composer', async () => {
    const GONE = '12D3KooWgoneGONEgoneGONEgoneGONEgoneGONEgoneGO';
    const dest = window.mnemo.capture.destinations as unknown as Fn;
    dest.mockResolvedValue({ success: true, data: { vaults: [{ workspaceId: 'C:/v/notes', name: 'Notes', extensions: ['.md'] }] } });
    api().peers.mockResolvedValue({ success: true, data: [] });
    api().inbox.mockResolvedValue({ success: true, data: [inbound({ peerId: GONE })] });
    api().outbox.mockResolvedValue({ success: true, data: [] });
    archiveApi().mockResolvedValue({ success: true, data: { path: 'x', fileName: 'x.md', workspaceId: 'C:/v/notes', messages: 1 } });
    render(<P2PMessages />);
    const list = await screen.findByTestId('p2p-chat-threads');
    const row = within(list).getByText(/\(no longer a contact\)/);
    fireEvent.click(row);
    expect(screen.getByTestId('p2p-chat-presence').getAttribute('data-presence')).toBe('formerContact');
    expect(screen.queryByLabelText(en.p2p.mail.body)).toBeNull();
    fireEvent.click(screen.getByLabelText(en.p2p.mail.archiveTitle));
    fireEvent.change(screen.getByLabelText(en.p2p.mail.archiveVault), { target: { value: 'C:/v/notes' } });
    fireEvent.click(screen.getByText(en.p2p.mail.archiveBtn));
    await waitFor(() => expect(archiveApi()).toHaveBeenCalledWith(GONE, 'C:/v/notes', expect.any(Object)));
  });

  it('the archive offers only vaults that accept Markdown, recalls the contact\'s vault, and calls main with both', async () => {
    const dest = window.mnemo.capture.destinations as unknown as Fn;
    dest.mockResolvedValue({ success: true, data: { vaults: [
      { workspaceId: 'C:/v/notes', name: 'Notes', extensions: ['.md', '.txt'] },
      { workspaceId: 'C:/v/photos', name: 'Photos', extensions: ['.jpg', '.png'] },
    ] } });
    api().peers.mockResolvedValue({ success: true, data: [{ peerId: ALICE, walletAddress: ALICE_WALLET, label: 'Alice', addresses: [], addedAt: 'x', archiveVault: 'C:/v/notes' }] });
    archiveApi().mockResolvedValue({ success: true, data: { path: 'C:/v/notes/Conversation P2P - Alice.md', fileName: 'Conversation P2P - Alice.md', workspaceId: 'C:/v/notes', messages: 3 } });
    render(<P2PMessages />);
    await openAlice();
    fireEvent.click(screen.getByLabelText(en.p2p.mail.archiveTitle));
    const vaultSelect = screen.getByLabelText(en.p2p.mail.archiveVault) as HTMLSelectElement;
    const options = Array.from(vaultSelect.options).map((o) => o.textContent);
    expect(options).toContain('Notes');
    expect(options).not.toContain('Photos');
    expect(vaultSelect.value).toBe('C:/v/notes'); // the standing choice recalled
    fireEvent.click(screen.getByText(en.p2p.mail.archiveBtn));
    // The archive's sentences go as RAW templates in the app's language: main fills the {{…}}.
    await waitFor(() => expect(archiveApi()).toHaveBeenCalledWith(ALICE, 'C:/v/notes', expect.objectContaining({ title: en.p2p.archiveDoc.title, neverDelivered: en.p2p.archiveDoc.neverDelivered })));
    expect(Object.keys(archiveApi().mock.calls[0]![2] as object)).toHaveLength(10);
    expect((await screen.findByTestId('p2p-mail-archive-note')).textContent).toContain('3 message(s) archived into Notes');
  });

  it('« new vault » follows the capture recipe: folder picked, vault created, watcher set — and a cancelled pick writes nothing', async () => {
    const pick = window.mnemo.dialog.selectFolder as unknown as Fn;
    // Literal keys, not Record<string, …>: the index signature would make every lookup possibly-undefined.
    const vault = window.mnemo.vault as unknown as Record<'getConfig' | 'create' | 'setDocWatch' | 'delete', Fn>;
    pick.mockResolvedValueOnce(null);
    render(<P2PMessages />);
    await openAlice();
    fireEvent.click(screen.getByLabelText(en.p2p.mail.archiveTitle));
    fireEvent.change(screen.getByLabelText(en.p2p.mail.archiveVault), { target: { value: '--new--' } });
    fireEvent.click(screen.getByText(en.p2p.mail.archiveBtn));
    expect((await screen.findByTestId('p2p-mail-archive-note')).textContent).toBe(en.p2p.mail.archiveCancelled);
    expect(vault.create).not.toHaveBeenCalled();
    expect(archiveApi()).not.toHaveBeenCalled();

    pick.mockResolvedValueOnce('C:/Users/me/Messages Alice');
    vault.getConfig.mockResolvedValueOnce({ rootPath: 'C:/root' });
    vault.create.mockResolvedValueOnce({ success: true, manifest: { absolutePath: 'C:/root/messages-alice' } });
    vault.setDocWatch.mockResolvedValueOnce({ success: true });
    archiveApi().mockResolvedValueOnce({ success: true, data: { path: 'p', fileName: 'Conversation P2P - Alice.md', workspaceId: 'C:/root/messages-alice', messages: 1 } });
    fireEvent.click(screen.getByText(en.p2p.mail.archiveBtn));
    await waitFor(() => expect(archiveApi()).toHaveBeenCalledWith(ALICE, 'C:/root/messages-alice', expect.any(Object)));
    expect(vault.create).toHaveBeenCalledWith(expect.objectContaining({ parentDir: 'C:/root', displayName: 'Messages · Alice' }));
    expect(vault.setDocWatch).toHaveBeenCalledWith('C:/root/messages-alice', expect.objectContaining({ path: 'C:/Users/me/Messages Alice', extensions: ['.md', '.txt'], enabled: true }));
  });

  it('a watcher that cannot be set rolls the seconds-old vault back, and nothing is archived', async () => {
    const pick = window.mnemo.dialog.selectFolder as unknown as Fn;
    const vault = window.mnemo.vault as unknown as Record<'getConfig' | 'create' | 'setDocWatch' | 'delete', Fn>;
    pick.mockResolvedValueOnce('C:/x');
    vault.getConfig.mockResolvedValueOnce({ rootPath: 'C:/root' });
    vault.create.mockResolvedValueOnce({ success: true, manifest: { absolutePath: 'C:/root/messages-alice' } });
    vault.setDocWatch.mockResolvedValueOnce({ success: false, error: 'TARGET_OVERLAP' });
    render(<P2PMessages />);
    await openAlice();
    fireEvent.click(screen.getByLabelText(en.p2p.mail.archiveTitle));
    fireEvent.change(screen.getByLabelText(en.p2p.mail.archiveVault), { target: { value: '--new--' } });
    fireEvent.click(screen.getByText(en.p2p.mail.archiveBtn));
    expect((await screen.findByTestId('p2p-mail-archive-note')).textContent).toContain('TARGET_OVERLAP');
    expect(vault.delete).toHaveBeenCalledWith({ path: 'C:/root/messages-alice', deleteDocs: false });
    expect(archiveApi()).not.toHaveBeenCalled();
  });

  it('a quarantined or trimmed messages file is SAID on screen, not only counted in main', async () => {
    api().status.mockResolvedValue({ success: true, data: status({ messagesQuarantined: 'C:/x/synaptic-messages.json.corrupt-1', messagesTrimmed: 3 }) });
    render(<P2PMessages />);
    expect((await screen.findByTestId('p2p-mail-quarantined')).textContent).toContain('synaptic-messages.json.corrupt-1');
    // By test id: a bare /3/ also matched a fixture time (« 3:00 AM » in some time zones).
    expect(screen.getByTestId('p2p-mail-trimmed').textContent).toContain('3');
  });

  it('a list that could not be read is SAID, never left as an empty conversation', async () => {
    api().inbox.mockResolvedValue({ success: false, error: 'IDENTITY_LOCKED: unlock first' });
    render(<P2PMessages />);
    expect(await screen.findByText(/IDENTITY_LOCKED/)).toBeTruthy();
  });
});
