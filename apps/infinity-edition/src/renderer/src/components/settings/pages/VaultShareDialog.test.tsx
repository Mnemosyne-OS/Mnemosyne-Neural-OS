// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultShareDialog + the vaults block — the CABLE, not the pieces.
 *
 * What is pinned: a vault that may not be shared is on screen WITH its reason,
 * the scan's three silences say three different things, the blocklist shown
 * back is what main will enforce, a refusal lands where the human is looking,
 * and Escape grants nothing.
 */
import { StrictMode } from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SynapticP2PSection from './SynapticP2PSection';
import { setLang } from '../../../i18n/useI18n';
import en from '../../../i18n/locales/en.json';

type Fn = ReturnType<typeof vi.fn>;
type P2PMock = Record<
  'status' | 'card' | 'peers' | 'published' | 'vaults' | 'grants' | 'grantVault' | 'revokeVault' | 'blocklist' | 'setBlocklist' | 'scanVault',
  Fn
>;
const api = () => window.mnemo.p2p as unknown as P2PMock;

const ME = '12D3KooWFakeMeFakeMeFakeMeFakeMeFakeMeFakeMeFakeMeAA';
const BOB = '12D3KooWFakeBobFakeBobFakeBobFakeBobFakeBobFakeBobAA';
const WALLET = '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd';

const bob = { peerId: BOB, walletAddress: WALLET, label: 'Bob', addresses: ['/ip4/192.168.1.10/tcp/7441/ws'], addedAt: '2026-09-15' };
const cours = { workspaceId: 'ws-cours', displayName: 'Cours', kind: 'MINE', app: null, chronicleCount: 42, eligible: true, reason: null };
const journal = { workspaceId: 'ws-journal', displayName: 'Journal', kind: 'MINE', app: null, chronicleCount: 7, eligible: false, reason: 'MAXIMUM' };
/** An app sandbox whose permanence is unlocked: shareable, with its cartridge known. */
const founders = {
  workspaceId: 'ws-founders', displayName: 'app-mnemosyne-plugins-founders-console', kind: 'APP',
  app: { appId: '@mnemosyne-plugins/founders-console', name: 'Founders Console' }, chronicleCount: 770, eligible: true, reason: null,
};

const cleanReport = { workspaceId: 'ws-cours', scanned: 42, total: 42, partial: false, findings: [], held: 0, durationMs: 12 };

beforeEach(() => {
  setLang('en');
  vi.clearAllMocks();
  try { localStorage.removeItem('mnemo:p2p_mode'); } catch { /* jsdom has it */ }
  api().status.mockResolvedValue({ success: true, data: {
    status: 'OFFLINE', peerId: ME, walletAddress: WALLET, identitySeal: 'sealed',
    listenAddresses: [], connectedPeers: [], authenticatedPeers: [],
    trustedPeers: 1, peersDropped: 0, peersQuarantined: null, publicSpineReady: true,
    sharedVaults: 0, sharesDropped: 0, sharesQuarantined: null, blocklistWords: 0, heldOutbound: 0,
  } });
  api().card.mockResolvedValue({ success: true, data: { peerId: ME, walletAddress: WALLET, addresses: [] } });
  api().peers.mockResolvedValue({ success: true, data: [bob] });
  api().published.mockResolvedValue({ success: true, data: [] });
  api().vaults.mockResolvedValue({ success: true, data: [cours, journal] });
  api().grants.mockResolvedValue({ success: true, data: [] });
  api().blocklist.mockResolvedValue({ success: true, data: [] });
  api().scanVault.mockResolvedValue({ success: true, data: cleanReport });
  api().grantVault.mockResolvedValue({ success: true, data: { peerId: BOB, workspaceId: 'ws-cours', grantedAt: 'now' } });
  api().revokeVault.mockResolvedValue({ success: true, data: { revoked: true } });
  api().setBlocklist.mockResolvedValue({ success: true, data: [] });
});

/** Opens the dialog on Cours and waits for the scan to land. */
async function openDialog() {
  render(<SynapticP2PSection />);
  expect(await screen.findByText('Cours')).toBeTruthy();
  await userEvent.click(screen.getByText(en.p2p.share.give));
  await screen.findByText(en.p2p.share.dialogTitle.replace('{{vault}}', 'Cours'));
}

