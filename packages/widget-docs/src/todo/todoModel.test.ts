// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Doc 170 — the backlog model after the redesign: numbers, notes, status,
 * origin, triage, attachments and the views read off them.
 *
 * Each case is a way the new model could be wrong while looking right: a
 * number handed out twice (voice would tick the wrong task), a note counted
 * as unfinished work (a bar that never reaches 100 %), a folder's content
 * leaking to an agent, a task with no date called asleep.
 */
import { describe, it, expect } from 'vitest';
import {
  emptyTodoData, ensureNumbers, normalizeTodoData, cleanAttachmentPath, staleDays, humanTouch,
  parseTaskNumber, guessKind, listOf, forArchive,
  type Task, type TodoData,
} from './todoShared';
import { applyTodoOps } from './todoOps';
import { applyTaskPlan } from './todoPlanCore';
import { todoSnapshot } from './todoSnapshot';
import {
  todayPick, todayReason, projectStats, projectSteps, projectNotes, searchTasks,
  triageGroups, triageCount, endOfDay,
} from './todoViews';
import { cleanExternalTasks, cleanTodoReadOptions } from './todoExternal';

const t = (key: string): string => key;
const DAY = 86_400_000;
const NOW = new Date(2026, 9, 23, 10, 0, 0).getTime();

function task(id: string, text: string, extra: Partial<Task> = {}): Task {
  return { id, text, completed: false, ...extra };
}

function file(wip: Task[], perso: Task[] = [], extra: Partial<TodoData> = {}): TodoData {
  return { ...emptyTodoData(), wip, perso, other: [], ...extra };
}

describe('task numbers', () => {
  it('numbers tasks in the order they were created, then in list order', () => {
    const data = ensureNumbers(file(
      [task('b', 'second', { createdAt: 200 }), task('c', 'no date')],
      [task('a', 'first', { createdAt: 100 })],
    ));
    const all = [...listOf(data, 'wip'), ...listOf(data, 'perso')];
    const byId = Object.fromEntries(all.map(x => [x.id, x.num]));
    expect(byId).toEqual({ a: 1, b: 2, c: 3 });
    expect(data.seq).toBe(3);
  });

  it('is deterministic for an unchanged file: two readers agree on every number', () => {
    const raw = JSON.parse(JSON.stringify(file([task('x', 'one', { createdAt: 5 }), task('y', 'two')])));
    const a = normalizeTodoData(raw, NOW);
    const b = normalizeTodoData(raw, NOW);
    expect(listOf(a!, 'wip').map(x => x.num)).toEqual(listOf(b!, 'wip').map(x => x.num));
  });

  it('never hands out a number again once it was used, even after the task is gone', () => {
    const data = ensureNumbers(file([task('x', 'one'), task('y', 'two')]));
    const without = { ...data, wip: [] as Task[] };
    const next = ensureNumbers({ ...without, wip: [task('z', 'three')] });
    expect(listOf(next, 'wip')[0]?.num).toBe(3);
  });

  it('counts the archive: a restored task does not collide with a new one', () => {
    const archived = forArchive({ ...task('old', 'archived'), num: 7 }, 'wip', NOW);
    const next = ensureNumbers(file([task('n', 'new')], [], { archive: [archived] }));
    expect(listOf(next, 'wip')[0]?.num).toBe(8);
  });

  it('gives a duplicated number to the first task met and a fresh one to the other', () => {
    const next = ensureNumbers(file([task('a', 'a', { num: 4 }), task('b', 'b', { num: 4 })]));
    expect(listOf(next, 'wip').map(x => x.num)).toEqual([4, 5]);
  });

  it('returns the file itself when every task already has its number', () => {
    const once = ensureNumbers(file([task('a', 'a')]));
    expect(ensureNumbers(once)).toBe(once);
  });

  it('reads « #42 », « 42 », « la 42 », « numéro 42 » and nothing else', () => {
    expect(parseTaskNumber('#42')).toBe(42);
    expect(parseTaskNumber('42')).toBe(42);
    expect(parseTaskNumber('la 42')).toBe(42);
    expect(parseTaskNumber('numéro 42')).toBe(42);
    expect(parseTaskNumber(42)).toBe(42);
    expect(parseTaskNumber('buy 42 eggs')).toBeNull();
    expect(parseTaskNumber('0')).toBeNull();
    expect(parseTaskNumber(4.5)).toBeNull();
  });

});

