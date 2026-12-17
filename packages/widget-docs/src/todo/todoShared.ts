// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoShared — the vocabulary the todo widget, its extracted rows, the canvas
 * pins and the alarm engine agree on: what a task is, the three lists, the five
 * colour dots, and the two things a task can grow — a PIN (a card on the canvas
 * plane) and an ALARM (a repeating ring).
 *
 * Split out so a row component can be typed without importing the widget that
 * renders it (which would be a cycle).
 *
 * 🚨 Everything here is read back from a file the user can edit by hand and that
 * older builds wrote without these fields. So every reader below is defensive in
 * ONE direction: a value it cannot trust becomes ABSENT, never a plausible
 * number. A corrupted `every: 0` would be an alarm ringing on every frame; a
 * corrupted `x: NaN` would be a card parked nowhere. Both read as a broken app,
 * where "this task has no alarm / is not pinned" reads as the truth it is.
 */

import { cleanEmail } from './todoPeople';

/** The unit an alarm's interval is counted in. */
export type AlarmUnit = 'minute' | 'hour' | 'day' | 'week';

export const UNIT_MS: Record<AlarmUnit, number> = {
  minute: 60_000,
  hour: 3_600_000,
  day: 86_400_000,
  week: 604_800_000,
};

const UNITS: AlarmUnit[] = ['minute', 'hour', 'day', 'week'];

/** An interval of 0 is not an interval. The ceiling keeps a typo from parking
 *  the next ring past the end of the century. */
export const EVERY_MIN = 1;
export const EVERY_MAX = 999;

/**
 * A repeating reminder attached to a task.
 *
 * `anchor` is when the schedule started counting; `lastFiredAt` is the last ring
 * that actually happened. The next ring is computed from whichever is later, so
 * an app closed for three days rings ONCE on the next open — not eight hundred
 * times to catch up.
 */
export interface TaskAlarm {
  /** How many `unit`s between two rings. Always within [EVERY_MIN, EVERY_MAX]. */
  every: number;
  unit: AlarmUnit;
  /** Epoch ms the schedule counts from. */
  anchor: number;
  /** Epoch ms of the last ring, or null when it has never rung. */
  lastFiredAt: number | null;
  /** Epoch ms to stay silent until (snooze), or null. Only ever pushes a ring
   *  LATER — a stale snooze in the past can never pull one forward. */
  snoozedUntil: number | null;
  /** The switch. A disabled alarm keeps its settings and has no next ring. */
  enabled: boolean;
  /** Play the chime when it rings (the visual alert is not optional). */
  sound: boolean;
  /** Which sound. See {@link RING_IDS}. */
  ring: RingId;
  /** How loud, 0…1. 0 is legal and means silent — `sound: false` is how a
   *  reminder is muted on purpose, this is how loud it is when it is not. */
  volume: number;
  /** How long ONE ring lasts, in seconds. The pattern repeats to fill it. */
  ringSeconds: number;
}

// ── The sound of a reminder ──────────────────────────────────────────────────
//
// Field 2026-08-30, Tony: "elles sont ridicules, on n'entend rien". One sound,
// half a second long, at a tenth of full scale — a reminder nobody hears is a
// reminder that did not happen, which is the whole point of the four channels.
// So: which sound, how loud, and for how long, all three chosen by the human.

/** The ring patterns the synthesiser knows. Their waveforms live in todoChime. */
export type RingId = 'chime' | 'bell' | 'blip' | 'arpeggio' | 'klaxon';

export const RING_IDS: RingId[] = ['chime', 'bell', 'blip', 'arpeggio', 'klaxon'];

/** Ring lengths offered in one press, in seconds. Anything else is not typable
 *  — this is a nudge, and a 60s siren is a different product. */
export const RING_SECONDS_PRESETS = [1, 3, 5, 10, 20];

export const RING_SECONDS_MIN = 0.5;
export const RING_SECONDS_MAX = 60;

/**
 * What a NEW reminder sounds like.
 *
 * 🚨 Loud enough to be heard across a room, because that is what the old default
 * was not. The person can turn it down; nobody turns UP a sound they never
 * noticed was there.
 */
export const DEFAULT_RING: RingId = 'chime';
export const DEFAULT_VOLUME = 0.7;
export const DEFAULT_RING_SECONDS = 4;

/** The three settings that describe a sound, without the schedule around it. */
export interface RingTone {
  ring: RingId;
  volume: number;
  ringSeconds: number;
}

export function defaultTone(): RingTone {
  return { ring: DEFAULT_RING, volume: DEFAULT_VOLUME, ringSeconds: DEFAULT_RING_SECONDS };
}

export function isRingId(v: unknown): v is RingId {
  return typeof v === 'string' && (RING_IDS as string[]).includes(v);
}

/** Where a pinned task's card sits on the canvas plane, and how it is drawn. */
export interface TaskPin {
  x: number;
  y: number;
  scale: number;
  rot: number;
  locked: boolean;
}

export const PIN_MIN_SCALE = 0.5;
export const PIN_MAX_SCALE = 4;

