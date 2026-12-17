// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * devTimelineMail.test.ts — the agent mailbox read against the robots (doc 158
 * §20): who sent a message, who it waits for, and what moved between two reads.
 */
import { describe, it, expect } from 'vitest';
import { addressedTo, mailEvents, mailFrom, mailFx, pendingFor, senderOf, type MailItem, type MailRobot } from './devTimelineMail';

const AT = Date.parse('2026-10-15T08:00:00Z');
const msg = (id: string, extra: Partial<MailItem> = {}): MailItem => ({
  id, tree: 'C:/repo', from: 'Timeline', to: '*', at: AT, subject: id, body: '', deliveredTo: [], ...extra,
});
const ROBOTS: MailRobot[] = [
  { session: 'aaa', title: 'Timeline' },
  { session: 'bbb', title: 'Lot 1' },
  { session: 'ccc', title: 'Fork' },
  { session: 'ddd', title: 'fork' },
];

describe('mailFrom', () => {
  it('keeps what it can check; no list is « not read », never an empty mailbox', () => {
    expect(mailFrom(undefined)).toBeNull();
    const m = mailFrom([{ id: 'x', subject: 's', at: AT, to: '  ' }, { id: 'y', subject: 's', at: 'later' }, null]);
    expect(m?.map(x => x.id)).toEqual(['x']);
    expect(m?.[0]?.to).toBe('*');
  });
});

describe('senderOf', () => {
  it('names the one robot whose id or title is the label', () => {
    expect(senderOf(msg('1', { from: 'timeline' }), ROBOTS)).toBe('aaa');
    expect(senderOf(msg('1', { from: 'bbb' }), ROBOTS)).toBe('bbb');
  });

  it('🎭 two robots of the same title is shown, never decided', () => {
    expect(senderOf(msg('1', { from: 'Fork' }), ROBOTS)).toBeNull();
  });

  it('a label no robot carries has no sender (the human, from the cockpit)', () => {
    expect(senderOf(msg('1', { from: 'the human, from the cockpit' }), ROBOTS)).toBeNull();
  });
});

describe('addressedTo and pendingFor', () => {
  it('a message names a robot by id or by title, case aside', () => {
    expect(addressedTo(msg('1', { to: 'BBB' }), ROBOTS[1] as MailRobot)).toBe(true);
    expect(addressedTo(msg('1', { to: 'lot 1' }), ROBOTS[1] as MailRobot)).toBe(true);
    expect(addressedTo(msg('1', { to: 'aaa' }), ROBOTS[1] as MailRobot)).toBe(false);
  });

  it('a broadcast puts no envelope on any robot', () => {
    expect(addressedTo(msg('1', { to: '*' }), ROBOTS[0] as MailRobot)).toBe(false);
    expect(pendingFor([msg('1')], ROBOTS[0] as MailRobot)).toEqual([]);
  });

  it('still there = addressed and not delivered to it', () => {
    const mail = [msg('a', { to: 'bbb' }), msg('b', { to: 'bbb', deliveredTo: ['BBB'] }), msg('c', { to: 'aaa' })];
    expect(pendingFor(mail, ROBOTS[1] as MailRobot).map(m => m.id)).toEqual(['a']);
  });
});

describe('mailEvents', () => {
  it('🎭 the first read moves nothing, or opening the window replays 72 h of mail', () => {
    expect(mailEvents(null, [msg('a'), msg('b', { deliveredTo: ['bbb'] })])).toEqual([]);
  });

  it('a new message was sent, a new delivery was received, a gone message says nothing', () => {
    const prev = [msg('a', { to: 'bbb' }), msg('gone')];
    const next = [msg('a', { to: 'bbb', deliveredTo: ['bbb'] }), msg('b')];
    expect(mailEvents(prev, next)).toEqual([
      { kind: 'received', id: 'a', session: 'bbb' },
      { kind: 'sent', id: 'b' },
    ]);
  });

  it('a delivery already there is not received again', () => {
    const a = msg('a', { deliveredTo: ['bbb'] });
    expect(mailEvents([a], [a])).toEqual([]);
  });
});

describe('mailFx', () => {
  it('a sent message leaves its sender and lands on the robot it names; a received one is opened', () => {
    const mail = [msg('s', { from: 'Timeline', to: 'bbb' }), msg('r', { to: 'ccc', deliveredTo: ['ccc'] })];
    const fx = mailFx([{ kind: 'sent', id: 's' }, { kind: 'received', id: 'r', session: 'ccc' }], mail, ROBOTS);
    expect(Object.fromEntries(fx)).toEqual({ aaa: 'out', bbb: 'in', ccc: 'read' });
  });

  it('a reply from the human has no sender robot, and still lands', () => {
    const mail = [msg('h', { from: 'the human, from the cockpit', to: 'bbb' })];
    expect(Object.fromEntries(mailFx([{ kind: 'sent', id: 'h' }], mail, ROBOTS))).toEqual({ bbb: 'in' });
  });
});
