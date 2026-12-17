// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * dayContext — the user's own To-do and Agenda, in the turn, as LIVE data.
 *
 * Measured 2026-09-07: asked "what should I do today, my agenda, my todos", the
 * chat had none of it. The two files sit at the vault ROOT and nothing watches
 * the root (0 sources of 523 under it sit at depth 0), so no chronicle exists;
 * and the system prompt carried no block about them either. The model answered
 * anyway, which is the failure mode this whole codebase is built against.
 *
 * ## Why a prompt block and not an ingest
 *
 * Ingesting the files was the obvious idea and it is the wrong one for THIS
 * question, for three measured reasons. `todo_widget.json` is 32 KB for 13 open
 * tasks: the archive, the ids, the epochs and the alarm settings are almost all
 * of it, so a question with no lexical overlap with `{"completed":false}` never
 * retrieves it. Every checkbox tick rewrites the file, so every tick would be a
 * re-embedding. And retrieval answers as of the last ingest, which makes a task
 * ticked twenty seconds ago still open — precisely visible on "what is on my
 * plate right now".
 *
 * A vault for the widget is still worth having, for the historical question
 * ("what was I doing in June"). It is a different job and it is not this file.
 *
 * ## Two sizes, on purpose
 *
 * The HEADER is always there once a store has been read: the date, the counts,
 * the next appointment. It costs a few dozen tokens and it buys the property
 * that the model can never say it has no idea what is on the user's plate.
 *
 * The DETAIL — the open tasks and the week's appointments — rides only when the
 * question looks like it is about the day. Always-on would put four hundred
 * tokens of backlog under "explain Bayes' theorem" on every single turn.
 * {@link routeDayContext} reports its decision either way, like the web router:
 * a routing that cannot be read is a routing nobody can fix.
 *
 * ## 🎭 The rule that runs through all of it
 *
 * A store that has NOT been read says NOTHING. "You have no tasks" and "I could
 * not open your backlog" are different sentences and only one of them is true
 * when the file is still loading. Every count here is measured off data in hand.
 *
 * @module chat/dayContext
 */
import { catLabel, categoriesOf, isOpenTask, listOf, type TodoData, type Task } from '../todo/todoShared';
import { nextOccurrence } from '../agenda/agendaRecurrence';
import type { AgendaData, AgendaEvent } from '../agenda/agendaShared';

/** How far ahead the detail looks. Named in the block, so nothing is implied. */
export const AGENDA_WINDOW_DAYS = 7;
/**
 * Task titles listed in the whole block, across every list.
 *
 * A GLOBAL cap, not a per-list one. Measured 2026-09-07 against the real
 * backlog on this machine: 78 open tasks across 10 lists, and a per-list cap of
 * 12 produced a 12 067-character block, about 3 000 tokens, for the question
 * "what should I do today". Expensive, and useless with it: seventy-eight
 * titles do not answer that question, they hand it back to the model.
 *
 * So the per-list COUNTS always ride (ten cheap lines that give the shape) and
 * the titles stop here, with the remainder named.
 */
export const MAX_TASK_TITLES = 30;
/** Appointments listed before the block says it cut. */
export const MAX_EVENTS = 20;

const DAY_MS = 86_400_000;

/** What the caller knows about each store. Only `ready` may be described. */
export interface DayStores {
  todo: TodoData | null;
  todoReady: boolean;
  agenda: AgendaData | null;
  agendaReady: boolean;
}

export interface DayContextResult {
  /** The whole block, or '' when neither store has been read. */
  block: string;
  /** Why the detail was or was not included. Always a sentence. */
  decision: string;
  /** True when the open tasks and the week's appointments are in the block. */
  detailed: boolean;
}

// ── Routing ──────────────────────────────────────────────────────────────────

/** Folds accents and case, so "tâche" and "tache" are the same word.
 *  Exported so `chatOpsIntent` folds identically: two routers reading the same
 *  sentence must not disagree about what word is in it. */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/**
 * Words that mean the question is about the person's day or their lists.
 *
 * Three languages because the product ships in seven and these three are the
 * ones the corpus is written in (doc 102). A language not listed here loses the
 * DETAIL and keeps the header, which is a degradation and not a break.
 */
