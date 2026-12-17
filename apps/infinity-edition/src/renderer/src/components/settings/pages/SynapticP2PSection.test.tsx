// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SynapticP2PSection — the facts it must keep apart, the gestures that must
 * reach main with exactly what the human gave, and the two screens over them.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SynapticP2PSection from './SynapticP2PSection';
import { setLang } from '../../../i18n/useI18n';
import en from '../../../i18n/locales/en.json';
import { encodeInvite, INVITE_PREFIX } from './synapticP2PModel';

type Fn = ReturnType<typeof vi.fn>;
type P2PMock = Record<'status' | 'card' | 'start' | 'stop' | 'peers' | 'addPeer' | 'removePeer' | 'dial' | 'query' | 'publish' | 'published', Fn>;
const api = () => window.mnemo.p2p as unknown as P2PMock;

const PEER = '12D3KooWFakeBobFakeBobFakeBobFakeBobFakeBobFakeBobAA';
const ME = '12D3KooWFakeMeFakeMeFakeMeFakeMeFakeMeFakeMeFakeMeAA';
const WALLET = '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd';

const BASE = {
  status: 'OFFLINE', peerId: ME, walletAddress: WALLET, identitySeal: 'sealed',
  listenAddresses: [], connectedPeers: [], authenticatedPeers: [],
  trustedPeers: 0, peersDropped: 0, peersQuarantined: null, publicSpineReady: true,
};
const status = (over: Record<string, unknown> = {}) =>
  api().status.mockResolvedValue({ success: true, data: { ...BASE, ...over } });

const alice = { peerId: PEER, walletAddress: WALLET, label: 'Alice', addresses: ['/ip4/192.168.1.10/tcp/7441/ws'], addedAt: '2026-09-14' };

beforeEach(() => {
  setLang('en');
  vi.clearAllMocks();
  try { localStorage.removeItem('mnemo:p2p_mode'); } catch { /* jsdom has it */ }
  status();
  api().peers.mockResolvedValue({ success: true, data: [] });
  api().published.mockResolvedValue({ success: true, data: [] });
  api().card.mockResolvedValue({ success: true, data: { peerId: ME, walletAddress: WALLET, addresses: [] } });
});

