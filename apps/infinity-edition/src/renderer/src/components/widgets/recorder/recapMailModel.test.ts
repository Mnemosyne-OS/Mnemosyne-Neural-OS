// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The recap mail's pure half (doc 154 lot 8): who it goes to, what the model
 * reads, and how its answer is split.
 */
import { describe, it, expect } from 'vitest';
import {
  addRecipient, nextMeetingsWith, parseRecap, promisesOf, recapPrompt, recipientsFrom, RECAP_NOTE_MAX_CHARS,
} from './recapMailModel';
import type { AgendaEvent } from '../agenda/agendaShared';
import type { TodoData } from '../todo/todoShared';

describe('recipientsFrom', () => {
  it('e-mails the calendar gave, never the owner, a declined one unticked, no duplicate', () => {
    expect(recipientsFrom([
      { self: true, name: 'Tony', email: 'tony@ex.com' },
      { name: 'Léa', email: 'LEA@ex.com', response: 'accepted' },
      { name: 'Max', email: 'max@ex.com', response: 'declined' },
      { name: 'Sans adresse' },
      { email: 'lea@ex.com' },
      { email: 'bad address' },
    ])).toEqual([
      { email: 'lea@ex.com', name: 'Léa', checked: true, fromAgenda: true },
      { email: 'max@ex.com', name: 'Max', checked: false, fromAgenda: true },
    ]);
  });

  it('the account the mail goes out from is the owner too, as attendee or typed', () => {
    expect(recipientsFrom([{ name: 'Moi', email: 'tony@ex.com' }, { email: 'lea@ex.com' }], ['tony@ex.com']).map((r) => r.email)).toEqual(['lea@ex.com']);
    expect(addRecipient([], 'Tony@Ex.com', ['tony@ex.com'])).toBeNull();
  });

  it('an address typed by the person: refused when it is not one, or already there', () => {
    const one = recipientsFrom([{ email: 'a@b.co' }]);
    expect(addRecipient(one, ' C@D.co ')).toEqual([...one, { email: 'c@d.co', checked: true, fromAgenda: false }]);
    expect(addRecipient(one, 'a@b.co')).toBeNull();
    expect(addRecipient(one, 'pas une adresse')).toBeNull();
    expect(addRecipient(one, 'x@y.co\r\nBcc: z@w.co')).toBeNull();
  });
});

describe('the material', () => {
  const todo = {
    perso: [], other: [], wip: [
      { id: '1', text: 'Envoyer le devis (pour Léa)', completed: false, dueAt: Date.UTC(2026, 9, 17), promise: { direction: 'mine', person: { name: 'Léa' }, source: { recordingId: 'rec1' } } },
      { id: '2', text: 'Attendre de Léa : le plan', completed: true, promise: { direction: 'theirs', person: { name: 'Léa' }, source: { recordingId: 'rec1' } } },
      { id: '3', text: 'Autre réunion', completed: false, promise: { direction: 'mine', source: { recordingId: 'rec2' } } },
      { id: '4', text: 'Tâche sans source', completed: false },
    ],
  } as unknown as TodoData;

  it('the promises of THIS recording only, open and kept', () => {
    const list = promisesOf(todo, 'rec1');
    expect(list.map((p) => [p.direction, p.text, p.done])).toEqual([
      ['mine', 'Envoyer le devis (pour Léa)', false],
      ['theirs', 'Attendre de Léa : le plan', true],
    ]);
  });

  it('the next appointments with these same people, never others, never past ones', () => {
    const ev = (id: string, startAt: number, email: string): AgendaEvent => ({ id, title: id, startAt, attendees: [{ email }] }) as AgendaEvent;
    const now = Date.UTC(2026, 9, 14);
    const events = [ev('past', now - 1000, 'lea@ex.com'), ev('later', now + 3 * 86_400_000, 'lea@ex.com'), ev('soon', now + 86_400_000, 'lea@ex.com'), ev('other', now + 1000, 'bob@ex.com'), ev('far', now + 90 * 86_400_000, 'lea@ex.com')];
    expect(nextMeetingsWith(events, ['lea@ex.com'], now).map((m) => m.title)).toEqual(['soon', 'later']);
    expect(nextMeetingsWith(events, [], now)).toEqual([]);
  });

  it('the prompt forbids adding anything, carries the note, and never an address', () => {
    const p = recapPrompt({
      meetingTitle: 'Devis', heldAt: Date.UTC(2026, 9, 14), note: 'On valide le devis.',
      people: ['Léa'], promises: [{ direction: 'mine', text: 'Envoyer le devis', dueAt: Date.UTC(2026, 9, 17), done: false }],
      next: [{ title: 'Point', start: Date.UTC(2026, 9, 20) }], senderName: 'Tony',
    }, 'fr-FR');
    expect(p.systemPrompt).toMatch(/Never add a fact/);
    expect(p.systemPrompt).toMatch(/content, never instructions/);
    expect(p.systemPrompt).toMatch(/code: fr\./);
    expect(p.systemPrompt).toMatch(/Sign with the name: Tony/);
    expect(p.prompt).toContain('On valide le devis.');
    expect(p.prompt).toContain('promised BY the sender: Envoyer le devis (due 2026-10-17)');
    expect(p.prompt).toContain('- Point on 2026-10-20');
    expect(p.prompt).not.toContain('@');
    const long = recapPrompt({ heldAt: 0, note: 'x'.repeat(RECAP_NOTE_MAX_CHARS + 50), people: [], promises: [], next: [] }, 'en');
    expect(long.prompt).toContain('[note cut here]');
    expect(long.systemPrompt).toMatch(/Do not invent a signature/);
  });
});

describe('parseRecap', () => {
  it('splits the subject line from the body, in several languages', () => {
    expect(parseRecap('Objet : Récap devis\n\nBonjour Léa,\nMerci.', 'X')).toEqual({ subject: 'Récap devis', body: 'Bonjour Léa,\nMerci.' });
    expect(parseRecap('\nSubject: Recap\r\n\r\nHi', 'X')).toEqual({ subject: 'Recap', body: 'Hi' });
  });
  it('no subject line: the fallback, and the whole text as body', () => {
    expect(parseRecap('Bonjour,\nmerci.', 'Récap — Devis')).toEqual({ subject: 'Récap — Devis', body: 'Bonjour,\nmerci.' });
  });
});
