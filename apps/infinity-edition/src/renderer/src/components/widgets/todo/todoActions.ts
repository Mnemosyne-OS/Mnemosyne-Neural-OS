// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoActions — every change a human can make to a task, written once.
 *
 * The widget and the cards on the canvas do the same things (check off, snooze,
 * unpin, retune an alarm) from two different places. Without this file each
 * would grow its own copy, and the copies would disagree about the small parts
 * — whether checking off records a streak, whether unpinning stops the ring.
 *
 * Everything here goes through {@link mutateTodos}, which refuses to write
 * before the file has been read.
 */
import {
  recordCompletion, emptyStats, catKeys, listOf, withList, categoriesOf, allTasks, findCategory,
  isBuiltinKey, newCatKey, catColorAt, forArchive, humanTouch, isNote, cleanAttachmentPath,
  newAttachmentId, attachmentPathKey, MAX_ATTACHMENTS,
  type Task, type TodoData, type TabKey, type TaskPin, type TaskAlarm,
  type TodoCategory, type TaskStatus, type TaskPriority, type TaskOrigin, type AttachmentKind,
} from './todoShared';
import { mutateTodos, patchTask, readTodos } from './todoStore';
import { markFired, snooze as snoozeAlarm, rearm } from './todoAlarm';
import { acknowledgeRing } from './todoRingAck';
import { readPinOnDone, enqueuePinOffer, dropPinOffersFor } from './todoPinOffer';
import { makeCheer, emitCheer } from './todoCheer';
import { stageClearAfter, recordClear } from './todoStage';
import { readConfirmDone, askDone, locate, pushUndo, type UndoItem } from './todoUndo';
import { gateAdd, withCapAfterAdd, withCapSettings, withPickSettings, type CapState } from './todoAssist';
import type { TodoAssistCap, TodoAssistPick } from './todoShared';

/**
 * The person's cap refused an add (doc 221 §3). Kept so the window can say it
 * on screen: a press that does nothing and says nothing reads as a broken
 * button. Listeners are called once per refusal.
 */
type CapListener = (state: CapState) => void;
const capListeners = new Set<CapListener>();

export function onCapRefused(fn: CapListener): () => void {
  capListeners.add(fn);
  return () => { capListeners.delete(fn); };
}

function announceCapRefused(state: CapState): void {
  for (const fn of capListeners) {
    try { fn(state); } catch (err) { console.error('[Todo] cap listener failed:', err); }
  }
}

/** Outcome of an add that may meet the cap. */
export type AddOutcome = 'ok' | 'cap' | 'failed';

/**
 * Runs an add through the cap inside the write itself, so the count it judges
 * is the file it writes. `adding` = open tasks the change creates.
 */
async function gatedMutate(adding: number, fn: (data: TodoData) => TodoData): Promise<AddOutcome> {
  let refused: CapState | null = null;
  const wrote = await mutateTodos(data => {
    const gate = gateAdd(data, adding);
    if (!gate.ok) { refused = gate.state; return data; }
    const next = fn(data);
    // Only an add that counted moves the lock: a note or a done task coming
    // back must not reopen a backlog locked until it is drained (doc 221 §3).
    return next === data || adding <= 0 ? next : withCapAfterAdd(next);
  });
  if (refused) { announceCapRefused(refused); return 'cap'; }
  return wrote ? 'ok' : 'failed';
}

/** Where a freshly pinned card lands when the human did not aim: a readable
 *  spot near the top-left of the CURRENT view, staggered so a second pin does
 *  not hide the first. */
function defaultPinSpot(index: number, place: (r: { x: number; y: number; w: number; h: number }) => { x: number; y: number }): { x: number; y: number } {
  const base = place({ x: 40, y: 90, w: 260, h: 150 });
  const k = index % 6;
  return { x: base.x + k * 28, y: base.y + k * 28 };
}

export function findTask(data: TodoData, taskId: string): { tab: TabKey; task: Task } | null {
  for (const tab of catKeys(data)) {
    const task = listOf(data, tab).find(t => t.id === taskId);
    if (task) return { tab, task };
  }
  return null;
}

export function countPinned(data: TodoData): number {
  return catKeys(data).reduce((n, tab) => n + listOf(data, tab).filter(t => t.pin).length, 0);
}

/**
 * Checks a task off, or back on.
 *
 * Only the off → ON direction counts: it records the completion in the tally and
 * fires the celebration. Un-checking does NOT decrement — a tally of things you
 * have finished is a history, and history does not run backwards because you
 * reopened a task. (It also stops the number flickering when a checkbox is
 * double-clicked.)
 *
 * A PINNED task also settles what happens to its card, per the standing choice
 * (see todoPinOffer): taken off the board here, left alone, or asked about. The
 * question is asked from this one place because every surface that can check a
 * task off goes through here.
 *
 * A tick from a HUMAN surface asks first (todoUndo) unless the person
 * said not to, and every tick that lands can be taken back (todoUndo). Agent
 * and voice callers pass `confirm: false`: they already named the task.
 */