describe('the vaults block', () => {
  it('lists a vault that may NOT be shared WITH its reason, never a shorter list', async () => {
    render(<SynapticP2PSection />);
    expect(await screen.findByText('Journal')).toBeTruthy();
    // The refusal is a WORD on the row; the full sentence is its title.
    expect(screen.getByText(en.p2p.share.reasonShort.maximum)).toBeTruthy();
    expect(screen.getByTitle(en.p2p.share.reason.maximum)).toBeTruthy();
    // The walled-off vault has no way to be given away.
    expect(screen.getAllByText(en.p2p.share.give)).toHaveLength(1);
  });

  it('« Ouvrir le coffre » beside a refusal stashes THAT vault and raises the open-vault event', async () => {
    const seen = vi.fn();
    window.addEventListener('mnemo:open-vault', seen);
    render(<SynapticP2PSection />);
    expect(await screen.findByText('Journal')).toBeTruthy();
    await userEvent.click(screen.getByLabelText(en.p2p.share.openVaultFor.replace('{{vault}}', 'Journal')));
    expect(seen).toHaveBeenCalledTimes(1);
    const { peekVaultDeepLink, consumeVaultDeepLink } = await import('../../../lib/vaultDeepLink');
    expect(peekVaultDeepLink()).toEqual({ vaultPath: 'ws-journal' });
    consumeVaultDeepLink();
    window.removeEventListener('mnemo:open-vault', seen);
  });

  it('giving a vault is marked EXPÉRIMENTAL, with what the word means one hover away', async () => {
    render(<SynapticP2PSection />);
    await screen.findByText('Cours');
    const badge = screen.getAllByTestId('p2p-badge-experimental')[0]!;
    expect(badge.textContent).toBe(en.p2p.badge.experimental);
    expect(badge.getAttribute('title')).toBe(en.p2p.badge.experimentalHint);
  });

  it('a count that could not be read is a dash, never a zero', async () => {
    api().vaults.mockResolvedValue({ success: true, data: [{ ...cours, chronicleCount: null }] });
    render(<SynapticP2PSection />);
    expect(await screen.findByText(en.p2p.share.chronicles.replace('{{n}}', '—'))).toBeTruthy();
  });

  it('a shared vault moves to its own group, and revoking asks first', async () => {
    api().grants.mockResolvedValue({ success: true, data: [{ peerId: BOB, workspaceId: 'ws-cours', grantedAt: 'x' }] });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<SynapticP2PSection />);
    // 🚨 The heading is what says a vault is shared — which is why the line
    // under each vault no longer repeats "nobody reads this" thirty times.
    expect(await screen.findByText(en.p2p.share.groupShared.replace('{{n}}', '1'))).toBeTruthy();
    // Bob is on screen twice on purpose: once as a contact (step 3), once as a
    // reader of this vault. Being connected and being granted are two facts.
    expect(screen.getAllByText('Bob').length).toBeGreaterThanOrEqual(2);

    await userEvent.click(screen.getByLabelText(en.p2p.share.revoke.replace('{{name}}', 'Bob')));
    expect(api().revokeVault).not.toHaveBeenCalled(); // said no

    confirm.mockReturnValue(true);
    await userEvent.click(screen.getByLabelText(en.p2p.share.revoke.replace('{{name}}', 'Bob')));
    await waitFor(() => expect(api().revokeVault).toHaveBeenCalledWith(BOB, 'ws-cours'));
    confirm.mockRestore();
  });

  it('what the guard held back is MEASURED and said', async () => {
    api().status.mockResolvedValue({ success: true, data: {
      status: 'OFFLINE', peerId: ME, walletAddress: WALLET, identitySeal: 'sealed',
      listenAddresses: [], connectedPeers: [], authenticatedPeers: [],
      trustedPeers: 1, peersDropped: 0, peersQuarantined: null, publicSpineReady: true,
      sharedVaults: 1, sharesDropped: 0, sharesQuarantined: null, blocklistWords: 2, heldOutbound: 3,
    } });
    render(<SynapticP2PSection />);
    expect(await screen.findByText(en.p2p.share.heldSoFar.replace('{{n}}', '3'))).toBeTruthy();
  });
});

