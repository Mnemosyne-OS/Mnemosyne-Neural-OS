// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * p2pSharedModel — the sentences of the sync line, without a DOM (doc 107 lot 7).
 */
import { describe, it, expect } from 'vitest';
import en from '../../../i18n/locales/en.json';
import {
  ago, agoKey, memberStateKey, memberDetail, headline, mineLine, holdersLine, inviteFrom, sharedRefusalKey, NEW_REPLICA_VAULT, heldReason,
} from './p2pSharedModel';

const resolve = (key: string): unknown => key.split('.').reduce<unknown>((acc, part) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined), en);

const member = (over: Partial<P2PMemberSync> = {}): P2PMemberSync => ({
  walletAddress: '0x' + 'ab'.repeat(20), label: 'Bob', peerId: null, state: 'unknown', ageMs: null,
  missingAtThem: null, missingAtMe: null, forks: null, secondHand: [], inviteDeliveredAt: null, ...over,
});
const line = (h: Partial<P2PSyncLine['headline']>, mine: Partial<P2PSyncLine['mine']> = {}): P2PSyncLine => ({
  mine: { files: 0, missing: null, comparedMembers: 0, ...mine },
  members: [],
  headline: { total: 0, upToDate: 0, behind: 0, unknown: 0, measuredAgoMs: null, ...h },
});

describe('ago', () => {
  it('picks the unit a person reads, floored', () => {
    expect(ago(5_000)).toEqual({ key: 'justNow', n: 0 });
    expect(ago(60_000)).toEqual({ key: 'minutes', n: 1 });
    expect(ago(59 * 60_000 + 59_000)).toEqual({ key: 'minutes', n: 59 });
    expect(ago(3_600_000)).toEqual({ key: 'hours', n: 1 });
    expect(ago(86_400_000 * 3 + 1)).toEqual({ key: 'days', n: 3 });
  });
});

describe('memberDetail — three states, never two', () => {
  it('behind says which side; unknown says never or stale; up to date says nothing more', () => {
    expect(memberDetail(member({ state: 'behind', missingAtThem: 2, missingAtMe: 1, forks: 0 }))).toEqual({ key: 'p2p.shared.detail.behind', them: 2, me: 1, forks: 0 });
    expect(memberDetail(member({ state: 'unknown', ageMs: null }))).toEqual({ key: 'p2p.shared.detail.never' });
    expect(memberDetail(member({ state: 'unknown', ageMs: 99 }))).toEqual({ key: 'p2p.shared.detail.stale' });
    expect(memberDetail(member({ state: 'upToDate', ageMs: 5 }))).toBeNull();
  });
});

describe('headline — a count, never a percentage', () => {
  it('nobody / all up to date / the true shape', () => {
    expect(headline(line({ total: 0 }))).toEqual({ key: 'p2p.shared.headline.noMembers' });
    expect(headline(line({ total: 5, upToDate: 5 }))).toEqual({ key: 'p2p.shared.headline.allUpToDate', n: 5 });
    expect(headline(line({ total: 5, upToDate: 3, behind: 1, unknown: 1 }))).toEqual({ key: 'p2p.shared.headline.shape', upToDate: 3, behind: 1, unknown: 1, total: 5 });
  });

  it('🚨 four of five up to date and one UNKNOWN is the shape, not « all up to date » — silence never rounds up', () => {
    expect(headline(line({ total: 5, upToDate: 4, unknown: 1 })).key).toBe('p2p.shared.headline.shape');
  });
});

describe('mineLine', () => {
  it('🎭 nobody compared = no verdict; complete; missing at least N', () => {
    expect(mineLine({ files: 3, missing: null, comparedMembers: 0 })).toEqual({ key: 'p2p.shared.mine.uncompared', files: 3 });
    expect(mineLine({ files: 3, missing: 0, comparedMembers: 2 })).toEqual({ key: 'p2p.shared.mine.complete', files: 3, members: 2 });
    expect(mineLine({ files: 3, missing: 4, comparedMembers: 2 })).toEqual({ key: 'p2p.shared.mine.missing', n: 4, members: 2 });
  });
});

