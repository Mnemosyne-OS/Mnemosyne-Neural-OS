// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The To-do, the Agenda and Notes on the agent door (doc 149 §19): each action
 * through the real stores with the file mocked — the happy path, the name
 * refused AMBIGUOUS / NO_<THING> with the names, and a write the disk refused
 * answered WRITE_FAILED, never done.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TODO_HANDLERS, type BuiltinCtx } from './todoAgentHandlers';
import { AGENDA_HANDLERS } from './agendaAgentHandlers';
import { EXCERPT_MAX, NOTES_HANDLERS, noteExcerpt, noteFileName } from './notesAgentHandlers';
import { pickByWords } from './builtinMatch';
import { parseVoiceDay, parseVoiceTime, dayKeyOf, saysNextWeek } from './voiceDate';
import { resetTodoStore, readTodos } from '../../widgets/todo/todoStore';
import { resetAgendaStore, readAgenda } from '../../widgets/agenda/agendaStore';
import { emptyTodoData } from '../../widgets/todo/todoShared';
import { OPEN_TODO_EVENT, OPEN_AGENDA_DAY_EVENT, OPEN_AGENDA_EVENT } from '../../../lib/plannerDeepLink';
import { writeDefaultAlarmMinutes } from '../../widgets/agenda/agendaPrefs';
import { DETACH_NOTE_EVENT, registerNotesApp, resetPendingNoteForTests } from '../../../lib/noteDeepLink';
import { AGENDA_MANIFEST, NOTES_MANIFEST, TODO_MANIFEST } from '../../../../../shared/plugins/builtinAppsAgentActions';
import { agentActionsFromManifest } from '../../../../../shared/plugins/cartridgeAgentActions';

const mock = (f: unknown) => f as ReturnType<typeof vi.fn>;
// Thursday 15 October 2026, 09:00 local.
const NOW = new Date(2026, 9, 15, 9, 0, 0);
const t = (key: string, p?: Record<string, string | number>) => {
  const labels: Record<string, string> = { 'todo.tabs.wip': 'En cours', 'todo.tabs.perso': 'Perso', 'todo.tabs.other': 'Autre' };
  if (labels[key]) return labels[key]!;
  return p ? `${key} ${JSON.stringify(p)}` : key;
};
const ctx: BuiltinCtx = { t, lang: 'fr', now: () => NOW };