describe('SynapticP2PSection — simple mode (default)', () => {
  it('a fresh install: three steps, not reachable, nobody yet, and no id or key on screen', async () => {
    render(<SynapticP2PSection />);
    expect(await screen.findByText(en.p2p.reachableOff)).toBeTruthy();
    expect(screen.getByText(en.p2p.step1)).toBeTruthy();
    expect(screen.getByText(en.p2p.step2)).toBeTruthy();
    expect(screen.getByText(en.p2p.step3)).toBeTruthy();
    expect(screen.getByText(en.p2p.noPeers)).toBeTruthy();
    expect(screen.getByText(en.p2p.askNobody)).toBeTruthy();
    // simple mode never shows the machinery
    expect(screen.queryByText(ME)).toBeNull();
    expect(screen.queryByText(/12D3KooW/)).toBeNull();
    expect(screen.queryByText(en.p2p.state.offline)).toBeNull();
    expect(screen.queryByLabelText(en.p2p.categoryLabel)).toBeNull();
    // and warns that an invite made now carries no address
    expect(screen.getByText(en.p2p.inviteOffline)).toBeTruthy();
  });

  it('the bridge\'s boot error is shown BY NAME, not as "off"', async () => {
    api().status.mockResolvedValue({ success: false, error: 'IDENTITY_LOCKED: unlock the session' });
    render(<SynapticP2PSection />);
    expect(await screen.findByText(/IDENTITY_LOCKED/)).toBeTruthy();
    expect(screen.queryByText(en.p2p.reachableOff)).toBeNull();
  });

  it('reachable: the live counts, a verified contact marked as such, and the ask block open', async () => {
    status({ status: 'ONLINE', connectedPeers: [PEER], authenticatedPeers: [PEER] });
    api().peers.mockResolvedValue({ success: true, data: [alice] });
    render(<SynapticP2PSection />);
    expect(await screen.findByText(en.p2p.reachableOn)).toBeTruthy();
    expect(screen.getByText('1 connected, 1 verified')).toBeTruthy();
    expect(screen.getByText(en.p2p.connectedDot)).toBeTruthy();
    expect(screen.queryByText(en.p2p.askNobody)).toBeNull();
    expect(screen.queryByText(en.p2p.inviteOffline)).toBeNull();
  });

  it('the toggle calls start() while offline and shows main\'s refusal by name', async () => {
    api().start.mockResolvedValue({ success: false, error: 'EADDRINUSE 7441' });
    render(<SynapticP2PSection />);
    await screen.findByText(en.p2p.reachableOff);
    await userEvent.click(screen.getByRole('switch'));
    expect(api().start).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('EADDRINUSE 7441')).toBeTruthy();
    expect(api().stop).not.toHaveBeenCalled();
  });

  it('copy puts the INVITE LINE on the clipboard, not raw JSON', async () => {
    const dialog = window.mnemo.dialog as unknown as { copyText: Fn };
    dialog.copyText.mockResolvedValue({ success: true });
    render(<SynapticP2PSection />);
    await screen.findByText(en.p2p.reachableOff);
    await userEvent.click(screen.getByText(en.p2p.copyInvite));
    expect(await screen.findByText(en.p2p.copied)).toBeTruthy();
    const copiedText = dialog.copyText.mock.calls[0]![0] as string;
    expect(copiedText.startsWith(INVITE_PREFIX)).toBe(true);
    expect(copiedText).not.toContain('{');
  });

  it('a pasted non-invite is refused with its sentence and never reaches main', async () => {
    render(<SynapticP2PSection />);
    await screen.findByText(en.p2p.reachableOff);
    await userEvent.type(screen.getByLabelText(en.p2p.pasteInvite), 'hello alice');
    await userEvent.click(screen.getByText(en.p2p.add));
    expect(await screen.findByText(en.p2p.cardError.NOT_JSON)).toBeTruthy();
    expect(api().addPeer).not.toHaveBeenCalled();
  });

  it('a pasted invite line reaches main with its fields plus the name, then the list is re-read', async () => {
    api().addPeer.mockResolvedValue({ success: true, data: alice });
    render(<SynapticP2PSection />);
    await screen.findByText(en.p2p.reachableOff);
    const invite = `here you go: ${encodeInvite({ peerId: PEER, walletAddress: WALLET, addresses: alice.addresses })}`;
    fireEvent.change(screen.getByLabelText(en.p2p.pasteInvite), { target: { value: invite } });
    await userEvent.type(screen.getByLabelText(en.p2p.label), 'Alice');
    api().peers.mockResolvedValue({ success: true, data: [alice] });
    await userEvent.click(screen.getByText(en.p2p.add));
    await waitFor(() => expect(api().addPeer).toHaveBeenCalledWith({ peerId: PEER, walletAddress: WALLET, addresses: alice.addresses, label: 'Alice' }));
    expect(await screen.findByText('Alice')).toBeTruthy();
  });

  it('connecting answers with a plain sentence — the raw code stays in pro mode', async () => {
    status({ status: 'ONLINE' });
    api().peers.mockResolvedValue({ success: true, data: [alice] });
    api().dial.mockResolvedValue({ success: true, data: { success: false, peerId: PEER, latencyMs: 30, error: 'NOT_TRUSTED_BY_PEER' } });
    render(<SynapticP2PSection />);
    await screen.findByText('Alice');
    await userEvent.click(screen.getByText(en.p2p.dial));
    expect(api().dial).toHaveBeenCalledWith(PEER);
    expect(await screen.findByText(en.p2p.verdict.notTrustedByPeer)).toBeTruthy();
    expect(screen.queryByText(/NOT_TRUSTED_BY_PEER/)).toBeNull();
  });

  it('removing asks first, and a "no" touches nothing', async () => {
    api().peers.mockResolvedValue({ success: true, data: [alice] });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<SynapticP2PSection />);
    await screen.findByText('Alice');
    await userEvent.click(screen.getByLabelText(en.p2p.remove));
    expect(confirm).toHaveBeenCalled();
    expect(api().removePeer).not.toHaveBeenCalled();
    confirm.mockRestore();
  });

  // The typed shelf moved to the ADVANCED screen on 2026-09-15. Field, on the
  // simple screen: "c'est une messagerie ça ?" — a title, a text and a Send
  // button is the grammar of a message, and the simple screen now answers the
  // question the feature is actually for: give a contact a VAULT. The shelf is
  // still the shelf, it just no longer speaks first.
  it('sharing a typed note sends title and text, and the list is re-read (advanced screen)', async () => {
    localStorage.setItem('mnemo:p2p_mode', 'pro');
    api().publish.mockResolvedValue({ success: true, data: { entryId: 3 } });
    render(<SynapticP2PSection />);
    await screen.findByText(en.p2p.state.offline);
    await userEvent.type(screen.getByLabelText(en.p2p.titleField), 'ADR-7');
    await userEvent.type(screen.getByLabelText(en.p2p.contentField), 'keep it cleartext');
    api().published.mockResolvedValue({ success: true, data: [{ id: 3, category: 'TEAM_CHRONICLE', title: 'ADR-7', content: 'keep it cleartext', hash_sha256: 'h', shared_by: ME, created_at: 'now' }] });
    await userEvent.click(screen.getByText(en.p2p.publishBtn));
    await waitFor(() => expect(api().publish).toHaveBeenCalledWith({ category: 'TEAM_CHRONICLE', title: 'ADR-7', content: 'keep it cleartext' }));
    expect(await screen.findByText(en.p2p.publishedOk)).toBeTruthy();
    expect(await screen.findByText('ADR-7')).toBeTruthy();
  });

  it('a list that could not be read is SAID, never left stale as if it were the list', async () => {
    api().peers.mockResolvedValue({ success: false, error: 'PEERS_UNREADABLE' });
    render(<SynapticP2PSection />);
    expect(await screen.findByText(/PEERS_UNREADABLE/)).toBeTruthy();
    expect(screen.getByText(en.p2p.reachableOff)).toBeTruthy();
  });

  it('a refused clipboard is said, not shown as a button that did nothing', async () => {
    const dialog = window.mnemo.dialog as unknown as { copyText: Fn };
    dialog.copyText.mockResolvedValue({ success: false });
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    render(<SynapticP2PSection />);
    await screen.findByText(en.p2p.reachableOff);
    await userEvent.click(screen.getByText(en.p2p.copyInvite));
    expect(await screen.findByText(en.p2p.copyFailed)).toBeTruthy();
    expect(screen.queryByText(en.p2p.copied)).toBeNull();
  });
});