export interface Task {
  id: string;
  text: string;
  completed: boolean;
  description?: string;
  color?: string;
  /**
   * The step this task belongs to, inside its list — "Étape 1 · Maquette".
   * A plan imported from a conversation or an agent files its tasks under
   * steps; the list draws a section header where the group changes. Absent on
   * a task added by hand, and never a list of its own: a step is a heading,
   * not a place (doc 96 §13).
   */
  group?: string;
  /** Present = this task has a card on the canvas plane. */
  pin?: TaskPin;
  /** Present = this task has a reminder configured (enabled or not). */
  alarm?: TaskAlarm;
  /** Epoch ms. Absent on tasks written by builds before this field existed —
   *  the UI shows nothing rather than inventing a birthday. */
  createdAt?: number;
  /** Epoch ms of the last time it was checked off. */
  completedAt?: number;
  /** Epoch ms this task is due. Absent = no due date — the Agenda widget
   *  reads this to show "tasks due before X" without needing an event of
   *  its own; nothing here schedules a ring (see AgendaAlarm for that). */
  dueAt?: number;
  /**
   * Present = this task is a PROMISE read out of a conversation (doc 154 lot 2):
   * something the owner promised somebody, or something somebody promised the
   * owner. Absent on every other task.
   */
  promise?: TaskPromise;
  /**
   * The short number a person can say and type — « coche la 42 », `#42` —
   * the way GitHub numbers its issues (doc 170 §2). Handed out once by
   * {@link ensureNumbers} and never reused, the archive included: a number
   * that came back on another task would tick the wrong one by voice.
   */
  num?: number;
  /**
   * `note` = context kept in a project (a rule, a trap, a decision), not a
   * thing to do. It cannot be ticked and it is in NO count: 12 of the 129 open
   * tasks of the first real backlog were warnings an agent had filed as tasks
   * (doc 170 §1), and every one of them held a progress bar below 100 %.
   * Absent = a task.
   */
  kind?: TaskKind;
  /** Where its work stands (GitHub Projects' Status field). Absent = to do. */
  status?: TaskStatus;
  /** Absent = normal. */
  priority?: TaskPriority;
  /**
   * Who put it here. 🎭 ABSENT = not recorded (every task written before this
   * field existed), never read as « the human »: an origin is only ever
   * written by the door that knows it.
   */
  origin?: TaskOrigin;
  /**
   * Filed by an agent or by voice and not yet looked at by the human: it waits
   * in « À trier » until a person keeps it, schedules it or drops it. Any human
   * gesture on the task ({@link humanTouch}) clears it — a task the person
   * ticked from a project view has been looked at.
   */
  triage?: true;
  /** Files and folders this task is about. A path is stored, never its content. */
  attachments?: TaskAttachment[];
  /**
   * Epoch ms of the last change that MEANT something (an edit, a tick, a
   * move, a status). A ring firing or a card being dragged is not one: a task
   * whose reminder rings every hour is not a task anybody is working on.
   * Absent = falls back to createdAt.
   */
  updatedAt?: number;
}

/** Where a task's work stands. Absent on the task = to do. */
export type TaskStatus = 'doing' | 'waiting' | 'someday';
export const TASK_STATUSES: readonly TaskStatus[] = ['doing', 'waiting', 'someday'];

/** Absent on the task = normal. */
export type TaskPriority = 'high' | 'low';
export const TASK_PRIORITIES: readonly TaskPriority[] = ['high', 'low'];

/** Absent on the task = a task. */
export type TaskKind = 'note';

/**
 * Who filed a task. `chat` = a plan the human reviewed before it was written:
 * the chat's dialog, the chat's ops, a meeting's follow-up.
 */
export type OriginBy = 'human' | 'agent' | 'voice' | 'chat';
const ORIGINS: readonly OriginBy[] = ['human', 'agent', 'voice', 'chat'];

export interface TaskOrigin {
  by: OriginBy;
  /** The agent's declared name, as the registry knows it. Absent = not declared. */
  name?: string;
  /** The caller's id (an appId). Absent = not known. */
  source?: string;
}

export type AttachmentKind = 'file' | 'dir';

/**
 * A file or a folder a task is about.
 *
 * 🚨 ONLY THE PATH IS STORED. What a folder holds is read when the person
 * opens it, through the same fenced bridge every other disk read takes, and it
 * never travels to an agent: the snapshot an agent reads names the attachment,
 * it does not list the folder (doc 170 §5).
 */
export interface TaskAttachment {
  id: string;
  kind: AttachmentKind;
  path: string;
  /** A name the attacher gave it. Absent = the file name is shown. */
  label?: string;
  addedBy?: 'human' | 'agent';
  addedAt?: number;
}

/** At most this many attachments on one task; past it is a folder, attach the folder. */
export const MAX_ATTACHMENTS = 20;
export const MAX_ATTACHMENT_PATH = 1024;
const MAX_ATTACHMENT_LABEL = 120;
const MAX_ORIGIN_TEXT = 120;

/**
 * Which way a promise goes. `mine` = the person using this app promised it;
 * `theirs` = somebody promised it to them (the task reads « wait for … »).
 */
export type PromiseDirection = 'mine' | 'theirs';

/** Where a promise was heard: a recorded conversation. */
export interface PromiseSource {
  /** The recording's id (the recorder's session id). */
  recordingId: string;
  /** Epoch ms the conversation took place. Absent when the record does not say. */
  at?: number;
  /** The recording's title, or the appointment it belongs to. */
  title?: string;
}

/**
 * A promise, on the task that tracks it.
 *
 * 🎭 `person` ABSENT = nobody identifiable promised or was promised; the screen
 * says « somebody » through `t()`. A name is stored only when it was spoken (or
 * typed by the human in the confirmation), never made up (doc 112 §8).
 */
export interface TaskPromise {
  direction: PromiseDirection;
  person?: { name?: string; email?: string };
  source?: PromiseSource;
  /**
   * The deadline was said as a DAY (« vendredi »), not a time: the task's
   * dueAt is that day's midnight, and the promise is due at the END of that
   * day — never « late » on the morning itself.
   */
  allDay?: true;
}

const MAX_PROMISE_NAME = 200;
const MAX_PROMISE_REF = 200;

/**
 * Reads a stored promise; null when it cannot say which way it goes. A promise
 * with no direction is dropped WHOLE, never half-kept: « somebody owes you » and
 * « you owe somebody » are opposite tasks, and guessing one is inventing it.
 */