export async function toggleComplete(
  taskId: string,
  opts: { at?: { x: number; y: number }; celebrate?: boolean; confirm?: boolean } = {},
): Promise<void> {
  const asked = findTask(readTodos(), taskId);
  if (!asked) return;
  // A note is not something to tick (doc 170 §1); its card has no box either.
  if (isNote(asked.task)) return;
  if (!asked.task.completed && opts.confirm !== false && readConfirmDone()) {
    if (!(await askDone(taskId, asked.task.text))) return;
  }
  // Re-read after the question: the file may have moved while it was open.
  const now = Date.now();
  const tick = planTick(taskId);
  if (!tick) return;
  const { becomingDone } = tick;

  // Finishing a task is an answer to its ring, and the most complete one there
  // is: the alarm is disarmed below, but the ALERT is a separate thing that only
  // a human ends (see todoRingAck). Without this the banner would sit there
  // against a task that is already done, and the person would have to dismiss
  // what they just finished.
  if (becomingDone) acknowledgeRing(taskId);

  // Reopening a task answers any question still on screen about its card: the
  // task is not finished any more, so there is nothing to tidy away.
  if (!becomingDone) dropPinOffersFor(taskId);

  const written = await mutateTodos(data => tickedFile(data, taskId, tick, now));
  afterTick(taskId, tick, written, now, opts);
}

/** What one tick decided BEFORE its write, from the file as it is. */
type TickPlan = Exclude<ReturnType<typeof planTick>, null>;

/** The tick, read off the file as it is now; null when the task is gone or is a note. */
function planTick(taskId: string) {
  const found = findTask(readTodos(), taskId);
  if (!found || isNote(found.task)) return null;
  const becomingDone = !found.task.completed;
  const before = becomingDone ? locate(readTodos(), taskId) : null;
  const wasPinned = !!found.task.pin;
  // Decided BEFORE the write, from the file as it is: whether this tick empties
  // the list. It changes what the same mutation records and what the cheer
  // carries, and asking afterwards would find a list that is already clear.
  const stage = becomingDone ? stageClearAfter(readTodos(), found.tab, taskId) : { cleared: false, total: 0 };
  const stageInfo = stage.cleared
    ? { listKey: found.tab, color: findCategory(readTodos(), found.tab)?.color ?? 'var(--accent)', count: stage.total }
    : undefined;
  // Read once, before the write: the answer decides what this same mutation
  // does to the pin, so asking afterwards would unpin in a second write.
  const onDone = becomingDone && wasPinned ? readPinOnDone() : 'never';
  const unpinNow = onDone === 'always';
  return { found, becomingDone, before, wasPinned, stage, stageInfo, onDone, unpinNow };
}

/** The file with the tick written: the task, its alarm, and the tally. */
function tickedFile(data: TodoData, taskId: string, tick: TickPlan, now: number): TodoData {
  const { becomingDone, unpinNow, stage } = tick;
  const next = patchTask(data, taskId, task => ({
    ...humanTouch(task, now),
    completed: becomingDone,
    ...(becomingDone ? { completedAt: now } : {}),
    ...(unpinNow ? { pin: undefined } : {}),
    // A finished task must not keep ringing. The alarm is kept, disarmed:
    // reopening the task re-arms it rather than losing the cadence.
    ...(becomingDone && task.alarm
      ? { alarm: { ...task.alarm, snoozedUntil: null, lastFiredAt: now } }
      : {}),
    ...(!becomingDone && task.alarm ? { alarm: rearm(task.alarm, now) } : {}),
  }));
  if (next === data) return data;
  if (!becomingDone) return next;
  const stats = recordCompletion(next.stats ?? emptyStats(), now);
  // One more list at zero, recorded in the same write as the completion.
  return { ...next, stats: stage.cleared ? recordClear(stats) : stats };
}

/** After the write: the undo, the cheer, the question about the card. */
function afterTick(
  taskId: string,
  tick: TickPlan,
  written: boolean,
  now: number,
  opts: { at?: { x: number; y: number }; celebrate?: boolean },
): void {
  const { found, becomingDone, before, wasPinned, stageInfo, onDone } = tick;
  if (written && before) {
    pushUndo('complete', [{ taskId, tab: before.tab, index: before.index, prev: before.task }], now);
  }

  if (becomingDone && opts.celebrate !== false) {
    emitCheer(makeCheer(found.task.text, opts.at, Math.random, stageInfo));
  }
  // Asked AFTER the write, so the dialog can never be answered against a task
  // whose completion did not land.
  if (becomingDone && wasPinned && onDone === 'ask') {
    enqueuePinOffer(taskId, found.task.text);
  }
}

/** How many cards on the board belong to a task that is already finished. */
export function countCompletedPins(data: TodoData): number {
  return catKeys(data).reduce(
    (n, tab) => n + listOf(data, tab).filter(t => t.completed && t.pin).length,
    0,
  );
}

