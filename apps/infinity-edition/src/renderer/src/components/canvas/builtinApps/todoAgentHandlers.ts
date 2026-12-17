// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoAgentHandlers — the To-do on the agent door (doc 149 §19), so the orb
 * drives it by voice: a task and a list taken by the words a person says.
 *
 * Every write goes through the To-do store's own calls (`addTask`,
 * `addCategory`, `toggleComplete`, `setStatus`), the ones the window's buttons make, so it
 * works with the window closed and never races the file (doc 96 §13).
 * A write the disk refused throws `WRITE_FAILED`, never reports done.
 *
 * ⛔ No delete, no archive: never by voice.
 *
 * Doc 170: a task is named by its NUMBER when one is said (« coche la 42 »),
 * the one reference speech recognition does not blur; a task added by voice
 * waits in « À trier » (a voice can mishear, the human looks before it
 * counts); and the orb can read Today, start a task, or set it aside.
 *
 * @module components/canvas/builtinApps/todoAgentHandlers
 */
import type { AgentCallResult } from '../../widgets/cartridgeAgentClients';
import { loadTodos, readTodos, readTodoState, refusalForStore } from '../../widgets/todo/todoStore';
import { addCategory, addTaskChecked, findTask, setStatus, toggleComplete } from '../../widgets/todo/todoActions';
import { catLabel, categoriesOf, isNote, isOpenTask, listOf, parseTaskNumber, type Task, type TodoCategory } from '../../widgets/todo/todoShared';
import { todayPick, triageCount } from '../../widgets/todo/todoViews';
import { openTodoWidget } from '../../../lib/plannerDeepLink';
import { pickByWords, spokenList } from './builtinMatch';

/** What a handler is given besides its arguments. */
export interface BuiltinCtx {
  t: (key: string, params?: Record<string, string | number>) => string;
  lang: string;
  now: () => Date;
}
export type BuiltinHandler = (args: Record<string, unknown>, ctx: BuiltinCtx) => Promise<AgentCallResult>;

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
export const fail = (error: string): AgentCallResult => ({ ok: false, error });
const done = (result: Record<string, unknown>): AgentCallResult => ({ ok: true, result });

/** At most this many tasks said aloud. */
const SPOKEN_TASKS = 5;

/** The store with its file read: a refusal names why it is not. */
async function ready(): Promise<string | null> {
  const status = readTodoState().status;
  if (status === 'idle' || status === 'loading') await loadTodos();
  return readTodoState().status === 'ready' ? null : refusalForStore();
}

function lists(t: BuiltinCtx['t']): Array<TodoCategory & { name: string }> {
  return categoriesOf(readTodos()).map((c) => ({ ...c, name: catLabel(c, t) }));
}

function pickList(ref: string, t: BuiltinCtx['t']) {
  return pickByWords(ref, lists(t), (c) => c.name, { one: 'list', many: 'lists', code: 'NO_LIST' });
}

/** Every task with its list, open ones first in the order the lists show. */
function allTasks(t: BuiltinCtx['t']): Array<{ task: Task; list: TodoCategory & { name: string } }> {
  const data = readTodos();
  return lists(t).flatMap((list) => listOf(data, list.key).map((task) => ({ task, list })));
}

/** Whether the last write reached the disk (the store publishes before it writes). */
const wroteOk = () => readTodoState().save !== 'error';

type Listed = { task: Task; list: TodoCategory & { name: string } };

/**
 * The task a person names: a NUMBER first (« 42 », « la 42 », « task 42 »)
 * which names one task or none — never the nearest — then words, among
 * `pool` (the open ones, say) before every task.
 */
function pickTask(ref: string, pool: Listed[], all: Listed[]) {
  const num = parseTaskNumber(ref);
  if (num !== null) {
    const hit = all.find((x) => x.task.num === num);
    return hit
      ? { ok: true as const, item: hit }
      : { ok: false as const, error: `NO_TASK: no task number ${num}` };
  }
  return pickByWords(ref, pool.length ? pool : all, (x) => x.task.text, { one: 'task', many: 'tasks', code: 'NO_TASK' });
}