export function normalizePromise(raw: unknown): TaskPromise | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.direction !== 'mine' && r.direction !== 'theirs') return null;
  const p = r.person && typeof r.person === 'object' ? r.person as Record<string, unknown> : null;
  const name = p && typeof p.name === 'string' ? p.name.replace(/\s+/g, ' ').trim().slice(0, MAX_PROMISE_NAME) : '';
  const email = p ? cleanEmail(p.email) : null;
  const src = r.source && typeof r.source === 'object' ? r.source as Record<string, unknown> : null;
  const recordingId = src && typeof src.recordingId === 'string' ? src.recordingId.trim().slice(0, MAX_PROMISE_REF) : '';
  const at = src ? finite(src.at) : null;
  const title = src && typeof src.title === 'string' ? src.title.replace(/\s+/g, ' ').trim().slice(0, MAX_PROMISE_REF) : '';
  return {
    direction: r.direction,
    ...(name || email ? { person: { ...(name ? { name } : {}), ...(email ? { email } : {}) } } : {}),
    ...(recordingId ? { source: { recordingId, ...(at !== null ? { at } : {}), ...(title ? { title } : {}) } } : {}),
    ...(r.allDay === true ? { allDay: true as const } : {}),
  };
}

// ── Status, priority, origin, attachments (doc 170) ─────────────────────────

/** A stored or sent status word this model knows. */
export function isTaskStatus(v: unknown): v is TaskStatus {
  return typeof v === 'string' && (TASK_STATUSES as readonly string[]).includes(v);
}

/** A stored or sent priority word this model knows. */
export function isTaskPriority(v: unknown): v is TaskPriority {
  return typeof v === 'string' && (TASK_PRIORITIES as readonly string[]).includes(v);
}

/** Reads a stored origin; null when it does not say who. An origin with no `by` is no origin. */
export function normalizeOrigin(raw: unknown): TaskOrigin | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.by !== 'string' || !(ORIGINS as readonly string[]).includes(r.by)) return null;
  const text = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, MAX_ORIGIN_TEXT) : '');
  const name = text(r.name);
  const source = text(r.source);
  return { by: r.by as OriginBy, ...(name ? { name } : {}), ...(source ? { source } : {}) };
}

/**
 * A path as it may be stored: trimmed, absolute, no NUL, bounded.
 *
 * Absolute means a drive (`C:\`, `C:/`), a UNC root (`\\server\share`) or a
 * POSIX root (`/`). A relative path is refused rather than resolved: resolved
 * against WHAT is the question nobody here can answer, and the guess would
 * point at a file the attacher never meant.
 *
 * It does NOT check the disk. Whether the file is there, and whether this
 * machine lets the app read it, is answered when someone opens it.
 */
export function cleanAttachmentPath(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const p = raw.trim();
  if (!p || p.length > MAX_ATTACHMENT_PATH || p.includes('\0')) return null;
  if (!/^(?:[a-zA-Z]:[\\/]|\\\\[^\\]|\/)/.test(p)) return null;
  return p;
}

/**
 * How two attachment paths are compared: separators and case folded, the
 * trailing separator dropped, the way Windows compares. The ONE fold: the
 * reader, the ops and the widget used three of their own, and one kept the
 * trailing slash, so `C:/x` and `C:/x/` were one attachment when added and
 * two when read back.
 */