const task = (id: string, text: string, completed = false) => ({ id, text, completed, createdAt: 1 });
function todoFile() {
  return {
    ...emptyTodoData(),
    wip: [task('w1', 'appeler le garage'), task('w2', 'rappeler Léa', true)],
    cats: [{ key: 'wip', color: '#f00' }, { key: 'perso', color: '#0f0' }, { key: 'other', color: '#00f' }, { key: 'c1', label: 'Courses', color: '#ff0' }, { key: 'c2', label: 'Courses bio', color: '#0ff' }],
    lists: { c1: [task('c1a', 'acheter du pain'), task('c1b', 'acheter du pain complet')], c2: [] },
  };
}
function onDisk(content: unknown) {
  mock(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' });
  mock(window.mnemo.dialog.readFile).mockResolvedValue({ success: true, content: JSON.stringify(content) });
  mock(window.mnemo.dialog.writeFile).mockResolvedValue({ success: true });
}
const written = () => JSON.parse(mock(window.mnemo.dialog.writeFile).mock.calls.at(-1)![1] as string);

beforeEach(() => {
  resetTodoStore();
  resetAgendaStore();
  resetPendingNoteForTests();
  vi.clearAllMocks();
});

describe('the declarations', () => {
  it('each built-in declares valid actions, and none deletes', () => {
    for (const m of [TODO_MANIFEST, AGENDA_MANIFEST, NOTES_MANIFEST]) {
      const read = agentActionsFromManifest(m);
      expect(read.ok, JSON.stringify(read)).toBe(true);
      if (read.ok) expect(read.value.map((a) => a.id).filter((id) => /delete|remove|clear|archive/i.test(id))).toEqual([]);
    }
  });
  it('each handler map serves exactly its declared actions', () => {
    const ids = (m: { agentActions: readonly { id: string }[] }) => m.agentActions.map((a) => a.id).sort();
    expect(Object.keys(TODO_HANDLERS).sort()).toEqual(ids(TODO_MANIFEST));
    expect(Object.keys(AGENDA_HANDLERS).sort()).toEqual(ids(AGENDA_MANIFEST));
    expect(Object.keys(NOTES_HANDLERS).sort()).toEqual(ids(NOTES_MANIFEST));
  });
});

describe('pickByWords', () => {
  const items = ['acheter du pain', 'acheter du pain complet', 'Dentiste'];
  const pick = (ref: string) => pickByWords(ref, items, (x) => x, { one: 'task', many: 'tasks', code: 'NO_TASK' });
  it('the name said whole wins over the names that hold its words', () => {
    expect(pick('acheter du pain')).toEqual({ ok: true, item: 'acheter du pain' });
  });
  it('a name inside what was said is found (« le rendez-vous chez le dentiste »)', () => {
    expect(pick('le rendez-vous chez le dentiste')).toEqual({ ok: true, item: 'Dentiste' });
  });
  it('several: AMBIGUOUS with the names; none: NO_TASK with the names', () => {
    expect(pick('pain')).toEqual({ ok: false, error: 'AMBIGUOUS: "pain" names several tasks: acheter du pain, acheter du pain complet; say which' });
    expect(pick('lait')).toEqual({ ok: false, error: 'NO_TASK: no task matches "lait"; tasks: acheter du pain, acheter du pain complet, Dentiste' });
  });
});

describe('voiceDate', () => {
  it('reads the days a person says, against today', () => {
    expect(dayKeyOf(parseVoiceDay('demain', NOW)!)).toBe('2026-10-16');
    expect(dayKeyOf(parseVoiceDay('après-demain', NOW)!)).toBe('2026-10-17');
    expect(dayKeyOf(parseVoiceDay("aujourd'hui", NOW)!)).toBe('2026-10-15');
    expect(dayKeyOf(parseVoiceDay('vendredi', NOW)!)).toBe('2026-10-16');
    expect(dayKeyOf(parseVoiceDay('lundi', NOW)!)).toBe('2026-10-19');
    expect(dayKeyOf(parseVoiceDay('jeudi', NOW)!)).toBe('2026-10-15');
    expect(dayKeyOf(parseVoiceDay('jeudi prochain', NOW)!)).toBe('2026-10-22');
    expect(dayKeyOf(parseVoiceDay('16 octobre', NOW)!)).toBe('2026-10-16');
    expect(dayKeyOf(parseVoiceDay('2 janvier', NOW)!)).toBe('2027-01-02');
    expect(dayKeyOf(parseVoiceDay('le 3', NOW)!)).toBe('2026-11-03');
    expect(dayKeyOf(parseVoiceDay('le 20', NOW)!)).toBe('2026-10-20');
    expect(dayKeyOf(parseVoiceDay('friday', NOW)!)).toBe('2026-10-16');
    expect(dayKeyOf(parseVoiceDay('mañana', NOW)!)).toBe('2026-10-16');
    expect(dayKeyOf(parseVoiceDay('2026-12-01', NOW)!)).toBe('2026-12-01');
  });
  it('a day it cannot read is null, never a guess', () => {
    expect(parseVoiceDay('bientôt', NOW)).toBeNull();
    expect(parseVoiceDay('31 février', NOW)).toBeNull();
  });
  it('reads the times a person says', () => {
    expect(parseVoiceTime('15 h')).toEqual({ h: 15, m: 0 });
    expect(parseVoiceTime('15h30')).toEqual({ h: 15, m: 30 });
    expect(parseVoiceTime('9:45')).toEqual({ h: 9, m: 45 });
    expect(parseVoiceTime('3 pm')).toEqual({ h: 15, m: 0 });
    expect(parseVoiceTime("3 h de l'après-midi")).toEqual({ h: 15, m: 0 });
    expect(parseVoiceTime('midi')).toEqual({ h: 12, m: 0 });
    expect(parseVoiceTime('')).toBe('none');
    expect(parseVoiceTime('quinze heures')).toBeNull();
    expect(parseVoiceTime('25 h')).toBeNull();
  });
  it('« la semaine prochaine » is a day said relative to another one, never read as a date (saysNextWeek)', () => {
    expect(parseVoiceDay('la semaine prochaine', NOW)).toBeNull();
    expect(saysNextWeek('la semaine prochaine')).toBe(true);
    expect(saysNextWeek('next week')).toBe(true);
    expect(saysNextWeek('la semana que viene')).toBe(true);
    expect(saysNextWeek('semaine')).toBe(false);
    expect(saysNextWeek('vendredi prochain')).toBe(false);
  });
});

describe('To-do — by number, Today, start, later, triage (doc 170)', () => {
  it('check: a number names one task, whatever its words', async () => {
    onDisk(todoFile());
    expect(await TODO_HANDLERS.check!({ task: '3' }, ctx)).toMatchObject({ ok: true, result: { task: 'acheter du pain', done: true } });
    expect(await TODO_HANDLERS.check!({ task: 'la 4' }, ctx)).toMatchObject({ ok: true, result: { task: 'acheter du pain complet' } });
    expect(await TODO_HANDLERS.check!({ task: '99' }, ctx)).toEqual({ ok: false, error: 'NO_TASK: no task number 99' });
  });

  it('check: a note is never ticked by voice', async () => {
    const file = todoFile();
    file.wip.push({ ...task('n1', 'une règle à garder'), kind: 'note' } as never);
    onDisk(file);
    const r = await TODO_HANDLERS.check!({ task: 'une règle à garder' }, ctx);
    // Not found, rather than found and refused: a note is in no pool.
    expect(r.error).toMatch(/^NO_TASK/);
  });

  it('today: says what is in progress or due, with numbers; empty, says the counts', async () => {
    onDisk(todoFile());
    const empty = await TODO_HANDLERS.today!({}, ctx);
    expect(empty).toMatchObject({ ok: true, result: { today: [], say: 'todo.board.voice.todayEmpty {"open":3,"projects":2}' } });
    await TODO_HANDLERS.start!({ task: '1' }, ctx);
    const r = await TODO_HANDLERS.today!({}, ctx);
    expect((r.result as { say: string }).say).toBe('todo.board.voice.today {"tasks":"1, appeler le garage"}');
  });

  it('start and later: by number, to a status, said back', async () => {
    onDisk(todoFile());
    const started = await TODO_HANDLERS.start!({ task: '3' }, ctx);
    expect(started).toMatchObject({ ok: true, result: { status: 'doing', num: 3, say: 'todo.board.voice.started {"num":3,"task":"acheter du pain"}' } });
    expect(written().lists.c1[0]).toMatchObject({ status: 'doing' });
    const later = await TODO_HANDLERS.later!({ task: 'pain complet' }, ctx);
    expect(later).toMatchObject({ ok: true, result: { status: 'someday', num: 4 } });
  });

  it('triage: counts, and opens the window on the triage view only when there is something', async () => {
    const heard = vi.fn();
    window.addEventListener(OPEN_TODO_EVENT, heard);
    onDisk(todoFile());
    expect(await TODO_HANDLERS.triage!({}, ctx)).toMatchObject({ ok: true, result: { count: 0, say: 'todo.board.voice.triageNone' } });
    expect(heard).not.toHaveBeenCalled();
    resetTodoStore();
    const file = todoFile();
    file.wip[0] = { ...file.wip[0]!, triage: true } as never;
    onDisk(file);
    expect(await TODO_HANDLERS.triage!({}, ctx)).toMatchObject({ ok: true, result: { count: 1 } });
    window.removeEventListener(OPEN_TODO_EVENT, heard);
    expect((heard.mock.calls[0]![0] as CustomEvent).detail).toEqual({ view: 'triage' });
  });

  it('check: the words around a number name the number, never a task whose text holds it', async () => {
    const file = todoFile();
    file.wip.push({ ...task('w3', 'relire la page 42 du contrat'), num: 41 } as never);
    file.lists.c1.push({ ...task('c1c', 'commander les cartouches'), num: 42 } as never);
    (file as Record<string, unknown>).seq = 42;
    for (const said of ['la tâche 42', 'tâche numéro 42', 'task number 42', 'le numéro 42']) {
      resetTodoStore();
      onDisk(file);
      const r = await TODO_HANDLERS.check!({ task: said }, ctx);
      expect(r, said).toMatchObject({ ok: true, result: { task: 'commander les cartouches' } });
    }
  });

  it('every declared action has a handler', () => {
    const declared = TODO_MANIFEST.agentActions.map((a) => a.id);
    for (const id of declared) expect(TODO_HANDLERS[id], id).toBeTypeOf('function');
  });
});

describe('To-do', () => {
  it('add: to a list by its name, and says where', async () => {
    onDisk(todoFile());
    const r = await TODO_HANDLERS.add!({ task: 'lait', list: 'courses' }, ctx);
    // The number is said back, so the next sentence can use it (doc 170).
    expect(r).toMatchObject({ ok: true, result: { list: 'Courses', task: 'lait', num: 5, say: 'todo.board.voice.added {"list":"Courses","task":"lait","num":5}' } });
    expect(written().lists.c1.map((x: { text: string }) => x.text)).toEqual(['acheter du pain', 'acheter du pain complet', 'lait']);
    // Heard, not seen: it waits in « À trier » as the voice's.
    expect(written().lists.c1.at(-1)).toMatchObject({ triage: true, origin: { by: 'voice' } });
  });
  it('add: no list said goes to the first list', async () => {
    onDisk(todoFile());
    const r = await TODO_HANDLERS.add!({ task: 'rappeler Léa' }, ctx);
    expect(r).toMatchObject({ ok: true, result: { list: 'En cours' } });
  });
  it('add: an unknown list is refused with the names, nothing written; created only when asked', async () => {
    onDisk(todoFile());
    const r = await TODO_HANDLERS.add!({ task: 'lait', list: 'bricolage' }, ctx);
    expect(r).toEqual({ ok: false, error: 'NO_LIST: no list matches "bricolage"; lists: En cours, Perso, Autre, Courses, Courses bio' });
    expect(window.mnemo.dialog.writeFile).not.toHaveBeenCalled();
    const made = await TODO_HANDLERS.add!({ task: 'vis', list: 'Bricolage', createList: true }, ctx);
    expect(made).toMatchObject({ ok: true, result: { list: 'Bricolage', task: 'vis' } });
  });
  it('add: a write the disk refused is WRITE_FAILED, never done', async () => {
    onDisk(todoFile());
    mock(window.mnemo.dialog.writeFile).mockResolvedValue({ success: false, error: 'EACCES' });
    const r = await TODO_HANDLERS.add!({ task: 'lait', list: 'Courses' }, ctx);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/^WRITE_FAILED/);
  });
  it('check: a task by its words is ticked; several are AMBIGUOUS', async () => {
    onDisk(todoFile());
    const amb = await TODO_HANDLERS.check!({ task: 'pain' }, ctx);
    expect(amb).toEqual({ ok: false, error: 'AMBIGUOUS: "pain" names several tasks: acheter du pain, acheter du pain complet; say which' });
    const r = await TODO_HANDLERS.check!({ task: 'acheter du pain' }, ctx);
    expect(r).toMatchObject({ ok: true, result: { task: 'acheter du pain', done: true } });
    expect(readTodos().lists!.c1![0]!.completed).toBe(true);
  });
  it('check: a refused write is WRITE_FAILED', async () => {
    onDisk(todoFile());
    await TODO_HANDLERS.lists!({}, ctx); // the file is read
    mock(window.mnemo.dialog.writeFile).mockResolvedValue({ success: false, error: 'EACCES' });
    const r = await TODO_HANDLERS.check!({ task: 'appeler le garage' }, ctx);
    expect(r.error).toMatch(/^WRITE_FAILED/);
  });
  it('showList opens the window on the list; AMBIGUOUS when two lists share the words', async () => {
    onDisk(todoFile());
    const heard = vi.fn();
    window.addEventListener(OPEN_TODO_EVENT, heard);
    const r = await TODO_HANDLERS.showList!({ list: 'Courses' }, ctx);
    window.removeEventListener(OPEN_TODO_EVENT, heard);
    expect(r).toMatchObject({ ok: true, result: { list: 'Courses', open: 2 } });
    expect((heard.mock.calls[0]![0] as CustomEvent).detail).toEqual({ listKey: 'c1' });
    expect(await TODO_HANDLERS.showList!({ list: 'bio courses' }, ctx)).toMatchObject({ ok: true, result: { list: 'Courses bio' } });
  });
  it('remaining: says the open tasks', async () => {
    onDisk(todoFile());
    const r = await TODO_HANDLERS.remaining!({}, ctx);
    expect(r).toMatchObject({ ok: true, result: { open: ['1, appeler le garage', '3, acheter du pain', '4, acheter du pain complet'] } });
    expect((r.result as { say: string }).say).toContain('voiceAgent.builtin.todoRemaining');
  });
});