describe('VaultShareDialog', () => {
  it('says what the person can do and what they cannot, before anything is granted', async () => {
    await openDialog();
    expect(screen.getByText(en.p2p.share.whatTheyCan)).toBeTruthy();
    expect(screen.getByText(en.p2p.share.whatTheyCannot)).toBeTruthy();
    expect(screen.getByText(en.p2p.share.revocable)).toBeTruthy();
    expect(api().grantVault).not.toHaveBeenCalled();
  });

  it('runs the scan on open and reports what it read, with the guard caveat', async () => {
    await openDialog();
    await waitFor(() => expect(api().scanVault).toHaveBeenCalledWith('ws-cours'));
    expect(await screen.findByText(en.p2p.share.scanClean.replace('{{scanned}}', '42'))).toBeTruthy();
    expect(screen.getByText(en.p2p.share.scanCounts.replace('{{scanned}}', '42').replace('{{total}}', '42'))).toBeTruthy();
    // 🎭 "nothing found" is never the promise.
    expect(screen.getByText(en.p2p.share.guardAlways)).toBeTruthy();
  });

  it('a PARTIAL scan that found nothing does NOT say "nothing found"', async () => {
    api().scanVault.mockResolvedValue({ success: true, data: { ...cleanReport, scanned: 20000, total: 25000, partial: true } });
    await openDialog();
    expect(await screen.findByText(en.p2p.share.scanCleanPartial.replace('{{scanned}}', '20000'))).toBeTruthy();
    expect(screen.getByText(en.p2p.share.scanPartial)).toBeTruthy();
    expect(screen.queryByText(en.p2p.share.scanClean.replace('{{scanned}}', '20000'))).toBeNull();
  });

  it('names each finding by WHAT it is, and says how many it did not list', async () => {
    api().scanVault.mockResolvedValue({ success: true, data: {
      ...cleanReport, held: 5,
      findings: [
        { ref: 'bio/secrets.md', spineType: 'DOC_WATCH', secrets: ['GITHUB_TOKEN'], words: [], samples: ['ghp_… (40)'] },
        { ref: '', spineType: 'NOTE', secrets: [], words: ['acme'], samples: [] },
      ],
    } });
    await openDialog();
    expect(await screen.findByText(en.p2p.share.scanFound.replace('{{held}}', '5'))).toBeTruthy();
    expect(screen.getByText(/bio\/secrets\.md/)).toBeTruthy();
    expect(screen.getByText(new RegExp(en.p2p.share.secret.apiKey))).toBeTruthy();
    // The prefix is on screen so the human can find the thing in their file —
    // and it is a prefix, never the token.
    expect(screen.getByText(/ghp_… \(40\)/)).toBeTruthy();
    // A chronicle with no source is named as such, not left blank.
    expect(screen.getByText(en.p2p.share.noSource)).toBeTruthy();
    // ✂️ The list is capped; the count is not.
    expect(screen.getByText(en.p2p.share.moreHeld.replace('{{n}}', '3'))).toBeTruthy();
  });

  it('a scan that failed is SAID, and the dialog still works', async () => {
    api().scanVault.mockResolvedValue({ success: false, error: 'VAULT_NOT_SHAREABLE: NOT_ACTIVE' });
    await openDialog();
    expect(await screen.findByText(/VAULT_NOT_SHAREABLE/)).toBeTruthy();
    expect(screen.getByText(en.p2p.share.grant)).toBeTruthy();
  });

  it('shows back the blocklist main will ENFORCE, not what was typed, and re-scans', async () => {
    api().setBlocklist.mockResolvedValue({ success: true, data: ['acme'] });
    await openDialog();
    await screen.findByText(en.p2p.share.scanClean.replace('{{scanned}}', '42'));
    const box = screen.getByLabelText(en.p2p.share.wordsTitle);
    await userEvent.type(box, '  Acme \nacme');
    await userEvent.click(screen.getByText(en.p2p.share.wordsSave));
    await waitFor(() => expect(api().setBlocklist).toHaveBeenCalledWith(['Acme', 'acme']));
    // What comes back is one word, folded: that is what the box must show.
    await waitFor(() => expect((box as HTMLTextAreaElement).value).toBe('acme'));
    expect(screen.getByText(en.p2p.share.wordsSaved.replace('{{n}}', '1'))).toBeTruthy();
    // The rule changed, so the measurement is taken again.
    await waitFor(() => expect(api().scanVault).toHaveBeenCalledTimes(2));
  });

  it('grants to the chosen contact and closes, and re-reads the lists', async () => {
    await openDialog();
    await userEvent.click(screen.getByText(en.p2p.share.grant));
    await waitFor(() => expect(api().grantVault).toHaveBeenCalledWith(BOB, 'ws-cours'));
    await waitFor(() => expect(screen.queryByText(en.p2p.share.whatTheyCan)).toBeNull());
    // The grant list on screen is main's, re-read: the dialog never writes it
    // locally, or a refused write would leave a reader nobody granted.
    expect(api().grants.mock.calls.length).toBeGreaterThan(1);
  });

  it('Escape closes without granting', async () => {
    await openDialog();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByText(en.p2p.share.whatTheyCan)).toBeNull());
    expect(api().grantVault).not.toHaveBeenCalled();
  });

  it('a refusal lands IN the dialog, where the human is looking', async () => {
    api().grantVault.mockResolvedValue({ success: false, error: 'VAULT_NOT_SHAREABLE: MAXIMUM' });
    await openDialog();
    await userEvent.click(screen.getByText(en.p2p.share.grant));
    expect(await screen.findByText('VAULT_NOT_SHAREABLE: MAXIMUM')).toBeTruthy();
    // It stays open: the decision was not taken.
    expect(screen.getByText(en.p2p.share.whatTheyCan)).toBeTruthy();
  });

  it('a person\'s own vault asks for NO extra acknowledgement', async () => {
    await openDialog();
    expect(screen.queryByLabelText(en.p2p.share.appAck)).toBeNull();
    expect(screen.queryByText(en.p2p.share.appTitle)).toBeNull();
  });

  it('an app sandbox says an app wrote it and gives NOTHING until the human ticks the box', async () => {
    api().vaults.mockResolvedValue({ success: true, data: [founders] });
    api().grantVault.mockResolvedValue({ success: true, data: { peerId: BOB, workspaceId: 'ws-founders', grantedAt: 'now' } });
    render(<SynapticP2PSection />);
    expect(await screen.findByText('Founders Console')).toBeTruthy();
    await userEvent.click(screen.getByText(en.p2p.share.give));
    await screen.findByText(en.p2p.share.dialogTitle.replace('{{vault}}', 'Founders Console'));

    expect(screen.getByText(en.p2p.share.appTitle)).toBeTruthy();
    // The cartridge is NAMED in the sentence, not its id.
    expect(screen.getByText(en.p2p.share.appBodyNamed.replace('{{app}}', 'Founders Console'))).toBeTruthy();
    const give = screen.getByText(en.p2p.share.grant).closest('button')!;
    expect(give.disabled).toBe(true);
    fireEvent.click(give);
    expect(api().grantVault).not.toHaveBeenCalled();

    await userEvent.click(screen.getByLabelText(en.p2p.share.appAck));
    expect(give.disabled).toBe(false);
    await userEvent.click(give);
    await waitFor(() => expect(api().grantVault).toHaveBeenCalledWith(BOB, 'ws-founders'));
  });

  it('an app sandbox whose cartridge is gone says so, and names nothing from the id', async () => {
    api().vaults.mockResolvedValue({ success: true, data: [{ ...founders, app: { appId: '@x/gone', name: null } }] });
    render(<SynapticP2PSection />);
    expect(await screen.findByText('app-mnemosyne-plugins-founders-console')).toBeTruthy();
    await userEvent.click(screen.getByText(en.p2p.share.give));
    expect(await screen.findByText(en.p2p.share.appBody)).toBeTruthy();
    expect(screen.queryByText(/@x\/gone/)).toBeNull();
  });

  it('a contact who already reads this vault is not offered again', async () => {
    api().grants.mockResolvedValue({ success: true, data: [{ peerId: BOB, workspaceId: 'ws-cours', grantedAt: 'x' }] });
    await openDialog();
    expect(await screen.findByText(en.p2p.share.allGranted)).toBeTruthy();
  });

  // 🚨 The dialog's "am I still here?" ref must be RE-ARMED, not only cleared in
  // a cleanup. React tears an effect down and builds it back when it hides and
  // reveals a subtree, and StrictMode double-invokes every effect on purpose.
  // Written the other way the ref reads `false` for a dialog that is on screen,
  // and the scan's answer, the blocklist and the grant's verdict are all thrown
  // away without a word: the spinner never clears and the button never closes.
  // StrictMode is the cheapest way to make that teardown happen in a test — it
  // is the same sequence React performs on its own (doc 119 §14).
  it('survives an effect torn down and rebuilt: the scan still lands, the spinner clears', async () => {
    render(<StrictMode><SynapticP2PSection /></StrictMode>);
    expect(await screen.findByText('Cours')).toBeTruthy();
    await userEvent.click(screen.getAllByText(en.p2p.share.give)[0]!);
    await screen.findByText(en.p2p.share.dialogTitle.replace('{{vault}}', 'Cours'));

    expect(await screen.findByText(en.p2p.share.scanClean.replace('{{scanned}}', '42'))).toBeTruthy();
    expect(screen.queryByText(en.p2p.share.scanning)).toBeNull();
  });

  it('survives the same teardown for the GRANT: the dialog closes when main said yes', async () => {
    render(<StrictMode><SynapticP2PSection /></StrictMode>);
    expect(await screen.findByText('Cours')).toBeTruthy();
    await userEvent.click(screen.getAllByText(en.p2p.share.give)[0]!);
    const title = en.p2p.share.dialogTitle.replace('{{vault}}', 'Cours');
    await screen.findByText(title);

    await userEvent.click(screen.getByText(en.p2p.share.grant));
    await waitFor(() => expect(api().grantVault).toHaveBeenCalledWith(BOB, 'ws-cours'));
    // 🎭 A dialog left open over a grant that went through is the same failure
    // as one that never answered: the human presses again.
    await waitFor(() => expect(screen.queryByText(title)).toBeNull());
  });
});