/** A title short enough to say: the first words, cut on a word. */
function spoken(text: string, max = 60): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const at = cut.lastIndexOf(' ');
  return `${(at > 20 ? cut.slice(0, at) : cut).trim()}…`;
}

/** « 42, buy bread »: the number first, because it is what the person says back. */
const sayTask = (task: Task) => (task.num !== undefined ? `${task.num}, ${spoken(task.text)}` : spoken(task.text));

/** « Start » and « later »: one task, by number or words, to a status. */
async function statusByVoice(a: Record<string, unknown>, t: BuiltinCtx['t'], status: 'doing' | 'someday'): Promise<AgentCallResult> {
  const refused = await ready();
  if (refused) return fail(refused);
  const all = allTasks(t).filter((x) => !isNote(x.task));
  const found = pickTask(str(a.task), all.filter((x) => !x.task.completed), all);
  if (!found.ok) return fail(found.error);
  const { task, list } = found.item;
  if (!(await setStatus(task.id, status)) && task.status !== status) {
    return fail(`WRITE_FAILED: "${task.text}" could not be updated`);
  }
  const after = findTask(readTodos(), task.id);
  if (!after || after.task.status !== status || !wroteOk()) return fail(`WRITE_FAILED: "${task.text}" could not be updated`);
  const num = task.num ?? '';
  return done({
    task: task.text, list: list.name, status, ...(task.num !== undefined ? { num: task.num } : {}),
    say: t(status === 'doing' ? 'todo.board.voice.started' : 'todo.board.voice.later', { num, task: spoken(task.text) }),
  });
}