describe('reading the new fields', () => {
  it('keeps what is well formed and drops what is not, never inventing an origin', () => {
    const raw = file([
      task('a', 'a', {
        kind: 'note', status: 'doing', priority: 'high', triage: true,
        origin: { by: 'agent', name: 'Claude Code' }, updatedAt: 9,
      }),
      { ...task('b', 'b'), status: 'urgent', priority: 'max', origin: { name: 'nobody' }, kind: 'epic' } as unknown as Task,
    ]);
    const data = normalizeTodoData(JSON.parse(JSON.stringify(raw)), NOW)!;
    const [a, b] = listOf(data, 'wip');
    expect(a).toMatchObject({ kind: 'note', status: 'doing', priority: 'high', origin: { by: 'agent', name: 'Claude Code' }, updatedAt: 9 });
    // A note is never waiting to be triaged.
    expect(a?.triage).toBeUndefined();
    expect(b?.status).toBeUndefined();
    expect(b?.priority).toBeUndefined();
    expect(b?.origin).toBeUndefined();
    expect(b?.kind).toBeUndefined();
  });

  it('accepts only absolute paths, without NUL, and keeps a path attached twice once', () => {
    expect(cleanAttachmentPath('C:\\Users\\me\\a.pdf')).toBe('C:\\Users\\me\\a.pdf');
    expect(cleanAttachmentPath('/home/me/a.pdf')).toBe('/home/me/a.pdf');
    expect(cleanAttachmentPath('\\\\server\\share\\x')).toBe('\\\\server\\share\\x');
    expect(cleanAttachmentPath('docs/a.pdf')).toBeNull();
    expect(cleanAttachmentPath('C:\\a\u0000b')).toBeNull();
    const data = normalizeTodoData(JSON.parse(JSON.stringify(file([task('a', 'a', {
      attachments: [
        { id: '1', kind: 'file', path: 'C:\\x\\A.pdf' },
        { id: '2', kind: 'file', path: 'c:/x/a.pdf' },
        { id: '3', kind: 'dir', path: 'relative/dir' },
      ],
    })]))), NOW)!;
    expect(listOf(data, 'wip')[0]?.attachments).toHaveLength(1);
  });

  it('a trailing separator does not make a second attachment on read either', () => {
    const data = normalizeTodoData(JSON.parse(JSON.stringify(file([task('a', 'a', {
      attachments: [
        { id: '1', kind: 'dir', path: 'C:/x/Factures' },
        { id: '2', kind: 'dir', path: 'C:/x/Factures/' },
      ],
    })]))), NOW)!;
    expect(listOf(data, 'wip')[0]?.attachments).toHaveLength(1);
  });

  it('guesses folder or file only when the caller did not say', () => {
    expect(guessKind('C:\\x\\Factures')).toBe('dir');
    expect(guessKind('C:\\x\\Factures\\')).toBe('dir');
    expect(guessKind('C:\\x\\facture.pdf')).toBe('file');
    expect(guessKind('C:\\x\\Factures', 'file')).toBe('file');
  });
});

describe('asleep', () => {
  it('is an open task untouched for 30 days, counted from its last change', () => {
    expect(staleDays(task('a', 'a', { createdAt: NOW - 41 * DAY }), NOW)).toBe(41);
    expect(staleDays(task('a', 'a', { createdAt: NOW - 41 * DAY, updatedAt: NOW - 2 * DAY }), NOW)).toBeNull();
  });

  it('never for a task with no recorded date, a note, a done task, or one set aside', () => {
    expect(staleDays(task('a', 'a'), NOW)).toBeNull();
    expect(staleDays(task('a', 'a', { createdAt: NOW - 90 * DAY, kind: 'note' }), NOW)).toBeNull();
    expect(staleDays(task('a', 'a', { createdAt: NOW - 90 * DAY, completed: true }), NOW)).toBeNull();
    expect(staleDays(task('a', 'a', { createdAt: NOW - 90 * DAY, status: 'someday' }), NOW)).toBeNull();
  });

  it('a human touch clears the triage and dates the task', () => {
    const touched = humanTouch(task('a', 'a', { triage: true }), NOW);
    expect(touched.triage).toBeUndefined();
    expect(touched.updatedAt).toBe(NOW);
  });
});