/**
 * Takes the card off every task that is ALREADY finished.
 *
 * 🚨 The standing choice only ever spoke about the NEXT completion, which is
 * not what "remove the card when it is done" reads as: the cards a person is
 * looking at were finished before they set it, and nothing happened to them.
 * So the choice is applied to the board as well as to the future, and the
 * manager offers the same sweep on its own for anyone who does not want the
 * standing choice at all.
 *
 * Nothing is deleted: the tasks, their text and their reminders are untouched,
 * and pinning one again puts its card back.
 */
export function unpinCompleted(): Promise<boolean> {
  // Questions still on screen about these cards are answered by the sweep, so
  // they go first — and outside the mutation, which stays a pure fold.
  for (const { task } of allTasks(readTodos())) {
    if (task.completed && task.pin) dropPinOffersFor(task.id);
  }
  return mutateTodos(data => {
    let touched = false;
    let next = data;
    for (const tab of catKeys(data)) {
      const list = listOf(data, tab);
      if (!list.some(t => t.completed && t.pin)) continue;
      next = withList(next, tab, list.map(task => {
        if (!task.completed || !task.pin) return task;
        const { pin: _dropped, ...rest } = task;
        return rest;
      }));
      touched = true;
    }
    return touched ? next : data;
  });
}

export function setPin(taskId: string, pin: TaskPin | null): Promise<boolean> {
  // Taking the card off by hand answers the question about that card, wherever
  // it was asked from.
  if (!pin) dropPinOffersFor(taskId);
  return mutateTodos(data => patchTask(data, taskId, task => {
    if (!pin) {
      if (!task.pin) return task;
      const { pin: _dropped, ...rest } = task;
      return rest;
    }
    // Putting a task on the board is looking at it: it leaves « À trier ».
    return task.triage ? { ...humanTouch(task, Date.now()), pin } : { ...task, pin };
  }));
}

/**
 * Pins a task, at the given world point or at a readable default.
 *
 * `place` is injected rather than imported so this module stays free of the
 * canvas (it is imported by the widget, which must not pull the plane in).
 */
export function pinTask(
  taskId: string,
  place: (r: { x: number; y: number; w: number; h: number }) => { x: number; y: number },
  at?: { x: number; y: number },
): Promise<boolean> {
  const data = readTodos();
  const spot = at ?? defaultPinSpot(countPinned(data), place);
  return setPin(taskId, { x: spot.x, y: spot.y, scale: 1, rot: 0, locked: false });
}

export function patchPin(taskId: string, patch: Partial<TaskPin>): Promise<boolean> {
  return mutateTodos(data => patchTask(data, taskId, task => {
    if (!task.pin) return task;
    // A frozen card refuses geometry, and accepts its own unfreeze — the same
    // contract every ornament on this plane already has.
    const frozen = task.pin.locked && patch.locked === undefined;
    if (frozen) return task;
    return { ...task, pin: { ...task.pin, ...patch } };
  }));
}

export function setAlarm(taskId: string, alarm: TaskAlarm | null): Promise<boolean> {
  // Retuning, switching off or removing an alarm all mean the same thing about
  // the ring happening right now: the person has seen it. Without this the
  // engine would keep the alert up against a schedule that no longer exists.
  acknowledgeRing(taskId);
  return mutateTodos(data => patchTask(data, taskId, task => {
    if (!alarm) {
      if (!task.alarm) return task;
      const { alarm: _dropped, ...rest } = task;
      return rest;
    }
    return { ...humanTouch(task, Date.now()), alarm };
  }));
}

/** Records that the ring was delivered, so the cadence counts from here. */
export function markAlarmFired(taskId: string, now: number): Promise<boolean> {
  return mutateTodos(data => patchTask(data, taskId, task =>
    task.alarm ? { ...task, alarm: markFired(task.alarm, now) } : task));
}

export function snoozeTask(taskId: string, minutes: number): Promise<boolean> {
  const now = Date.now();
  acknowledgeRing(taskId);
  return mutateTodos(data => patchTask(data, taskId, task =>
    task.alarm ? { ...task, alarm: snoozeAlarm(task.alarm, minutes, now) } : task));
}

/** "Not now" — silences this ring and waits out a full interval, no snooze. */
export function dismissRing(taskId: string): Promise<boolean> {
  const now = Date.now();
  acknowledgeRing(taskId);
  return mutateTodos(data => patchTask(data, taskId, task =>
    task.alarm ? { ...task, alarm: markFired(task.alarm, now) } : task));
}

export async function addTask(...args: Parameters<typeof addTaskChecked>): Promise<boolean> {
  return (await addTaskChecked(...args)) === 'ok';
}