describe('SynapticP2PSection — pro mode', () => {
  it('the link switches, the choice is remembered, and the machinery appears with its names', async () => {
    status({ status: 'ONLINE', listenAddresses: ['/ip4/192.168.1.5/tcp/7441/ws/p2p/x'] });
    api().card.mockResolvedValue({ success: true, data: { peerId: ME, walletAddress: WALLET, addresses: ['/ip4/192.168.1.5/tcp/7441/ws/p2p/x'] } });
    render(<SynapticP2PSection />);
    await screen.findByText(en.p2p.reachableOn);
    await userEvent.click(screen.getByText(en.p2p.mode.pro));
    expect(await screen.findByText(en.p2p.state.online)).toBeTruthy();
    expect(localStorage.getItem('mnemo:p2p_mode')).toBe('pro');
    expect(screen.getByText('1 address(es) on the invite.')).toBeTruthy();
    expect(screen.getByLabelText(en.p2p.categoryLabel)).toBeTruthy();
    // details are behind a click, and then show the id and the key
    await userEvent.click(screen.getByText(en.p2p.showDetails));
    expect(await screen.findByText(ME)).toBeTruthy();
    expect(screen.getByText(WALLET)).toBeTruthy();
    expect(screen.getByText('/ip4/192.168.1.5/tcp/7441/ws/p2p/x')).toBeTruthy();
  });

  it('a connection outcome shows the raw code beside the sentence', async () => {
    localStorage.setItem('mnemo:p2p_mode', 'pro');
    status({ status: 'ONLINE' });
    api().peers.mockResolvedValue({ success: true, data: [alice] });
    api().dial.mockResolvedValue({ success: true, data: { success: false, peerId: PEER, latencyMs: 30, error: 'ADDRESS_MISMATCH' } });
    render(<SynapticP2PSection />);
    await screen.findByText('Alice');
    await userEvent.click(screen.getByText(en.p2p.dial));
    expect(await screen.findByText(en.p2p.verdict.walletMismatch)).toBeTruthy();
    expect(screen.getByText(/ADDRESS_MISMATCH/)).toBeTruthy();
  });

  it('a published entry shows its category as a LABEL, never a raw key', async () => {
    localStorage.setItem('mnemo:p2p_mode', 'pro');
    api().published.mockResolvedValue({ success: true, data: [{ id: 3, category: 'API_CONTRACT', title: 'sdk.query v2', content: 'x', hash_sha256: 'h', shared_by: ME, created_at: 'now' }] });
    render(<SynapticP2PSection />);
    await screen.findByText('sdk.query v2');
    // The label appears in the select too; what matters is that it appears as a
    // label at all and that no raw key does.
    expect(screen.getAllByText(new RegExp(en.p2p.categories.apiContract)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/p2p\.categor/)).toBeNull();
  });
});

