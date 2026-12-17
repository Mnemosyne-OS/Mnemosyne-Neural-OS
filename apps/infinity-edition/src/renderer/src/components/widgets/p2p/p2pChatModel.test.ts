// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * p2pChatModel — threads, bubbles and the composer's keys, pinned by tables.
 */
import { describe, it, expect } from 'vitest';
import {
  buildThreads, threadItems, bubbleState, bubbleStateKey, composerAction, presence, replySubject, unreadIds, chatTime, firstLine,
  type ChatRecord, type LocalSend,
} from './p2pChatModel';
import { shortId } from '../../settings/pages/synapticP2PModel';
import en from '../../../i18n/locales/en.json';

const A = '12D3KooWaliceALICEaliceALICEaliceALICEaliceAL';
const B = '12D3KooWbobbBOBBbobbBOBBbobbBOBBbobbBOBBbobbBO';
const G = '12D3KooWgoneGONEgoneGONEgoneGONEgoneGONEgoneGO';

let seq = 0;
const rec = (over: Partial<ChatRecord>): ChatRecord => ({
  id: `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`,
  direction: 'in', peerId: A, subject: '', body: 'hi', createdAt: '2026-12-10T10:00:00.000Z',
  deliveredAt: null, readAt: null, attempts: 0, lastError: null, ...over,
});
const local = (over: Partial<LocalSend>): LocalSend => ({ localId: `l${++seq}`, peerId: A, subject: '', body: 'hi', startedAt: '2026-12-10T10:00:00.000Z', ...over });

describe('buildThreads', () => {
  it('one thread per contact, newest activity first, empty contacts after by name; unread and pending counted', () => {
    const threads = buildThreads(
      [{ peerId: A, label: 'Alice' }, { peerId: B, label: ' ' }, { peerId: '12D3KooWzedZEDzedZEDzedZEDzedZEDzedZEDzedZE', label: 'Zed' }],
      [
        rec({ peerId: A, body: 'old', createdAt: '2026-12-10T09:00:00.000Z' }),
        rec({ peerId: B, body: '\n  newest line\nsecond', createdAt: '2026-12-10T11:00:00.000Z', readAt: 'x' }),
        rec({ peerId: A, direction: 'out', body: 'mine, waiting', createdAt: '2026-12-10T10:00:00.000Z' }),
      ],
    );
    expect(threads.map((t) => t.peerId)).toEqual([B, A, '12D3KooWzedZEDzedZEDzedZEDzedZEDzedZEDzedZE']);
    // A blank label is the same short id the connection card shows.
    expect(threads[0]).toMatchObject({ name: shortId(B), unread: 0, pending: 0, last: { text: 'newest line', mine: false } });
    expect(threads[1]).toMatchObject({ name: 'Alice', unread: 1, pending: 1, last: { text: 'mine, waiting', mine: true } });
    expect(threads[2]).toMatchObject({ name: 'Zed', last: null, trusted: true });
  });

  it('🚨 a contact removed from the trust list keeps its thread while the box holds its messages, once, marked not trusted', () => {
    const threads = buildThreads([{ peerId: A, label: 'Alice' }], [rec({ peerId: G }), rec({ peerId: G, direction: 'out' })]);
    expect(threads.map((t) => [t.peerId, t.trusted])).toEqual([[G, false], [A, true]]);
    expect(threads[0]!.name).toBe(shortId(G));
  });

  it('orders by THIS install\'s clock (createdAt), never the sender\'s claimed one', () => {
    // The model does not even read sentAt: a sender with a clock in 2099 cannot pin their thread on top.
    const threads = buildThreads([{ peerId: A, label: 'A' }, { peerId: B, label: 'B' }], [
      { ...rec({ peerId: A, createdAt: '2026-12-10T08:00:00.000Z' }), sentAt: '2099-01-01T00:00:00.000Z' } as ChatRecord,
      rec({ peerId: B, createdAt: '2026-12-10T09:00:00.000Z' }),
    ]);
    expect(threads.map((t) => t.peerId)).toEqual([B, A]);
  });
});

