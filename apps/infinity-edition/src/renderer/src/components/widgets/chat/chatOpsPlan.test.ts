// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * chatOpsPlan.test.ts — what the parser refuses BEFORE a human is asked to
 * approve it.
 *
 * The expensive failure of this feature is not a bad proposal, it is a
 * plausible one: a line the person reads, agrees to, and which the door then
 * refuses because the id never existed. Most of this file is that case.
 */
import { describe, it, expect } from 'vitest';
import { parseOpsPlan, buildOpsPrompt, MAX_CHANGES } from './chatOpsPlan';
import type { OpsState } from './chatOpsState';

const state: OpsState = {
  block: '',
  tasks: new Map([
    ['t1', { id: 't1', text: 'Appeler la banque', list: 'En cours', listKey: 'wip', done: false }],
    ['t2', { id: 't2', text: 'Finir le rapport', list: 'En cours', listKey: 'wip', done: false }],
    ['t9', { id: 't9', text: 'Déjà faite', list: 'Perso', listKey: 'perso', done: true }],
  ]),
  events: new Map([['e1', { id: 'e1', title: 'Dentiste', startAt: 0 }]]),
  readable: true,
};

const parse = (json: unknown) => parseOpsPlan(JSON.stringify(json), state);

describe('parseOpsPlan', () => {
  it('reads the four kinds of change and names each subject from the STATE', () => {
    const draft = parse({
      taskOps: [{ op: 'complete', task: 't1', done: true }],
      eventOps: [{ op: 'edit', event: 'e1', start: '2026-09-18 15:00' }],
      newTasks: [{ text: 'Relire le contrat', list: 'Perso' }],
      newEvents: [{ title: 'Déjeuner', start: '2026-09-19 12:30' }],
    });
    expect(draft?.changes.map(c => [c.kind, c.verb, c.subject])).toEqual([
      ['todoOp', 'complete', 'Appeler la banque'],
      ['agendaOp', 'editEvent', 'Dentiste'],
      ['newTask', 'newTask', 'Relire le contrat'],
      ['newEvent', 'newEvent', 'Déjeuner'],
    ]);
    expect(draft?.dropped).toBe(0);
  });

  it('🚨 drops an id nobody has, rather than letting it be approved', () => {
    const draft = parse({
      taskOps: [{ op: 'complete', task: 'ghost', done: true }, { op: 'complete', task: 't1', done: true }],
      eventOps: [{ op: 'remove', event: 'nope' }],
    });
    expect(draft?.changes).toHaveLength(1);
    expect(draft?.changes[0]?.subject).toBe('Appeler la banque');
    expect(draft?.dropped).toBe(2);
  });

  it('🚨 marks what cannot be undone, and only that', () => {
    const draft = parse({
      taskOps: [
        { op: 'remove', task: 't1' },
        { op: 'remove', task: 't2', permanent: true },
        { op: 'list.remove', list: 'Perso' },
      ],
      eventOps: [{ op: 'remove', event: 'e1' }],
    });
    expect(draft?.changes.map(c => [c.verb, c.destructive === true])).toEqual([
      ['archiveTask', false],   // tidied away, recoverable
      ['deleteTask', true],
      ['removeList', true],
      ['removeEvent', true],    // an appointment has no archive
    ]);
  });

  it('drops a change that would change nothing', () => {
    // Ticking what is already ticked, an edit that sets no field: the door
    // answers NO_CHANGE, and the person would have approved a no-op.
    const draft = parse({
      taskOps: [
        { op: 'complete', task: 't9', done: true },
        { op: 'edit', task: 't1' },
        { op: 'move', task: 't1' },
      ],
    });
    expect(draft?.changes).toEqual([]);
    expect(draft?.dropped).toBe(3);
  });

  it('un-ticking something already done is a real change', () => {
    const draft = parse({ taskOps: [{ op: 'complete', task: 't9', done: false }] });
    expect(draft?.changes.map(c => c.verb)).toEqual(['uncomplete']);
  });

  it('refuses an appointment with no title or no start, which is not an appointment', () => {
    const draft = parse({
      newEvents: [
        { title: 'Sans date' },
        { start: '2026-09-19 12:30' },
        { title: 'Bonne', start: '2026-09-19 12:30' },
      ],
    });
    expect(draft?.changes.map(c => c.subject)).toEqual(['Bonne']);
    expect(draft?.dropped).toBe(2);
  });

  it('keeps `null` apart from absent, because one clears a field and the other leaves it', () => {
    const draft = parse({ taskOps: [{ op: 'edit', task: 't1', dueAt: null }] });
    const change = draft?.changes[0];
    expect(change?.kind === 'todoOp' && change.op).toEqual({ op: 'edit', task: 't1', dueAt: null });
  });

  it('does not coerce a date it cannot read into one it can', () => {
    // A fabricated date is worse than a dropped field: the door would file an
    // appointment at a time nobody chose.
    const draft = parse({ newEvents: [{ title: 'X', start: { when: 'thursday' } }] });
    expect(draft?.changes).toEqual([]);
    expect(draft?.dropped).toBe(1);
  });

  it('survives the shapes models actually answer with', () => {
    const fenced = '```json\n{"taskOps":[{"op":"complete","task":"t1","done":true}]}\n```';
    expect(parseOpsPlan(fenced, state)?.changes).toHaveLength(1);
    const chatty = 'Voici le plan :\n{"newTasks":[{"text":"Truc"}]}\nVoilà.';
    expect(parseOpsPlan(chatty, state)?.changes).toHaveLength(1);
  });

  it('🎭 an empty answer is a draft with nothing in it, never a failure', () => {
    expect(parse({})).toEqual({ changes: [], dropped: 0 });
    // No JSON at all is the only null: the model said something else entirely.
    expect(parseOpsPlan('I cannot help with that.', state)).toBe(null);
    expect(parseOpsPlan('[1,2,3]', state)).toBe(null);
  });

  it('caps the draft and counts what it left out', () => {
    const many = Array.from({ length: MAX_CHANGES + 4 }, (_, i) => ({ text: `Tâche ${i}` }));
    const draft = parse({ newTasks: many });
    expect(draft?.changes).toHaveLength(MAX_CHANGES);
    expect(draft?.dropped).toBe(4);
  });

  it('ignores an operation it does not know instead of guessing at it', () => {
    const draft = parse({ taskOps: [{ op: 'explode', task: 't1' }], eventOps: [{ op: 'nudge', event: 'e1' }] });
    expect(draft?.changes).toEqual([]);
    expect(draft?.dropped).toBe(2);
  });
});

describe('buildOpsPrompt', () => {
  it('carries the state, the request and the interface language', () => {
    const { systemPrompt, prompt } = buildOpsPrompt('STATE BLOCK', 'déplace le rdv', 'fr');
    expect(prompt).toContain('STATE BLOCK');
    expect(prompt).toContain('déplace le rdv');
    expect(systemPrompt).toContain('"fr"');
    // The two rules the whole feature leans on.
    expect(systemPrompt).toContain('NEVER invent one');
    expect(systemPrompt).toContain('Only what THIS request asks for');
  });
});