/** {@link addTask}, saying WHY nothing was written: the cap, or the store. */
export function addTaskChecked(
  tab: TabKey,
  fields: {
    text: string; description?: string; color?: string; group?: string; dueAt?: number;
    status?: TaskStatus; priority?: TaskPriority; kind?: 'note';
    /** Who is adding it. Default: the human typing in the widget. */
    origin?: TaskOrigin;
    /** Waits in « À trier » (a voice, which may have misheard). */
    triage?: boolean;
  },
): Promise<AddOutcome> {
  const text = fields.text.trim();
  if (!text) return Promise.resolve('failed');
  const now = Date.now();
  const task: Task = {
    id: `${tab}-${now}-${Math.random().toString(36).slice(2, 7)}`,
    text,
    completed: false,
    createdAt: now,
    origin: fields.origin ?? { by: 'human' },
    ...(fields.description?.trim() ? { description: fields.description.trim() } : {}),
    ...(fields.color ? { color: fields.color } : {}),
    ...(fields.group?.trim() ? { group: fields.group.trim() } : {}),
    ...(Number.isFinite(fields.dueAt) ? { dueAt: fields.dueAt } : {}),
    ...(fields.status && fields.kind !== 'note' ? { status: fields.status } : {}),
    ...(fields.priority ? { priority: fields.priority } : {}),
    ...(fields.kind === 'note' ? { kind: 'note' as const } : {}),
    ...(fields.triage === true && fields.kind !== 'note' ? { triage: true as const } : {}),
  };
  return gatedMutate(fields.kind === 'note' ? 0 : 1, data => withList(data, tab, [...listOf(data, tab), task]));
}


/** Sets or clears a task's due date. Used by the Agenda widget's "add a prep
 *  task" flow and by editing a due date from either widget — the field lives
 *  on the task (todoShared), so both surfaces read the same value. */
export function setDueDate(taskId: string, dueAt: number | null): Promise<boolean> {
  return mutateTodos(data => patchTask(data, taskId, task => {
    if (dueAt === null) {
      if (task.dueAt === undefined) return task;
      const { dueAt: _dropped, ...rest } = task;
      return rest;
    }
    return { ...humanTouch(task, Date.now()), dueAt };
  }));
}

/**
 * Puts a task off to `dueAt` (its alert dragged onto a day of the Agenda): the
 * due date moves there, the ring in flight is answered, and the reminder stays
 * quiet until that instant. A date already past only answers the ring.
 */
export function rescheduleTask(taskId: string, dueAt: number): Promise<boolean> {
  if (!Number.isFinite(dueAt)) return Promise.resolve(false);
  const now = Date.now();
  acknowledgeRing(taskId);
  return mutateTodos(data => patchTask(data, taskId, task => {
    const minutes = (dueAt - now) / 60_000;
    const next: Task = { ...humanTouch(task, now), dueAt };
    if (task.alarm) next.alarm = minutes > 0 ? snoozeAlarm(task.alarm, minutes, now) : markFired(task.alarm, now);
    return next;
  }));
}

export function editTask(
  taskId: string,
  fields: { text: string; description?: string; color?: string; group?: string | null },
): Promise<boolean> {
  const text = fields.text.trim();
  if (!text) return Promise.resolve(false);
  const now = Date.now();
  return mutateTodos(data => patchTask(data, taskId, task => {
    const description = fields.description?.trim();
    const { description: _d, color: _c, ...rest } = humanTouch(task, now);
    const group = fields.group === undefined ? task.group : (fields.group?.trim() || undefined);
    const { group: _g, ...base } = rest;
    return {
      ...base,
      text,
      ...(description ? { description } : {}),
      ...(fields.color ? { color: fields.color } : {}),
      ...(group ? { group } : {}),
    };
  }));
}

/** Everything the detail editor can change, saved as ONE write. */
export interface TaskFields {
  text: string;
  description: string;
  color: string;
  /** The step; '' = none. */
  group: string;
  status: TaskStatus | null;
  priority: TaskPriority | null;
  /** Epoch ms, or null for no due date. */
  dueAt: number | null;
  note: boolean;
}

/**
 * Saves the detail editor: one write for every field, so a save that lands
 * half (the text, not the status) is not a state the file can be in.
 *
 * A note keeps no status and no completion — the same rule as {@link setNote}.
 */
export function updateTaskFields(taskId: string, fields: TaskFields): Promise<boolean> {
  const text = fields.text.trim();
  if (!text) return Promise.resolve(false);
  const now = Date.now();
  return mutateTodos(data => patchTask(data, taskId, task => {
    const {
      description: _d, color: _c, group: _g, status: _s, priority: _p, dueAt: _due, kind: _k,
      ...rest
    } = humanTouch(task, now);
    const description = fields.description.trim();
    const group = fields.group.trim();
    const next: Task = {
      ...rest,
      text,
      ...(description ? { description } : {}),
      ...(fields.color ? { color: fields.color } : {}),
      ...(group ? { group } : {}),
      ...(fields.priority ? { priority: fields.priority } : {}),
      ...(fields.dueAt !== null && Number.isFinite(fields.dueAt) ? { dueAt: fields.dueAt } : {}),
    };
    if (fields.note) {
      const { completedAt: _done, ...plain } = next;
      return { ...plain, kind: 'note', completed: false };
    }
    return fields.status ? { ...next, status: fields.status } : next;
  }));
}

