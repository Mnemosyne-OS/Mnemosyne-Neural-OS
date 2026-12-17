// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The evening journal's proposal (doc 154 lot 6): assembled by code, each line
 * under its source; only TODAY counts and absent is never today; what is
 * empty is not said; an unreadable store is said; everything empty = ONE
 * sentence.
 */
import { describe, it, expect } from 'vitest';
import { buildJournal, firstLine, journalLines, journalMarkdown, journalPrompt, JOURNAL_SOURCE_PREFIX, type JournalInput } from './journalModel';
import { JOURNAL_SOURCE_PREFIX as MODEL_PREFIX } from '../../canvas/cockpit/cockpitModel';
import { emptyTodoData, type TodoData } from '../todo/todoShared';
import type { AgendaEvent } from './agendaShared';

const t = (k: string, p?: Record<string, string | number>) => (p ? `${k}(${Object.values(p).join('|')})` : k);
const at = (h: number, m = 0, d = 14) => new Date(2026, 9, d, h, m).getTime();
const NOW = at(21);

function todo(tasks: Array<Record<string, unknown>>): TodoData {
  const data = emptyTodoData();
  return { ...data, wip: tasks.map((x, i) => ({ id: `t${i}`, text: `task ${i}`, completed: false, ...x })) } as unknown as TodoData;
}

function input(over: Partial<JournalInput> = {}): JournalInput {
  return {
    now: NOW, lang: 'fr',
    agenda: { status: 'ready', data: [] },
    todo: { status: 'ready', data: emptyTodoData() },
    recordings: { status: 'ready', data: [] },
    agents: [],
    ...over,
  };
}

const ev = (over: Partial<AgendaEvent>): AgendaEvent => ({ id: 'e', title: 'Point', startAt: at(9), ...over } as AgendaEvent);

