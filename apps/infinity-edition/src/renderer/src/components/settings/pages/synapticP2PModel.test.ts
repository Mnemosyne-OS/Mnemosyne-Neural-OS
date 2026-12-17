// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  parsePeerCard, cardToText, shortId, dialVerdictKey, stateKey, categoryKey, encodeInvite, INVITE_PREFIX,
  vaultBlockReasonKey, secretKindKey, parseBlocklistInput, blocklistToInput,
  scanVerdict, scanVerdictKey, peersWithAccess, entryKey,
  groupVaults, vaultGroupKey, filterVaults, vaultLabel,
} from './synapticP2PModel';
import en from '../../../i18n/locales/en.json';

const PEER = '12D3KooWFakeBobFakeBobFakeBobFakeBobFakeBobFakeBobAA';
const WALLET = '0xABCDEFabcdefABCDEFabcdefABCDEFabcdefABCD';

describe('parsePeerCard — each failure has a name', () => {
  it('reads the card its own cardToText produces, round trip', () => {
    const card = { peerId: PEER, walletAddress: WALLET, addresses: ['/ip4/192.168.1.10/tcp/7441/ws'] };
    expect(parsePeerCard(cardToText(card) + '\n')).toEqual({ ok: true, card });
  });

  it('names EMPTY, NOT_JSON, MISSING_PEER_ID, MISSING_WALLET, BAD_ADDRESS', () => {
    expect(parsePeerCard('   ')).toEqual({ ok: false, reason: 'EMPTY' });
    expect(parsePeerCard('hello alice')).toEqual({ ok: false, reason: 'NOT_JSON' });
    expect(parsePeerCard('[1,2]')).toEqual({ ok: false, reason: 'MISSING_PEER_ID' });
    expect(parsePeerCard(JSON.stringify({ peerId: 'short', walletAddress: WALLET }))).toEqual({ ok: false, reason: 'MISSING_PEER_ID' });
    expect(parsePeerCard(JSON.stringify({ peerId: PEER, walletAddress: null }))).toEqual({ ok: false, reason: 'MISSING_WALLET' });
    expect(parsePeerCard(JSON.stringify({ peerId: PEER, walletAddress: WALLET, addresses: ['192.168.1.10:7441'] }))).toEqual({ ok: false, reason: 'BAD_ADDRESS' });
  });

  it('an invite line round-trips, even pasted in the middle of a message', () => {
    const card = { peerId: PEER, walletAddress: WALLET, addresses: ['/ip4/192.168.1.10/tcp/7441/ws'] };
    const invite = encodeInvite(card);
    expect(invite.startsWith(INVITE_PREFIX)).toBe(true);
    expect(invite).not.toMatch(/[+/=\s]/); // one word, safe in any chat
    expect(parsePeerCard(invite)).toEqual({ ok: true, card });
    expect(parsePeerCard(`hey, here is mine: ${invite} see you`)).toEqual({ ok: true, card });
    expect(parsePeerCard(INVITE_PREFIX + '!!!not-base64')).toEqual({ ok: false, reason: 'NOT_JSON' });
  });

  it('a card without addresses is valid (made offline) — addresses default to none', () => {
    expect(parsePeerCard(JSON.stringify({ peerId: PEER, walletAddress: WALLET }))).toEqual({
      ok: true, card: { peerId: PEER, walletAddress: WALLET, addresses: [] },
    });
  });

  it('keeps at most 8 addresses', () => {
    const addresses = Array.from({ length: 12 }, (_, i) => `/ip4/10.0.0.${i}/tcp/7441/ws`);
    const r = parsePeerCard(JSON.stringify({ peerId: PEER, walletAddress: WALLET, addresses }));
    expect(r.ok && r.card.addresses).toHaveLength(8);
  });
});

describe('shortId', () => {
  it('shortens a PeerId to something recognisable, and leaves a short id alone', () => {
    expect(shortId(PEER)).toBe('12D3KooWFa…eBobAA');
    expect(shortId('abc')).toBe('abc');
  });
});