const ev = (id: string, title: string, startAt: number, extra: Record<string, unknown> = {}) => ({ id, title, startAt, createdAt: 1, updatedAt: 1, ...extra });
function agendaFile() {
  return {
    events: [
      ev('e1', 'Dentiste', new Date(2026, 9, 15, 15, 0).getTime(), { endAt: new Date(2026, 9, 15, 16, 0).getTime() }),
      ev('e2', 'Réunion équipe', new Date(2026, 9, 16, 10, 0).getTime()),
      ev('e3', 'Réunion client', new Date(2026, 9, 19, 14, 0).getTime()),
      ev('e4', 'Yoga', new Date(2026, 9, 12, 18, 0).getTime(), { recurrence: { kind: 'weekly' } }),
    ],
  };
}

describe('Agenda', () => {
  it('add: the day and the time as said become the date', async () => {
    onDisk(agendaFile());
    const r = await AGENDA_HANDLERS.add!({ title: 'dentiste', day: 'jeudi prochain', time: '15 h' }, ctx);
    expect(r.ok).toBe(true);
    const added = readAgenda().events.find((e) => e.title === 'dentiste')!;
    expect(added.startAt).toBe(new Date(2026, 9, 22, 15, 0).getTime());
    expect((r.result as { say: string }).say).toContain('voiceAgent.builtin.agendaAdded');
  });
  it('add: no time is a whole-day appointment; an unreadable day is refused', async () => {
    onDisk(agendaFile());
    expect(await AGENDA_HANDLERS.add!({ title: 'Anniversaire', day: 'demain' }, ctx)).toMatchObject({ ok: true, result: { allDay: true } });
    const bad = await AGENDA_HANDLERS.add!({ title: 'x', day: 'bientôt' }, ctx);
    expect(bad.error).toMatch(/^BAD_DAY/);
  });
  it('add: a refused write is WRITE_FAILED', async () => {
    onDisk(agendaFile());
    mock(window.mnemo.dialog.writeFile).mockResolvedValue({ success: false, error: 'EACCES' });
    const r = await AGENDA_HANDLERS.add!({ title: 'dentiste', day: 'demain', time: '15 h' }, ctx);
    expect(r.error).toMatch(/^WRITE_FAILED/);
  });
  it('move: keeps the time and the length when only the day is said', async () => {
    onDisk(agendaFile());
    const r = await AGENDA_HANDLERS.move!({ event: 'le dentiste', day: 'vendredi' }, ctx);
    expect(r.ok).toBe(true);
    const moved = readAgenda().events.find((e) => e.id === 'e1')!;
    expect(moved.startAt).toBe(new Date(2026, 9, 16, 15, 0).getTime());
    expect(moved.endAt).toBe(new Date(2026, 9, 16, 16, 0).getTime());
  });
  it('move: two appointments share the words → AMBIGUOUS', async () => {
    onDisk(agendaFile());
    expect(await AGENDA_HANDLERS.move!({ event: 'réunion', day: 'mardi' }, ctx)).toEqual({ ok: false, error: 'AMBIGUOUS: "réunion" names several appointments: Réunion équipe, Réunion client; say which' });
  });
  it('move: a refused write is WRITE_FAILED', async () => {
    onDisk(agendaFile());
    await AGENDA_HANDLERS.day!({ day: 'demain' }, ctx); // the file is read
    mock(window.mnemo.dialog.writeFile).mockResolvedValue({ success: false, error: 'EACCES' });
    expect((await AGENDA_HANDLERS.move!({ event: 'dentiste', day: 'vendredi' }, ctx)).error).toMatch(/^WRITE_FAILED/);
  });
  it('showDay opens the day and says what is on it, repeating ones included', async () => {
    onDisk(agendaFile());
    const heard = vi.fn();
    window.addEventListener(OPEN_AGENDA_DAY_EVENT, heard);
    const r = await AGENDA_HANDLERS.showDay!({ day: 'lundi' }, ctx);
    window.removeEventListener(OPEN_AGENDA_DAY_EVENT, heard);
    expect((heard.mock.calls[0]![0] as CustomEvent).detail).toEqual({ dayKey: '2026-10-19' });
    expect((r.result as { events: Array<{ title: string }> }).events.map((e) => e.title)).toEqual(['Réunion client', 'Yoga']);
  });
  it('day on a free day says nothing is planned', async () => {
    onDisk(agendaFile());
    const r = await AGENDA_HANDLERS.day!({ day: '17 octobre' }, ctx);
    expect((r.result as { say: string }).say).toContain('voiceAgent.builtin.agendaDayEmpty');
  });
});