const DAY_WORDS = [
  // fr
  'aujourd', 'ce soir', 'demain', 'cette semaine', 'ma semaine', 'ma journee',
  'tache', 'taches', 'todo', 'to-do', 'a faire', 'backlog', 'agenda', 'rdv',
  'rendez-vous', 'rendez vous', 'calendrier', 'planning', 'mes listes',
  'que dois-je', 'quoi de prevu', 'quoi de neuf aujourd', 'je fais quoi',
  'sur le feu', 'en cours', 'prochaine reunion', 'mes rendez',
  'semaine prochaine', 'de prevu', 'week-end',
  'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche',
  // en
  'today', 'tonight', 'tomorrow', 'this week', 'my week', 'my day',
  'task', 'tasks', 'my list', 'my lists', 'schedule', 'appointment',
  'appointments', 'meeting', 'meetings', 'calendar', 'what should i do',
  'on my plate', 'due', 'next week', 'weekend', 'what do i have',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  // es
  'hoy', 'esta noche', 'manana', 'esta semana', 'mi semana', 'tarea', 'tareas',
  'mi lista', 'mis listas', 'agenda', 'cita', 'citas', 'reunion', 'calendario',
  'que tengo que hacer', 'que tengo', 'proxima semana', 'semana que viene',
  'fin de semana',
  'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo',
  // Whisper's spelling of a spoken Spanish « agenda »: two times out of two in
  // a rehearsal on 2026-12-11 (faster-whisper-large-v3-turbo, lang=es).
  'arrenda',
];

/**
 * The words above, precompiled with WORD BOUNDARIES.
 *
 * 🪤 Not `includes`. Measured, on the real list: a bare substring test fires
 * on "felicitations" and "explicitation" (they contain `cita`), on "cela va
 * faire mal" (`a faire`), on "multitasking" (`task`), and on "residuelle"
 * (`due`). Those are ordinary sentences that would each have carried four
 * hundred tokens of somebody's backlog for nothing.
 *
 * 🚨 The first version of this note claimed `due` matched "reduce". It does
 * not, and the mutation check is what caught the claim: the mutant SURVIVED
 * because the examples in the test were wrong too. The ones above are the
 * output of running both matchers over the real word list.
 *
 * No escaping: every entry is plain lowercase ASCII with spaces and hyphens,
 * which carry no regex meaning outside a character class. `dayContext.test.ts`
 * asserts that, so a future word with a `?` in it fails loudly instead of
 * quietly matching nothing.
 */
const DAY_PATTERNS: ReadonlyArray<readonly [string, RegExp]> = DAY_WORDS.map(
  word => [word, new RegExp(String.raw`\b` + word + String.raw`\b`)] as const,
);

/**
 * Decides whether the DETAIL rides this turn.
 *
 * Deliberately generous: a false positive costs a few hundred tokens, a false
 * negative is the feature silently not working, which is the more expensive of
 * the two by a wide margin.
 */
export function routeDayContext(question: string): { wanted: boolean; matched: string | null } {
  const q = fold(question ?? '');
  if (!q.trim()) return { wanted: false, matched: null };
  for (const [word, re] of DAY_PATTERNS) {
    if (re.test(q)) return { wanted: true, matched: word };
  }
  return { wanted: false, matched: null };
}

// ── Rendering ────────────────────────────────────────────────────────────────