describe('Today', () => {
  it('takes late, due today, in progress and important, in that order', () => {
    const data = file([
      task('high', 'h', { priority: 'high' }),
      task('doing', 'd', { status: 'doing' }),
      task('due', 'u', { dueAt: endOfDay(NOW) - 1000 }),
      task('late', 'l', { dueAt: NOW - 3 * DAY }),
      task('later', 'x', { dueAt: NOW + 5 * DAY }),
      task('plain', 'p'),
    ]);
    expect(todayPick(data, NOW).map(x => x.task.id)).toEqual(['late', 'due', 'doing', 'high']);
  });

  it('leaves out notes, done tasks, tasks in triage, and « someday » held only by priority', () => {
    const data = file([
      task('n', 'n', { kind: 'note', priority: 'high' }),
      task('c', 'c', { completed: true, status: 'doing' }),
      task('t', 't', { triage: true, status: 'doing' }),
      task('s', 's', { status: 'someday', priority: 'high' }),
    ]);
    expect(todayPick(data, NOW)).toEqual([]);
  });

  it('a promise said as a day is due all day and late only once the day is over', () => {
    const midnight = new Date(2026, 9, 23, 0, 0, 0).getTime();
    const p = task('p', 'p', { dueAt: midnight, promise: { direction: 'mine', allDay: true } });
    expect(todayReason(p, NOW)).toBe('due');
    expect(todayReason(p, NOW + DAY)).toBe('overdue');
  });

  it('a due date with no time (local midnight) is a day: due all day, not late at 10 am', () => {
    const midnight = new Date(2026, 9, 23, 0, 0, 0).getTime();
    expect(todayReason(task('d', 'd', { dueAt: midnight }), NOW)).toBe('due');
    // An instant that is past is late, the same day.
    expect(todayReason(task('i', 'i', { dueAt: NOW - 60_000 }), NOW)).toBe('overdue');
  });
});

describe('projects and steps', () => {
  const tasks = [
    task('a', 'a', { group: 'Étape 1 · Préparer', completed: true }),
    task('b', 'b', { group: 'Étape 1 · Préparer' }),
    task('n', 'warning', { kind: 'note', group: 'Étape 1 · Préparer' }),
    task('c', 'c', { group: 'Étape 2 · Appairer', createdAt: NOW - 45 * DAY }),
    task('d', 'd'),
  ];

  it('counts work, never notes, and says nothing about a rate over nothing', () => {
    const stats = projectStats(file(tasks), 'wip', NOW);
    expect(stats).toMatchObject({ open: 3, done: 1, notes: 1, stale: 1, pct: 25 });
    expect(projectStats(file([task('n', 'n', { kind: 'note' })]), 'wip', NOW).pct).toBeNull();
  });

  it('keeps the steps in the order the plan filed them, with their own counts', () => {
    const steps = projectSteps(tasks);
    expect(steps.map(s => [s.name, s.index, s.open, s.done])).toEqual([
      ['Étape 1 · Préparer', 1, 1, 1],
      ['Étape 2 · Appairer', 2, 1, 0],
      [null, 0, 1, 0],
    ]);
    expect(projectNotes(tasks).map(x => x.id)).toEqual(['n']);
  });

});

describe('search and triage', () => {
  it('a number finds that one task, never every number that starts with it', () => {
    const data = ensureNumbers(file(Array.from({ length: 45 }, (_, i) => task(`t${i}`, `task ${i}`))));
    expect(searchTasks(data, '#4').map(x => x.task.num)).toEqual([4]);
    expect(searchTasks(data, '41').map(x => x.task.num)).toEqual([41]);
  });

  it('words must all appear, accents folded, file names included', () => {
    const data = file([
      task('a', 'Relancer la facture', { attachments: [{ id: '1', kind: 'file', path: 'C:\\x\\Échéancier.xlsx' }] }),
      task('b', 'Relancer le garage'),
    ]);
    expect(searchTasks(data, 'relancer facture').map(x => x.task.id)).toEqual(['a']);
    expect(searchTasks(data, 'echeancier').map(x => x.task.id)).toEqual(['a']);
  });

  it('groups what waits to be looked at, by list, naming the agent when it is the only one', () => {
    const data = file(
      [task('a', 'a', { triage: true, origin: { by: 'agent', name: 'Claude Code' } }), task('b', 'b')],
      [task('c', 'c', { triage: true, origin: { by: 'voice' } }), task('d', 'd', { triage: true, completed: true })],
    );
    expect(triageGroups(data).map(g => [g.tab, g.tasks.length, g.by])).toEqual([['wip', 1, 'Claude Code'], ['perso', 1, 'voice']]);
    expect(triageCount(data)).toBe(2);
  });
});

