// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaShared — the vocabulary the Agenda widget, its alarm engine and the
 * agent door agree on: what an appointment is, what its recurrence is, and
 * what an alarm attached to it looks like.
 *
 * Same discipline as todoShared: this is read back from a file the user can
 * edit by hand, so every reader below is defensive in ONE direction — a
 * value it cannot trust becomes ABSENT, never a plausible number. A
 * corrupted `minutesBefore: NaN` must not become "rings immediately"; it
 * must become "no alarm."
 *
 * @module widgets/agenda/agendaShared
 */
import { DEFAULT_RING, DEFAULT_RING_SECONDS, DEFAULT_VOLUME, isRingId, type RingId } from '../todo/todoShared';
import { cleanEmail } from '../todo/todoPeople';
import { formatRRule, parseRRule } from './agendaRRule';

function finite(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export const MINUTES_BEFORE_MIN = 0;
/** One week — a longer lead time is not a reminder, it is a due date. */
export const MINUTES_BEFORE_MAX = 10_080;
export const MINUTES_BEFORE_PRESETS = [0, 5, 15, 30, 60, 1440];

export function clampMinutesBefore(v: unknown): number {
  const n = finite(v);
  if (n === null) return 0;
  return Math.max(MINUTES_BEFORE_MIN, Math.min(MINUTES_BEFORE_MAX, Math.round(n)));
}

// ── Recurrence ───────────────────────────────────────────────────────────────
//
// Four kinds, no exceptions, no every-N-weeks. A malformed recurrence must
// never be read as a plausible one — normalizeRecurrence returns null (=
// one-off) rather than guess.

export type RecurrenceKind = 'daily' | 'weekly' | 'monthly' | 'yearly';
const RECURRENCE_KINDS: RecurrenceKind[] = ['daily', 'weekly', 'monthly', 'yearly'];

export type EventRecurrence =
  | { kind: 'daily' }
  | { kind: 'weekly'; weekdays: number[] } // 0=Sun..6=Sat; empty = the startAt's own weekday
  | { kind: 'monthly' } // same day-of-month; clamped on short months (31st → last day)
  | { kind: 'yearly' };

function isWeekday(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 6;
}

/** Reads a stored recurrence. `null` = one-off (including an explicit `kind: 'none'`). */
export function normalizeRecurrence(raw: unknown): EventRecurrence | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const kind = typeof r.kind === 'string' && (RECURRENCE_KINDS as string[]).includes(r.kind)
    ? (r.kind as RecurrenceKind)
    : null;
  if (!kind) return null;
  if (kind === 'weekly') {
    const weekdays = Array.isArray(r.weekdays) ? r.weekdays.filter(isWeekday) : [];
    return { kind: 'weekly', weekdays };
  }
  return { kind };
}

// ── Alarm ────────────────────────────────────────────────────────────────────

/**
 * A wall-clock reminder attached to an appointment: rings `minutesBefore`
 * the (possibly recurring) event's `startAt`.
 *
 * `lastFiredKey` names the OCCURRENCE that last rang (see agendaRecurrence's
 * `Occurrence.key`), never the event — a daily event closed for three days
 * rings once for the occurrence coming up next, not three times to catch up.
 */
export interface AgendaAlarm {
  minutesBefore: number;
  enabled: boolean;
  sound: boolean;
  ring: RingId;
  volume: number;
  ringSeconds: number;
  lastFiredKey: string | null;
  /** A pending "later": ring again at this instant, for `snoozedKey`'s
   *  occurrence — and that REPLACES the schedule (doc 96 §3, sweep A1). */
  snoozedUntil: number | null;
  snoozedKey: string | null;
}

export function normalizeAlarm(raw: unknown): AgendaAlarm | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const minutesBefore = finite(r.minutesBefore);
  if (minutesBefore === null) return null;
  const volume = finite(r.volume);
  const seconds = finite(r.ringSeconds);
  return {
    minutesBefore: clampMinutesBefore(minutesBefore),
    enabled: r.enabled !== false,
    sound: r.sound !== false,
    ring: isRingId(r.ring) ? r.ring : DEFAULT_RING,
    volume: volume === null ? DEFAULT_VOLUME : Math.max(0, Math.min(1, volume)),
    ringSeconds: seconds === null ? DEFAULT_RING_SECONDS : Math.max(0.5, Math.min(60, seconds)),
    lastFiredKey: typeof r.lastFiredKey === 'string' && r.lastFiredKey ? r.lastFiredKey : null,
    // A snooze is a pair; half of one is no snooze at all.
    snoozedUntil: finite(r.snoozedUntil) !== null && typeof r.snoozedKey === 'string' && r.snoozedKey ? finite(r.snoozedUntil) : null,
    snoozedKey: finite(r.snoozedUntil) !== null && typeof r.snoozedKey === 'string' && r.snoozedKey ? r.snoozedKey : null,
  };
}