/** Where its work stands; null = back to « to do ». A note has no status. */
export function setStatus(taskId: string, status: TaskStatus | null): Promise<boolean> {
  const now = Date.now();
  return mutateTodos(data => patchTask(data, taskId, task => {
    if (isNote(task) || (task.status ?? null) === status) return task.triage ? humanTouch(task, now) : task;
    const { status: _s, ...rest } = humanTouch(task, now);
    return status ? { ...rest, status } : rest;
  }));
}

/**
 * Turns a task into a note, or a note back into a task.
 *
 * A note keeps no completion and no status: it is neither done nor to do, and
 * a ticked note would sit in the « done » count of a list where notes count
 * for nothing.
 */
export function setNote(taskId: string, note: boolean): Promise<boolean> {
  const now = Date.now();
  return mutateTodos(data => patchTask(data, taskId, task => {
    if (isNote(task) === note) return task;
    if (!note) {
      const { kind: _k, ...rest } = humanTouch(task, now);
      return rest;
    }
    const { status: _s, completedAt: _c, ...rest } = humanTouch(task, now);
    return { ...rest, kind: 'note', completed: false };
  }));
}

/**
 * « Still relevant »: the human looked at this task and keeps it as it is. It
 * leaves « À trier », and an asleep task's clock starts again — the review of
 * old tasks is a decision on each one, and « keep » is one of the answers.
 */
export function keepTask(taskId: string): Promise<boolean> {
  const now = Date.now();
  return mutateTodos(data => patchTask(data, taskId, task => humanTouch(task, now)));
}

/** Keeps every task still waiting in a list (or in every list), in one write. */
export function acceptAllTriage(tab?: TabKey): Promise<boolean> {
  const now = Date.now();
  return mutateTodos(data => {
    let next = data;
    let touched = false;
    for (const key of catKeys(data)) {
      if (tab !== undefined && key !== tab) continue;
      const list = listOf(data, key);
      if (!list.some(t => t.triage)) continue;
      next = withList(next, key, list.map(t => (t.triage ? humanTouch(t, now) : t)));
      touched = true;
    }
    return touched ? next : data;
  });
}

/**
 * Sets a task aside unfinished, on purpose — GitHub's « closed as not
 * planned ». It goes to the archive marked as such, never deleted: one press
 * there puts it back.
 */
export function dropTask(taskId: string): Promise<boolean> {
  const now = Date.now();
  dropPinOffersFor(taskId);
  acknowledgeRing(taskId);
  return mutateTodos(data => {
    const found = findTask(data, taskId);
    if (!found) return data;
    const next = withList(data, found.tab, listOf(data, found.tab).filter(t => t.id !== taskId));
    return { ...next, archive: [forArchive(found.task, found.tab, now, 'dropped'), ...(data.archive ?? [])] };
  });
}

/** What attaching came to: written, or the reason the screen names (todo.board.att.result.*). */
export type AttachResult = 'ok' | 'duplicate' | 'full' | 'badPath' | 'noTask' | 'failed';

/**
 * Attaches a file or a folder the HUMAN picked or dropped.
 *
 * Only the path is written. Whether the file is still there, and whether the
 * app may read it, is answered when someone opens it (doc 170 §5).
 */
export async function addAttachment(
  taskId: string,
  att: { path: string; kind: AttachmentKind; label?: string },
): Promise<AttachResult> {
  const path = cleanAttachmentPath(att.path);
  if (!path) return 'badPath';
  const current = findTask(readTodos(), taskId);
  if (!current) return 'noTask';
  const list = current.task.attachments ?? [];
  if (list.some(a => attachmentPathKey(a.path) === attachmentPathKey(path))) return 'duplicate';
  if (list.length >= MAX_ATTACHMENTS) return 'full';
  const now = Date.now();
  const ok = await mutateTodos(data => patchTask(data, taskId, task => ({
    ...humanTouch(task, now),
    attachments: [...(task.attachments ?? []), {
      id: newAttachmentId(), kind: att.kind, path,
      ...(att.label?.trim() ? { label: att.label.trim().slice(0, 120) } : {}),
      addedBy: 'human' as const, addedAt: now,
    }],
  })));
  return ok ? 'ok' : 'failed';
}

/** Takes an attachment off the task. The file on disk is never touched. */
export function removeAttachment(taskId: string, attachmentId: string): Promise<boolean> {
  const now = Date.now();
  return mutateTodos(data => patchTask(data, taskId, task => {
    const list = task.attachments ?? [];
    const kept = list.filter(a => a.id !== attachmentId);
    if (kept.length === list.length) return task;
    const { attachments: _all, ...rest } = humanTouch(task, now);
    return kept.length ? { ...rest, attachments: kept } : rest;
  }));
}