describe('the agent door on the new model', () => {
  const base = () => ensureNumbers(file([task('a', 'Ship the thing'), task('b', 'Call the bank')]));

  it('names a task by its number as well as by its id', () => {
    const out = applyTodoOps(base(), [{ op: 'complete', task: '#2', done: true }], t, NOW);
    expect(out.results[0]).toMatchObject({ ok: true, num: 2 });
    expect(listOf(out.data, 'wip')[1]?.completed).toBe(true);
  });

  it('sets status and priority, refuses a word it does not know, and null clears', () => {
    let out = applyTodoOps(base(), [{ op: 'edit', task: 'a', status: 'doing', priority: 'high' }], t, NOW);
    expect(listOf(out.data, 'wip')[0]).toMatchObject({ status: 'doing', priority: 'high', updatedAt: NOW });
    out = applyTodoOps(out.data, [{ op: 'edit', task: 'a', status: 'urgent' }], t, NOW);
    expect(out.results[0]?.error).toBe('BAD_STATUS');
    out = applyTodoOps(out.data, [{ op: 'edit', task: 'a', status: null, priority: null }], t, NOW);
    expect(listOf(out.data, 'wip')[0]?.status).toBeUndefined();
    expect(listOf(out.data, 'wip')[0]?.priority).toBeUndefined();
  });

  it('a note cannot be ticked, and turning a ticked task into a note unticks it', () => {
    let out = applyTodoOps(base(), [{ op: 'complete', task: 'a', done: true }, { op: 'edit', task: 'a', kind: 'note' }], t, NOW);
    expect(listOf(out.data, 'wip')[0]).toMatchObject({ kind: 'note', completed: false });
    out = applyTodoOps(out.data, [{ op: 'complete', task: 'a', done: true }], t, NOW);
    expect(out.results[0]?.error).toBe('IS_NOTE');
  });

  it('attaches by absolute path once, refuses a relative one, detaches by path or id', () => {
    let out = applyTodoOps(base(), [
      { op: 'attach', task: 'a', path: 'C:\\Users\\me\\Factures' },
      { op: 'attach', task: 'a', path: 'c:/users/me/factures/' },
      { op: 'attach', task: 'a', path: 'Factures' },
    ], t, NOW);
    expect(out.results.map(r => r.error ?? 'ok')).toEqual(['ok', 'NO_CHANGE', 'BAD_PATH']);
    const att = listOf(out.data, 'wip')[0]?.attachments?.[0];
    expect(att).toMatchObject({ kind: 'dir', addedBy: 'agent', addedAt: NOW });
    out = applyTodoOps(out.data, [{ op: 'detach', task: 'a', path: att!.id }], t, NOW);
    expect(listOf(out.data, 'wip')[0]?.attachments).toBeUndefined();
    expect(applyTodoOps(out.data, [{ op: 'detach', task: 'a', path: 'C:\\nope' }], t, NOW).results[0]?.error).toBe('ATTACHMENT_NOT_FOUND');
  });

  it('a dropped task goes to the archive marked « not planned »', () => {
    const out = applyTodoOps(base(), [{ op: 'remove', task: 'b', dropped: true }], t, NOW);
    expect(out.data.archive?.[0]).toMatchObject({ reason: 'dropped', task: { id: 'b' } });
  });

  it('an agent plan lands numbered, in triage, with its origin; the chat dialog does not triage', () => {
    const agent = applyTaskPlan(base(), {
      target: { kind: 'key', key: 'wip' },
      tasks: [{ text: 'Write the doc' }, { text: 'A rule to remember', kind: 'note' }],
      origin: { by: 'agent', name: 'Claude Code' },
      triage: true,
    }, t, NOW);
    expect(agent.ok).toBe(true);
    if (!agent.ok) return;
    expect(agent.nums).toEqual([3, 4]);
    const [doc, note] = listOf(agent.data, 'wip').slice(-2);
    expect(doc).toMatchObject({ triage: true, origin: { by: 'agent', name: 'Claude Code' }, num: 3 });
    expect(note?.triage).toBeUndefined();
    const chat = applyTaskPlan(base(), {
      target: { kind: 'key', key: 'wip' }, tasks: [{ text: 'x' }], origin: { by: 'chat' }, triage: false,
    }, t, NOW);
    expect(chat.ok && listOf(chat.data, 'wip').at(-1)?.triage).toBeUndefined();
  });

  it('carries kind, status, priority and attachments from an agent payload, dropping unknown words', () => {
    const tasks = cleanExternalTasks([{
      text: 'x', kind: 'note', status: 'urgent', priority: 'high',
      attachments: ['C:\\a.pdf', { path: 'C:\\dir', kind: 'dir' }, { nope: 1 }],
    }]);
    expect(tasks[0]).toEqual({
      text: 'x', kind: 'note', priority: 'high',
      attachments: [{ path: 'C:\\a.pdf' }, { path: 'C:\\dir', kind: 'dir' }],
    });
  });
});