export function defaultAlarm(minutesBefore = 15): AgendaAlarm {
  return {
    minutesBefore: clampMinutesBefore(minutesBefore),
    enabled: true,
    sound: true,
    ring: DEFAULT_RING,
    volume: DEFAULT_VOLUME,
    ringSeconds: DEFAULT_RING_SECONDS,
    lastFiredKey: null,
    snoozedUntil: null,
    snoozedKey: null,
  };
}

// ── Attendees ────────────────────────────────────────────────────────────────
//
// Who is in an appointment (doc 154 lot 1). Read from Google's `attendees[]`
// and `organizer`, or written by a caller of the agenda door. Same discipline
// as the rest of this file: a value that cannot be trusted becomes ABSENT.

/** A participant's answer to the invitation, in Google's own vocabulary. */
export type AttendeeResponse = 'accepted' | 'declined' | 'tentative' | 'needsAction';
const ATTENDEE_RESPONSES: readonly AttendeeResponse[] = ['accepted', 'declined', 'tentative', 'needsAction'];

export interface AgendaAttendee {
  /** The name the calendar shows for them. Absent when the source gave none. */
  name?: string;
  /** Lower-cased. Absent for the calendar's own owner (`self`) and when unknown. */
  email?: string;
  /** Absent = nobody said (an organizer has no answer to give). */
  response?: AttendeeResponse;
  /** The person who sent the invitation. */
  organizer?: true;
  /**
   * The calendar's owner, i.e. the person using this app. Kept so a list of
   * participants can leave them out; their email is never stored (doc 153: the
   * account's email does not leave main).
   */
  self?: true;
}

export const MAX_ATTENDEES = 100;
const MAX_ATTENDEE_NAME = 200;
// The email rule is shared with the To-do's promises (doc 154 lot 2): one rule,
// in `todoPeople`, re-exported here so no importer of this module moved.
export { cleanEmail } from '../todo/todoPeople';

/** One stored attendee, or null when it names nobody (neither a name nor an email nor `self`). */
export function normalizeAttendee(raw: unknown): AgendaAttendee | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const self = r.self === true;
  const name = typeof r.name === 'string' ? r.name.replace(/\s+/g, ' ').trim().slice(0, MAX_ATTENDEE_NAME) : '';
  // 🚨 The owner's own address is dropped even if a file carries it.
  const email = self ? null : cleanEmail(r.email);
  if (!name && !email && !self) return null;
  const response = typeof r.response === 'string' && (ATTENDEE_RESPONSES as readonly string[]).includes(r.response)
    ? (r.response as AttendeeResponse) : null;
  return {
    ...(name ? { name } : {}),
    ...(email ? { email } : {}),
    ...(response ? { response } : {}),
    ...(r.organizer === true ? { organizer: true as const } : {}),
    ...(self ? { self: true as const } : {}),
  };
}

/**
 * A stored attendee list, or null (= absent) when nothing in it names anybody.
 * Duplicates by email are merged into the first; the list is capped.
 */
export function normalizeAttendees(raw: unknown): AgendaAttendee[] | null {
  if (!Array.isArray(raw)) return null;
  const out: AgendaAttendee[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const a = normalizeAttendee(item);
    if (!a) continue;
    if (a.email) {
      if (seen.has(a.email)) continue;
      seen.add(a.email);
    }
    out.push(a);
    if (out.length >= MAX_ATTENDEES) break;
  }
  return out.length > 0 ? out : null;
}

/** Whether two attendee lists say the same thing, in the same order. */
export function sameAttendees(a: readonly AgendaAttendee[] | undefined, b: readonly AgendaAttendee[] | undefined): boolean {
  if (!a || !b) return !a && !b;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!, y = b[i]!;
    if (x.name !== y.name || x.email !== y.email || x.response !== y.response
      || x.organizer !== y.organizer || x.self !== y.self) return false;
  }
  return true;
}

/** The participants other than the calendar's owner — the people a meeting is WITH. */
export function otherAttendees(event: Pick<AgendaEvent, 'attendees'>): AgendaAttendee[] {
  return (event.attendees ?? []).filter((a) => !a.self);
}

// ── Event ────────────────────────────────────────────────────────────────────

