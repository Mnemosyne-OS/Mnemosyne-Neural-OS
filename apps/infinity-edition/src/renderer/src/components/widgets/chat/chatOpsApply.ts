// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chatOpsApply — the approved changes, and the only place they touch a file.
 *
 * Every route here already existed and is already tested: `applyTodoOps` and
 * `applyAgendaOps` (the MCP door's own arithmetic), `importTaskPlan` and
 * `importAgendaPlan` (the creation door). This module does one thing: split a
 * mixed, human-approved draft into those four calls and report, per change,
 * what the file now holds.
 *
 * 🚨 A refusal is NAMED. `applyTodoOps` reports each op separately for a
 * reason — an id can go stale between the draft and the press — and folding
 * six verdicts into "done" is how four changes out of five disappear under a
 * green sentence.
 *
 * 🚨 Nothing is written for a change the human unticked, and an empty
 * selection writes nothing at all rather than "succeeding" emptily.
 *
 * @module widgets/chat/chatOpsApply
 */
import { mutateTodos, readTodos } from '../todo/todoStore';
import { mutateAgenda } from '../agenda/agendaStore';
import { applyTodoOps, appliedCount as todoApplied, type TodoOpsOutcome } from '../todo/todoOps';
import { applyAgendaOps, appliedCount as agendaApplied, type AgendaOpsOutcome } from '../agenda/agendaOps';
import { importTaskPlan } from '../todo/todoPlan';
import { importAgendaPlan } from '../agenda/agendaPlan';
import { categoriesOf } from '../todo/todoShared';
import { opsLog } from './chatOpsLog';
import type { ProposedChange } from './chatOpsPlan';
import type { TodoOp } from '../todo/todoOps';
import type { AgendaOp } from '../agenda/agendaOps';
import type { PlannedTask } from '../todo/todoPlan';
import type { PlannedEvent } from '../agenda/agendaPlan';

/** One line of the report the dialog shows after the press. */
export interface ApplyLine {
  /** The change's key, so the dialog can put the verdict next to the line the
   *  person read — not in a summary somewhere else. */
  key: string;
  ok: boolean;
  subject: string;
  /** The door's own code (`TASK_NOT_FOUND`, `WRITE_FAILED`…). Shown raw next to
   *  the sentence: a code with no known wording is still worth more than a
   *  silence. */
  error?: string;
}

export interface ApplyReport {
  lines: ApplyLine[];
  applied: number;
  failed: number;
}

/**
 * A counting bag of names, so two changes carrying the SAME text are matched
 * once each.
 *
 * 🪤 A `Set` looked right and was not: the door writes both, the set holds one,
 * and the second line is reported as refused — a failure nobody had, invented
 * by the report itself.
 */
function bagOf(names: readonly string[]): Map<string, number> {
  const bag = new Map<string, number>();
  for (const name of names) bag.set(name, (bag.get(name) ?? 0) + 1);
  return bag;
}

/** Takes one from the bag. False when there is none left to take. */
function takeFrom(bag: Map<string, number>, name: string): boolean {
  const left = bag.get(name) ?? 0;
  if (left <= 0) return false;
  bag.set(name, left - 1);
  return true;
}

/** The list a new task goes to when the model named none. */
function defaultListKey(): string | null {
  const cats = categoriesOf(readTodos());
  return cats.length > 0 && cats[0] ? cats[0].key : null;
}

type TodoOpChange = Extract<ProposedChange, { kind: 'todoOp' }>;
type NewTaskChange = Extract<ProposedChange, { kind: 'newTask' }>;
type AgendaOpChange = Extract<ProposedChange, { kind: 'agendaOp' }>;
type NewEventChange = Extract<ProposedChange, { kind: 'newEvent' }>;
type TaskBucket = Array<{ key: string; subject: string; task: PlannedTask }>;

export async function applyChanges(
  changes: readonly ProposedChange[],
  t: (key: string) => string,
): Promise<ApplyReport> {
  const lines: ApplyLine[] = [];
  if (changes.length === 0) return { lines, applied: 0, failed: 0 };

  // ── 1. ops on what exists, To-do side ──────────────────────────────────────
  const todoOps = changes.filter((c): c is TodoOpChange => c.kind === 'todoOp');
  if (todoOps.length > 0) await applyTodoChanges(todoOps, t, lines);

  // ── 2. tasks that did not exist ────────────────────────────────────────────
  const newTasks = changes.filter((c): c is NewTaskChange => c.kind === 'newTask');
  if (newTasks.length > 0) await fileNewTasks(newTasks, t, lines);

  // ── 3. ops on appointments that exist ──────────────────────────────────────
  const agendaOps = changes.filter((c): c is AgendaOpChange => c.kind === 'agendaOp');
  if (agendaOps.length > 0) await applyAgendaChanges(agendaOps, lines);

  // ── 4. appointments that did not exist ─────────────────────────────────────
  const newEvents = changes.filter((c): c is NewEventChange => c.kind === 'newEvent');
  if (newEvents.length > 0) await fileNewEvents(newEvents, lines);

  return reportOf(lines);
}

/** Step 1: the To-do ops, one write, one verdict per op. */
async function applyTodoChanges(todoOps: TodoOpChange[], t: (key: string) => string, lines: ApplyLine[]): Promise<void> {
  const ops: TodoOp[] = todoOps.map(c => c.op);
  let outcome: TodoOpsOutcome | null = null;
  const wrote = await mutateTodos(data => {
    outcome = applyTodoOps(data, ops, t);
    return outcome.data;
  });
  const o = outcome as TodoOpsOutcome | null;
  if (!o) {
    // The mutator never ran: the store has not read the file. Nothing was
    // looked at, so there is no per-op verdict to invent.
    for (const c of todoOps) lines.push({ key: c.key, ok: false, subject: c.subject, error: 'WRITE_FAILED' });
  } else {
    const changed = todoApplied(o.results);
    // Ops that should have changed something and no write: the disk refused.
    // Reporting them as applied would tell the person about a file that does
    // not know it happened.
    const diskRefused = changed > 0 && !wrote;
    o.results.forEach((res, i) => {
      const c = todoOps[i];
      if (!c) return;
      const ok = res.ok && !diskRefused;
      lines.push({
        key: c.key, ok, subject: res.subject ?? c.subject,
        ...(ok ? {} : { error: diskRefused ? 'WRITE_FAILED' : (res.error ?? 'BAD_OP') }),
      });
    });
  }
}

/** Step 2: the new tasks, one write per destination list, in the order the lists first appear. */
async function fileNewTasks(newTasks: NewTaskChange[], t: (key: string) => string, lines: ApplyLine[]): Promise<void> {
  const byList = new Map<string, TaskBucket>();
  for (const c of newTasks) {
    const bucket = byList.get(c.list) ?? [];
    bucket.push({ key: c.key, subject: c.subject, task: c.task });
    byList.set(c.list, bucket);
  }
  for (const [list, bucket] of byList) await fileTaskBucket(list, bucket, t, lines);
}

/** One destination list of step 2: refused whole when no list exists to put it in. */
async function fileTaskBucket(list: string, bucket: TaskBucket, t: (key: string) => string, lines: ApplyLine[]): Promise<void> {
  const key = list ? null : defaultListKey();
  if (!list && !key) {
    for (const b of bucket) lines.push({ key: b.key, ok: false, subject: b.subject, error: 'LIST_NOT_FOUND' });
    return;
  }
  const result = await importTaskPlan({
    target: list ? { kind: 'name', name: list, create: true } : { kind: 'key', key: key as never },
    tasks: bucket.map(b => b.task),
    // Confirmed by the human in the chat: no triage, origin said (doc 170).
    origin: { by: 'chat' },
  }, t);
  // 🚨 Matched against the texts the door says it WROTE, not against a
  // count. `importTaskPlan` drops a line it could not use, and reading
  // "added: 2" as "the first two" attributes a success to whichever line
  // happened to be first — a verdict nobody measured.
  const written = bagOf(result.ok ? result.titles : []);
  for (const b of bucket) {
    const ok = result.ok && takeFrom(written, b.task.text);
    lines.push(ok
      ? { key: b.key, ok: true, subject: b.subject }
      : { key: b.key, ok: false, subject: b.subject, error: result.ok ? 'TEXT_EMPTY' : result.error });
  }
}

/** Step 3: the agenda ops, one write, one verdict per op. */
async function applyAgendaChanges(agendaOps: AgendaOpChange[], lines: ApplyLine[]): Promise<void> {
  const ops: AgendaOp[] = agendaOps.map(c => c.op);
  let outcome: AgendaOpsOutcome | null = null;
  const wrote = await mutateAgenda(data => {
    outcome = applyAgendaOps(data, ops);
    return outcome.data;
  });
  const o = outcome as AgendaOpsOutcome | null;
  if (!o) {
    for (const c of agendaOps) lines.push({ key: c.key, ok: false, subject: c.subject, error: 'WRITE_FAILED' });
  } else {
    const diskRefused = agendaApplied(o.results) > 0 && !wrote;
    o.results.forEach((res, i) => {
      const c = agendaOps[i];
      if (!c) return;
      const ok = res.ok && !diskRefused;
      lines.push({
        key: c.key, ok, subject: res.title ?? c.subject,
        ...(ok ? {} : { error: diskRefused ? 'WRITE_FAILED' : (res.error ?? 'BAD_OP') }),
      });
    });
  }
}

/** Step 4: the new appointments, one import. */
async function fileNewEvents(newEvents: NewEventChange[], lines: ApplyLine[]): Promise<void> {
  const events: PlannedEvent[] = newEvents.map(c => c.event);
  const result = await importAgendaPlan({ events });
  if (result.ok) {
    // 🚨 `filed` names what LANDED, and that is what each line is matched
    // against. `skipped` counts what the door refused (a date it could not
    // read) and says nothing about WHICH — so reading "added: 2" as "the
    // first two" would mark a refused appointment as filed.
    const filed = bagOf(result.filed.map(f => f.title));
    for (const c of newEvents) {
      const ok = takeFrom(filed, c.subject);
      lines.push(ok
        ? { key: c.key, ok: true, subject: c.subject }
        : { key: c.key, ok: false, subject: c.subject, error: 'BAD_START' });
    }
  } else {
    for (const c of newEvents) lines.push({ key: c.key, ok: false, subject: c.subject, error: result.error });
  }
}

/** The report, and its line in the ops log. */
function reportOf(lines: ApplyLine[]): ApplyReport {
  const applied = lines.filter(l => l.ok).length;
  // The refusals are NAMED here as well as on screen: this is the line that
  // says whether a trial that "did not work" wrote nothing, or wrote some of it.
  const refused = lines.filter(l => !l.ok);
  opsLog(`applied ${applied}/${lines.length}`
    + (refused.length > 0 ? ` — refused: ${refused.map(l => `${l.subject || '?'} (${l.error ?? 'no reason'})`).join(', ')}` : ''));
  return { lines, applied, failed: lines.length - applied };
}