describe('Agenda — the voice after the redesign (doc 168 §12)', () => {
  // NOW is Thursday 15 October 2026, 09:00; the fixture's Yoga repeats every
  // Monday at 18:00 from the 12th.
  const at = (d: number, h: number, m = 0) => new Date(2026, 9, d, h, m).getTime();
  const lastLink = (heard: ReturnType<typeof vi.fn>) => (heard.mock.calls.at(-1)![0] as CustomEvent).detail;

  it('add: a repeat said is a series, starting on its first day', async () => {
    onDisk(agendaFile());
    const r = await AGENDA_HANDLERS.add!({ title: 'Natation', day: 'demain', time: '18 h', repeat: 'tous les lundis' }, ctx);
    expect(r.ok).toBe(true);
    const added = readAgenda().events.find((e) => e.title === 'Natation')!;
    expect(added.recurrence).toEqual({ kind: 'weekly', weekdays: [1] });
    // « demain » is Friday 16; the first Monday on or after it is the 19th.
    expect(added.startAt).toBe(at(19, 18));
    expect((r.result as { say: string }).say).toContain('voiceAgent.builtin.agendaAddedSeries');
  });

  it('add: the time said inside the repeat is the time', async () => {
    onDisk(agendaFile());
    await AGENDA_HANDLERS.add!({ title: 'Standup', day: 'lundi', repeat: 'tous les lundis à 9h' }, ctx);
    expect(readAgenda().events.find((e) => e.title === 'Standup')!.startAt).toBe(at(19, 9));
  });

  it('add: a day and a time said in German, Russian or Chinese are read too (the quick entry\'s reader)', async () => {
    onDisk(agendaFile());
    await AGENDA_HANDLERS.add!({ title: 'Zahnarzt', day: 'Donnerstag', time: '15 Uhr' }, { ...ctx, lang: 'de' });
    expect(readAgenda().events.find((e) => e.title === 'Zahnarzt')!.startAt).toBe(at(22, 15));
    await AGENDA_HANDLERS.add!({ title: '牙医', day: '周五', time: '下午3点' }, { ...ctx, lang: 'zh' });
    // « 下午3点 » is 3 pm: the spoken reader alone would have read 3 in the morning.
    expect(readAgenda().events.find((e) => e.title === '牙医')!.startAt).toBe(at(16, 15));
    await AGENDA_HANDLERS.add!({ title: 'Йога', day: 'завтра', time: '18:00' }, { ...ctx, lang: 'ru' });
    expect(readAgenda().events.find((e) => e.title === 'Йога')!.startAt).toBe(at(16, 18));
    expect((await AGENDA_HANDLERS.add!({ title: 'x', day: 'irgendwann' }, { ...ctx, lang: 'de' })).error).toMatch(/^BAD_DAY/);
  });

  it('add: a repeat understood in part, or not at all, is refused and nothing is written', async () => {
    onDisk(agendaFile());
    const partial = await AGENDA_HANDLERS.add!({ title: 'Bureau', day: 'lundi', repeat: 'tous les lundis sauf en août' }, ctx);
    expect(partial.error).toMatch(/^BAD_REPEAT/);
    expect(partial.error).toContain('sauf en août');
    // « jours ouvrables » includes Saturday by law: never read, so refused.
    const none = await AGENDA_HANDLERS.add!({ title: 'Club', day: 'mardi', repeat: 'tous les jours ouvrables' }, ctx);
    expect(none.error).toMatch(/^BAD_REPEAT/);
    expect(window.mnemo.dialog.writeFile).not.toHaveBeenCalled();
  });

  it('add: Monday to Friday, a bare weekday range and the nth weekday of the month (doc 168 §12.5)', async () => {
    onDisk(agendaFile());
    await AGENDA_HANDLERS.add!({ title: 'Bureau', day: 'lundi', time: '9 h', repeat: 'tous les jours ouvrés' }, ctx);
    expect(readAgenda().events.find((e) => e.title === 'Bureau')!.recurrence).toEqual({ kind: 'weekly', weekdays: [1, 2, 3, 4, 5] });
    // In the repeat slot a range alone is the series of its days.
    await AGENDA_HANDLERS.add!({ title: 'Standup', time: '9 h', repeat: 'du lundi au vendredi' }, ctx);
    expect(readAgenda().events.find((e) => e.title === 'Standup')!.recurrence).toEqual({ kind: 'weekly', weekdays: [1, 2, 3, 4, 5] });
    // Said with « mardi » (the 20th): the series starts on its first date, the first Tuesday of November.
    await AGENDA_HANDLERS.add!({ title: 'Club', day: 'mardi', time: '18 h', repeat: 'le premier mardi du mois' }, ctx);
    const club = readAgenda().events.find((e) => e.title === 'Club')!;
    expect(club.rrule).toBe('FREQ=MONTHLY;BYDAY=1TU');
    expect(club.startAt).toBe(new Date(2026, 10, 3, 18, 0).getTime());
  });

  it('add: an end time said is the end; one before the start is refused', async () => {
    onDisk(agendaFile());
    await AGENDA_HANDLERS.add!({ title: 'Atelier', day: 'demain', time: '14 h', endTime: '17 h' }, ctx);
    const added = readAgenda().events.find((e) => e.title === 'Atelier')!;
    expect(added.endAt! - added.startAt).toBe(3 * 3_600_000);
    expect((await AGENDA_HANDLERS.add!({ title: 'x', day: 'demain', time: '14 h', endTime: '13 h' }, ctx)).error).toMatch(/^BAD_TIME/);
  });

  it('add: the reminder said, else the gear\'s default, else none', async () => {
    onDisk(agendaFile());
    await AGENDA_HANDLERS.add!({ title: 'Dit', day: 'demain', time: '10 h', reminder: 30 }, ctx);
    expect(readAgenda().events.find((e) => e.title === 'Dit')!.alarm?.minutesBefore).toBe(30);
    await AGENDA_HANDLERS.add!({ title: 'Sans', day: 'demain', time: '11 h' }, ctx);
    expect(readAgenda().events.find((e) => e.title === 'Sans')!.alarm).toBeUndefined();
    writeDefaultAlarmMinutes(15);
    try {
      await AGENDA_HANDLERS.add!({ title: 'Défaut', day: 'demain', time: '12 h' }, ctx);
      expect(readAgenda().events.find((e) => e.title === 'Défaut')!.alarm?.minutesBefore).toBe(15);
    } finally {
      writeDefaultAlarmMinutes(null);
    }
  });

  // Field 2026-10-25 19:03 (doc 168 §12.6): « rajoute un rendez-vous pour 10h » was
  // written the same day at 10:00, nine hours in the past, because the planner had
  // to supply a day and invented « aujourd'hui ».
  it('add: a time said with no day is today, or tomorrow once that time has passed (doc 168 §5.5)', async () => {
    onDisk(agendaFile());
    // 09:00: 10 h is still to come.
    expect(await AGENDA_HANDLERS.add!({ title: 'dentiste', time: '10 h' }, ctx)).toMatchObject({ ok: true });
    expect(readAgenda().events.find((e) => e.title === 'dentiste')!.startAt).toBe(at(15, 10));
    // 19:03: 10 h has passed → tomorrow; 19:03 itself counts as passed (the quick entry's boundary).
    const evening: BuiltinCtx = { ...ctx, now: () => new Date(2026, 9, 15, 19, 3, 0) };
    expect(await AGENDA_HANDLERS.add!({ title: 'mécanicien', time: '11 h' }, evening)).toMatchObject({ ok: true });
    expect(readAgenda().events.find((e) => e.title === 'mécanicien')!.startAt).toBe(at(16, 11));
    expect(await AGENDA_HANDLERS.add!({ title: 'Pile', time: '19 h 03' }, evening)).toMatchObject({ ok: true });
    expect(readAgenda().events.find((e) => e.title === 'Pile')!.startAt).toBe(at(16, 19, 3));
    // Nothing about when is still refused, never guessed.
    expect((await AGENDA_HANDLERS.add!({ title: 'Flou' }, ctx)).error).toMatch(/^BAD_ARG/);
    // And the planner is no longer made to supply the day it does not have.
    expect(AGENDA_MANIFEST.agentActions.find((a) => a.id === 'add')!.required).toEqual(['title']);
  });

  it('move: ONE time of a series, the one on the day said, and the series stays', async () => {
    onDisk(agendaFile());
    const r = await AGENDA_HANDLERS.move!({ event: 'yoga', from: 'lundi', day: 'mardi' }, ctx);
    expect(r.ok).toBe(true);
    const events = readAgenda().events;
    const series = events.find((e) => e.id === 'e4')!;
    expect(series.exdates).toEqual(['2026-10-19']);
    expect(series.startAt).toBe(at(12, 18));
    const once = events.find((e) => e.title === 'Yoga' && e.id !== 'e4')!;
    expect(once.startAt).toBe(at(20, 18));
    expect((r.result as { say: string; thisTimeOnly: boolean }).thisTimeOnly).toBe(true);
  });

  it('move: a series without a day said moves its next time; a day it does not happen is refused', async () => {
    onDisk(agendaFile());
    await AGENDA_HANDLERS.move!({ event: 'yoga', time: '19 h' }, ctx);
    expect(readAgenda().events.find((e) => e.title === 'Yoga' && e.id !== 'e4')!.startAt).toBe(at(19, 19));
    expect((await AGENDA_HANDLERS.move!({ event: 'yoga', from: 'mercredi', day: 'jeudi' }, ctx)).error).toMatch(/^NO_OCCURRENCE/);
  });

  it('move: a time already moved out of the series is still « the yoga », never « which one, Yoga or Yoga »', async () => {
    onDisk(agendaFile());
    await AGENDA_HANDLERS.move!({ event: 'yoga', from: 'lundi', day: 'mardi' }, ctx);
    // The next time is now the one moved to Tuesday 20: it moves again, as a one-off.
    const again = await AGENDA_HANDLERS.move!({ event: 'yoga', time: '20 h' }, ctx);
    expect(again.ok).toBe(true);
    const yogas = readAgenda().events.filter((e) => e.title === 'Yoga');
    expect(yogas).toHaveLength(2);
    expect(yogas.find((e) => e.id !== 'e4')!.startAt).toBe(at(20, 20));
    // Monday 26 is the series' again.
    await AGENDA_HANDLERS.move!({ event: 'yoga', from: '26 octobre', day: 'mercredi 28 octobre' }, ctx);
    expect(readAgenda().events.find((e) => e.id === 'e4')!.exdates).toEqual(['2026-10-19', '2026-10-26']);
  });

  it('move: an appointment from a calendar the person only reads is refused', async () => {
    onDisk({ events: [ev('i1', 'Webinaire', at(16, 10), { sourceId: 'ics:abc:uid1' })] });
    expect((await AGENDA_HANDLERS.move!({ event: 'webinaire', day: 'lundi' }, ctx)).error).toMatch(/^READ_ONLY/);
  });

  it('open: the card of the appointment named; « cancel » says the delete is in it', async () => {
    onDisk(agendaFile());
    const heard = vi.fn();
    window.addEventListener(OPEN_AGENDA_EVENT, heard);
    try {
      const r = await AGENDA_HANDLERS.open!({ event: 'dentiste' }, ctx);
      expect(lastLink(heard)).toEqual({ eventId: 'e1' });
      expect((r.result as { say: string }).say).toContain('voiceAgent.builtin.agendaOpened');
      const c = await AGENDA_HANDLERS.open!({ event: 'dentiste', toCancel: true }, ctx);
      expect((c.result as { say: string }).say).toContain('voiceAgent.builtin.agendaOpenedToCancel');
    } finally {
      window.removeEventListener(OPEN_AGENDA_EVENT, heard);
    }
    expect(window.mnemo.dialog.writeFile).not.toHaveBeenCalled();
  });

  it('showWeek opens the week grid on the day said; showMonth the month', async () => {
    onDisk(agendaFile());
    const heard = vi.fn();
    window.addEventListener(OPEN_AGENDA_EVENT, heard);
    try {
      await AGENDA_HANDLERS.showWeek!({}, ctx);
      expect(lastLink(heard)).toEqual({ view: 'week', dayKey: '2026-10-15' });
      await AGENDA_HANDLERS.showWeek!({ day: 'lundi' }, ctx);
      expect(lastLink(heard)).toEqual({ view: 'week', dayKey: '2026-10-19' });
      const m = await AGENDA_HANDLERS.showMonth!({}, ctx);
      expect(lastLink(heard)).toEqual({ view: 'month', dayKey: '2026-10-15' });
      expect((m.result as { count: number }).count).toBeGreaterThan(3);
    } finally {
      window.removeEventListener(OPEN_AGENDA_EVENT, heard);
    }
  });

  it('next: the soonest coming appointment, with how long until it', async () => {
    onDisk(agendaFile());
    const r = await AGENDA_HANDLERS.next!({}, ctx);
    expect((r.result as { next: { title: string } }).next.title).toBe('Dentiste');
    expect((r.result as { say: string }).say).toContain('dans 6 heures');
  });

  it('free: busy over an appointment, free beside it, an appointment without an end holds half an hour', async () => {
    onDisk(agendaFile());
    expect(await AGENDA_HANDLERS.free!({ day: 'jeudi', time: '15 h 30' }, ctx)).toMatchObject({ ok: true, result: { free: false } });
    expect(await AGENDA_HANDLERS.free!({ day: 'jeudi', time: '17 h' }, ctx)).toMatchObject({ ok: true, result: { free: true } });
    // Réunion équipe, Friday 10:00, no end: 10:15 is taken, 11:00 is not.
    expect(await AGENDA_HANDLERS.free!({ day: 'vendredi', time: '10 h 15' }, ctx)).toMatchObject({ result: { free: false } });
    expect(await AGENDA_HANDLERS.free!({ day: 'vendredi', time: '11 h' }, ctx)).toMatchObject({ result: { free: true } });
    expect((await AGENDA_HANDLERS.free!({ day: 'vendredi' }, ctx)).error).toMatch(/^BAD_TIME/);
  });

  it('sync: the other calendars too, one line each; Google not set up is no news', async () => {
    onDisk({ events: [] });
    mock(window.mnemo.calendar.listEvents).mockResolvedValue({ success: false, error: 'NOT_CONNECTED' });
    mock(window.mnemo.calendarSources.list).mockResolvedValue({ success: true, data: [{ id: 's1', kind: 'ics', name: 'Club', host: 'club.test', color: '#f00', enabled: true, createdAt: 1 }] });
    mock(window.mnemo.calendarSources.fetch).mockResolvedValue({ success: true, data: { events: [{ uid: 'u1', title: 'Match', startAt: at(17, 14), endAt: at(17, 16), allDay: false }], from: 0, to: 1, skipped: 0, calendars: [] } });
    const r = await AGENDA_HANDLERS.sync!({}, ctx);
    expect(r.ok).toBe(true);
    const say = (r.result as { say: string }).say;
    expect(say).toContain('voiceAgent.builtin.agendaSyncedAll');
    expect(say).toContain('agendaSourceSynced');
    expect(say).not.toContain('Google');
  });

  it('sync: every source refused is SYNC_FAILED with each refusal named', async () => {
    onDisk({ events: [] });
    mock(window.mnemo.calendar.listEvents).mockResolvedValue({ success: false, error: 'NOT_CONNECTED' });
    mock(window.mnemo.calendarSources.list).mockResolvedValue({ success: true, data: [{ id: 's1', kind: 'ics', name: 'Club', host: 'club.test', color: '#f00', enabled: true, createdAt: 1 }] });
    mock(window.mnemo.calendarSources.fetch).mockResolvedValue({ success: false, error: 'NOT_FOUND' });
    const r = await AGENDA_HANDLERS.sync!({}, ctx);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/^SYNC_FAILED/);
    expect(r.error).toContain('Club NOT_FOUND');
  });

  // Field 2026-10-25 19:03 (doc 168 §12.7): « la journée de jeudi », then an
  // appointment said with no day, then « Non, je t'ai dit pour vendredi ». The
  // orb retains the day shown and the appointment written (orbDriveRoute);
  // here, what the handlers do with what main then sends them.
  it('the scene of 2026-10-25: the day main fills in from the turn before, then the move a correction becomes', async () => {
    onDisk(agendaFile());
    // « ouvre mon agenda la journée de jeudi » → showDay reports the day it computed.
    const shown = await AGENDA_HANDLERS.showDay!({ day: 'jeudi' }, ctx);
    expect((shown.result as { day: string }).day).toBe('2026-10-15');
    // « rajoute un rendez-vous pour 11h, le mécanicien »: main fills day with that key (applyDefaults), the app reads it.
    const added = await AGENDA_HANDLERS.add!({ title: 'mécanicien', time: '11 h', day: '2026-10-15' }, ctx);
    expect(added).toMatchObject({ ok: true, result: { title: 'mécanicien', start: new Date(at(15, 11)).toISOString() } });
    // « Non, je t'ai dit pour vendredi » → move of what was just written: the day changes, the time stays.
    const moved = await AGENDA_HANDLERS.move!({ event: 'mécanicien', day: 'vendredi' }, ctx);
    expect(moved).toMatchObject({ ok: true, result: { title: 'mécanicien', start: new Date(at(16, 11)).toISOString() } });
    // « plutôt à 14h » → the time changes, the day stays.
    await AGENDA_HANDLERS.move!({ event: 'mécanicien', time: '14 h' }, ctx);
    expect(readAgenda().events.find((e) => e.title === 'mécanicien')!.startAt).toBe(at(16, 14));
    // « la semaine prochaine » → a week after ITS day (Friday 23), not after today.
    await AGENDA_HANDLERS.move!({ event: 'mécanicien', day: 'la semaine prochaine' }, ctx);
    expect(readAgenda().events.find((e) => e.title === 'mécanicien')!.startAt).toBe(at(23, 14));
  });
});