export interface AgendaEvent {
  id: string;
  title: string;
  description?: string;
  location?: string;
  color?: string;
  /** Epoch ms of the first (or only) occurrence. */
  startAt: number;
  /** Epoch ms; absent = shown as a point in time, not a block. */
  endAt?: number;
  allDay?: boolean;
  /** Absent = one-off. */
  recurrence?: EventRecurrence;
  /** Epoch ms after which no further occurrence exists; absent = no end. */
  recurrenceUntil?: number;
  /**
   * A full RFC 5545 rule (`FREQ=WEEKLY;INTERVAL=2;BYDAY=MO`), for what the four
   * simple kinds cannot say (doc 168 lot 2). When present and readable it is
   * the series; `recurrence` is then absent, or the simple kind that says
   * exactly the same thing.
   *
   * 🚨 ADDITIVE on purpose. A reader older than this field (an app not yet
   * updated, an MCP installed from npm) keeps the simple kind it understands.
   * A rule the simple kinds cannot say is written WITHOUT one: an old reader
   * then shows the first date only, rather than dates the series never has.
   */
  rrule?: string;
  /**
   * Days (`YYYY-MM-DD`) on which the series does NOT occur: an occurrence
   * deleted or moved on its own (« cette fois seulement »).
   */
  exdates?: string[];
  /**
   * The series this appointment was detached from: an occurrence moved on its
   * own becomes a one-off that remembers where it came from.
   */
  seriesId?: string;
  /** Task ids from todo_widget.json that should be done before this event —
   *  the explicit "prep tasks" link. Cross-file reference by id only; this
   *  file never carries a copy of the task itself. */
  linkedTaskIds?: string[];
  alarm?: AgendaAlarm;
  createdAt?: number;
  updatedAt?: number;
  /**
   * Where this appointment came from, when it was imported (doc 153):
   * `google:<calendarId>:<eventId>`. The key a re-sync finds it by, so a
   * second sync UPDATES it instead of filing it twice. Absent = made here.
   */
  sourceId?: string;
  /** The appointment's page at its source (calendar.google.com). https only. */
  sourceUrl?: string;
  /** The video link (Meet, or a conferencing add-on's). https only. */
  meetUrl?: string;
  /**
   * Epoch ms of the sync that did not find this imported appointment in its
   * source any more, inside the window that sync read.
   *
   * 🚨 A MARK, never a deletion: the sync cannot tell « deleted upstream »
   * from « moved out of the window » or « the calendar was switched », and an
   * appointment the person relied on must not vanish on that guess. The row
   * says so; deleting it is the person's gesture. Cleared when it reappears.
   */
  upstreamMissingAt?: number;
  /**
   * Who is in it (doc 154 lot 1): Google's attendees and organizer, or what a
   * caller of the agenda door said. Absent = unknown, never « nobody ».
   */
  attendees?: AgendaAttendee[];
  /**
   * Epoch ms of a local edit of an imported appointment that its source has
   * not accepted yet (doc 168 lot 3: offline, refused, timed out). While it is
   * set, a sync does NOT overwrite the fields the source owns: it pushes the
   * edit first. Absent = in step with the source.
   */
  syncPending?: number;
  /**
   * Days (`YYYY-MM-DD`) whose occurrence the person marked as done. A one-off
   * carries at most its own day; a series carries one per occurrence done.
   *
   * ADDITIVE and local: never sent to a source, and a reader older than this
   * field simply does not show the mark. An appointment moved to another day
   * is not done on that day.
   */
  doneDays?: string[];
}

/** Done marks kept on one appointment; the oldest go first past the cap. */
export const MAX_DONE_DAYS = 500;

/** Whether the occurrence starting at `occurrenceStart` was marked as done. */
export function isOccurrenceDone(event: Pick<AgendaEvent, 'doneDays'>, occurrenceStart: number): boolean {
  return !!event.doneDays && event.doneDays.includes(dayKey(occurrenceStart));
}

/**
 * The event with the occurrence of `day` marked done, or not. The same object
 * when nothing changes or when `day` is not a readable day.
 */
export function withOccurrenceDone(event: AgendaEvent, day: string, done: boolean): AgendaEvent {
  if (dayKeyStart(day) === null) return event;
  const current = event.doneDays ?? [];
  if (current.includes(day) === done) return event;
  const next = done ? [...current, day].slice(-MAX_DONE_DAYS) : current.filter(d => d !== day);
  if (next.length > 0) return { ...event, doneDays: next };
  const { doneDays: _dropped, ...rest } = event;
  return rest;
}

export const MAX_TITLE_CHARS = 200;
export const MAX_SOURCE_ID_CHARS = 400;
const MAX_URL_CHARS = 2000;