/**
 * P2P-1 (2026-11-14): taking back a vault lent to a contact was a grey 10 px
 * bin inside the reader's name pill, with nothing on hover, and removing a
 * contact was a bin alone. Both now say what they do in words.
 */
describe('SynapticP2PSection — taking access back is a word (P2P-1)', () => {
  type ShareMock = Record<'vaults' | 'grants' | 'revokeVault', Fn>;
  const share = () => window.mnemo.p2p as unknown as ShareMock;
  const vault = { workspaceId: 'C:/vaults/notes', displayName: 'NOTES', kind: 'MINE', app: null, chronicleCount: 12, eligible: true, reason: null };

  it('a reader of a lent vault has a « Remove access » button, asked first, that reaches main', async () => {
    api().peers.mockResolvedValue({ success: true, data: [alice] });
    share().vaults.mockResolvedValueOnce({ success: true, data: [vault] });
    share().grants.mockResolvedValueOnce({ success: true, data: [{ peerId: PEER, workspaceId: vault.workspaceId, grantedAt: '2026-11-01' }] });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    try {
      render(<SynapticP2PSection />);
      const revoke = await screen.findByText(en.p2p.revokeAccess);
      expect(revoke.tagName).toBe('BUTTON');
      // The sentence is one hover away, with the reader's name.
      expect(revoke.getAttribute('title')).toBe(en.p2p.share.revoke.replace('{{name}}', 'Alice'));
      await userEvent.click(revoke);
      expect(confirm).toHaveBeenCalled();
      await waitFor(() => expect(share().revokeVault).toHaveBeenCalledWith(PEER, vault.workspaceId));
    } finally {
      confirm.mockRestore();
    }
  });

  it('removing a contact says « Remove » in words, not a bin alone', async () => {
    api().peers.mockResolvedValue({ success: true, data: [alice] });
    render(<SynapticP2PSection />);
    const remove = await screen.findByLabelText(en.p2p.remove);
    expect(remove.textContent?.trim()).toBe(en.p2p.remove);
  });
});