describe('dialVerdictKey — a sentence per outcome, the raw code beside it', () => {
  it('success has no raw code', () => {
    expect(dialVerdictKey({ success: true })).toEqual({ key: 'p2p.verdict.ok', raw: null });
  });
  it('known codes map to their sentence, and keep the code', () => {
    expect(dialVerdictKey({ success: false, error: 'NOT_TRUSTED_BY_PEER' })).toEqual({ key: 'p2p.verdict.notTrustedByPeer', raw: 'NOT_TRUSTED_BY_PEER' });
    expect(dialVerdictKey({ success: false, error: 'ADDRESS_MISMATCH' })).toEqual({ key: 'p2p.verdict.walletMismatch', raw: 'ADDRESS_MISMATCH' });
    expect(dialVerdictKey({ success: false, error: 'DIAL_FAILED: ECONNREFUSED' })).toEqual({ key: 'p2p.verdict.unreachable', raw: 'DIAL_FAILED: ECONNREFUSED' });
  });
  it('an unknown code is shown alone under the generic sentence, never dressed up', () => {
    expect(dialVerdictKey({ success: false, error: 'SOMETHING_NEW' })).toEqual({ key: 'p2p.verdict.failed', raw: 'SOMETHING_NEW' });
    expect(dialVerdictKey({ success: false })).toEqual({ key: 'p2p.verdict.failed', raw: null });
  });
});

describe('every key the model hands to t() resolves to a STRING in en.json', () => {
  // Reviewed 2026-09-15: `p2p.category` was a leaf string and shadowed the
  // `p2p.category.*` subtree, so every category label rendered as its raw key.
  // The i18n completeness test cannot see keys built at runtime; this can.
  const resolve = (key: string): unknown => key.split('.').reduce<unknown>((acc, part) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined), en);
  it('categories, states, verdicts and card errors', () => {
    for (const c of ['ARCHITECTURE_DECISION', 'API_CONTRACT', 'DEPENDENCY_POLICY', 'TEAM_CHRONICLE', 'GOSSIP']) {
      expect(typeof resolve(categoryKey(c)), categoryKey(c)).toBe('string');
    }
    for (const s of ['OFFLINE', 'BOOTING', 'ONLINE', 'SHUTTING_DOWN'] as const) {
      expect(typeof resolve(stateKey(s)), stateKey(s)).toBe('string');
    }
    for (const code of ['NOT_TRUSTED_BY_PEER', 'REFUSED_BY_PEER', 'PEER_NOT_TRUSTED', 'ADDRESS_MISMATCH', 'INVALID_SIGNATURE', 'PEER_MISMATCH', 'PEER_BANNED', 'NO_WALLET', 'NO_ADDRESS', 'NODE_OFFLINE', 'TIMEOUT', 'DIAL_FAILED: x', 'WHATEVER']) {
      const { key } = dialVerdictKey({ success: false, error: code });
      expect(typeof resolve(key), key).toBe('string');
    }
    expect(typeof resolve(dialVerdictKey({ success: true }).key)).toBe('string');
    for (const reason of ['EMPTY', 'NOT_JSON', 'MISSING_PEER_ID', 'MISSING_WALLET', 'BAD_ADDRESS']) {
      expect(typeof resolve(`p2p.cardError.${reason}`), reason).toBe('string');
    }
  });
});

describe('state and category keys', () => {
  it('cover every state and every category, with a named fallback', () => {
    expect(stateKey('ONLINE')).toBe('p2p.state.online');
    expect(stateKey('OFFLINE')).toBe('p2p.state.offline');
    expect(stateKey('BOOTING')).toBe('p2p.state.booting');
    expect(stateKey('SHUTTING_DOWN')).toBe('p2p.state.stopping');
    expect(categoryKey('API_CONTRACT')).toBe('p2p.categories.apiContract');
    expect(categoryKey('GOSSIP')).toBe('p2p.categories.unknown');
  });
});

// ── Sharing a vault (doc 107 lot 1) ──────────────────────────────────────────

describe('vault block reasons and secret kinds', () => {
  it('name every reason, with a fallback for one this build does not know', () => {
    expect(vaultBlockReasonKey('MAXIMUM')).toBe('p2p.share.reason.maximum');
    expect(vaultBlockReasonKey('SANDBOX')).toBe('p2p.share.reason.sandbox');
    expect(vaultBlockReasonKey('NOT_ACTIVE')).toBe('p2p.share.reason.notActive');
    expect(vaultBlockReasonKey(null)).toBe('p2p.share.reason.unknown');
    expect(vaultBlockReasonKey('SOMETHING_NEW')).toBe('p2p.share.reason.unknown');
  });

  it('collapse every provider token onto one sentence, and keep the key kinds apart', () => {
    for (const k of ['AWS_ACCESS_KEY', 'OPENAI_KEY', 'ANTHROPIC_KEY', 'GITHUB_TOKEN', 'SLACK_TOKEN', 'GOOGLE_API_KEY', 'STRIPE_KEY']) {
      expect(secretKindKey(k), k).toBe('p2p.share.secret.apiKey');
    }
    expect(secretKindKey('PRIVATE_KEY_BLOCK')).toBe('p2p.share.secret.privateKey');
    expect(secretKindKey('HEX_PRIVATE_KEY')).toBe('p2p.share.secret.hexKey');
    expect(secretKindKey('JWT')).toBe('p2p.share.secret.token');
    expect(secretKindKey('BEARER_TOKEN')).toBe('p2p.share.secret.token');
    expect(secretKindKey('WHAT_IS_THIS')).toBe('p2p.share.secret.unknown');
  });
});