/**
 * The layout an install with dozens of vaults gets (field 2026-09-15: thirty-odd
 * vaults, each a two-line card, the app sandboxes first under their app ids).
 */
describe('the vault list at scale', () => {
  const many = [
    { workspaceId: 'ws-app1', displayName: 'app-mnemosyne-plugins-founders-console', kind: 'APP' as const, app: { appId: '@mnemosyne-plugins/founders-console', name: 'Founders Console' }, chronicleCount: 770, eligible: true, reason: null },
    { workspaceId: 'ws-app2', displayName: 'app-mnemosyne-plugins-pheme', kind: 'APP' as const, app: { appId: '@mnemosyne-plugins/pheme', name: null }, chronicleCount: 0, eligible: true, reason: null },
    { workspaceId: 'ws-agri', displayName: 'AGRICULTURE', kind: 'MINE' as const, chronicleCount: 548, eligible: true, reason: null },
    { workspaceId: 'ws-cera', displayName: 'CERAMIK', kind: 'MINE' as const, chronicleCount: 273, eligible: true, reason: null },
    { workspaceId: 'ws-crea', displayName: 'Créations', kind: 'MINE' as const, chronicleCount: 1, eligible: true, reason: null },
    { workspaceId: 'ws-conv', displayName: 'Conversations', kind: 'MINE' as const, chronicleCount: 163, eligible: true, reason: null },
    { workspaceId: 'ws-mem', displayName: 'Agent Memory', kind: 'MINE' as const, chronicleCount: 754, eligible: true, reason: null },
    { workspaceId: 'ws-jour', displayName: 'Journal', kind: 'MINE' as const, chronicleCount: 7, eligible: false, reason: 'MAXIMUM' as const },
    { workspaceId: 'ws-old', displayName: 'Old', kind: 'MINE' as const, chronicleCount: 3, eligible: false, reason: 'NOT_ACTIVE' as const },
  ];

  it('groups app sandboxes and blocked vaults away from the human own ones', async () => {
    api().vaults.mockResolvedValue({ success: true, data: many });
    api().grants.mockResolvedValue({ success: true, data: [{ peerId: BOB, workspaceId: 'ws-agri', grantedAt: 'x' }] });
    render(<SynapticP2PSection />);

    expect(await screen.findByText(en.p2p.share.groupShared.replace('{{n}}', '1'))).toBeTruthy();
    // AGRICULTURE is shared, so it leaves "your vaults" for the shared group.
    expect(screen.getByText(en.p2p.share.groupMine.replace('{{n}}', '4'))).toBeTruthy();
    expect(screen.getByText(en.p2p.share.groupApp.replace('{{n}}', '2'))).toBeTruthy();
    expect(screen.getByText(en.p2p.share.groupBlocked.replace('{{n}}', '2'))).toBeTruthy();
    // Blocked vaults keep their reason: a shorter list would read as a missing vault.
    expect(screen.getByTitle(en.p2p.share.reason.maximum)).toBeTruthy();
    expect(screen.getByTitle(en.p2p.share.reason.notActive)).toBeTruthy();
  });

  it('a LONG blocked group is folded behind its count and a per-reason summary — the rows one click away, never gone', async () => {
    const blocked = Array.from({ length: 14 }, (_, i) => ({
      workspaceId: `ws-app${i}`, displayName: `app-mnemosyne-plugins-x${i}`, kind: 'APP' as const, app: { appId: `@x/x${i}`, name: null },
      chronicleCount: 0, eligible: false, reason: (i === 0 ? 'MAXIMUM' : 'SANDBOX') as 'MAXIMUM' | 'SANDBOX',
    }));
    api().vaults.mockResolvedValue({ success: true, data: [cours, ...blocked] });
    render(<SynapticP2PSection />);
    expect(await screen.findByText('Cours')).toBeTruthy();
    const toggle = screen.getByRole('button', { expanded: false });
    expect(toggle.textContent).toContain(en.p2p.share.groupBlocked.replace('{{n}}', '14'));
    expect(toggle.textContent).toContain(`13 ${en.p2p.share.reasonShort.sandbox}`);
    expect(toggle.textContent).toContain(`1 ${en.p2p.share.reasonShort.maximum}`);
    expect(screen.queryByText('app-mnemosyne-plugins-x3')).toBeNull();
    await userEvent.click(toggle);
    expect(await screen.findByText('app-mnemosyne-plugins-x3')).toBeTruthy();
    expect(screen.getAllByTitle(en.p2p.share.reason.sandbox)).toHaveLength(13);
  });

  it('an app sandbox row leads with the cartridge\'s name and keeps its slug beside it; a gone cartridge leaves the slug alone', async () => {
    api().vaults.mockResolvedValue({ success: true, data: many });
    render(<SynapticP2PSection />);
    // Field 2026-09-14: the slug alone read as "a key problem" — twice.
    expect(await screen.findByText('Founders Console')).toBeTruthy();
    expect(screen.getByText('app-mnemosyne-plugins-founders-console')).toBeTruthy();
    // 🎭 No installed cartridge answers to pheme's id: nothing is invented.
    expect(screen.getByText('app-mnemosyne-plugins-pheme')).toBeTruthy();
    // And the slug is the row's ONLY text for it: no second span with a made-up name.
    expect(screen.getAllByText(/pheme/i)).toHaveLength(1);
  });

  it('an empty group has no heading at all', async () => {
    api().vaults.mockResolvedValue({ success: true, data: many.filter(v => v.kind === 'MINE' && v.eligible) });
    render(<SynapticP2PSection />);
    expect(await screen.findByText(en.p2p.share.groupMine.replace('{{n}}', '5'))).toBeTruthy();
    expect(screen.queryByText(/App vaults/)).toBeNull();
    expect(screen.queryByText(/Cannot be shared/)).toBeNull();
    expect(screen.queryByText(/Shared with someone/)).toBeNull();
  });

  it('filters by name, accents folded, and SAYS when nothing matches', async () => {
    api().vaults.mockResolvedValue({ success: true, data: many });
    render(<SynapticP2PSection />);
    const box = await screen.findByLabelText(en.p2p.share.filter);

    // 🪤 "creations" must find "Créations", or the filter is useless on exactly
    // the French names this install has.
    await userEvent.type(box, 'creations');
    await waitFor(() => expect(screen.queryByText('AGRICULTURE')).toBeNull());
    expect(screen.getByText('Créations')).toBeTruthy();

    await userEvent.clear(box);
    await userEvent.type(box, 'zzz');
    // 🎭 An empty list under a filter box would read as "you have no vaults".
    expect(await screen.findByText(en.p2p.share.filterEmpty.replace('{{query}}', 'zzz'))).toBeTruthy();
  });

  it('a short list gets no filter box: a control the eye rules out on every visit', async () => {
    api().vaults.mockResolvedValue({ success: true, data: many.slice(0, 3) });
    render(<SynapticP2PSection />);
    expect(await screen.findByText('AGRICULTURE')).toBeTruthy();
    expect(screen.queryByLabelText(en.p2p.share.filter)).toBeNull();
  });
});