describe('threadItems', () => {
  it('only this contact, oldest first, both directions, the messages still being sent at the bottom', () => {
    const items = threadItems(A, [
      rec({ body: 'second', createdAt: '2026-12-10T10:01:00.000Z' }),
      rec({ body: 'first', direction: 'out', deliveredAt: 'x', createdAt: '2026-12-10T10:00:00.000Z' }),
      rec({ peerId: B, body: 'not this thread' }),
    ], [local({ body: 'typed just now', startedAt: '2026-12-10T10:02:00.000Z' })]);
    expect(items.map((it) => (it.kind === 'record' ? it.record.body : `local:${it.local.body}`))).toEqual(['first', 'second', 'local:typed just now']);
  });

  it('🚨 a local bubble is consumed by the record main wrote for it — never shown twice', () => {
    const l = local({ body: 'are you there?', startedAt: '2026-12-10T10:00:00.000Z' });
    const items = threadItems(A, [rec({ direction: 'out', body: 'are you there?', createdAt: '2026-12-10T10:00:00.050Z' })], [l]);
    expect(items).toHaveLength(1);
    expect(items[0]!.kind).toBe('record');
  });

  it('the same words sent twice stay two bubbles while only one record is back', () => {
    const items = threadItems(A, [rec({ direction: 'out', body: 'ok', createdAt: '2026-12-10T10:00:00.100Z' })], [
      local({ body: 'ok', startedAt: '2026-12-10T10:00:00.000Z' }),
      local({ body: 'ok', startedAt: '2026-12-10T10:00:00.200Z' }),
    ]);
    expect(items.map((it) => it.kind)).toEqual(['record', 'local']);
  });

  it('an OLD record with the same words does not swallow a new send', () => {
    const items = threadItems(A, [rec({ direction: 'out', body: 'ok', createdAt: '2026-12-09T10:00:00.000Z' })], [
      local({ body: 'ok', startedAt: '2026-12-10T10:00:00.000Z' }),
    ]);
    expect(items.map((it) => it.kind)).toEqual(['record', 'local']);
  });

  it('a received message with the same words is not mistaken for mine', () => {
    const items = threadItems(A, [rec({ direction: 'in', body: 'ok', createdAt: '2026-12-10T10:00:01.000Z' })], [
      local({ body: 'ok', startedAt: '2026-12-10T10:00:00.000Z' }),
    ]);
    expect(items.map((it) => it.kind)).toEqual(['local', 'record']);
  });
});

describe('bubbleState', () => {
  const rows: Array<[string, Partial<ChatRecord>, ReturnType<typeof bubbleState>]> = [
    ['received', { direction: 'in' }, 'received'],
    ['written, never tried (node offline)', { direction: 'out', attempts: 0, lastError: null }, 'pending'],
    ['tried, they are away', { direction: 'out', attempts: 2, lastError: 'NOT_CONNECTED' }, 'pending'],
    ['ACKed', { direction: 'out', attempts: 1, deliveredAt: '2026-12-10T10:00:00Z' }, 'sent'],
    ['held by the never-leaves list', { direction: 'out', attempts: 1, lastError: 'MESSAGE_HELD: blocked word' }, 'held'],
    ['refused by their install', { direction: 'out', attempts: 1, lastError: 'REFUSED: INBOX_FULL' }, 'failed'],
    ['broke on the wire', { direction: 'out', attempts: 1, lastError: 'TIMEOUT' }, 'failed'],
  ];
  const got = rows.map(([, m]) => bubbleState(rec(m)));
  it.each(rows.map((r, i) => [r[0], got[i], r[2]] as const))('%s → %s', (_label, actual, expected) => {
    expect(actual).toBe(expected);
  });

  it('every state a bubble can show has a sentence', () => {
    for (const s of ['sending', 'pending', 'sent', 'held', 'failed'] as const) {
      expect(bubbleStateKey(s)).toBe(`p2p.chat.state.${s}`);
      expect(typeof (en.p2p.chat.state as Record<string, string>)[s]).toBe('string');
    }
  });
});

