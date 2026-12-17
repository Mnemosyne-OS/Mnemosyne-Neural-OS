// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * dayContext.test.ts — the block that answers "what should I do today".
 *
 * Every case here is a way the block could be worse than saying nothing: a
 * store that was never read described as empty, a count taken from the archive,
 * a cut list that reads as the whole list, a routing that fires on "reduce", and
 * data the model would then quote back as something the user "told it".
 */
import { describe, it, expect } from 'vitest';
import {
  buildDayContext, routeDayContext, AGENDA_WINDOW_DAYS, MAX_TASK_TITLES,
  type DayStores,
} from './dayContext';
import { emptyTodoData, type Task, type TodoData } from '../todo/todoShared';
import type { AgendaData, AgendaEvent } from '../agenda/agendaShared';

const NOW = new Date(2026, 8, 7, 9, 0, 0).getTime();
const DAY = 86_400_000;

const t = (key: string) =>
  ({ 'todo.tabs.wip': 'En cours', 'todo.tabs.perso': 'Perso', 'todo.tabs.other': 'Autre' }[key] ?? key);

function task(id: string, text: string, extra: Partial<Task> = {}): Task {
  return { id, text, completed: false, ...extra };
}

function todo(over: Partial<TodoData> = {}): TodoData {
  return {
    ...emptyTodoData(),
    wip: [task('t1', 'Appeler la banque'), task('t2', 'Finir le rapport')],
    perso: [task('t3', 'Acheter du pain', { completed: true })],
    ...over,
  };
}

function agenda(events: AgendaEvent[] = []): AgendaData {
  return { events };
}

const READY = (over: Partial<DayStores> = {}): DayStores => ({
  todo: todo(), todoReady: true, agenda: agenda(), agendaReady: true, ...over,
});

const build = (stores: DayStores, question: string) => buildDayContext(stores, question, t, NOW);

describe('routeDayContext', () => {
  it('fires on the question this whole file exists for, in three languages', () => {
    for (const q of [
      'que dois-je faire aujourd\'hui ?',
      'what should I do today?',
      'que tengo que hacer hoy',
      'c\'est quoi mes rdv de demain',
      'show me my tasks',
      'quoi de prevu cette semaine',
    ]) {
      expect(routeDayContext(q).wanted, q).toBe(true);
    }
  });

  /**
   * What the orb heard in a Spanish rehearsal on 2026-12-11, verbatim from the
   * log, Whisper's spelling included. Every one of them went out with the
   * header only: the list had no weekday, no « próxima semana », no bare
   * « qué tengo », and Whisper wrote « arrenda » for a spoken « agenda ».
   * Still missed on purpose: « ¿cuándo es la cosecha del café? » names no day
   * and no list, only the title of an appointment.
   */
  it('fires on the questions of the Spanish rehearsal, Whisper spelling included', () => {
    for (const q of [
      'Quiero saber que tengo en mi arrenda para la próxima semana, por favor.',
      '¿Qué tengo a mi arrenda con el café?',
      '¿Qué tengo con el café para la próxima semana?',
      'Hola Irina, dime que tengo para lunes',
      '¿Qué tengo para el miércoles, por favor?',
      'No, no quiero saber más de la cosecha. Quiero saber que tengo para martes 15.',
    ]) {
      expect(routeDayContext(q).wanted, q).toBe(true);
    }
  });

  it('fires on a weekday or a week word alone, in three languages', () => {
    for (const word of [
      'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche',
      'semaine prochaine', 'week-end', 'de prévu',
      'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
      'next week', 'weekend', 'what do I have',
      'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo',
      'próxima semana', 'semana que viene', 'fin de semana', 'qué tengo', 'arrenda',
    ]) {
      const q = `et ${word} ?`;
      expect(routeDayContext(q).wanted, q).toBe(true);
    }
  });

  /**
   * 🪤 The mutation that survived the first pass, and why.
   *
   * Swapping the boundary regex for `includes` left every case green, because
   * the examples were invented rather than measured. These five are the output
   * of running both matchers over the real word list: each one contains a
   * routing word as a SUBSTRING and none of them is about anybody's day.
   */
  it('does NOT fire on an ordinary sentence that merely contains a routing word', () => {
    for (const q of [
      'felicitations pour ta soutenance',   // contains "cita"
      'une explicitation du concept',       // contains "cita"
      'cela va faire mal',                  // contains "a faire"
      'multitasking is a myth',             // contains "task"
      'la sollicitation est residuelle',    // contains "due" and "cita"
    ]) {
      expect(routeDayContext(q).wanted, q).toBe(false);
    }
  });

  it('leaves questions that are about nothing of the sort alone', () => {
    for (const q of [
      'explique-moi le theoreme de Bayes',
      'refactor this function please',
      'comment reduire la latence',
    ]) {
      expect(routeDayContext(q).wanted, q).toBe(false);
    }
  });

  it('names the word it matched, so a wrong routing can be read and fixed', () => {
    expect(routeDayContext('what is on my plate today').matched).toBeTruthy();
    expect(routeDayContext('hello').matched).toBeNull();
    expect(routeDayContext('').wanted).toBe(false);
  });

  // The patterns are built with no escaping, which is only safe while the list
  // stays free of regex metacharacters.
  it('every routing word is safe to drop straight into a regex', () => {
    const q = 'aujourd\'hui';
    expect(() => routeDayContext(q)).not.toThrow();
    // A word with a metacharacter would silently match nothing; assert the
    // shape rather than trusting it.
    const offenders = ['?', '*', '+', '(', ')', '[', ']', '{', '}', '|', '^', '$', '.', '\\'];
    // Round-trip a known-good and a known-bad question through the router.
    expect(routeDayContext('mes taches').wanted).toBe(true);
    for (const ch of offenders) expect(routeDayContext(`x${ch}x`).wanted).toBe(false);
  });
});