describe('what an agent reads back', () => {
  const data = ensureNumbers(file([
    task('a', 'With files', { attachments: [{ id: '1', kind: 'dir', path: 'C:\\Users\\me\\Factures' }] }),
    task('n', 'A rule', { kind: 'note' }),
    task('d', 'Done', { completed: true }),
  ]));

  it('names an attachment and hands its path only when asked', () => {
    const plain = todoSnapshot(data, t, {});
    expect(plain.tasks[0]?.attachments).toEqual([{ kind: 'dir', name: 'Factures' }]);
    const withPaths = todoSnapshot(data, t, { includePaths: true });
    expect(withPaths.tasks[0]?.attachments).toEqual([{ kind: 'dir', name: 'Factures', path: 'C:\\Users\\me\\Factures' }]);
    expect(cleanTodoReadOptions({ includePaths: true }).includePaths).toBe(true);
    expect(cleanTodoReadOptions({ includePaths: 'yes' }).includePaths).toBeUndefined();
  });

  it('leaves notes out of the open and done counts, and counts them apart', () => {
    const list = todoSnapshot(data, t, {}).lists.find(l => l.key === 'wip');
    expect(list).toMatchObject({ open: 1, done: 1, notes: 1 });
  });

  it('carries the number, so an agent can say « #1 » back', () => {
    expect(todoSnapshot(data, t, {}).tasks[0]?.num).toBe(1);
  });
});

describe('doc 170 — what the verification pass found', () => {
  it('reads a number said with its words, and nothing that holds another word', () => {
    const said: Array<[string, number]> = [
      ['la tâche 42', 42], ['tâche numéro 42', 42], ['task number 42', 42], ['the 42', 42],
      ['la tarea 42', 42], ['number 42', 42], ['n° 42', 42], ['le numéro 42', 42],
    ];
    for (const [words, num] of said) expect(parseTaskNumber(words), words).toBe(num);
    expect(parseTaskNumber('buy 42 eggs')).toBeNull();
    expect(parseTaskNumber('42 tâche')).toBeNull();
    expect(parseTaskNumber('la tâche')).toBeNull();
  });

  it('an agent cannot attach past the cap, and is told how many there are', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ id: `a${i}`, kind: 'file' as const, path: `C:/x/f${i}.pdf` }));
    const data = ensureNumbers(file([task('a', 'a', { attachments: many })]));
    const out = applyTodoOps(data, [{ op: 'attach', task: 'a', path: 'C:/x/one-more.pdf' }], t, NOW);
    expect(out.results[0]).toMatchObject({ ok: false, error: 'TOO_MANY_ATTACHMENTS', count: 20 });
  });

  it('turning a task into a note takes it out of triage', () => {
    const data = ensureNumbers(file([task('a', 'a', { triage: true })]));
    const out = applyTodoOps(data, [{ op: 'edit', task: 'a', kind: 'note' }], t, NOW);
    expect(listOf(out.data, 'wip')[0]?.triage).toBeUndefined();
  });

  it('the archive keeps no triage flag: an archived task waits for nobody', () => {
    expect(forArchive(task('a', 'a', { triage: true }), 'wip', NOW).task.triage).toBeUndefined();
  });
});

describe('done work in the archive (doc 170 §10)', () => {
  const archive = [
    { task: task('x', 'shipped', { completed: true }), cat: 'wip' },
    { task: task('y', 'shipped too', { completed: true }), cat: 'wip' },
    { task: task('z', 'not planned', { completed: false }), cat: 'wip', reason: 'dropped' as const },
    { task: task('w', 'a rule', { completed: true, kind: 'note' }), cat: 'wip' },
    { task: task('p', 'elsewhere', { completed: true }), cat: 'perso' },
  ];

  it('is progress for its own list: never a dropped task, a note or another list', () => {
    const stats = projectStats(file([task('a', 'a'), task('b', 'b')], [], { archive }), 'wip', NOW);
    expect(stats).toMatchObject({ open: 2, done: 0, archivedDone: 2, pct: 50 });
  });

  it('a list whose only done work went to the archive is 100 %, not « nothing »', () => {
    expect(projectStats(file([], [], { archive }), 'wip', NOW).pct).toBe(100);
  });

  it('an agent reads it per list, and nothing is added when there is none', () => {
    const lists = todoSnapshot(file([task('a', 'a')], [], { archive }), t, {}).lists;
    expect(lists.find(l => l.key === 'wip')).toMatchObject({ open: 1, done: 0, archivedDone: 2 });
    expect(lists.find(l => l.key === 'other')).not.toHaveProperty('archivedDone');
  });
});