export function deleteTask(taskId: string): Promise<boolean> {
  dropPinOffersFor(taskId);
  // Deleting a ringing task answers its ring, like every other answer does:
  // the sound stops now, not at the next tick (doc 96, verification pass).
  acknowledgeRing(taskId);
  return mutateTodos(data => {
    let touched = false;
    let next = data;
    for (const tab of catKeys(data)) {
      const list = listOf(data, tab);
      const kept = list.filter(t => t.id !== taskId);
      if (kept.length !== list.length) { next = withList(next, tab, kept); touched = true; }
    }
    return touched ? next : data;
  });
}

/**
 * Copies a task next to the original.
 *
 * The copy is deliberately BARE: same text, description and colour, but no pin,
 * no alarm and no completion. Duplicating a pinned task would drop a second
 * identical card on the canvas, and duplicating a ringing one would double the
 * alarm — neither is what "make me another one of these" means.
 */
export async function duplicateTask(taskId: string): Promise<boolean> {
  const now = Date.now();
  const src = findTask(readTodos(), taskId)?.task;
  const adding = src && !isNote(src) ? 1 : 0;
  return (await gatedMutate(adding, data => {
    const found = findTask(data, taskId);
    if (!found) return data;
    const src = found.task;
    // A copy is a new task: its own number (ensureNumbers), its own origin.
    const copy: Task = {
      id: `${found.tab}-${now}-${Math.random().toString(36).slice(2, 7)}`,
      text: src.text,
      completed: false,
      createdAt: now,
      origin: { by: 'human' },
      ...(src.description ? { description: src.description } : {}),
      ...(src.color ? { color: src.color } : {}),
      ...(src.group ? { group: src.group } : {}),
      ...(src.kind ? { kind: src.kind } : {}),
      ...(src.priority ? { priority: src.priority } : {}),
    };
    const list = listOf(data, found.tab);
    const at = list.findIndex(t => t.id === taskId);
    const next = list.slice();
    next.splice(at + 1, 0, copy);
    return withList(data, found.tab, next);
  })) === 'ok';
}

/** Moves a task to another list, keeping its pin, its alarm and its id. */
export function moveTask(taskId: string, to: TabKey): Promise<boolean> {
  return mutateTodos(data => {
    const found = findTask(data, taskId);
    if (!found || found.tab === to) return data;
    // A destination that is not a list any more would swallow the task into a
    // key nothing renders.
    if (!catKeys(data).includes(to)) return data;
    const without = withList(data, found.tab, listOf(data, found.tab).filter(t => t.id !== taskId));
    return withList(without, to, [...listOf(without, to), humanTouch(found.task, Date.now())]);
  });
}

/** Moves a task one slot up or down inside its own list. */
export function reorderTask(taskId: string, dir: -1 | 1): Promise<boolean> {
  return mutateTodos(data => {
    const found = findTask(data, taskId);
    if (!found) return data;
    const list = listOf(data, found.tab);
    const from = list.findIndex(t => t.id === taskId);
    const to = from + dir;
    if (from < 0 || to < 0 || to >= list.length) return data;
    const copy = list.slice();
    const [moved] = copy.splice(from, 1);
    if (!moved) return data;
    copy.splice(to, 0, moved);
    return withList(data, found.tab, copy);
  });
}

/** Same tasks, same order? Used to refuse a drop that changed nothing. */
function sameOrder(a: Task[], b: Task[]): boolean {
  return a.length === b.length && a.every((task, i) => task.id === b[i]?.id);
}

/**
 * Drops a task in the gap next to another one — the drag gesture's action.
 *
 * It is expressed against a NEIGHBOUR rather than an index because the list on
 * screen may be filtered ("hide done"): an index counted from what is visible
 * would land somewhere else entirely in the list that is stored. The row the
 * pointer was over is the one thing both views agree on.
 *
 * A drop that changes nothing writes nothing.
 */
export function moveTaskNear(
  taskId: string,
  anchorId: string,
  before: boolean,
): Promise<boolean> {
  return mutateTodos(data => {
    if (taskId === anchorId) return data;
    const src = findTask(data, taskId);
    const dst = findTask(data, anchorId);
    if (!src || !dst) return data;

    const without = withList(
      data, src.tab,
      listOf(data, src.tab).filter(t => t.id !== taskId),
    );
    const target = listOf(without, dst.tab).slice();
    const at = target.findIndex(t => t.id === anchorId);
    if (at < 0) return data;
    // Filing it into another list is a decision about it; a reorder in place is not.
    target.splice(before ? at : at + 1, 0, src.tab === dst.tab ? src.task : humanTouch(src.task, Date.now()));
    if (src.tab === dst.tab && sameOrder(listOf(data, dst.tab), target)) return data;
    return withList(without, dst.tab, target);
  });
}

/**
 * Pulls every pinned card back inside a viewport of `viewW × viewH`.
 *
 * Called when the endless canvas is switched off, exactly as the ornaments are:
 * a card parked at x = 3000 would otherwise be stranded on a plane that no
 * longer pans, with no way to reach it — including its own unpin button.
 *
 * A FROZEN card is reclaimed too. The freeze protects against edits (drag,
 * resize, tilt); this is a rescue at a mode transition, and the same exception
 * useOrnaments makes for the same reason.
 */