describe('blocklist input', () => {
  it('splits on lines, commas and semicolons, trims, and drops the empties', () => {
    expect(parseBlocklistInput('acme\n projet zeus ,\n\n; client x ;')).toEqual(['acme', 'projet zeus', 'client x']);
    expect(parseBlocklistInput('   ')).toEqual([]);
    expect(parseBlocklistInput('')).toEqual([]);
  });

  it('round-trips a list main gave back', () => {
    expect(parseBlocklistInput(blocklistToInput(['acme', 'zeus']))).toEqual(['acme', 'zeus']);
  });
});

describe('scanVerdict — the three silences are kept apart', () => {
  it('found, clean, clean-but-partial, and an empty vault are four different sentences', () => {
    expect(scanVerdict({ scanned: 10, held: 2, partial: false })).toBe('FOUND');
    // 🎭 A partial scan that found something is still FOUND: the finding is a fact.
    expect(scanVerdict({ scanned: 10, held: 2, partial: true })).toBe('FOUND');
    expect(scanVerdict({ scanned: 10, held: 0, partial: false })).toBe('CLEAN');
    // A scan that did not read everything has NOT earned "nothing found".
    expect(scanVerdict({ scanned: 10, held: 0, partial: true })).toBe('CLEAN_PARTIAL');
    // And a vault with nothing in it is a third thing again.
    expect(scanVerdict({ scanned: 0, held: 0, partial: false })).toBe('EMPTY');
  });

  it('each verdict resolves to a real sentence', () => {
    const resolve = (key: string): unknown => key.split('.').reduce<unknown>((acc, part) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined), en);
    for (const v of ['FOUND', 'CLEAN', 'CLEAN_PARTIAL', 'EMPTY'] as const) {
      expect(typeof resolve(scanVerdictKey(v)), v).toBe('string');
    }
  });
});

describe('peersWithAccess and entryKey', () => {
  it('reads a grant list the other way round', () => {
    const grants = [
      { peerId: 'a', workspaceId: 'ws-1' },
      { peerId: 'b', workspaceId: 'ws-1' },
      { peerId: 'a', workspaceId: 'ws-2' },
    ];
    expect(peersWithAccess(grants, 'ws-1')).toEqual(['a', 'b']);
    expect(peersWithAccess(grants, 'ws-3')).toEqual([]);
    expect(peersWithAccess([], 'ws-1')).toEqual([]);
  });

  it('🪤 keys on the HASH: a chronicle id and a shelf id are two counters', () => {
    const shelf = { shared_by: 'alice', hash_sha256: 'aaa', id: 3 };
    const chronicle = { shared_by: 'alice', hash_sha256: 'bbb', id: 3 };
    expect(entryKey(shelf)).not.toBe(entryKey(chronicle));
  });
});

describe('every share key the model can build resolves against en.json', () => {
  const resolve = (key: string): unknown => key.split('.').reduce<unknown>((acc, part) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined), en);
  it('reasons and secret kinds — the p2p.category collision, in a new subtree', () => {
    for (const r of ['MAXIMUM', 'SANDBOX', 'NOT_ACTIVE', null, 'NEW']) {
      expect(typeof resolve(vaultBlockReasonKey(r)), String(r)).toBe('string');
    }
    for (const k of ['PRIVATE_KEY_BLOCK', 'AWS_ACCESS_KEY', 'OPENAI_KEY', 'ANTHROPIC_KEY', 'GITHUB_TOKEN', 'SLACK_TOKEN', 'GOOGLE_API_KEY', 'STRIPE_KEY', 'JWT', 'BEARER_TOKEN', 'PASSWORD_ASSIGNMENT', 'ENV_SECRET_ASSIGNMENT', 'HEX_PRIVATE_KEY', 'NEW_KIND']) {
      expect(typeof resolve(secretKindKey(k)), k).toBe('string');
    }
  });
});