describe('holdersLine', () => {
  it('nothing when no member was compared; « chez n sur m » otherwise', () => {
    expect(holdersLine({ holders: [], compared: 0 })).toBeNull();
    expect(holdersLine({ holders: ['a', 'b'], compared: 3 })).toEqual({ key: 'p2p.shared.holders', n: 2, m: 3 });
  });
});

describe('inviteFrom / sharedRefusalKey', () => {
  it('the creator\'s label when the invite carries one, else the wallet short', () => {
    const w = '0x' + 'cd'.repeat(20);
    expect(inviteFrom({ createdBy: w, members: [{ wallet: w, label: 'Alice' }] })).toBe('Alice');
    expect(inviteFrom({ createdBy: w, members: [{ wallet: w, label: '' }] })).toBe('0xcdcd…cdcd');
  });

  it('every refusal code has a sentence, an unknown one keeps the generic line', () => {
    for (const c of ['NO_WALLET', 'NOT_CREATOR', 'PEER_NOT_TRUSTED', 'VAULT_ALREADY_REPLICATED', 'UNKNOWN_INVITE', 'UNKNOWN_VAULT', 'EMPTY_NAME', 'NODE_OFFLINE', 'VAULT_NOT_SHAREABLE: MAXIMUM', 'APP_VAULT_NOT_REPLICABLE', 'WHATEVER: x']) {
      expect(typeof resolve(sharedRefusalKey(c)), c).toBe('string');
    }
    expect(sharedRefusalKey('WHATEVER: x')).toBe('p2p.shared.refusal.unknown');
    expect(sharedRefusalKey('NOT_CREATOR: details')).toBe('p2p.shared.refusal.notCreator');
    expect(sharedRefusalKey('VAULT_NOT_SHAREABLE: SANDBOX')).toBe('p2p.shared.refusal.notShareable');
  });
});

describe('every key the model can emit resolves in en.json', () => {
  it('states, ages, details, headlines, mine, holders', () => {
    for (const s of ['upToDate', 'behind', 'unknown'] as const) expect(typeof resolve(memberStateKey(s))).toBe('string');
    for (const a of ['justNow', 'minutes', 'hours', 'days'] as const) expect(typeof resolve(agoKey(a))).toBe('string');
    for (const k of ['p2p.shared.detail.behind', 'p2p.shared.detail.never', 'p2p.shared.detail.stale', 'p2p.shared.headline.noMembers', 'p2p.shared.headline.allUpToDate', 'p2p.shared.headline.shape', 'p2p.shared.mine.uncompared', 'p2p.shared.mine.complete', 'p2p.shared.mine.missing', 'p2p.shared.holders']) {
      expect(typeof resolve(k), k).toBe('string');
    }
    expect(NEW_REPLICA_VAULT.startsWith('-')).toBe(true);
  });
});

describe('heldReason — main journals codes, the screen says sentences', () => {
  it('🚨 every code main writes maps to a key that exists, never the raw English code', () => {
    const rows: Array<[string, unknown]> = [
      ['HELD: aws-key, blocked word, blocked word', { key: 'p2p.shared.heldReason.guard', secrets: 'aws-key', words: 2 }],
      ['HELD: blocked word', { key: 'p2p.shared.heldReason.guard', secrets: '', words: 1 }],
      ['TOO_LARGE: 1911241 bytes', { key: 'p2p.shared.heldReason.tooLarge', size: '1.8 MB' }],
      ['TOO_LARGE: ? bytes', { key: 'p2p.shared.heldReason.tooLarge', size: '—' }],
      ['NOT_UTF8', { key: 'p2p.shared.heldReason.notUtf8' }],
      ['UNREADABLE', { key: 'p2p.shared.heldReason.unreadable' }],
      ['REPLICA_FULL', { key: 'p2p.shared.heldReason.replicaFull' }],
      ['SOMETHING_NEW: x', { key: 'p2p.shared.heldReason.unknown', raw: 'SOMETHING_NEW: x' }],
    ];
    const got = rows.map(([raw]) => heldReason(raw));
    expect(got).toEqual(rows.map(([, want]) => want));
    for (const r of got) expect(typeof resolve(r.key)).toBe('string');
    expect(typeof resolve('p2p.shared.heldReason.guardSecrets')).toBe('string');
    expect(typeof resolve('p2p.shared.heldReason.guardWords')).toBe('string');
  });
});