export function reclaimTodoPins(viewW: number, viewH: number): Promise<boolean> {
  if (!viewW || !viewH) return Promise.resolve(false);
  const clampX = (x: number) => Math.max(8, Math.min(viewW - 170, x));
  const clampY = (y: number) => Math.max(8, Math.min(viewH - 80, y));
  return mutateTodos(data => {
    let anyMoved = false;
    let next = data;
    for (const tab of catKeys(data)) {
      let tabMoved = false;
      const list = listOf(data, tab).map(task => {
        if (!task.pin) return task;
        const x = clampX(task.pin.x);
        const y = clampY(task.pin.y);
        if (x === task.pin.x && y === task.pin.y) return task;
        tabMoved = true;
        return { ...task, pin: { ...task.pin, x, y } };
      });
      // Per list, not cumulative: a second list handed a fresh array it did not
      // need would lose its identity and re-render every card in it.
      if (tabMoved) { next = withList(next, tab, list); anyMoved = true; }
    }
    return anyMoved ? next : data;
  });
}

// ── The archive ──────────────────────────────────────────────────────────────
//
// 🚨 TIDYING UP IS NOT DELETING. The old "clear the finished ones" button threw
// them away, so the only way to keep a record of a week's work was to leave the
// list cluttered. Archiving moves them to a history that can be read, restored
// from, and emptied on purpose — deleting is still available, but it is now a
// separate gesture the person takes one item at a time.

/** Strips what an archived task must not keep: its card. The reminder is left
 *  as data (nothing off the lists is ever looked at by the alarm engine), so a
 *  restored task comes back with the cadence it had. */
/**
 * Moves every finished task of one list into the archive, newest first.
 *
 * Returns false when there were none — the caller then knows nothing was
 * written and can say so instead of flashing a "saved" badge at a no-op.
 */
export async function archiveCompleted(tab: TabKey): Promise<boolean> {
  const now = Date.now();
  const items: UndoItem[] = listOf(readTodos(), tab)
    .map((task, index) => ({ taskId: task.id, tab, index, prev: task }))
    .filter(i => i.prev.completed);
  const written = await mutateTodos(data => {
    const list = listOf(data, tab);
    const done = list.filter(t => t.completed);
    if (done.length === 0) return data;
    for (const task of done) dropPinOffersFor(task.id);
    const next = withList(data, tab, list.filter(t => !t.completed));
    return {
      ...next,
      archive: [
        ...done.map(task => forArchive(task, tab, now)).reverse(),
        ...(data.archive ?? []),
      ],
    };
  });
  if (written) pushUndo('archive', items, now);
  return written;
}

/** Moves ONE task to the archive, finished or not. */
export async function archiveTask(taskId: string): Promise<boolean> {
  const now = Date.now();
  dropPinOffersFor(taskId);
  const before = locate(readTodos(), taskId);
  const written = await mutateTodos(data => {
    const found = findTask(data, taskId);
    if (!found) return data;
    const next = withList(
      data, found.tab,
      listOf(data, found.tab).filter(t => t.id !== taskId),
    );
    return {
      ...next,
      archive: [forArchive(found.task, found.tab, now), ...(data.archive ?? [])],
    };
  });
  if (written && before) pushUndo('archive', [{ taskId, tab: before.tab, index: before.index, prev: before.task }], now);
  return written;
}

/**
 * Puts an archived task back in its list.
 *
 * When the list it came from no longer exists, it lands in the first one — and
 * the panel says so on the button, because a task that reappears somewhere the
 * person did not expect is a task they will think was lost.
 */
export async function restoreArchived(taskId: string): Promise<boolean> {
  // A done task coming back is still done: only an unfinished one adds work.
  const back = (readTodos().archive ?? []).find(a => a.task.id === taskId)?.task;
  const adding = back && !back.completed && !isNote(back) ? 1 : 0;
  return (await gatedMutate(adding, data => {
    const entry = (data.archive ?? []).find(a => a.task.id === taskId);
    if (!entry) return data;
    const keys = catKeys(data);
    const to = keys.includes(entry.cat) ? entry.cat : (keys[0] ?? 'wip');
    const next = withList(data, to, [...listOf(data, to), entry.task]);
    return { ...next, archive: (data.archive ?? []).filter(a => a.task.id !== taskId) };
  })) === 'ok';
}

/** Removes one entry from the archive for good. */
export function deleteArchived(taskId: string): Promise<boolean> {
  return mutateTodos(data => {
    const archive = data.archive ?? [];
    const kept = archive.filter(a => a.task.id !== taskId);
    if (kept.length === archive.length) return data;
    return { ...data, archive: kept };
  });
}

/** Empties the history. The panel confirms first — this is the one gesture here
 *  that nothing can undo. */
