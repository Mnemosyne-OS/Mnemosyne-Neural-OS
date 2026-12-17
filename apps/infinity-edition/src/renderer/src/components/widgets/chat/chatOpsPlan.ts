// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chatOpsPlan — the instruction, and the defensive half that reads the answer.
 *
 * The model is handed the state (chatOpsState) and the request, and answers ONE
 * JSON object of proposed changes in the SAME vocabulary an external agent uses
 * over MCP: `todoOps`/`agendaOps` for what exists, a plan for what does not.
 * Nothing here writes, and nothing here is applied: the draft goes to a dialog
 * where the human reads it and presses one button (doc 96 §13's rule, which is
 * the reason the chat may propose a change at all).
 *
 * ## What this refuses before the human ever sees it
 *
 * 🚨 An id that is NOT in the state is dropped, and counted. The ops door
 * resolves a task by id and would answer `TASK_NOT_FOUND` — after approval,
 * which is the worst possible moment: the person read a sentence, agreed to it,
 * and nothing happened. A dropped proposal is honest; the dialog says how many.
 *
 * 🚨 A destructive change is MARKED, never silently mixed in. `remove` with
 * `permanent` deletes for good, and a batch where everything is pre-ticked is
 * how a deletion gets approved by someone who was agreeing to something else.
 *
 * Pure and testable without a model: data in, data out.
 *
 * @module widgets/chat/chatOpsPlan
 */
import { extractJson } from './taskPlan';
import type { KnownEvent, KnownTask, OpsState } from './chatOpsState';
import type { TodoOp } from '../todo/todoOps';
import type { AgendaOp } from '../agenda/agendaOps';
import type { PlannedTask } from '../todo/todoPlan';
import type { PlannedEvent } from '../agenda/agendaPlan';

/** Longest draft a human is asked to read in one dialog. Past this it is not a
 *  proposal, it is a migration. */
export const MAX_CHANGES = 25;
const MAX_TEXT = 300;
const MAX_TITLE = 200;

/** Which sentence the dialog puts in front of a change. One key per verb, so
 *  the wording lives in the locales and not in the parser. */
export type ChangeVerb =
  | 'complete' | 'uncomplete' | 'editTask' | 'moveTask' | 'archiveTask' | 'deleteTask'
  | 'newList' | 'editList' | 'removeList'
  | 'editEvent' | 'removeEvent'
  | 'newTask' | 'newEvent';

interface ChangeBase {
  /** Stable within one draft: the dialog's checkbox key. */
  key: string;
  verb: ChangeVerb;
  /** What it touches, named from the STATE — never from the model's phrasing. */
  subject: string;
  /** The change itself in a few words (a date, a list, a new title). Data, not
   *  a sentence: the locale supplies the sentence around it. */
  detail?: string;
  /** Gone for good if approved. The dialog does not pre-tick these. */
  destructive?: true;
}

export type ProposedChange =
  | (ChangeBase & { kind: 'todoOp'; op: TodoOp })
  | (ChangeBase & { kind: 'agendaOp'; op: AgendaOp })
  | (ChangeBase & { kind: 'newTask'; task: PlannedTask; list: string })
  | (ChangeBase & { kind: 'newEvent'; event: PlannedEvent });

export interface OpsPlanDraft {
  changes: ProposedChange[];
  /** Proposals refused here: an unknown id, an unreadable shape, past the cap.
   *  Counted because a draft that quietly shrinks reads as the model having
   *  understood less than it did. */
  dropped: number;
}

/**
 * What the ANSWERING model is told when the turn was recognised as a request
 * to change something.
 *
 * 🚨 Without it the two halves of the same turn contradict each other: the
 * reply says "I cannot modify your calendar" while a dialog proposing exactly
 * that opens underneath it. It is also deliberately careful about the other
 * direction — a model that announces the change as DONE would be describing a
 * write that has not happened and may never be approved.
 */
export const OPS_TURN_NOTICE =
  '[TODAY-ACTIONS] They just asked to CHANGE something in their To-do or their Agenda. '
  + 'A proposal is being prepared and will be shown to them for approval right after your reply. '
  + 'Say briefly what you understood they want changed. Never claim it is already done, and never '
  + 'say you are unable to change these two — you are, once they approve.';