describe('buildJournal', () => {
  it('🎭 an empty day is ONE sentence, never « 0 … »', () => {
    const j = buildJournal(input(), t);
    expect(j.empty).toBe(true);
    expect(journalLines(j, t)).toEqual(['journal.empty']);
    expect(journalMarkdown(j, t)).toContain('journal.empty');
    expect(journalMarkdown(j, t)).not.toMatch(/\b0\b/);
  });

  it('Agenda: today\'s STARTED appointments, with names, not tomorrow\'s, not a later one, not one the owner declined', () => {
    const j = buildJournal(input({ agenda: { status: 'ready', data: [
      ev({ id: 'a', title: 'Point', startAt: at(9), endAt: at(10), attendees: [{ name: 'Léa', email: 'lea@x.fr' }] }),
      ev({ id: 'b', title: 'Plus tard', startAt: at(22) }),
      ev({ id: 'c', title: 'Demain', startAt: at(9, 0, 15) }),
      ev({ id: 'd', title: 'Refusé', startAt: at(11), attendees: [{ self: true, response: 'declined' }, { name: 'Max' }] }),
    ] as AgendaEvent[] } }), t);
    const agenda = j.sections.find((s) => s.key === 'agenda')!;
    expect(agenda.source).toBe('briefing.src.agenda');
    expect(agenda.items).toHaveLength(1);
    expect(agenda.items[0]).toMatch(/^briefing\.item\.meetingWith\(.*\|Point\|Léa\)$/);
    expect(agenda.items[0]).not.toContain('lea@x.fr');
  });

  it('To-do: tasks checked TODAY only; absent or yesterday is never today; promises apart', () => {
    const j = buildJournal(input({ todo: { status: 'ready', data: todo([
      { text: 'Faite', completed: true, completedAt: at(15) },
      { text: 'Hier', completed: true, completedAt: at(15, 0, 13) },
      { text: 'Sans date', completed: true },
      { text: 'Ouverte' },
      { text: 'Promesse tenue', completed: true, completedAt: at(16), promise: { direction: 'mine', person: 'Léa' } },
    ]) } }), t);
    expect(j.sections.find((s) => s.key === 'todo')!.items).toEqual(['Faite']);
    expect(j.sections.find((s) => s.key === 'promises')!.items).toEqual(['journal.item.promiseKept(Promesse tenue)']);
  });

  it('Promises: born today, kept today, or both — both directions', () => {
    const j = buildJournal(input({ todo: { status: 'ready', data: todo([
      { text: 'Née', createdAt: at(10), promise: { direction: 'theirs' } },
      { text: 'Les deux', createdAt: at(10), completed: true, completedAt: at(18), promise: { direction: 'mine' } },
      { text: 'Vieille ouverte', createdAt: at(10, 0, 1), promise: { direction: 'mine' } },
    ]) } }), t);
    expect(j.sections.find((s) => s.key === 'promises')!.items).toEqual([
      'journal.item.promiseBorn(Née)', 'journal.item.promiseBornKept(Les deux)',
    ]);
  });

  it('Recordings: today\'s, by title, with the first line of their note', () => {
    const j = buildJournal(input({ recordings: { status: 'ready', data: [
      { id: 'r1', startedAt: new Date(at(14)).toISOString(), title: 'Point Léa', summary: 'Devis vendredi' },
      { id: 'r2', startedAt: new Date(at(16)).toISOString() },
      { id: 'r0', startedAt: new Date(at(14, 0, 13)).toISOString(), title: 'Hier' },
    ] } }), t);
    const items = j.sections.find((s) => s.key === 'recordings')!.items;
    expect(items).toHaveLength(2);
    expect(items[0]).toMatch(/^journal\.item\.recordingWithNote\(.*Point Léa\|Devis vendredi\)$/);
    expect(items[1]).toContain('journal.item.untitledRecording');
  });

  it('🎭 an unreadable store is SAID, never read as empty', () => {
    const j = buildJournal(input({ agenda: { status: 'unread' }, recordings: { status: 'unread' } }), t);
    expect(j.empty).toBe(false);
    expect(j.sections.map((s) => [s.key, s.items])).toEqual([
      ['agenda', ['briefing.unread']], ['recordings', ['briefing.unread']],
    ]);
  });

  it('agents finished today, each by its card\'s title', () => {
    const j = buildJournal(input({ agents: ['Refonte du Hub'] }), t);
    expect(j.sections).toEqual([{ key: 'agents', source: 'briefing.src.agents', items: ['journal.item.agentDone(Refonte du Hub)'], more: 0 }]);
  });

  it('🚨 every card line and every Markdown section STARTS with its source', () => {
    const j = buildJournal(input({ agents: ['A'], todo: { status: 'ready', data: todo([{ text: 'x', completed: true, completedAt: at(9) }]) } }), t);
    for (const line of journalLines(j, t)) expect(line).toMatch(/^briefing\.src\.(todo|agents) — /);
    const md = journalMarkdown(j, t);
    expect(md).toContain('## briefing.src.todo\n\n- x');
    expect(md.startsWith('# journal.title(')).toBe(true);
  });
});

describe('the card\'s four lines', () => {
  it('five sections: three lines, then « and N more » naming them, never one dropped', () => {
    const j = buildJournal(input({
      agenda: { status: 'unread' }, todo: { status: 'unread' }, recordings: { status: 'unread' }, agents: ['A'],
    }), t);
    expect(j.sections).toHaveLength(4);
    const five = { ...j, sections: [...j.sections, { key: 'promises' as const, source: 'P', items: ['x'], more: 0 }] };
    const lines = journalLines(five, t);
    expect(lines).toHaveLength(4);
    expect(lines[3]).toBe('journal.moreSections(2|briefing.src.agents, P)');
    expect(journalLines(j, t)).toHaveLength(4);
  });
});

describe('helpers', () => {
  it('firstLine skips headings and empty lines', () => {
    expect(firstLine('\n# Titre\n\nsuite')).toBe('Titre');
    expect(firstLine('- point')).toBe('point');
    expect(firstLine(undefined)).toBeUndefined();
    expect(firstLine('  \n ')).toBeUndefined();
  });

  it('the prompt tells the model to add nothing, in the person\'s language', () => {
    const p = journalPrompt('# J\n- x', 'fr');
    expect(p.prompt).toBe('# J\n- x');
    expect(p.systemPrompt).toContain('"fr"');
    expect(p.systemPrompt).toMatch(/ONLY the facts/);
  });

  it('the card prefix is the cockpit\'s (pinned equal)', () => {
    expect(JOURNAL_SOURCE_PREFIX).toBe(MODEL_PREFIX);
  });
});