export function clearArchive(): Promise<boolean> {
  return mutateTodos(data => {
    if (!data.archive || data.archive.length === 0) return data;
    return { ...data, archive: [] };
  });
}

// ── The lists themselves ─────────────────────────────────────────────────────

/** Materialises the strip so it can be edited: a file that never had one is
 *  showing the three defaults, and renaming one has to write all three. */
function stripOf(data: TodoData): TodoCategory[] {
  return categoriesOf(data).map(c => ({ ...c }));
}

/** Adds a list. The key is minted here and never shown — a person renaming
 *  "Courses" to "Perso" must not move their tasks. */
export function addCategory(label: string, color?: string): Promise<boolean> {
  const name = label.trim();
  if (!name) return Promise.resolve(false);
  return mutateTodos(data => {
    const cats = stripOf(data);
    const key = newCatKey();
    return {
      ...data,
      cats: [...cats, { key, label: name, color: color || catColorAt(cats.length) }],
      lists: { ...(data.lists ?? {}), [key]: [] },
    };
  });
}

/**
 * Renames or recolours a list, the three originals included.
 *
 * Clearing the name of an original gives it back its localised default rather
 * than leaving it blank — that is what an empty field means here, and a nameless
 * tab is not a state worth being able to reach.
 */
export function editCategory(
  key: TabKey,
  fields: { label?: string; color?: string },
): Promise<boolean> {
  return mutateTodos(data => {
    const cats = stripOf(data);
    const idx = cats.findIndex(c => c.key === key);
    const current = idx < 0 ? undefined : cats[idx];
    if (!current) return data;
    const label = fields.label?.trim() ?? current.label ?? '';
    const color = fields.color || current.color;
    if (label === (current.label ?? '') && color === current.color) return data;
    // A custom list with no name left would be a tab showing its own key.
    if (!label && !isBuiltinKey(key)) return data;
    const next: TodoCategory = { key, color, ...(label ? { label } : {}) };
    const copy = cats.slice();
    copy[idx] = next;
    return { ...data, cats: copy };
  });
}

export type DeleteCategoryResult = 'ok' | 'builtin' | 'notEmpty' | 'unknown' | 'failed';

/**
 * Removes a list.
 *
 * 🚨 IT REFUSES TO TAKE TASKS WITH IT. A list holding tasks is not deleted:
 * the caller is told `notEmpty` and shows the count, so emptying it stays a
 * thing the person did on purpose. Choosing a destination for them — or
 * dropping the tasks — is how a tidy-up turns into a loss.
 *
 * The three originals cannot be removed: their tasks are the fields that make
 * the file readable at all.
 */
export async function deleteCategory(key: TabKey): Promise<DeleteCategoryResult> {
  if (isBuiltinKey(key)) return 'builtin';
  const data = readTodos();
  if (!catKeys(data).includes(key)) return 'unknown';
  if (listOf(data, key).length > 0) return 'notEmpty';
  const ok = await mutateTodos(current => {
    const cats = stripOf(current).filter(c => c.key !== key);
    const lists = { ...(current.lists ?? {}) };
    delete lists[key];
    return { ...current, cats, lists };
  });
  return ok ? 'ok' : 'failed';
}

/** Drops a list in the gap next to another one — the manager's drag gesture. */
export function moveCategoryNear(
  key: TabKey,
  anchorKey: TabKey,
  before: boolean,
): Promise<boolean> {
  return mutateTodos(data => {
    if (key === anchorKey) return data;
    const cats = stripOf(data);
    const from = cats.findIndex(c => c.key === key);
    const moved = from < 0 ? undefined : cats[from];
    if (!moved) return data;
    const rest = cats.filter(c => c.key !== key);
    const at = rest.findIndex(c => c.key === anchorKey);
    if (at < 0) return data;
    const to = before ? at : at + 1;
    if (to === from) return data;
    rest.splice(to, 0, moved);
    return { ...data, cats: rest };
  });
}

/** Moves a list one slot left or right in the tab strip. */
export function reorderCategory(key: TabKey, dir: -1 | 1): Promise<boolean> {
  return mutateTodos(data => {
    const cats = stripOf(data);
    const from = cats.findIndex(c => c.key === key);
    const to = from + dir;
    if (from < 0 || to < 0 || to >= cats.length) return data;
    const copy = cats.slice();
    const [moved] = copy.splice(from, 1);
    if (!moved) return data;
    copy.splice(to, 0, moved);
    return { ...data, cats: copy };
  });
}

/** Writes the cap settings (doc 221 §3). Switching it on over the ceiling locks at once. */
export function setCapRules(patch: Partial<Omit<TodoAssistCap, 'locked'>>): Promise<boolean> {
  return mutateTodos(data => withCapSettings(data, patch));
}

/** Writes the pick settings (doc 221 §4). */
export function setPickRules(patch: Partial<TodoAssistPick>): Promise<boolean> {
  return mutateTodos(data => withPickSettings(data, patch));
}