export function buildOpsPrompt(
  state: string,
  request: string,
  uiLanguage: string,
): { systemPrompt: string; prompt: string } {
  const systemPrompt = [
    'You turn ONE request into changes to the user\'s own To-do and Agenda.',
    'You answer with ONE JSON object and nothing else: no prose, no markdown fences, no comments.',
    '',
    'Shape (every field optional, omit what you do not need):',
    '{"taskOps":[…],"eventOps":[…],"newTasks":[…],"newEvents":[…]}',
    '',
    'taskOps — change a task that ALREADY EXISTS. `task` is its id, copied exactly from the state:',
    '  {"op":"complete","task":"<id>","done":true|false}',
    '  {"op":"move","task":"<id>","list":"<existing list name>"}',
    '  {"op":"edit","task":"<id>","text":"…","dueAt":"YYYY-MM-DD HH:MM"|null,"group":"…"|null}',
    '  {"op":"remove","task":"<id>"}                 // tidied away, recoverable',
    '  {"op":"remove","task":"<id>","permanent":true} // gone for good — only if they asked for that',
    '  {"op":"list.create","name":"…"} {"op":"list.edit","list":"…","name":"…"} {"op":"list.remove","list":"…"}',
    '',
    'eventOps — change an appointment that ALREADY EXISTS. `event` is its id, copied exactly:',
    '  {"op":"edit","event":"<id>","title":"…","start":"YYYY-MM-DD HH:MM","end":"…","allDay":true|false,"location":"…"}',
    '  {"op":"remove","event":"<id>"}',
    '',
    'newTasks — tasks that do not exist yet: {"text":"…","list":"<list name>","group":"<step>"}',
    '  `list` may be an existing list or a new name; omit it to use the default list.',
    'newEvents — appointments that do not exist yet:',
    '  {"title":"…","start":"YYYY-MM-DD HH:MM","end":"…","allDay":true|false,"location":"…","recurrence":"daily|weekly|monthly|yearly"}',
    '',
    'Rules:',
    '- Only ids that appear in the state. NEVER invent one, never guess at a task that is not listed.',
    '- Only what THIS request asks for. Never tidy up, never add what was merely mentioned.',
    '- Dates: resolve "tomorrow", "thursday", "in two weeks" against the Now line of the state, and',
    '  write them out in full. No timezone suffix: it is their own clock.',
    '- A time nobody gave you for an appointment: pick nothing, use "allDay":true.',
    '- Deleting for good is only ever what they explicitly asked for; otherwise `remove` without `permanent`.',
    `- Text you write (task text, titles, list names) goes in the language of the request (interface: "${uiLanguage}").`,
    '- If the request asks for no change at all, answer {}.',
  ].join('\n');
  const prompt = `STATE:\n\n${state}\n\nREQUEST:\n\n${request}\n\nJSON:`;
  return { systemPrompt, prompt };
}

const str = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '';

/** A date as the ops door accepts it: an ISO-ish string or epoch ms. Anything
 *  else is not coerced — a fabricated date is worse than a dropped field. */
function dateish(v: unknown): string | number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const s = str(v, 40);
  return s ? s : null;
}

function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

/**
 * Reads the model's answer against the state.
 *
 * Returns `null` only when there was no JSON at all — an EMPTY draft is a
 * valid answer ("nothing to change here") and the dialog states it rather than
 * treating it as a failure.
 */
export function parseOpsPlan(text: string, state: OpsState): OpsPlanDraft | null {
  const json = extractJson(text);
  if (json === null || typeof json !== 'object' || Array.isArray(json)) return null;
  const obj = json as Record<string, unknown>;
  const draft: Draft = { changes: [], dropped: 0, n: 0 };
  // The order is the dialog's: tasks that exist, appointments that exist, then what does not exist yet.
  for (const raw of arr(obj.taskOps ?? obj.todoOps)) offer(draft, () => taskChange(raw, state));
  for (const raw of arr(obj.eventOps ?? obj.agendaOps)) offer(draft, () => eventChange(raw, state));
  for (const raw of arr(obj.newTasks ?? obj.tasks)) offer(draft, () => newTaskChange(raw));
  for (const raw of arr(obj.newEvents ?? obj.events)) offer(draft, () => newEventChange(raw));
  return { changes: draft.changes, dropped: draft.dropped };
}