export function attachmentPathKey(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

/** The last segment of a path, for a label; the path itself when it has none. */
export function pathName(path: string): string {
  const parts = path.replace(/[\\/]+$/, '').split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

/**
 * File or folder. 🎭 The caller's word wins when it gave one. Without it, a
 * trailing separator or a last segment with no extension reads as a folder:
 * a GUESS, and the screen says so when the disk disagrees (doc 170 §5).
 */
export function guessKind(path: string, said?: unknown): AttachmentKind {
  if (said === 'file' || said === 'dir') return said;
  if (/[\\/]$/.test(path)) return 'dir';
  return /\.[a-z0-9]{1,8}$/i.test(pathName(path)) ? 'file' : 'dir';
}

/** A key no other attachment of the task can collide with. */
export function newAttachmentId(): string {
  return `a-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Reads a stored attachment list: shapeless entries dropped, the cap kept, a path attached twice kept once. */
export function normalizeAttachments(raw: unknown): TaskAttachment[] {
  if (!Array.isArray(raw)) return [];
  const out: TaskAttachment[] = [];
  const seenPaths = new Set<string>();
  const seenIds = new Set<string>();
  for (const item of raw) {
    if (out.length >= MAX_ATTACHMENTS) break;
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const path = cleanAttachmentPath(r.path);
    if (!path) continue;
    if (r.kind !== 'file' && r.kind !== 'dir') continue;
    const key = attachmentPathKey(path);
    if (seenPaths.has(key)) continue;
    seenPaths.add(key);
    let id = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : '';
    if (!id || seenIds.has(id)) id = `a-${out.length}-${key.length}`;
    seenIds.add(id);
    const label = typeof r.label === 'string' ? r.label.replace(/\s+/g, ' ').trim().slice(0, MAX_ATTACHMENT_LABEL) : '';
    const addedAt = finite(r.addedAt);
    out.push({
      id,
      kind: r.kind,
      path,
      ...(label ? { label } : {}),
      ...(r.addedBy === 'human' || r.addedBy === 'agent' ? { addedBy: r.addedBy } : {}),
      ...(addedAt !== null ? { addedAt } : {}),
    });
  }
  return out;
}

/** A note is context, not work: never ticked, never counted. */
export function isNote(task: Pick<Task, 'kind'>): boolean {
  return task.kind === 'note';
}

/** An open thing TO DO — what every count, bar and spoken list is about. */
export function isOpenTask(task: Pick<Task, 'kind' | 'completed'>): boolean {
  return !task.completed && task.kind !== 'note';
}

/** A finished thing to do. A note is neither open nor done. */
export function isDoneTask(task: Pick<Task, 'kind' | 'completed'>): boolean {
  return task.completed && task.kind !== 'note';
}

/** Days without a meaningful change after which an open task is « endormie ». */
export const STALE_DAYS = 30;

/** When the task last moved, or was born. Null when neither was recorded. */
export function lastTouched(task: Pick<Task, 'updatedAt' | 'createdAt'>): number | null {
  return task.updatedAt ?? task.createdAt ?? null;
}

/**
 * Whole days a task has sat untouched, or null when it is not a candidate:
 * done, a note, set aside on purpose (`someday`), or with no date to count
 * from. 🎭 A task with no recorded date is NOT stale: the number would be a
 * guess about a birthday nobody wrote down.
 */
export function staleDays(task: Task, now: number): number | null {
  if (!isOpenTask(task) || task.status === 'someday') return null;
  const at = lastTouched(task);
  if (at === null || at > now) return null;
  const days = Math.floor((now - at) / UNIT_MS.day);
  return days >= STALE_DAYS ? days : null;
}

/**
 * The change a HUMAN gesture makes on top of its own: the task was looked at.
 * It leaves « À trier », and it moved today.
 */
export function humanTouch(task: Task, now: number): Task {
  const { triage: _seen, ...rest } = task;
  return { ...rest, updatedAt: now };
}

/** The highest number already handed out, the archive and `seq` included. */
function highestNumber(data: TodoData): number {
  let max = finite(data.seq) ?? 0;
  for (const tab of catKeys(data)) {
    for (const task of listOf(data, tab)) if (task.num !== undefined && task.num > max) max = task.num;
  }
  for (const entry of data.archive ?? []) {
    if (entry.task.num !== undefined && entry.task.num > max) max = entry.task.num;
  }
  return max;
}

/**
 * Gives every task that has no number the next one, and records the highest
 * number in `seq` so a deleted task's number is never handed out again.
 *
 * Deterministic for a given file: tasks without a number are numbered in the
 * order they were CREATED (then in list order for the ones with no date), so
 * two readers of the same unchanged file — the window and the headless door —
 * agree on every number before either has written it. A number held twice
 * (a hand edit, a copy) is kept by the first task met and the other gets a
 * fresh one.
 *
 * Returns `data` itself when nothing needed a number — the store's "nothing
 * changed" check is an identity check.
 */
export function ensureNumbers(data: TodoData): TodoData {
  const seen = new Set<number>();
  const missing: Array<{ tab: TabKey | null; id: string; createdAt: number; order: number }> = [];
  let order = 0;
  const visit = (task: Task, tab: TabKey | null) => {
    const n = task.num;
    if (n !== undefined && Number.isInteger(n) && n > 0 && !seen.has(n)) seen.add(n);
    else missing.push({ tab, id: task.id, createdAt: task.createdAt ?? Number.MAX_SAFE_INTEGER, order });
    order += 1;
  };
  for (const tab of catKeys(data)) for (const task of listOf(data, tab)) visit(task, tab);
  for (const entry of data.archive ?? []) visit(entry.task, null);

  const high = highestNumber(data);
  if (missing.length === 0) return data.seq === high ? data : { ...data, seq: high };

  missing.sort((a, b) => a.createdAt - b.createdAt || a.order - b.order);
  let next = high;
  const assigned = new Map<string, number>();
  for (const m of missing) assigned.set(`${m.tab ?? '#archive'}:${m.id}`, ++next);

  let out: TodoData = data;
  for (const tab of catKeys(data)) {
    const list = listOf(data, tab);
    if (!list.some(t => assigned.has(`${tab}:${t.id}`))) continue;
    out = withList(out, tab, list.map(t => {
      const n = assigned.get(`${tab}:${t.id}`);
      return n === undefined ? t : { ...t, num: n };
    }));
  }
  if ((data.archive ?? []).some(a => assigned.has(`#archive:${a.task.id}`))) {
    out = {
      ...out,
      archive: (data.archive ?? []).map(a => {
        const n = assigned.get(`#archive:${a.task.id}`);
        return n === undefined ? a : { ...a, task: { ...a.task, num: n } };
      }),
    };
  }
  return { ...out, seq: next };
}

/** Accents taken off after NFD (U+0300 to U+036F), built from code points so no escape can be rewritten into the characters themselves. */
const COMBINING_MARKS = new RegExp(`[${String.fromCharCode(0x300)}-${String.fromCharCode(0x36f)}]`, 'g');

/** The words that may come before a task's number and say nothing else (fr/en/es). */
const NUMBER_LEAD = new Set([
  'la', 'le', 'l', 'the', 'el', 'a', 'ma', 'my', 'mi',
  'tache', 'taches', 'task', 'tasks', 'tarea', 'tareas', 'todo',
  'numero', 'number', 'num', 'no', 'nr', 'n',
]);

/**
 * A task's number as a person or a model says it: `42`, `#42`, « la 42 »,
 * « la tâche 42 », « tâche numéro 42 », « task number 42 », « la tarea 42 »,
 * « n° 42 » → 42. Anything that holds another word (« buy 42 eggs ») → null:
 * a number names one task or none, and a sentence is not a number.
 */
export function parseTaskNumber(ref: unknown): number | null {
  if (typeof ref === 'number') return Number.isInteger(ref) && ref > 0 ? ref : null;
  if (typeof ref !== 'string') return null;
  const folded = ref.normalize('NFD').replace(COMBINING_MARKS, '').toLowerCase().replace(/n°/g, ' numero ');
  const words = folded.split(/[^a-z0-9]+/).filter(Boolean);
  const rest = words.filter(w => !NUMBER_LEAD.has(w));
  if (rest.length !== 1 || !/^\d{1,6}$/.test(rest[0]!)) return null;
  // The digits must be the LAST word: « 42 tâche » is not how a number is said.
  if (words[words.length - 1] !== rest[0]) return null;
  const n = Number(rest[0]);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// ── Categories ───────────────────────────────────────────────────────────────
//
// The widget shipped with three fixed lists. It now has as many as the person
// wants, and they can rename and recolour the three they started with.
//
// 🚨 THE THREE ORIGINALS KEEP THEIR OWN FIELDS ON DISK. `wip`, `perso` and
// `other` are what {@link normalizeTodoData} checks to decide a file IS a todo
// file — moving them into the same bag as the custom lists would make every
// file written before today unreadable, which is the one failure this module
// exists to prevent. So: three arrays at the top level, everything else under
// `lists`, and ONE pair of accessors (listOf / withList) so no caller ever has
// to know which of the two a key lives in.

/** The three lists every todo file has carried since the widget existed. */
export const BUILTIN_KEYS = ['wip', 'perso', 'other'] as const;

export type BuiltinKey = (typeof BUILTIN_KEYS)[number];

/** A category key: one of {@link BUILTIN_KEYS}, or a `c-…` key minted for a
 *  list the human created. */
export type TabKey = string;

export function isBuiltinKey(key: string): key is BuiltinKey {
  return (BUILTIN_KEYS as readonly string[]).includes(key);
}

/** A key no existing list can collide with. */
export function newCatKey(): TabKey {
  return `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** What the three originals look like when nobody has renamed them. */
export const DEFAULT_CAT_COLORS: Record<BuiltinKey, string> = {
  wip: 'var(--accent)',
  perso: '#00e5ff',
  other: '#a855f7',
};

/** The swatches a list is coloured from. A colour is identity here — it is what
 *  the tab, the pinned card and the far view all carry — so the set is small
 *  and legible rather than a free picker. */
export const CAT_COLORS = [
  'var(--accent)', '#00e5ff', '#a855f7', '#ff9900',
  '#ff3355', '#4ade80', '#facc15', '#f472b6',
];

/** The nth swatch, wrapping. Never undefined: a list with no colour would be a
 *  tab with an invisible underline and a card with a transparent edge. */
export function catColorAt(index: number): string {
  const n = CAT_COLORS.length;
  return CAT_COLORS[((index % n) + n) % n] ?? 'var(--accent)';
}

/**
 * A list of tasks, as the human sees it: a name, a colour, and a place in the
 * tab strip (the order of the array).
 */
export interface TodoCategory {
  key: TabKey;
  /** The name the human gave it. ABSENT on an original nobody renamed — the UI
   *  then shows the localised default, which follows the app's language. A
   *  stored "WIP" would freeze the English word into a French install. */
  label?: string;
  color: string;
}

export const DEFAULT_CATEGORIES: readonly TodoCategory[] = Object.freeze(
  BUILTIN_KEYS.map(key => Object.freeze({ key, color: DEFAULT_CAT_COLORS[key] })),
) as readonly TodoCategory[];

/** The name to show for a list. `t` is injected so this stays testable and the
 *  three originals keep following the app's language. */
export function catLabel(
  cat: TodoCategory,
  t: (key: string) => string,
): string {
  if (cat.label && cat.label.trim()) return cat.label;
  if (isBuiltinKey(cat.key)) return t(`todo.tabs.${cat.key}`);
  return cat.key;
}

/** Every list, in the order the tab strip shows them. */
export function categoriesOf(data: TodoData): readonly TodoCategory[] {
  return data.cats && data.cats.length > 0 ? data.cats : DEFAULT_CATEGORIES;
}

export function catKeys(data: TodoData): TabKey[] {
  return categoriesOf(data).map(c => c.key);
}

export function findCategory(data: TodoData, key: TabKey): TodoCategory | null {
  return categoriesOf(data).find(c => c.key === key) ?? null;
}

/**
 * The list a caller NAMED, by key or by displayed label, case-insensitively.
 *
 * Two doors need this and neither of them holds a key: the chat/agent plan
 * (`todoPlan`) and the agent's edit door (`todoOps`) both arrive with whatever
 * word the human or the model used. `t` is injected so "En cours" finds the
 * same list the tab strip shows in a French install — a match on the English
 * default alone would refuse the only name that person has ever seen.
 *
 * Returns null for an empty ref: "no name" is not a list.
 */
export function findCategoryByRef(
  cats: readonly TodoCategory[],
  ref: string,
  t: (key: string) => string,
): TodoCategory | null {
  const wanted = (ref ?? '').trim().toLowerCase();
  if (!wanted) return null;
  return cats.find(c => c.key.toLowerCase() === wanted || catLabel(c, t).toLowerCase() === wanted) ?? null;
}

/** A shared empty list, so a category with no tasks hands back the SAME array
 *  every render — a fresh `[]` each time would re-render every consumer. */
const NO_TASKS: Task[] = Object.freeze([]) as unknown as Task[];

/** The tasks of one list, wherever that list is stored. */
export function listOf(data: TodoData, key: TabKey): Task[] {
  if (isBuiltinKey(key)) return data[key];
  return data.lists?.[key] ?? NO_TASKS;
}

/** `data` with one list replaced. Every other list keeps its identity. */
export function withList(data: TodoData, key: TabKey, list: Task[]): TodoData {
  if (isBuiltinKey(key)) return { ...data, [key]: list };
  return { ...data, lists: { ...(data.lists ?? {}), [key]: list } };
}

/**
 * The running tally the widget shows: how many tasks have ever been completed,
 * and how many days in a row at least one was.
 *
 * `lastDoneDay` is a local calendar day as `YYYY-MM-DD`. A streak counted in
 * elapsed hours would break at 23:59 and read as a bug; a person's day is the
 * day their clock shows.
 */
export interface TodoStats {
  completed: number;
  streak: number;
  best: number;
  lastDoneDay: string | null;
  /** Lists brought to zero open tasks — the "stage clear" count (doc 96 §15).
   *  Absent on files written before it existed: read as 0, never invented. */
  cleared?: number;
}

/**
 * A finished task moved out of its list.
 *
 * The archive is not a bin: nothing here was thrown away, and every entry can
 * go back where it came from. It is what "clear the finished ones" should
 * always have meant — the old button deleted them, and a person who wanted to
 * tidy the list lost the record of the week they had.
 */
export interface ArchivedTask {
  task: Task;
  /** The list it was archived from. May name a list that no longer exists. */
  cat: TabKey;
  /** Epoch ms it was archived. ABSENT when the record does not say — the panel
   *  shows a dash there, never today's date. */
  at?: number;
  /**
   * `dropped` = set aside unfinished on purpose (GitHub's « closed as not
   * planned »). Absent = tidied away, which is what every entry written
   * before this field meant.
   */
  reason?: 'dropped';
}

/**
 * One task, prepared for the archive.
 *
 * The PIN is dropped on the way in: an archived task is not on the canvas, and
 * a card still painted for a task no list holds is a card nothing can act on.
 * The alarm travels — restoring a task restores the reminder it had.
 */
/**
 * A task tidied into the archive DONE: still progress for the list it came
 * from. One set aside unfinished (`dropped`) is not, nor a note. The one rule
 * every count of « done » uses — the projects' tiles, the far gauge and what
 * an agent reads (doc 170 §10): the first real triage archived 58 done tasks,
 * and a count that forgot them read every project as untouched.
 */
export function isArchivedDone(entry: ArchivedTask): boolean {
  return entry.reason !== 'dropped' && entry.task.completed && !isNote(entry.task);
}

export function forArchive(task: Task, cat: TabKey, at: number, reason?: 'dropped'): ArchivedTask {
  const { pin: _dropped, triage: _seen, ...rest } = task;
  return { task: rest, cat, at, ...(reason ? { reason } : {}) };
}

export interface TodoData {
  wip: Task[];
  perso: Task[];
  other: Task[];
  /** Tasks of the lists the human added, keyed by category key. */
  lists?: Record<string, Task[]>;
  /** Order, names and colours of every list. Absent = the three originals as
   *  they shipped. */
  cats?: TodoCategory[];
  /** Finished tasks that were tidied away. Newest first. */
  archive?: ArchivedTask[];
  stats?: TodoStats;
  /** The highest task number ever handed out ({@link ensureNumbers}). */
  seq?: number;
  /**
   * The assistance rules the person switched on (doc 221). In the FILE, not in
   * localStorage: the headless door writes this file with the app shut, and a
   * cap that door cannot read is a cap an agent walks through. Absent = never
   * configured, both rules off.
   */
  assist?: TodoAssist;
}

/** Cap on open tasks (doc 221 §3). */
export interface TodoAssistCap {
  on: boolean;
  /** The alert fires at this many open tasks. */
  max: number;
  /** Adds still allowed past `max` before the lock. */
  grace: number;
  /** Once locked, adding reopens at this many open tasks or fewer. */
  unlockAt: number;
  /** The lock is a STATE, written with the add that reached max + grace. */
  locked?: true;
}

export type AssistPickMode = 'random' | 'smart';

/** What to do now (doc 221 §4). */
export interface TodoAssistPick {
  on: boolean;
  mode: AssistPickMode;
  /** Cards shown at once, 1 to 3. */
  count: number;
  /** A due date within this many days counts as « soon ». */
  horizonDays: number;
}

export interface TodoAssist {
  cap?: TodoAssistCap;
  pick?: TodoAssistPick;
}

export const ASSIST_MAX_MIN = 1;
export const ASSIST_MAX_MAX = 999;
export const ASSIST_GRACE_MAX = 99;
export const ASSIST_PICK_COUNT_MAX = 3;
export const ASSIST_HORIZON_MAX = 60;

export const DEFAULT_ASSIST_CAP: Readonly<TodoAssistCap> = Object.freeze({ on: false, max: 10, grace: 3, unlockAt: 0 });
export const DEFAULT_ASSIST_PICK: Readonly<TodoAssistPick> = Object.freeze({ on: false, mode: 'smart', count: 1, horizonDays: 3 });

function intIn(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : fallback;
  return Math.min(max, Math.max(min, n));
}

/** Reads the cap block; out-of-range numbers are clamped, never dropped. */
export function normalizeAssistCap(raw: unknown): TodoAssistCap | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const max = intIn(r.max, ASSIST_MAX_MIN, ASSIST_MAX_MAX, DEFAULT_ASSIST_CAP.max);
  return {
    on: r.on === true,
    max,
    grace: intIn(r.grace, 0, ASSIST_GRACE_MAX, DEFAULT_ASSIST_CAP.grace),
    // Unlocking at or above `max` would never lock anything: clamp below it.
    unlockAt: intIn(r.unlockAt, 0, max - 1, DEFAULT_ASSIST_CAP.unlockAt),
    ...(r.locked === true ? { locked: true as const } : {}),
  };
}

export function normalizeAssistPick(raw: unknown): TodoAssistPick | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  return {
    on: r.on === true,
    mode: r.mode === 'random' ? 'random' : 'smart',
    count: intIn(r.count, 1, ASSIST_PICK_COUNT_MAX, DEFAULT_ASSIST_PICK.count),
    horizonDays: intIn(r.horizonDays, 1, ASSIST_HORIZON_MAX, DEFAULT_ASSIST_PICK.horizonDays),
  };
}

/** Null when the file holds no usable rule at all: the field is then left out. */
export function normalizeAssist(raw: unknown): TodoAssist | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const cap = normalizeAssistCap(r.cap);
  const pick = normalizeAssistPick(r.pick);
  if (!cap && !pick) return null;
  return { ...(cap ? { cap } : {}), ...(pick ? { pick } : {}) };
}

export const TASK_COLORS = [
  { name: 'None', value: '' },
  { name: 'Red', value: '#ff3355' },
  { name: 'Orange', value: '#ff9900' },
  { name: 'Cyan', value: '#00e5ff' },
  { name: 'Purple', value: '#a855f7' },
];

// ── Defensive readers ────────────────────────────────────────────────────────

function finite(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** A stored number that must land in a geometry slot; `fallback` when it cannot. */
export function num(v: unknown, fallback: number): number {
  return finite(v) ?? fallback;
}

export function clampScale(v: unknown): number {
  const n = finite(v);
  if (n === null) return 1;
  return Math.max(PIN_MIN_SCALE, Math.min(PIN_MAX_SCALE, n));
}

/** Fold any angle into [0, 360). A corrupted value is upright — never a NaN
 *  transform, which CSS drops in silence while the store claims a tilt. */
export function normalizeRotation(deg: unknown): number {
  const n = finite(deg);
  if (n === null) return 0;
  const r = n % 360;
  return r < 0 ? r + 360 : r;
}

/** Clamp an interval into the range an alarm can actually keep. */
export function clampEvery(v: unknown): number {
  const n = finite(v);
  if (n === null) return EVERY_MIN;
  return Math.max(EVERY_MIN, Math.min(EVERY_MAX, Math.round(n)));
}

export function isAlarmUnit(v: unknown): v is AlarmUnit {
  return typeof v === 'string' && (UNITS as string[]).includes(v);
}

/**
 * Reads the three sound fields off a stored alarm.
 *
 * 🚨 These fall back, where `every` and `unit` refuse. The difference is what
 * the failure MEANS: a record with no readable cadence describes no alarm, so
 * saying "no alarm" is the truth. A record with an unreadable volume still
 * describes a real reminder — dropping it, or reading the missing field as 0,
 * would silence an alarm the person set and never told them why. Every alarm
 * written before 2026-08-30 lands here, and all of them must ring.
 */
export function normalizeTone(raw: Record<string, unknown> | undefined): RingTone {
  const r = raw ?? {};
  const volume = finite(r.volume);
  const seconds = finite(r.ringSeconds);
  return {
    ring: isRingId(r.ring) ? r.ring : DEFAULT_RING,
    volume: volume === null ? DEFAULT_VOLUME : Math.max(0, Math.min(1, volume)),
    ringSeconds: seconds === null
      ? DEFAULT_RING_SECONDS
      : Math.max(RING_SECONDS_MIN, Math.min(RING_SECONDS_MAX, seconds)),
  };
}

/**
 * Reads one stored alarm.
 *
 * Returns `null` — no alarm at all — when the record names no usable unit or
 * interval. That is the point: a task the file cannot describe an alarm for is
 * a task with no alarm, and the widget says so plainly. Inventing `every: 1`
 * here would hand the user a ringing minute-timer they never set.
 */
export function normalizeAlarm(raw: unknown, now: number): TaskAlarm | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!isAlarmUnit(r.unit)) return null;
  if (finite(r.every) === null) return null;
  return {
    every: clampEvery(r.every),
    unit: r.unit,
    anchor: finite(r.anchor) ?? now,
    lastFiredAt: finite(r.lastFiredAt),
    snoozedUntil: finite(r.snoozedUntil),
    enabled: r.enabled !== false,
    sound: r.sound !== false,
    ...normalizeTone(r),
  };
}

/** Reads one stored pin. A record with no usable position is NOT a pin — a card
 *  at (NaN, NaN) is painted nowhere and cannot be dragged back. */
export function normalizePin(raw: unknown): TaskPin | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const x = finite(r.x);
  const y = finite(r.y);
  if (x === null || y === null) return null;
  return {
    x, y,
    scale: clampScale(r.scale),
    rot: normalizeRotation(r.rot),
    locked: r.locked === true,
  };
}

/** Local calendar day as `YYYY-MM-DD` — the unit a streak is counted in. */
export function dayKey(at: number): string {
  const d = new Date(at);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** Whole calendar days between two day keys; null when either is unreadable. */
export function daysBetween(fromKey: string, toKey: string): number | null {
  const from = Date.parse(`${fromKey}T00:00:00`);
  const to = Date.parse(`${toKey}T00:00:00`);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  return Math.round((to - from) / UNIT_MS.day);
}

export function emptyStats(): TodoStats {
  return { completed: 0, streak: 0, best: 0, lastDoneDay: null };
}

export function normalizeStats(raw: unknown): TodoStats {
  if (!raw || typeof raw !== 'object') return emptyStats();
  const r = raw as Record<string, unknown>;
  const completed = finite(r.completed);
  const streak = finite(r.streak);
  const best = finite(r.best);
  const cleared = finite(r.cleared);
  return {
    completed: completed === null ? 0 : Math.max(0, Math.round(completed)),
    streak: streak === null ? 0 : Math.max(0, Math.round(streak)),
    best: best === null ? 0 : Math.max(0, Math.round(best)),
    lastDoneDay: typeof r.lastDoneDay === 'string' && r.lastDoneDay ? r.lastDoneDay : null,
    ...(cleared !== null && cleared > 0 ? { cleared: Math.round(cleared) } : {}),
  };
}

/**
 * Folds one completion into the tally.
 *
 * Same day twice = the count grows, the streak does not (a streak is days, not
 * tasks). A gap of exactly one day continues it; anything longer starts a new
 * one at 1. An unreadable stored day cannot continue anything, so it restarts —
 * never "keep whatever number was there", which is how a streak of 400 gets
 * fabricated out of a corrupted field.
 */
export function recordCompletion(stats: TodoStats, at: number): TodoStats {
  const today = dayKey(at);
  const completed = stats.completed + 1;
  if (stats.lastDoneDay === today) {
    return { ...stats, completed };
  }
  const gap = stats.lastDoneDay ? daysBetween(stats.lastDoneDay, today) : null;
  const streak = gap === 1 ? stats.streak + 1 : 1;
  return {
    completed,
    streak,
    best: Math.max(stats.best, streak),
    lastDoneDay: today,
  };
}

/**
 * The streak as it stands TODAY — the stored number is only true on the day it
 * was written. Read straight, a streak of 6 from last month would still show 6
 * a month later, which is a lie the widget would tell every time it opens.
 */
export function currentStreak(stats: TodoStats, now: number): number {
  if (!stats.lastDoneDay || stats.streak <= 0) return 0;
  const gap = daysBetween(stats.lastDoneDay, dayKey(now));
  if (gap === null || gap < 0) return 0;
  return gap <= 1 ? stats.streak : 0;
}

export function emptyTodoData(): TodoData {
  return { wip: [], perso: [], other: [], stats: emptyStats() };
}

/** Reads one stored task; null when it carries no id or no text to show. */
export function normalizeTask(raw: unknown, now: number): Task | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' ? r.id : '';
  const text = typeof r.text === 'string' ? r.text : '';
  if (!id || !text) return null;
  const pin = normalizePin(r.pin);
  const alarm = normalizeAlarm(r.alarm, now);
  const createdAt = finite(r.createdAt);
  const completedAt = finite(r.completedAt);
  const dueAt = finite(r.dueAt);
  const promise = normalizePromise(r.promise);
  const num = finite(r.num);
  const origin = normalizeOrigin(r.origin);
  const attachments = normalizeAttachments(r.attachments);
  const updatedAt = finite(r.updatedAt);
  return {
    id,
    text,
    completed: r.completed === true,
    ...(typeof r.description === 'string' && r.description ? { description: r.description } : {}),
    ...(typeof r.color === 'string' && r.color ? { color: r.color } : {}),
    ...(typeof r.group === 'string' && r.group.trim() ? { group: r.group.trim() } : {}),
    ...(pin ? { pin } : {}),
    ...(alarm ? { alarm } : {}),
    ...(createdAt !== null ? { createdAt } : {}),
    ...(completedAt !== null ? { completedAt } : {}),
    ...(dueAt !== null ? { dueAt } : {}),
    ...(promise ? { promise } : {}),
    // A number is a positive whole number or it is no number: ensureNumbers
    // gives the task a real one rather than keeping 0 or 4.5.
    ...(num !== null && Number.isInteger(num) && num > 0 ? { num } : {}),
    ...(r.kind === 'note' ? { kind: 'note' as const } : {}),
    ...(isTaskStatus(r.status) ? { status: r.status } : {}),
    ...(isTaskPriority(r.priority) ? { priority: r.priority } : {}),
    ...(origin ? { origin } : {}),
    // A note is never waiting to be triaged: there is nothing to accept.
    ...(r.triage === true && r.kind !== 'note' ? { triage: true as const } : {}),
    ...(attachments.length ? { attachments } : {}),
    ...(updatedAt !== null ? { updatedAt } : {}),
  };
}

/** Reads one stored archive entry; null when there is no task left to restore. */
export function normalizeArchived(raw: unknown, now: number): ArchivedTask | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const task = normalizeTask(r.task, now);
  if (!task) return null;
  const at = finite(r.at);
  return {
    task,
    // A record that does not say where it came from goes back to the list that
    // always exists, rather than to a list nobody can see.
    cat: typeof r.cat === 'string' && r.cat ? r.cat : 'wip',
    ...(at !== null ? { at } : {}),
    ...(r.reason === 'dropped' ? { reason: 'dropped' as const } : {}),
  };
}

/**
 * Reads the category strip.
 *
 * 🚨 IT NEVER DROPS A LIST THAT HOLDS TASKS. The three originals are always
 * present (their arrays are top-level fields — a file with no strip is every
 * file written before today). A key that has tasks under `lists` but no entry
 * in the strip gets one appended, named after itself: those tasks would
 * otherwise be in the file, paid for on every write, and unreachable.
 */
export function normalizeCategories(raw: unknown, listKeys: string[]): TodoCategory[] {
  const out: TodoCategory[] = [];
  const seen = new Set<string>();
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      const key = typeof r.key === 'string' ? r.key.trim() : '';
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const label = typeof r.label === 'string' ? r.label.trim() : '';
      const color = typeof r.color === 'string' && r.color ? r.color : null;
      out.push({
        key,
        ...(label ? { label } : {}),
        color: color ?? (isBuiltinKey(key) ? DEFAULT_CAT_COLORS[key] : catColorAt(0)),
      });
    }
  }
  for (const key of BUILTIN_KEYS) {
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ key, color: DEFAULT_CAT_COLORS[key] });
  }
  for (const key of listKeys) {
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ key, label: key, color: catColorAt(0) });
  }
  return out;
}

/**
 * Reads a whole todo file. Returns null when the shape is not a todo file at
 * all — the caller then leaves the file alone instead of overwriting it, so a
 * mis-resolved path can never eat a document.
 */
export function normalizeTodoData(raw: unknown, now: number): TodoData | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.wip) || !Array.isArray(r.perso) || !Array.isArray(r.other)) return null;
  const list = (v: unknown[]): Task[] => {
    const out: Task[] = [];
    for (const item of v) {
      const task = normalizeTask(item, now);
      if (task) out.push(task);
    }
    return out;
  };

  const builtins: Record<BuiltinKey, Task[]> = {
    wip: list(r.wip),
    perso: list(r.perso),
    other: list(r.other),
  };
  const lists: Record<string, Task[]> = {};
  if (r.lists && typeof r.lists === 'object' && !Array.isArray(r.lists)) {
    for (const [key, value] of Object.entries(r.lists as Record<string, unknown>)) {
      if (!key || !Array.isArray(value)) continue;
      const tasks = list(value);
      // A file that stored an original under `lists` too (a hand edit, an older
      // migration) hands its tasks to the field that actually gets rendered
      // instead of keeping a second copy nobody reads.
      if (isBuiltinKey(key)) {
        const known = new Set(builtins[key].map(t => t.id));
        builtins[key] = builtins[key].concat(tasks.filter(t => !known.has(t.id)));
        continue;
      }
      lists[key] = tasks;
    }
  }

  const archive: ArchivedTask[] = [];
  if (Array.isArray(r.archive)) {
    for (const item of r.archive) {
      const entry = normalizeArchived(item, now);
      if (entry) archive.push(entry);
    }
  }

  const seq = finite(r.seq);
  const assist = normalizeAssist(r.assist);
  // Numbered on READ, so every reader of an unchanged file — the window, the
  // headless door, the MCP daemon — names the same task #42 (doc 170 §2).
  return ensureNumbers({
    ...builtins,
    ...(Object.keys(lists).length > 0 ? { lists } : {}),
    cats: normalizeCategories(r.cats, Object.keys(lists)),
    ...(archive.length > 0 ? { archive } : {}),
    stats: normalizeStats(r.stats),
    ...(seq !== null && Number.isInteger(seq) && seq > 0 ? { seq } : {}),
    ...(assist ? { assist } : {}),
  });
}

/** Every task across every list, tagged with the list it came from. */
export function allTasks(data: TodoData): Array<{ tab: TabKey; task: Task }> {
  const out: Array<{ tab: TabKey; task: Task }> = [];
  for (const tab of catKeys(data)) {
    for (const task of listOf(data, tab)) out.push({ tab, task });
  }
  return out;
}
