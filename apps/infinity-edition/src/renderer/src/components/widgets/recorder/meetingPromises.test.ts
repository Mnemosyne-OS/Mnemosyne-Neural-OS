// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * meetingPromises.test.ts — a spoken name meets the linked appointment's
 * participants (only an unambiguous match lends an email), and each kept
 * promise becomes a To-do task with its person, deadline and source.
 */
import { describe, it, expect } from 'vitest';
import type { AgendaAttendee } from '../agenda/agendaShared';
import { itemEmail, matchAttendee, promiseSourceFor, promisesToPlannedTasks, promiseTaskText, resolvePromisePeople } from './meetingPromises';

const t = (k: string, p?: Record<string, string | number>) => (p ? `${k} ${JSON.stringify(p)}` : k);

const attendees: AgendaAttendee[] = [
  { self: true, name: 'Tony' },
  { name: 'Léa Martin', email: 'lea@x.io' },
  { name: 'Marc Dupont', email: 'marc.d@x.io' },
  { name: 'Marc Petit', email: 'marc.p@x.io' },
];

describe('matchAttendee', () => {
  it('a full name matches whatever the accents and the case', () => {
    expect(matchAttendee('lea martin', attendees)?.email).toBe('lea@x.io');
  });
  it('a first name matches when ONE participant carries it', () => {
    expect(matchAttendee('Léa', attendees)?.email).toBe('lea@x.io');
  });
  it('a first name two participants share matches nobody', () => {
    expect(matchAttendee('Marc', attendees)).toBeNull();
  });
  it('the owner is never the other side', () => {
    expect(matchAttendee('Tony', attendees)).toBeNull();
  });
  it('two words that are nobody\'s full name match nobody, even with a known first name', () => {
    expect(matchAttendee('Léa Dubois', attendees)).toBeNull();
  });
});

describe('resolvePromisePeople', () => {
  it('lends the participant\'s full name and email; « somebody » stays nobody', () => {
    const items = resolvePromisePeople([
      { direction: 'mine', person: 'Léa', what: 'le devis', dueAt: 5 },
      { direction: 'theirs', what: 'le contrat' },
      { direction: 'theirs', person: 'Marc', what: 'la maquette' },
    ], attendees);
    expect(items[0]).toEqual({ direction: 'mine', person: 'Léa Martin', what: 'le devis', email: 'lea@x.io', emailFor: 'Léa Martin', dueAt: 5 });
    expect(items[1]).toEqual({ direction: 'theirs', person: '', what: 'le contrat' });
    expect(items[2]).toEqual({ direction: 'theirs', person: 'Marc', what: 'la maquette' });
  });
  it('with no linked appointment, names stay as spoken and no email appears', () => {
    expect(resolvePromisePeople([{ direction: 'mine', person: 'Léa', what: 'x' }], [])).toEqual([{ direction: 'mine', person: 'Léa', what: 'x' }]);
  });
});

describe('itemEmail', () => {
  it('drops the email once the name is retyped to somebody else', () => {
    const item = { direction: 'mine' as const, person: 'Léa Martin', what: 'x', email: 'lea@x.io', emailFor: 'Léa Martin' };
    expect(itemEmail(item)).toBe('lea@x.io');
    expect(itemEmail({ ...item, person: 'lea  martin' })).toBe('lea@x.io');
    expect(itemEmail({ ...item, person: 'Paul' })).toBeUndefined();
  });
});

describe('promisesToPlannedTasks', () => {
  const source = { recordingId: 'rec-1', at: 1000, title: 'Point devis' };

  it('a promise of mine names the person; one owed to me reads « wait for »', () => {
    expect(promiseTaskText({ direction: 'mine', person: 'Léa', what: 'le devis' }, t)).toBe('promises.taskMine {"what":"le devis","person":"Léa"}');
    expect(promiseTaskText({ direction: 'theirs', person: '', what: 'le contrat' }, t)).toBe('promises.taskTheirs {"what":"le contrat","person":"promises.somebody"}');
  });

  it('carries the direction, the person, the email, the deadline and the source', () => {
    const [task] = promisesToPlannedTasks([
      { direction: 'mine', person: 'Léa Martin', what: 'le devis', email: 'lea@x.io', emailFor: 'Léa Martin', dueAt: 42 },
    ], source, t);
    expect(task).toEqual({
      text: 'promises.taskMine {"what":"le devis","person":"Léa Martin"}',
      dueAt: 42,
      promise: { direction: 'mine', person: { name: 'Léa Martin', email: 'lea@x.io' }, source },
    });
  });

  it('nobody named = NO person stored; no deadline = no dueAt', () => {
    const [task] = promisesToPlannedTasks([{ direction: 'theirs', person: '  ', what: 'le contrat' }], source, t);
    expect(task!.promise).toEqual({ direction: 'theirs', source });
    expect('dueAt' in task!).toBe(false);
  });

  it('an item with nothing promised is not filed', () => {
    expect(promisesToPlannedTasks([{ direction: 'mine', person: 'Léa', what: ' ' }], source, t)).toEqual([]);
  });
});

describe('promiseSourceFor', () => {
  it('a recording with no title and no meeting has NO title: the source line already says its date', () => {
    expect(promiseSourceFor({ id: 'r', startedAt: '2026-10-12T10:00:00.000Z' })).toEqual({ recordingId: 'r', at: Date.parse('2026-10-12T10:00:00.000Z') });
  });
  it('the meeting title wins over the label; an unreadable date is left out', () => {
    expect(promiseSourceFor({ id: 'r', startedAt: '', label: 'Mémo', meetingTitle: 'Point devis' })).toEqual({ recordingId: 'r', title: 'Point devis' });
    expect(promiseSourceFor({ id: 'r', startedAt: '', label: ' Mémo ' })).toEqual({ recordingId: 'r', title: 'Mémo' });
  });
});

describe('a deadline said as a DAY travels as a day', () => {
  it('the draft flag reaches the item and the stored promise', () => {
    const [item] = resolvePromisePeople([{ direction: 'mine', what: 'x', dueAt: 7, allDay: true }], []);
    expect(item!.allDay).toBe(true);
    const [task] = promisesToPlannedTasks([item!], null, t);
    expect(task).toMatchObject({ dueAt: 7, promise: { direction: 'mine', allDay: true } });
  });
  it('a day flag without a deadline is dropped', () => {
    const [task] = promisesToPlannedTasks([{ direction: 'mine', person: '', what: 'x', allDay: true }], null, t);
    expect(task!.promise).toEqual({ direction: 'mine' });
  });
});
