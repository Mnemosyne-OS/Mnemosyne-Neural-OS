// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoUndo — the way back from a tick: asked before it lands, undone after.
 *
 * Two halves of one fix, in one file (the boot graph pays per file):
 *   - taking back a tick or a tidy-up, a few seconds (or minutes) after;
 *   - asking « mark as done? » before the tick, with « don't ask again ».
 *
 * 🚨 Field report 2026-10-23: two tasks ticked by mistake, then the "archive N"
 * button pressed while looking for a way back, and the person concluded the
 * work was gone. It was in the archive the whole time, behind an icon nothing
 * pointed at. So the moment of the mistake is where the way back is offered:
 * a bar that names what just happened, with « Annuler », and Ctrl+Z.
 *
 * ⚖️ A SNAPSHOT, not a re-toggle. Un-ticking keeps `completedAt` and re-arms
 * the alarm on a fresh cadence; archiving drops nothing but moves the task.
 * Putting back the task exactly as it was before the gesture, at its place in
 * its list, is the only inverse that cannot drift from the forward path. The
 * tally (`stats`) is NOT rolled back: the file's own rule is that a history of
 * things finished does not run backwards.
 *
 * Kept in memory only. An undo that survives a restart would be an undo of
 * something the person no longer remembers doing.
 */

import { useEffect, useState } from 'react';
import { catKeys, listOf, withList, type Task, type TabKey, type TodoData } from './todoShared';
import { mutateTodos } from './todoStore';
import { rearm } from './todoAlarm';
import { dropPinOffersFor } from './todoPinOffer';

/** Past this, Ctrl+Z no longer reaches an entry: ten minutes is long enough to
 *  notice a slip, short enough that nobody undoes a tick they meant. */
export const UNDO_MAX_AGE_MS = 10 * 60_000;
/** How deep the stack goes. Older entries fall off the bottom. */
export const UNDO_MAX_DEPTH = 20;

export type UndoKind = 'complete' | 'archive';

/** One task as it was BEFORE the gesture, and where it stood. */
export interface UndoItem {
  taskId: string;
  tab: TabKey;
  index: number;
  prev: Task;
}

export interface UndoEntry {
  id: string;
  kind: UndoKind;
  at: number;
  items: UndoItem[];
  /** The first task's text, captured at the gesture so the bar can name it. */
  text: string;
}

const EVENT = 'mnemo:todo-undo';
let stack: UndoEntry[] = [];
let seq = 0;

function notify(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(EVENT));
}

/** Where a task sits right now, so a gesture can be recorded against it. */
export function locate(data: TodoData, taskId: string): { tab: TabKey; index: number; task: Task } | null {
  for (const tab of catKeys(data)) {
    const index = listOf(data, tab).findIndex(t => t.id === taskId);
    const task = index < 0 ? undefined : listOf(data, tab)[index];
    if (task) return { tab, index, task };
  }
  return null;
}

/** Records a gesture that can be taken back. An empty item list records nothing. */
export function pushUndo(kind: UndoKind, items: UndoItem[], now = Date.now()): void {
  if (items.length === 0) return;
  seq += 1;
  const entry: UndoEntry = { id: `undo-${seq}`, kind, at: now, items, text: items[0]?.prev.text ?? '' };
  stack = [...stack, entry].slice(-UNDO_MAX_DEPTH);
  notify();
}

/** The newest entry still young enough to undo, or null. */
export function peekUndo(now = Date.now()): UndoEntry | null {
  const top = stack[stack.length - 1];
  return top && now - top.at <= UNDO_MAX_AGE_MS ? top : null;
}

/** Forgets one entry without undoing it (the bar's ×). */
export function dismissUndo(id: string): void {
  const next = stack.filter(e => e.id !== id);
  if (next.length === stack.length) return;
  stack = next;
  notify();
}

/**
 * Puts every task of an entry back as it was: taken out of wherever it is now
 * (a list or the archive), then re-inserted at its old index in its old list.
 * A list that no longer exists sends it to the first one, like a restore.
 * Pure, so the test reads the fold without a store.
 */
export function applyUndo(data: TodoData, entry: UndoEntry, now: number): TodoData {
  const ids = new Set(entry.items.map(i => i.taskId));
  let next = data;
  for (const tab of catKeys(data)) {
    const list = listOf(data, tab);
    if (list.some(t => ids.has(t.id))) next = withList(next, tab, list.filter(t => !ids.has(t.id)));
  }
  const archive = data.archive ?? [];
  if (archive.some(a => ids.has(a.task.id))) next = { ...next, archive: archive.filter(a => !ids.has(a.task.id)) };
  const keys = catKeys(next);
  // Ascending index, so each insert lands where it was relative to the ones
  // already put back.
  for (const item of [...entry.items].sort((a, b) => a.index - b.index)) {
    const tab = keys.includes(item.tab) ? item.tab : (keys[0] ?? 'wip');
    const list = listOf(next, tab).slice();
    // The alarm was disarmed by the tick; it comes back on a fresh cadence,
    // the way un-ticking a task does, rather than firing the instant it returns.
    const task = item.prev.alarm && !item.prev.completed
      ? { ...item.prev, alarm: rearm(item.prev.alarm, now) }
      : item.prev;
    list.splice(Math.min(item.index, list.length), 0, task);
    next = withList(next, tab, list);
  }
  return next;
}

/**
 * Undoes the newest entry. Returns false when there was nothing to undo, or
 * when the write did not land — the entry is then kept, so the person can try
 * again rather than lose the way back to a failed save.
 */