/** An https URL kept as written, or null. A `javascript:` link never reaches a button. */
export function httpsUrl(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const url = v.trim();
  return url.length <= MAX_URL_CHARS && /^https:\/\/[^\s]+$/i.test(url) ? url : null;
}
export const MAX_DESCRIPTION_CHARS = 4000;
export const MAX_LOCATION_CHARS = 200;
/** Exceptions kept on one series. */
export const MAX_EXDATES = 500;

/** Whether an appointment repeats, by either spelling (the simple kind or a full rule). */
export function isSeries(event: Pick<AgendaEvent, 'recurrence' | 'rrule'>): boolean {
  return !!event.recurrence || !!event.rrule;
}

/**
 * The sources an edit made here is sent back to (doc 168 lots 3-4): Google
 * and CalDAV. Any other source (an ICS subscription) is read-only.
 */
export const WRITABLE_SOURCE_PREFIXES: readonly string[] = ['google:', 'caldav:'];

/** Whether an edit of this imported appointment is sent back to its source. */
export function isWritableSource(sourceId: string | undefined): boolean {
  if (!sourceId || !WRITABLE_SOURCE_PREFIXES.some(p => sourceId.startsWith(p))) return false;
  // A CalDAV occurrence of a series (`…#<stamp>`) lives in an override inside
  // the series' resource, which the app does not write (doc 168 lot 4).
  return !(sourceId.startsWith('caldav:') && sourceId.includes('#'));
}

/** The fields an imported appointment's source owns: an edit of one of them is sent back. */
export const SOURCE_OWNED_KEYS = ['title', 'startAt', 'endAt', 'allDay', 'location', 'description'] as const;

/** Whether `next` changed a field the source owns, compared with `before`. */
export function changesSourceFields(before: AgendaEvent, next: AgendaEvent): boolean {
  return SOURCE_OWNED_KEYS.some(k => before[k] !== next[k]);
}

/**
 * The data with `sourceId` remembered as deleted here (doc 168 lot 3), so a
 * re-sync does not bring it back. The oldest go first past the cap.
 */
export function withDismissedSource(data: AgendaData, sourceId: string | undefined): AgendaData {
  if (!sourceId) return data;
  const list = data.dismissedSources ?? [];
  if (list.includes(sourceId)) return data;
  return { ...data, dismissedSources: [...list, sourceId].slice(-MAX_DISMISSED_SOURCES) };
}

/** Reads one stored event; null when it carries no id, no title, or no readable start. */
export function normalizeEvent(raw: unknown): AgendaEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' ? r.id : '';
  const title = typeof r.title === 'string' ? r.title.slice(0, MAX_TITLE_CHARS) : '';
  const startAt = finite(r.startAt);
  if (!id || !title || startAt === null) return null;

  const endAt = finite(r.endAt);
  const recurrenceUntil = finite(r.recurrenceUntil);
  const recurrence = normalizeRecurrence(r.recurrence);
  // A rule this build cannot read is DROPPED, never guessed (agendaRRule's header).
  const parsedRule = parseRRule(r.rrule);
  const rrule = parsedRule ? formatRRule(parsedRule) : null;
  const exdates = Array.isArray(r.exdates)
    ? Array.from(new Set(r.exdates.filter((v): v is string => typeof v === 'string' && dayKeyStart(v) !== null))).slice(0, MAX_EXDATES)
    : [];
  const seriesId = typeof r.seriesId === 'string' ? r.seriesId.slice(0, 100) : '';
  const syncPending = finite(r.syncPending);
  const alarm = normalizeAlarm(r.alarm);
  const createdAt = finite(r.createdAt);
  const updatedAt = finite(r.updatedAt);
  const sourceId = typeof r.sourceId === 'string' ? r.sourceId.trim().slice(0, MAX_SOURCE_ID_CHARS) : '';
  const sourceUrl = httpsUrl(r.sourceUrl);
  const meetUrl = httpsUrl(r.meetUrl);
  const upstreamMissingAt = finite(r.upstreamMissingAt);
  const attendees = normalizeAttendees(r.attendees);
  const linkedTaskIds = Array.isArray(r.linkedTaskIds)
    ? Array.from(new Set(r.linkedTaskIds.filter((v): v is string => typeof v === 'string' && v.length > 0)))
    : [];
  const doneDays = Array.isArray(r.doneDays)
    ? Array.from(new Set(r.doneDays.filter((v): v is string => typeof v === 'string' && dayKeyStart(v) !== null))).slice(-MAX_DONE_DAYS)
    : [];

  return {
    id,
    title,
    startAt,
    ...(typeof r.description === 'string' && r.description
      ? { description: r.description.slice(0, MAX_DESCRIPTION_CHARS) } : {}),
    ...(typeof r.location === 'string' && r.location ? { location: r.location.slice(0, MAX_LOCATION_CHARS) } : {}),
    ...(typeof r.color === 'string' && r.color ? { color: r.color } : {}),
    // endAt must postdate startAt — an inverted or equal span is not a block.
    ...(endAt !== null && endAt > startAt ? { endAt } : {}),
    ...(r.allDay === true ? { allDay: true } : {}),
    ...(recurrence ? { recurrence } : {}),
    ...(recurrenceUntil !== null ? { recurrenceUntil } : {}),
    ...(rrule ? { rrule } : {}),
    // Exceptions only mean something on a series.
    ...((recurrence || rrule) && exdates.length > 0 ? { exdates } : {}),
    ...(seriesId ? { seriesId } : {}),
    ...(linkedTaskIds.length > 0 ? { linkedTaskIds } : {}),
    ...(alarm ? { alarm } : {}),
    ...(createdAt !== null ? { createdAt } : {}),
    ...(updatedAt !== null ? { updatedAt } : {}),
    ...(sourceId ? { sourceId } : {}),
    ...(sourceUrl ? { sourceUrl } : {}),
    ...(meetUrl ? { meetUrl } : {}),
    // A mark only means something on an imported appointment.
    ...(sourceId && upstreamMissingAt !== null ? { upstreamMissingAt } : {}),
    ...(attendees ? { attendees } : {}),
    // Pending only means something on an imported appointment.
    ...(sourceId && syncPending !== null ? { syncPending } : {}),
    ...(doneDays.length > 0 ? { doneDays } : {}),
  };
}