describe('composerAction', () => {
  it('Enter sends; Shift+Enter is a new line; any other key is the textarea\'s', () => {
    expect(composerAction({ key: 'Enter', shiftKey: false })).toBe('send');
    expect(composerAction({ key: 'Enter', shiftKey: true })).toBeNull();
    expect(composerAction({ key: 'a', shiftKey: false })).toBeNull();
  });
  it('an Enter that closes an input-method composition is never a send', () => {
    expect(composerAction({ key: 'Enter', shiftKey: false, isComposing: true })).toBeNull();
    expect(composerAction({ key: 'Enter', shiftKey: false, keyCode: 229 })).toBeNull();
  });
});

describe('presence', () => {
  it('says where the contact stands, and « unknown » until the status is read', () => {
    expect(presence(null, A, true)).toBe('unknown');
    expect(presence({ status: 'OFFLINE', authenticatedPeers: [] }, A, true)).toBe('nodeOffline');
    expect(presence({ status: 'ONLINE', authenticatedPeers: [A] }, A, true)).toBe('reachable');
    expect(presence({ status: 'ONLINE', authenticatedPeers: [B] }, A, true)).toBe('away');
    expect(presence({ status: 'ONLINE', authenticatedPeers: [G] }, G, false)).toBe('formerContact');
  });
  it('each presence shown has a sentence', () => {
    for (const p of ['reachable', 'away', 'nodeOffline', 'formerContact'] as const) {
      expect(en.p2p.chat.presence[p]).toContain('{{name}}');
    }
  });
});

describe('replySubject', () => {
  it('« Re: » their subject, never doubled; a line without subject is named by its first line, capped', () => {
    expect(replySubject({ subject: 'sprint 12', body: 'x' })).toBe('Re: sprint 12');
    expect(replySubject({ subject: 'RE: sprint 12', body: 'x' })).toBe('RE: sprint 12');
    expect(replySubject({ subject: '', body: '\nshall we meet?\nat 9' })).toBe('Re: shall we meet?');
    const long = replySubject({ subject: '', body: 'x'.repeat(300) });
    expect(long.length).toBeLessThanOrEqual(64);
    expect(long.endsWith('…')).toBe(true);
    expect(replySubject({ subject: 'y'.repeat(200), body: '' }).length).toBe(200);
  });
});

describe('unreadIds / firstLine / chatTime', () => {
  it('the unread messages of one thread, oldest first', () => {
    const a = rec({ createdAt: '2026-12-10T10:05:00.000Z' });
    const b = rec({ createdAt: '2026-12-10T10:00:00.000Z' });
    const read = rec({ readAt: 'x' });
    const other = rec({ peerId: B });
    expect(unreadIds(A, [a, b, read, other])).toEqual([b.id, a.id]);
  });
  it('firstLine skips blank lines', () => {
    expect(firstLine('\n \n  hello \nworld')).toBe('hello');
    expect(firstLine('')).toBe('');
  });
  it('today is the hour only, another day carries the date; a bad clock is a dash; a bad locale falls back', () => {
    const now = new Date(2026, 11, 10, 15, 0);
    const today = chatTime(new Date(2026, 11, 10, 9, 30).toISOString(), 'en', now);
    const before = chatTime(new Date(2026, 11, 9, 9, 30).toISOString(), 'en', now);
    expect(today).not.toMatch(/2026|26/);
    expect(before).toMatch(/12\/9\/26/);
    expect(chatTime(null, 'en', now)).toBe('—');
    expect(chatTime('soon', 'en', now)).toBe('—');
    expect(chatTime(new Date(2026, 11, 9).toISOString(), 'zz-INVALID-TAG-!!', now)).not.toBe('—');
  });
});