describe('buildDayContext — what it refuses to say', () => {
  // 🎭 "You have no tasks" and "I could not open your backlog" are different
  // sentences and only one of them is true while the file is still loading.
  it('says NOTHING when neither store has been read', () => {
    const out = build({ todo: todo(), todoReady: false, agenda: agenda(), agendaReady: false }, 'mes taches');
    expect(out.block).toBe('');
    expect(out.decision).toMatch(/neither/);
  });

  it('names a store it could not read instead of skipping it', () => {
    const out = build(READY({ agendaReady: false }), 'mes taches');
    expect(out.block).toMatch(/Agenda: could not be read/);
    expect(out.block).not.toMatch(/no upcoming appointment/);
  });

  it('an empty calendar that WAS read says so plainly', () => {
    const out = build(READY(), 'mes taches');
    expect(out.block).toMatch(/no upcoming appointment at all/);
  });

  it('tells the model this is live data and not a memory it may claim to recall', () => {
    const out = build(READY(), 'mes taches');
    expect(out.block).toMatch(/NOT retrieved memory/);
    expect(out.block).toMatch(/never say you "remember" it/);
  });

  it('says what it does NOT cover, so an absence is not read as a fact', () => {
    const out = build(READY(), 'mes taches');
    expect(out.block).toMatch(/no finished tasks, no archive/);
  });
});

describe('buildDayContext — the header', () => {
  it('counts only OPEN tasks, across every list', () => {
    const out = build(READY(), 'bonjour');
    expect(out.block).toMatch(/To-do: 2 open tasks across 3 lists/);
  });

  it('rides even when the question is about something else entirely', () => {
    const out = build(READY(), 'explique-moi le theoreme de Bayes');
    expect(out.detailed).toBe(false);
    expect(out.block).toMatch(/To-do: 2 open tasks/);
    expect(out.block).not.toMatch(/Appeler la banque/);
    expect(out.decision).toMatch(/header only/);
  });

  it('tells the model to keep quiet about the day when the question is about something else', () => {
    // Field 2026-09-27: asked for a summary of a conversation, the chat closed on
    // "by the way, your 106 open tasks…" because this block ORDERED the offer on
    // every turn.
    const out = build(READY(), 'fais un resume de ma conversation avec Julie');
    expect(out.detailed).toBe(false);
    expect(out.block).toMatch(/Do not bring up the To-do or the Agenda unless the question is about them/);
    expect(out.block).not.toMatch(/Answer from the counts above, and say/);
  });

  it('names the next appointment even outside the detail window', () => {
    const far: AgendaEvent = { id: 'e9', title: 'Controle technique', startAt: NOW + 40 * DAY };
    const out = build(READY({ agenda: agenda([far]) }), 'bonjour');
    expect(out.block).toMatch(/next appointment .* Controle technique/);
  });
});