export async function undoLast(now = Date.now()): Promise<boolean> {
  const entry = peekUndo(now);
  if (!entry) return false;
  // A task put back to open has nothing left to tidy: a « remove its card? »
  // still standing would ask about a task that is not finished any more —
  // the same reason un-ticking drops it.
  for (const item of entry.items) if (!item.prev.completed) dropPinOffersFor(item.taskId);
  const ok = await mutateTodos(data => applyUndo(data, entry, now));
  if (ok) dismissUndo(entry.id);
  return ok;
}

/** Test seam. */
export function resetUndo(): void {
  stack = [];
  seq = 0;
}

/** The newest undoable entry, re-read on every push, undo and dismiss. */
export function useTodoUndo(): UndoEntry | null {
  const [top, setTop] = useState<UndoEntry | null>(() => peekUndo());
  useEffect(() => {
    const sync = () => setTop(peekUndo());
    window.addEventListener(EVENT, sync);
    sync();
    return () => window.removeEventListener(EVENT, sync);
  }, []);
  return top;
}

// ── Asking before a tick ─────────────────────────────────────────────────────

/**
 * « mark this one as done? » before a tick lands.
 *
 * A checkbox is the easiest control in the widget to hit by accident, and a
 * ticked task leaves the list it was in. So, by default, the tick ASKS first,
 * with a « don't ask again » box. Undo (todoUndo) stays the net either way.
 *
 * ⚠️ THE STANDING CHOICE IS VISIBLE AND REVERSIBLE: the list manager shows it
 * as a switch, the same rule as todoPinOffer. A checkbox seen once in a dialog
 * is a one-way door.
 *
 * 🚨 Only human surfaces ask. An agent or a voice command already said which
 * task (« coche la 42 »), and a modal behind a call that waits for an answer
 * is a hang — those callers pass `confirm: false`.
 *
 * 🚨 A question with no one to ask it is never left waiting: when no dialog
 * host is mounted (a window without the canvas layer), the tick goes through.
 */

const PREF_KEY = 'mnemo_todo_confirm_done';
const CONFIRM_EVENT = 'mnemo:todo-confirm-done';

/** True unless the person said « don't ask again ». Anything unreadable asks. */
export function readConfirmDone(): boolean {
  try {
    return window.localStorage.getItem(PREF_KEY) !== 'never';
  } catch (err) {
    console.warn('[TodoConfirmDone] stored preference unreadable:', err);
    return true;
  }
}

/** Remembers the choice. Failing to store it costs one more question, so it
 *  never throws. */
export function writeConfirmDone(ask: boolean): void {
  try {
    window.localStorage.setItem(PREF_KEY, ask ? 'ask' : 'never');
  } catch (err) {
    console.warn('[TodoConfirmDone] could not store preference:', err);
  }
  notifyConfirm();
}

export interface DoneQuestion {
  id: string;
  taskId: string;
  text: string;
}

let pending: { question: DoneQuestion; resolve: (yes: boolean) => void } | null = null;
let hosts = 0;
let questionSeq = 0;

function notifyConfirm(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(CONFIRM_EVENT));
}

/**
 * Asks, and resolves with the answer. A second question while one is up
 * answers the first « no » — the person moved on to another task, and two
 * stacked dialogs about two ticks is worse than one.
 */
export function askDone(taskId: string, text: string): Promise<boolean> {
  if (hosts === 0) return Promise.resolve(true);
  if (pending) {
    const previous = pending;
    pending = null;
    previous.resolve(false);
  }
  questionSeq += 1;
  return new Promise<boolean>(resolve => {
    pending = { question: { id: `done-q-${questionSeq}`, taskId, text }, resolve };
    notifyConfirm();
  });
}

/** The dialog's answer. `remember` is read on YES only: the box says « don't
 *  ask again before ticking », so a NO must never store it. */
export function answerDone(id: string, yes: boolean, remember = false): void {
  if (!pending || pending.question.id !== id) return;
  const { resolve } = pending;
  pending = null;
  if (yes && remember) writeConfirmDone(false);
  resolve(yes);
  notifyConfirm();
}

export function readDoneQuestion(): DoneQuestion | null {
  return pending?.question ?? null;
}

/** Test seam. */
export function resetConfirmDone(): void {
  if (pending) pending.resolve(false);
  pending = null;
  hosts = 0;
  questionSeq = 0;
}

/** Mounted by the one surface that draws the dialog: while it is mounted,
 *  ticks ask; once it is gone, they don't wait on a dialog nobody can see. */
export function useDoneQuestionHost(): DoneQuestion | null {
  const [question, setQuestion] = useState<DoneQuestion | null>(() => readDoneQuestion());
  useEffect(() => {
    hosts += 1;
    const sync = () => setQuestion(readDoneQuestion());
    window.addEventListener(CONFIRM_EVENT, sync);
    sync();
    return () => {
      hosts -= 1;
      window.removeEventListener(CONFIRM_EVENT, sync);
      // The host leaving answers the open question: the tick goes through,
      // as it would have with no host at all.
      if (hosts === 0 && pending) {
        const { resolve } = pending;
        pending = null;
        resolve(true);
      }
    };
  }, []);
  return question;
}

/** The standing choice, for the switch in the list manager. */
export function useConfirmDonePref(): boolean {
  const [ask, setAsk] = useState(() => readConfirmDone());
  useEffect(() => {
    const sync = () => setAsk(readConfirmDone());
    window.addEventListener(CONFIRM_EVENT, sync);
    return () => window.removeEventListener(CONFIRM_EVENT, sync);
  }, []);
  return ask;
}