export interface AgendaData {
  events: AgendaEvent[];
  /**
   * The `sourceId`s of imported appointments the person deleted HERE only
   * (doc 168 lot 3): a re-sync must not bring them back. Absent = none.
   */
  dismissedSources?: string[];
}

/** Dismissed imports kept; the oldest go first past this. */
export const MAX_DISMISSED_SOURCES = 2000;

export function emptyAgendaData(): AgendaData {
  return { events: [] };
}

/**
 * Reads a whole agenda file. Returns null when the shape is not an agenda
 * file at all — the caller then leaves the file alone instead of
 * overwriting it, so a mis-resolved path can never eat a document.
 */
export function normalizeAgendaData(raw: unknown): AgendaData | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.events)) return null;
  const events: AgendaEvent[] = [];
  for (const item of r.events) {
    const event = normalizeEvent(item);
    if (event) events.push(event);
  }
  const dismissed = Array.isArray(r.dismissedSources)
    ? Array.from(new Set(r.dismissedSources.filter((v): v is string => typeof v === 'string' && v.length > 0 && v.length <= MAX_SOURCE_ID_CHARS)))
      .slice(-MAX_DISMISSED_SOURCES)
    : [];
  return dismissed.length > 0 ? { events, dismissedSources: dismissed } : { events };
}

export function newEventId(): string {
  return `ev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Local calendar day as `YYYY-MM-DD` — shared by the recurrence walk, the
 *  list view's day grouping and the alarm engine's occurrence keys. */
export function dayKey(at: number): string {
  const d = new Date(at);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * The other direction: a `YYYY-MM-DD` back to the epoch ms bounding that
 * LOCAL day. `null` for anything that is not a day key.
 *
 * 🚨 Built from local calendar parts, never `new Date(key)` — the spec reads
 * a bare date string as midnight **UTC**, so west of Greenwich `new
 * Date('2026-09-10')` is the 9th and every window computed from it would be
 * shifted by a day (see parseExternalDate in agendaDateInput for the same
 * trap on the agent door). `dayKeyStart(dayKey(t))` round-trips by
 * construction because both sides read the same local calendar.
 */
export function dayKeyStart(key: string): number | null {
  const m = DAY_KEY.exec(key);
  if (!m) return null;
  const [, y, mo, d] = m;
  const at = new Date(Number(y), Number(mo) - 1, Number(d), 0, 0, 0, 0);
  // Rejects `2026-02-31`, which the constructor would roll into March.
  if (at.getMonth() !== Number(mo) - 1 || at.getDate() !== Number(d)) return null;
  return at.getTime();
}

/** The last millisecond of that local day, or null. */
export function dayKeyEnd(key: string): number | null {
  const start = dayKeyStart(key);
  if (start === null) return null;
  const d = new Date(start);
  // 🚨 Not `start + 86_399_999`: on a day that loses or gains an hour to
  // daylight saving that lands an hour inside the next day, or an hour short
  // of this one — the day a spring-forward event at 23:30 would go missing.
  d.setDate(d.getDate() + 1);
  return d.getTime() - 1;
}