/** `Omit` on each member of a union, so each kind keeps its own fields. */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
/** A change before the draft gives it its key. */
type Unkeyed = DistributiveOmit<ProposedChange, 'key'>;

interface Draft { changes: ProposedChange[]; dropped: number; n: number }

/**
 * One proposal into the draft: kept with the next key (c1, c2…) when there is
 * room and it reads, counted as dropped otherwise. `make` is pure: whether it
 * runs once the draft is full changes nothing.
 */
function offer(draft: Draft, make: () => Unkeyed | null): void {
  const change = draft.changes.length < MAX_CHANGES ? make() : null;
  if (change === null) { draft.dropped++; return; }
  draft.changes.push({ key: `c${++draft.n}`, ...change } as ProposedChange);
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';

// ── tasks that exist ─────────────────────────────────────────────────────────

/**
 * A change to a task, or to a list. 🚨 The whole reason this parser takes the
 * state: an id nobody has is a refusal the human would only discover after agreeing.
 */
function taskChange(raw: unknown, state: OpsState): Unkeyed | null {
  if (!isRecord(raw)) return null;
  const kind = str(raw.op, 20);
  if (kind === 'list.create' || kind === 'list.edit' || kind === 'list.remove') return listChange(kind, raw);
  const id = str(raw.task, 120);
  const known = state.tasks.get(id);
  if (!known) return null;
  if (kind === 'complete') return completeChange(id, known, raw);
  if (kind === 'move') return moveChange(id, known, raw);
  if (kind === 'edit') return editTaskChange(id, known, raw);
  if (kind === 'remove') return removeTaskChange(id, known, raw);
  return null;
}

function completeChange(id: string, known: KnownTask, r: Record<string, unknown>): Unkeyed | null {
  const done = r.done !== false;
  // Ticking what is already ticked changes nothing; the door would answer
  // NO_CHANGE and the human would have approved a no-op.
  if (known.done === done) return null;
  return { kind: 'todoOp', verb: done ? 'complete' : 'uncomplete', subject: known.text, op: { op: 'complete', task: id, done } };
}

function moveChange(id: string, known: KnownTask, r: Record<string, unknown>): Unkeyed | null {
  const list = str(r.list, 80);
  if (!list) return null;
  return { kind: 'todoOp', verb: 'moveTask', subject: known.text, detail: list, op: { op: 'move', task: id, list } };
}

function editTaskChange(id: string, known: KnownTask, r: Record<string, unknown>): Unkeyed | null {
  const op: TodoOp = { op: 'edit', task: id };
  const detail: string[] = [];
  const text = str(r.text, MAX_TEXT);
  if (text) { op.text = text; detail.push(text); }
  if ('dueAt' in r) {
    const due = r.dueAt === null ? null : dateish(r.dueAt);
    if (due !== null || r.dueAt === null) { op.dueAt = due; detail.push(due === null ? '—' : String(due)); }
  }
  if ('group' in r) op.group = (r.group === null ? null : str(r.group, 80)) || null;
  if ('description' in r) op.description = (r.description === null ? null : str(r.description, 4000)) || null;
  // An edit that sets nothing is not a change.
  if (op.text === undefined && op.dueAt === undefined && op.group === undefined && op.description === undefined) return null;
  return { kind: 'todoOp', verb: 'editTask', subject: known.text, ...(detail.length ? { detail: detail.join(' · ') } : {}), op };
}

function removeTaskChange(id: string, known: KnownTask, r: Record<string, unknown>): Unkeyed {
  const permanent = r.permanent === true;
  return {
    kind: 'todoOp', verb: permanent ? 'deleteTask' : 'archiveTask',
    subject: known.text, ...(permanent ? { destructive: true as const } : {}),
    op: permanent ? { op: 'remove', task: id, permanent: true } : { op: 'remove', task: id },
  };
}

/** A list made, renamed or removed: named by the model, no id to check. */
function listChange(kind: 'list.create' | 'list.edit' | 'list.remove', r: Record<string, unknown>): Unkeyed | null {
  if (kind === 'list.create') {
    const name = str(r.name, 80);
    return name ? { kind: 'todoOp', verb: 'newList', subject: name, op: { op: 'list.create', name } } : null;
  }
  const list = str(r.list, 80);
  if (kind === 'list.edit') {
    const name = str(r.name, 80);
    return list && name ? { kind: 'todoOp', verb: 'editList', subject: list, detail: name, op: { op: 'list.edit', list, name } } : null;
  }
  return list ? { kind: 'todoOp', verb: 'removeList', subject: list, destructive: true, op: { op: 'list.remove', list } } : null;
}

// ── appointments that exist ──────────────────────────────────────────────────

function eventChange(raw: unknown, state: OpsState): Unkeyed | null {
  if (!isRecord(raw)) return null;
  const kind = str(raw.op, 20);
  const id = str(raw.event, 120);
  const known = state.events.get(id);
  if (!known) return null;
  // An appointment has no archive: removing one IS deleting it.
  if (kind === 'remove') return { kind: 'agendaOp', verb: 'removeEvent', subject: known.title, destructive: true, op: { op: 'remove', event: id } };
  if (kind === 'edit') return editEventChange(id, known, raw);
  return null;
}

function editEventChange(id: string, known: KnownEvent, r: Record<string, unknown>): Unkeyed | null {
  const op: AgendaOp = { op: 'edit', event: id };
  const detail: string[] = [];
  const title = str(r.title, MAX_TITLE);
  if (title) { op.title = title; detail.push(title); }
  const start = dateish(r.start);
  if (start !== null) { op.start = start; detail.push(String(start)); }
  if ('end' in r) op.end = r.end === null ? null : dateish(r.end);
  if (typeof r.allDay === 'boolean') op.allDay = r.allDay;
  if ('location' in r) op.location = (r.location === null ? null : str(r.location, 200)) || null;
  if (op.title === undefined && op.start === undefined && op.end === undefined
    && op.allDay === undefined && op.location === undefined) return null;
  return { kind: 'agendaOp', verb: 'editEvent', subject: known.title, ...(detail.length ? { detail: detail.join(' · ') } : {}), op };
}

// ── what does not exist yet ──────────────────────────────────────────────────

/** A new task: a bare string, or `{ text, list?, group? }`. */
function newTaskChange(raw: unknown): Unkeyed | null {
  const text = typeof raw === 'string'
    ? str(raw, MAX_TEXT)
    : str((raw as Record<string, unknown> | null)?.text, MAX_TEXT);
  if (!text) return null;
  const r = (typeof raw === 'object' && raw ? raw : {}) as Record<string, unknown>;
  const list = str(r.list, 80);
  const group = str(r.group, 80);
  return { kind: 'newTask', verb: 'newTask', subject: text, ...(list ? { detail: list } : {}), task: { text, ...(group ? { group } : {}) }, list };
}

/**
 * A new appointment. No title or no start is not an appointment: the door would
 * refuse it and the human would have approved a line that never became anything.
 */
function newEventChange(raw: unknown): Unkeyed | null {
  if (!isRecord(raw)) return null;
  const title = str(raw.title, MAX_TITLE);
  const start = dateish(raw.start);
  if (!title || start === null) return null;
  const event: PlannedEvent = { title, start };
  const end = dateish(raw.end);
  if (end !== null) event.end = end;
  if (raw.allDay === true) event.allDay = true;
  const location = str(raw.location, 200);
  if (location) event.location = location;
  const recurrence = str(raw.recurrence, 20);
  if (recurrence && recurrence !== 'none') event.recurrence = recurrence as PlannedEvent['recurrence'];
  return { kind: 'newEvent', verb: 'newEvent', subject: title, detail: String(start), event };
}