describe('groupVaults — the layout an install with dozens of vaults gets', () => {
  const v = (workspaceId: string, kind: 'MINE' | 'APP', eligible = true) =>
    ({ workspaceId, displayName: workspaceId, kind, app: kind === 'APP' ? { appId: workspaceId, name: null } : null, chronicleCount: 1, eligible, reason: eligible ? null : 'MAXIMUM' } as P2PShareableVault);

  it('puts each vault in exactly one group, in the order a person needs them', () => {
    const groups = groupVaults(
      [v('a', 'MINE'), v('b', 'APP'), v('c', 'MINE', false), v('d', 'MINE')],
      [{ peerId: 'p', workspaceId: 'd' }],
    );
    expect(groups.map((g) => g.id)).toEqual(['shared', 'mine', 'app', 'blocked']);
    expect(groups.map((g) => g.vaults.map((x) => x.workspaceId))).toEqual([['d'], ['a'], ['b'], ['c']]);
  });

  it('🚨 a vault someone reads goes to "shared" whatever else it is', () => {
    // An app sandbox someone reads must not be filed under a heading the eye skips.
    const groups = groupVaults([v('app', 'APP')], [{ peerId: 'p', workspaceId: 'app' }]);
    expect(groups).toEqual([{ id: 'shared', vaults: [v('app', 'APP')] }]);
  });

  it('an empty group is left out — a heading over nothing is a section to rule out', () => {
    expect(groupVaults([v('a', 'MINE')], []).map((g) => g.id)).toEqual(['mine']);
    expect(groupVaults([], [])).toEqual([]);
  });

  it('every group heading resolves to a real sentence', () => {
    const resolve = (key: string): unknown => key.split('.').reduce<unknown>((acc, part) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined), en);
    for (const id of ['shared', 'mine', 'app', 'blocked'] as const) {
      expect(typeof resolve(vaultGroupKey(id)), id).toBe('string');
    }
  });
});

describe('vaultLabel — what a row is called', () => {
  it('a person\'s vault is its name, nothing beside it', () => {
    expect(vaultLabel({ displayName: 'Cours', app: null })).toEqual({ primary: 'Cours', secondary: null });
  });

  it('an app sandbox leads with the cartridge\'s name and keeps the slug beside it', () => {
    expect(vaultLabel({ displayName: 'app-mnemosyne-plugins-founders-console', app: { appId: '@mnemosyne-plugins/founders-console', name: 'Founders Console', acceptsSharedFiles: false } }))
      .toEqual({ primary: 'Founders Console', secondary: 'app-mnemosyne-plugins-founders-console' });
  });

  it('🎭 an app no installed cartridge answers to gets NO invented name — the slug alone, as before', () => {
    expect(vaultLabel({ displayName: 'app-x-gone', app: { appId: '@x/gone', name: null, acceptsSharedFiles: null } })).toEqual({ primary: 'app-x-gone', secondary: null });
    // A blank name is no name.
    expect(vaultLabel({ displayName: 'app-x-blank', app: { appId: '@x/blank', name: '   ', acceptsSharedFiles: false } })).toEqual({ primary: 'app-x-blank', secondary: null });
  });
});

describe('filterVaults', () => {
  const v = (displayName: string, app: P2PShareableVault['app'] = null) => ({ workspaceId: displayName, displayName, kind: app ? 'APP' : 'MINE', app, chronicleCount: 1, eligible: true, reason: null } as P2PShareableVault);

  it('matches the cartridge\'s name too, not only the slug', () => {
    // 🪤 The name must share NO word with the slug, or the slug match alone
    // keeps this green (first version used "Founders Console" against
    // app-…-founders-console and a mutant that ignored the name survived).
    const box = v('app-mnemosyne-plugins-founders-console', { appId: '@mnemosyne-plugins/founders-console', name: 'Tableau des fondateurs', acceptsSharedFiles: false });
    expect(filterVaults([box, v('Cours')], 'fondateurs').map((x) => x.workspaceId)).toEqual([box.workspaceId]);
    expect(filterVaults([box, v('Cours')], 'tableau').map((x) => x.workspaceId)).toEqual([box.workspaceId]);
    // And the slug still works on its own.
    expect(filterVaults([box, v('Cours')], 'founders').map((x) => x.workspaceId)).toEqual([box.workspaceId]);
  });

  it('🪤 folds accents: "creations" finds "Créations"', () => {
    expect(filterVaults([v('Créations'), v('AGRICULTURE')], 'creations').map((x) => x.displayName)).toEqual(['Créations']);
    expect(filterVaults([v('Créations')], 'CRÉA').map((x) => x.displayName)).toEqual(['Créations']);
  });

  it('an empty or blank query keeps everything, and a miss keeps nothing', () => {
    const all = [v('a'), v('b')];
    expect(filterVaults(all, '')).toHaveLength(2);
    expect(filterVaults(all, '   ')).toHaveLength(2);
    expect(filterVaults(all, 'zzz')).toEqual([]);
  });
});