describe('Notes', () => {
  const files: Record<string, Array<{ name: string; path: string; isDirectory: boolean }>> = {
    'C:/vault/notes': [
      { name: 'Voyage à Lyon.md', path: 'C:/vault/notes/Voyage à Lyon.md', isDirectory: false },
      { name: 'Lyon restaurants.md', path: 'C:/vault/notes/Lyon restaurants.md', isDirectory: false },
      { name: 'projets', path: 'C:/vault/notes/projets', isDirectory: true },
      { name: 'config.json', path: 'C:/vault/notes/config.json', isDirectory: false },
    ],
    'C:/vault/notes/projets': [{ name: 'idées vidéo.md', path: 'C:/vault/notes/projets/idées vidéo.md', isDirectory: false }],
  };
  const contents: Record<string, string> = {
    'C:/vault/notes/Voyage à Lyon.md': '# Voyage\nle musée',
    'C:/vault/notes/Lyon restaurants.md': '# Restos\nbouchon',
    'C:/vault/notes/projets/idées vidéo.md': '---\ntitle: idées vidéo\n---\n# idées vidéo\n\nun tuto sur Atlas',
  };
  function notesOnDisk() {
    mock(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:\\vault' });
    mock(window.mnemo.dialog.readDir).mockImplementation(async (p: string) => ({ success: true, files: files[p] ?? [] }));
    mock(window.mnemo.dialog.readFile).mockImplementation(async (p: string) => (p in contents ? { success: true, content: contents[p] } : { success: false, error: 'ENOENT' }));
    mock(window.mnemo.dialog.writeFile).mockResolvedValue({ success: true });
  }

  it('open: a note by the words of its title, in its own window; two notes → AMBIGUOUS', async () => {
    notesOnDisk();
    const heard = vi.fn();
    window.addEventListener(DETACH_NOTE_EVENT, heard);
    const r = await NOTES_HANDLERS.open!({ note: 'idées vidéo' }, ctx);
    window.removeEventListener(DETACH_NOTE_EVENT, heard);
    expect(r).toMatchObject({ ok: true, result: { title: 'idées vidéo', path: 'C:/vault/notes/projets/idées vidéo.md' } });
    expect((heard.mock.calls[0]![0] as CustomEvent).detail).toMatchObject({ path: 'C:/vault/notes/projets/idées vidéo.md' });
    expect(await NOTES_HANDLERS.open!({ note: 'Lyon' }, ctx)).toEqual({ ok: false, error: 'AMBIGUOUS: "Lyon" names several notes: Voyage à Lyon, Lyon restaurants; say which' });
  });
  it('create: written in the Notes folder with the app\'s front matter; an existing title is refused', async () => {
    notesOnDisk();
    const r = await NOTES_HANDLERS.create!({ title: 'Courses: semaine', text: 'du pain' }, ctx);
    expect(r).toMatchObject({ ok: true, result: { path: 'C:/vault/notes/Courses semaine.md' } });
    const [path, content] = mock(window.mnemo.dialog.writeFile).mock.calls[0]!;
    expect(path).toBe('C:/vault/notes/Courses semaine.md');
    expect(content).toBe('---\ntitle: Courses: semaine\ntags: []\n---\n\n# Courses: semaine\n\ndu pain\n');
    expect((await NOTES_HANDLERS.create!({ title: 'Idées vidéo' }, ctx)).error).toMatch(/^EXISTS/);
  });
  it('create: a refused write is WRITE_FAILED', async () => {
    notesOnDisk();
    mock(window.mnemo.dialog.writeFile).mockResolvedValue({ success: false, error: 'EACCES' });
    expect((await NOTES_HANDLERS.create!({ title: 'neuve' }, ctx)).error).toMatch(/^WRITE_FAILED/);
  });
  it('append: the paragraph at the end, the rest untouched', async () => {
    notesOnDisk();
    const r = await NOTES_HANDLERS.append!({ note: 'idées vidéo', text: 'un tuto sur la voix' }, ctx);
    expect(r.ok).toBe(true);
    expect(mock(window.mnemo.dialog.writeFile).mock.calls[0]![1]).toBe('---\ntitle: idées vidéo\n---\n# idées vidéo\n\nun tuto sur Atlas\n\nun tuto sur la voix\n');
  });
  it('append: refused, said to the person, while a Notes window may hold the note — nothing written', async () => {
    notesOnDisk();
    const leave = registerNotesApp();
    const r = await NOTES_HANDLERS.append!({ note: 'idées vidéo', text: 'x' }, ctx);
    leave();
    expect(r.error).toMatch(/^TO_PERSON: voiceAgent\.builtin\.noteHeld/);
    expect(window.mnemo.dialog.writeFile).not.toHaveBeenCalled();
  });
  it('append: a refused write is WRITE_FAILED', async () => {
    notesOnDisk();
    mock(window.mnemo.dialog.writeFile).mockResolvedValue({ success: false, error: 'EACCES' });
    expect((await NOTES_HANDLERS.append!({ note: 'idées vidéo', text: 'x' }, ctx)).error).toMatch(/^WRITE_FAILED/);
  });
  it('search: in titles and texts; one match opens it, none is said', async () => {
    notesOnDisk();
    const one = await NOTES_HANDLERS.search!({ query: 'Atlas' }, ctx);
    expect(one).toMatchObject({ ok: true, result: { notes: ['idées vidéo'], opened: 'idées vidéo' } });
    const two = await NOTES_HANDLERS.search!({ query: 'Lyon' }, ctx);
    expect((two.result as { notes: string[] }).notes.sort()).toEqual(['Lyon restaurants', 'Voyage à Lyon']);
    const none = await NOTES_HANDLERS.search!({ query: 'girafe' }, ctx);
    expect((none.result as { say: string }).say).toContain('voiceAgent.builtin.noteNotFound');
  });
  it('list: newest first, a one-line excerpt, the note value open takes; query and limit honoured', async () => {
    notesOnDisk();
    const dated: Record<string, number> = { 'Voyage à Lyon.md': 3000, 'Lyon restaurants.md': 1000, 'idées vidéo.md': 2000 };
    mock(window.mnemo.dialog.readDir).mockImplementation(async (p: string) => ({
      success: true, files: (files[p] ?? []).map((f) => (f.name in dated ? { ...f, mtime: dated[f.name] } : f)),
    }));
    const r = await NOTES_HANDLERS.list!({}, ctx);
    expect(r).toMatchObject({ ok: true, result: { total: 3 } });
    expect((r.result as { notes: unknown[] }).notes).toEqual([
      { note: 'Voyage à Lyon.md', title: 'Voyage à Lyon', path: 'C:/vault/notes/Voyage à Lyon.md', modified: new Date(3000).toISOString(), excerpt: 'Voyage' },
      // The front matter and a heading that only repeats the title are skipped.
      { note: 'projets/idées vidéo.md', title: 'idées vidéo', path: 'C:/vault/notes/projets/idées vidéo.md', modified: new Date(2000).toISOString(), excerpt: 'un tuto sur Atlas' },
      { note: 'Lyon restaurants.md', title: 'Lyon restaurants', path: 'C:/vault/notes/Lyon restaurants.md', modified: new Date(1000).toISOString(), excerpt: 'Restos' },
    ]);
    const some = await NOTES_HANDLERS.list!({ query: 'lyon', limit: 1 }, ctx);
    expect(some.result).toMatchObject({ total: 2, notes: [{ title: 'Voyage à Lyon' }] });
  });
  it('list: an unreadable note keeps its place without excerpt', async () => {
    notesOnDisk();
    mock(window.mnemo.dialog.readFile).mockResolvedValue({ success: false, error: 'EACCES' });
    const r = await NOTES_HANDLERS.list!({}, ctx);
    expect((r.result as { notes: Array<{ excerpt: unknown }> }).notes.map((n) => n.excerpt)).toEqual([null, null, null]);
  });
  it('open: the note value of a list answer takes that one file, where its title alone is AMBIGUOUS', async () => {
    notesOnDisk();
    files['C:/vault/notes/projets']!.push({ name: 'Lyon restaurants.md', path: 'C:/vault/notes/projets/Lyon restaurants.md', isDirectory: false });
    try {
      expect((await NOTES_HANDLERS.open!({ note: 'Lyon restaurants' }, ctx)).error).toMatch(/^AMBIGUOUS/);
      expect(await NOTES_HANDLERS.open!({ note: 'projets/Lyon restaurants.md' }, ctx)).toMatchObject({ ok: true, result: { path: 'C:/vault/notes/projets/Lyon restaurants.md' } });
      expect(await NOTES_HANDLERS.open!({ note: 'Lyon restaurants.md' }, ctx)).toMatchObject({ ok: true, result: { path: 'C:/vault/notes/Lyon restaurants.md' } });
    } finally {
      files['C:/vault/notes/projets']!.pop();
    }
  });
  it('noteExcerpt: the first line of text, Markdown marks dropped, cut at its ceiling', () => {
    expect(noteExcerpt('\uFEFF---\r\ntitle: x\r\n---\r\n# x\r\n\r\n- **gras** et `code`', 'x')).toBe('gras et code');
    expect(noteExcerpt('# Autre titre\ntexte', 'x')).toBe('Autre titre');
    expect(noteExcerpt('', 'x')).toBe('');
    expect(noteExcerpt('a'.repeat(300), 'x')).toHaveLength(EXCERPT_MAX);
  });
  it('a title becomes a file name without the characters no file system takes', () => {
    expect(noteFileName('a/b: c?')).toBe('a b c');
  });
});