/** The same weekday-and-date shape everywhere in the block. */
function stamp(at: number, now: number): string {
  const d = new Date(at);
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  // The relative word is spelled out because a model reads "2026-09-08" and a
  // separate "today is 2026-09-07" and still gets the subtraction wrong.
  const days = Math.round(
    (new Date(at).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / DAY_MS,
  );
  const rel = days === 0 ? 'today' : days === 1 ? 'tomorrow' : days === -1 ? 'yesterday'
    : days > 1 ? `in ${days} days` : `${Math.abs(days)} days ago`;
  return `${iso} ${time} (${rel})`;
}

/** Tasks with a due date at or before the end of today, open ones only. */
function dueNow(data: TodoData, now: number): Array<{ task: Task; list: string }> {
  const endOfToday = new Date(now).setHours(23, 59, 59, 999);
  const out: Array<{ task: Task; list: string }> = [];
  for (const cat of categoriesOf(data)) {
    for (const task of listOf(data, cat.key)) {
      // A note is context, never something due (doc 170).
      if (!isOpenTask(task) || task.dueAt === undefined) continue;
      if (task.dueAt <= endOfToday) out.push({ task, list: cat.key });
    }
  }
  return out.sort((a, b) => (a.task.dueAt ?? 0) - (b.task.dueAt ?? 0));
}

/** Every event with an occurrence in the window, soonest first. */
function upcoming(data: AgendaData, now: number, days: number): Array<{ event: AgendaEvent; at: number }> {
  const until = now + days * DAY_MS;
  const out: Array<{ event: AgendaEvent; at: number }> = [];
  for (const event of data.events) {
    const next = nextOccurrence(event, now);
    if (!next || next.start > until) continue;
    out.push({ event, at: next.start });
  }
  return out.sort((a, b) => a.at - b.at);
}

function countOpen(data: TodoData): number {
  return categoriesOf(data).reduce(
    (n, cat) => n + listOf(data, cat.key).filter(isOpenTask).length, 0);
}

/**
 * Builds the block.
 *
 * @param stores - The two stores and whether each has actually been READ.
 * @param question - Decides whether the detail rides along.
 * @param t - Resolves the three original list names to what the tab strip shows.
 * @param now - Injected so the whole thing is testable without a clock.
 */
export function buildDayContext(
  stores: DayStores,
  question: string,
  t: (key: string) => string,
  now: number = Date.now(),
): DayContextResult {
  const todo = stores.todoReady ? stores.todo : null;
  const agenda = stores.agendaReady ? stores.agenda : null;

  // 🎭 Neither store readable = nothing is said. An empty block here is the
  // honest answer: we do not know, and inventing "no tasks" would be worse than
  // the silence the model already handles.
  if (!todo && !agenda) {
    return { block: '', decision: 'neither the To-do nor the Agenda had been read', detailed: false };
  }

  const route = routeDayContext(question);
  const lines: string[] = [];

  // Short on purpose: this rides on EVERY turn, so each sentence has to earn
  // its tokens. Measured, the first version cost 235 of preamble alone.
  lines.push(
    '[TODAY] The user\'s own To-do and Agenda, read live from their files. This is NOT retrieved '
    + 'memory: never say you "remember" it or that they "told you", it is what their widgets show '
    + `right now. It covers OPEN tasks and appointments within ${AGENDA_WINDOW_DAYS} days and nothing `
    + 'else: no finished tasks, no archive. Times are their own local clock.',
  );
  lines.push(`Now: ${stamp(now, now)}.`);

  // ── header ─────────────────────────────────────────────────────────────────
  pushTodoHeader(lines, todo);
  pushAgendaHeader(lines, agenda, now);

  // ── detail ─────────────────────────────────────────────────────────────────
  if (!route.wanted) {
    // Was "…and say they can ask about their tasks or their week to see the
    // detail": an instruction, on EVERY turn, so an answer about anything else
    // closed on "by the way, your 106 open tasks…" (field 2026-09-27, a reply
    // about a conversation with someone). The offer belongs to a question
    // about the day, and only then.
    lines.push('(The full list is not included this turn. Do not bring up the To-do or the Agenda '
      + 'unless the question is about them; if it is, answer from the counts above and say they '
      + 'can ask about their tasks or their week to see the detail.)');
    lines.push('[END TODAY]');
    return {
      block: `${lines.join('\n')}\n`,
      decision: 'the question did not look like it was about the day; header only',
      detailed: false,
    };
  }

  if (todo) pushTodoDetail(lines, todo, t, now);

  if (agenda) pushAgendaDetail(lines, agenda, now);

  lines.push('[END TODAY]');
  return {
    block: `${lines.join('\n')}\n`,
    decision: `the question mentioned "${route.matched}"; full list included`,
    detailed: true,
  };
}

/** The To-do's header line: its counts, or that it could not be read. */
function pushTodoHeader(lines: string[], todo: TodoData | null): void {
  if (todo) {
    const open = countOpen(todo);
    const lists = categoriesOf(todo).length;
    lines.push(`To-do: ${open} open task${open === 1 ? '' : 's'} across ${lists} list${lists === 1 ? '' : 's'}.`);
  } else {
    // Said, not skipped: the model must be able to tell "nothing due" from
    // "I could not open it".
    lines.push('To-do: could not be read this turn.');
  }
}

/** The Agenda's header line: the next appointment, or that it could not be read. */
function pushAgendaHeader(lines: string[], agenda: AgendaData | null, now: number): void {
  if (agenda) {
    const soon = upcoming(agenda, now, 365);
    lines.push(soon.length > 0 && soon[0]
      ? `Agenda: next appointment ${stamp(soon[0].at, now)} — ${soon[0].event.title}.`
      : 'Agenda: no upcoming appointment at all.');
  } else {
    lines.push('Agenda: could not be read this turn.');
  }
}

/** The To-do's detail: what is due, then the open tasks by list, titles capped. */
function pushTodoDetail(lines: string[], todo: TodoData, t: (key: string) => string, now: number): void {
  const due = dueNow(todo, now);
  if (due.length > 0) {
    lines.push('', 'Due today or overdue:');
    for (const { task } of due) {
      lines.push(`- ${task.text} (due ${stamp(task.dueAt as number, now)})`);
    }
  }
  lines.push('', 'Open tasks, by list:');
  let any = false;
  let budget = MAX_TASK_TITLES;
  let unlisted = 0;
  for (const cat of categoriesOf(todo)) {
    // The window's count: a note is in no total (doc 170 §2).
    const open = listOf(todo, cat.key).filter(isOpenTask);
    if (open.length === 0) continue;
    any = true;
    // The COUNT always rides, even for a list whose titles no longer fit: it
    // is one short line, and without it a whole list vanishes from the answer.
    lines.push(`- ${catLabel(cat, t)} (${open.length} open):`);
    const shown = open.slice(0, Math.max(0, budget));
    budget -= shown.length;
    unlisted += open.length - shown.length;
    for (const task of shown) {
      const group = task.group ? ` [step: ${task.group}]` : '';
      lines.push(`    · ${task.text}${group}`);
    }
  }
  if (!any) lines.push('- (every list is empty of open tasks)');
  // A cut nobody is told about reads as the backlog being shorter than it is.
  if (unlisted > 0) {
    lines.push(`(${unlisted} more open task${unlisted === 1 ? '' : 's'} sit under the counts above `
      + 'and are not listed here. Ask about one list to see it in full.)');
  }
}

/** The Agenda's detail: the appointments of the window, capped. */
function pushAgendaDetail(lines: string[], agenda: AgendaData, now: number): void {
  const soon = upcoming(agenda, now, AGENDA_WINDOW_DAYS);
  lines.push('', `Appointments in the next ${AGENDA_WINDOW_DAYS} days:`);
  if (soon.length === 0) {
    lines.push(`- (none in the next ${AGENDA_WINDOW_DAYS} days)`);
  } else {
    for (const { event, at } of soon.slice(0, MAX_EVENTS)) {
      const where = event.location ? ` @ ${event.location}` : '';
      const repeats = event.recurrence ? ` [repeats ${event.recurrence.kind}]` : event.rrule ? ` [repeats ${event.rrule}]` : '';
      lines.push(`- ${stamp(at, now)} — ${event.title}${where}${repeats}`);
    }
    const cut = soon.length - Math.min(soon.length, MAX_EVENTS);
    if (cut > 0) lines.push(`- …and ${cut} more not listed here.`);
  }
}