describe('buildDayContext — the detail', () => {
  it('lists the open tasks under their list names, and never the finished ones', () => {
    const out = build(READY(), 'mes taches du jour');
    expect(out.detailed).toBe(true);
    expect(out.block).toMatch(/En cours \(2 open\)/);
    expect(out.block).toMatch(/Appeler la banque/);
    expect(out.block).not.toMatch(/Acheter du pain/);
  });

  it('calls out what is due today or overdue', () => {
    const data = todo({ wip: [task('t1', 'Rendre le dossier', { dueAt: NOW - DAY })] });
    const out = build(READY({ todo: data }), 'que dois-je faire aujourd\'hui');
    expect(out.block).toMatch(/Due today or overdue:/);
    expect(out.block).toMatch(/Rendre le dossier \(due .*\(yesterday\)\)/);
  });

  /**
   * The cap is GLOBAL, and it was measured into place: against the real backlog
   * on this machine (78 open across 10 lists) a per-list cap of 12 produced
   * ~3 000 tokens for one question. The counts still ride for every list, so a
   * list whose titles do not fit never disappears from the answer.
   */
  it('caps the TITLES globally, keeps every list COUNT, and says what it left out', () => {
    const many = Array.from({ length: MAX_TASK_TITLES + 8 }, (_, i) => task(`t${i}`, `tache ${i}`));
    const out = build(READY({ todo: todo({ wip: many, perso: [task('p1', 'ranger le bureau')] }) }), 'mes taches');
    const titles = out.block.match(/^ {4}· /gm) ?? [];
    expect(titles).toHaveLength(MAX_TASK_TITLES);
    // 8 from wip past the cap, plus the single Perso task the budget never reached.
    expect(out.block).toMatch(/9 more open tasks sit under the counts above/);
    // ...and Perso is still NAMED with its count, even though nothing of it is listed.
    expect(out.block).toMatch(/- Perso \(1 open\):/);
  });

  it('a single leftover task is counted in the singular', () => {
    const many = Array.from({ length: MAX_TASK_TITLES + 1 }, (_, i) => task(`t${i}`, `tache ${i}`));
    const out = build(READY({ todo: todo({ wip: many, perso: [], other: [] }) }), 'mes taches');
    expect(out.block).toMatch(/1 more open task sit/);
  });

  it('lists the appointments in the window, soonest first, with a relative day', () => {
    const events: AgendaEvent[] = [
      { id: 'e2', title: 'Dejeuner', startAt: NOW + 2 * DAY },
      { id: 'e1', title: 'Dentiste', startAt: NOW + DAY, location: 'Rue Basse' },
    ];
    const out = build(READY({ agenda: agenda(events) }), 'mon agenda');
    const first = out.block.indexOf('Dentiste');
    const second = out.block.indexOf('Dejeuner');
    expect(first).toBeGreaterThan(-1);
    expect(first).toBeLessThan(second);
    expect(out.block).toMatch(/Dentiste @ Rue Basse/);
    expect(out.block).toMatch(/\(tomorrow\)/);
  });

  it('leaves out what is past the window and says the window it used', () => {
    const far: AgendaEvent = { id: 'e9', title: 'Controle technique', startAt: NOW + 40 * DAY };
    const out = build(READY({ agenda: agenda([far]) }), 'mon agenda');
    expect(out.block).toMatch(new RegExp(`next ${AGENDA_WINDOW_DAYS} days`));
    expect(out.block).toMatch(new RegExp(`\\(none in the next ${AGENDA_WINDOW_DAYS} days\\)`));
    // It is still named in the header, so nothing disappears silently.
    expect(out.block).toMatch(/next appointment .* Controle technique/);
  });

  it('a repeating event is ONE row with its cadence, not one row per occurrence', () => {
    const weekly: AgendaEvent = {
      id: 'e3', title: 'Standup', startAt: NOW + DAY,
      recurrence: { kind: 'weekly', weekdays: [] },
    };
    const out = build(READY({ agenda: agenda([weekly]) }), 'mon agenda');
    // Counted in the LISTING only: the header names the next appointment too,
    // and that second mention is the header doing its job.
    const listing = out.block.slice(out.block.indexOf('Appointments in the next'));
    expect(listing.match(/Standup/g)).toHaveLength(1);
    expect(listing).toMatch(/\[repeats weekly\]/);
  });

  it('an empty backlog that WAS read says so, rather than printing nothing', () => {
    const out = build(READY({ todo: emptyTodoData() }), 'mes taches');
    expect(out.block).toMatch(/every list is empty of open tasks/);
  });
});

describe('buildDayContext — notes (doc 170)', () => {
  it('a note is neither counted nor listed as something to do', () => {
    const stores = READY({
      todo: todo({ wip: [task('t1', 'Appeler la banque'), task('n1', 'Ne jamais pousser le vendredi', { kind: 'note' })] }),
    });
    const { block } = build(stores, "qu'est-ce que je dois faire aujourd'hui");
    const open = [...block.matchAll(/\((\d+) open\)/g)].reduce((n, m) => n + Number(m[1]), 0);
    expect(open).toBe(1);
    expect(block).not.toContain('Ne jamais pousser le vendredi');
  });
});