export const TODO_HANDLERS: Record<string, BuiltinHandler> = {
  add: async (a, { t }) => {
    const refused = await ready();
    if (refused) return fail(refused);
    const text = str(a.task);
    if (!text) return fail('BAD_ARG: say the task');
    const ref = str(a.list);
    let list: TodoCategory & { name: string };
    if (!ref) {
      const first = lists(t)[0];
      if (!first) return fail('NO_LIST: the backlog has no list');
      list = first;
    } else {
      const found = pickList(ref, t);
      if (found.ok) list = found.item;
      else if (a.createList === true && found.error.startsWith('NO_LIST')) {
        if (!(await addCategory(ref))) return fail(`WRITE_FAILED: the list "${ref}" could not be created`);
        const made = lists(t).find((c) => c.name === ref.trim());
        if (!made) return fail(`WRITE_FAILED: the list "${ref}" could not be created`);
        list = made;
      } else return fail(found.error);
    }
    // Filed as the voice's, waiting in « À trier »: what was heard is not
    // always what was said, and the human looks before it counts (doc 170).
    const outcome = await addTaskChecked(list.key, { text, origin: { by: 'voice' }, triage: true });
    if (outcome === 'cap') return fail('CAP_REACHED: the person set a cap on open tasks and the backlog is full; nothing was written. Tell them; they finish or archive tasks first.');
    if (outcome !== 'ok') return fail(`WRITE_FAILED: "${text}" could not be written to ${list.name}`);
    // The store appends: the last task of the list with this text is the one just written.
    const added = listOf(readTodos(), list.key).filter((x) => x.text === text).at(-1);
    const num = added?.num;
    return done({
      list: list.name, task: text, ...(num !== undefined ? { num } : {}),
      say: num !== undefined
        ? t('todo.board.voice.added', { list: list.name, task: spoken(text), num })
        : t('voiceAgent.builtin.todoAdded', { list: list.name, task: text }),
    });
  },

  check: async (a, { t }) => {
    const refused = await ready();
    if (refused) return fail(refused);
    const want = a.done !== false;
    // A note is not ticked: it is in no pool.
    const all = allTasks(t).filter((x) => !isNote(x.task));
    // Ticking looks among the open tasks first, unticking among the done ones.
    const pool = all.filter((x) => x.task.completed !== want);
    const found = pickTask(str(a.task), pool, all);
    if (!found.ok) return fail(found.error);
    const { task, list } = found.item;
    if (task.completed === want) {
      return done({ task: task.text, already: true, say: t(want ? 'voiceAgent.builtin.todoAlreadyDone' : 'voiceAgent.builtin.todoAlreadyOpen', { task: task.text }) });
    }
    // The voice already named the task: no dialog behind a spoken command.
    await toggleComplete(task.id, { confirm: false });
    const after = findTask(readTodos(), task.id);
    if (!after || after.task.completed !== want || !wroteOk()) return fail(`WRITE_FAILED: "${task.text}" could not be ${want ? 'ticked' : 'unticked'}`);
    return done({ task: task.text, list: list.name, done: want, say: t(want ? 'voiceAgent.builtin.todoChecked' : 'voiceAgent.builtin.todoUnchecked', { task: task.text }) });
  },

  showList: async (a, { t }) => {
    const refused = await ready();
    if (refused) return fail(refused);
    const found = pickList(str(a.list), t);
    if (!found.ok) return fail(found.error);
    const list = found.item;
    openTodoWidget(list.key);
    const open = listOf(readTodos(), list.key).filter(isOpenTask).length;
    return done({ list: list.name, open, say: t('voiceAgent.builtin.todoShowList', { list: list.name, count: open }) });
  },

  remaining: async (a, { t }) => {
    const refused = await ready();
    if (refused) return fail(refused);
    const ref = str(a.list);
    let scope = allTasks(t);
    let name = '';
    if (ref) {
      const found = pickList(ref, t);
      if (!found.ok) return fail(found.error);
      name = found.item.name;
      scope = scope.filter((x) => x.list.key === found.item.key);
    }
    // A note is context, not something left to do.
    const open = scope.filter((x) => isOpenTask(x.task)).map((x) => sayTask(x.task));
    const more = (n: number) => t('voiceAgent.builtin.more', { count: n });
    const say = !open.length
      ? t(name ? 'voiceAgent.builtin.todoNothingIn' : 'voiceAgent.builtin.todoNothing', { list: name })
      : t(name ? 'voiceAgent.builtin.todoRemainingIn' : 'voiceAgent.builtin.todoRemaining', { list: name, count: open.length, tasks: spokenList(open, SPOKEN_TASKS, more) });
    return done({ ...(name ? { list: name } : {}), open, say });
  },

  today: async (_a, { t, now }) => {
    const refused = await ready();
    if (refused) return fail(refused);
    const data = readTodos();
    const picks = todayPick(data, now().getTime());
    if (!picks.length) {
      const open = categoriesOf(data).reduce((n, c) => n + listOf(data, c.key).filter(isOpenTask).length, 0);
      const projects = categoriesOf(data).filter((c) => listOf(data, c.key).some(isOpenTask)).length;
      return done({ today: [], say: t('todo.board.voice.todayEmpty', { open, projects }) });
    }
    const more = (n: number) => t('voiceAgent.builtin.more', { count: n });
    return done({
      today: picks.map((p) => ({ num: p.task.num, task: p.task.text, why: p.reason })),
      say: t('todo.board.voice.today', { tasks: spokenList(picks.map((p) => sayTask(p.task)), SPOKEN_TASKS, more) }),
    });
  },

  start: async (a, { t }) => statusByVoice(a, t, 'doing'),
  later: async (a, { t }) => statusByVoice(a, t, 'someday'),

  triage: async (_a, { t }) => {
    const refused = await ready();
    if (refused) return fail(refused);
    const count = triageCount(readTodos());
    if (count > 0) openTodoWidget(undefined, 'triage');
    return done({ count, say: count > 0 ? t('todo.board.voice.triage', { count }) : t('todo.board.voice.triageNone') });
  },

  lists: async (_a, { t }) => {
    const refused = await ready();
    if (refused) return fail(refused);
    const data = readTodos();
    const view = lists(t).map((c) => ({ name: c.name, open: listOf(data, c.key).filter(isOpenTask).length }));
    return done({ lists: view, say: t('voiceAgent.builtin.todoLists', { lists: view.map((v) => `${v.name} (${v.open})`).join(', ') }) });
  },
};
