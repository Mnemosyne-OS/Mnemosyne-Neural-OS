// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaGoogleSync — Google Calendar events entering the local Agenda (doc 153).
 *
 * The local file stays the one calendar the app reads (the alarms, the voice,
 * the agent door all read `agenda_widget.json`). Google's events are COPIED in
 * through the store, each carrying `sourceId = google:<calendarId>:<eventId>`,
 * and a re-sync finds them again by that key: it updates, it never files twice.
 *
 * Who owns what on an imported appointment:
 * - Google owns its title, its times, its place, its notes and its links: a
 *   re-sync overwrites them.
 * - The person owns what Google has no word for: the reminder, the colour, the
 *   prep tasks. A re-sync never touches those.
 *
 * Both ways since doc 168 lot 3:
 * - An edit made here of what Google owns marks the appointment `syncPending`
 *   (agendaActions / agendaOps). The Agenda sends it with
 *   {@link pushPendingGoogle}, and every sync sends what is still pending
 *   BEFORE it reads.
 * - While an edit is pending, a sync does not overwrite it. When Google
 *   changed the event AFTER the local edit (its `updated` is later), Google
 *   wins: the last change wins, and the sync line says how many.
 * - An imported appointment deleted here is remembered (`dismissedSources`):
 *   a re-sync does not bring it back, and Google is not touched.
 * - Several Google calendars, each read on its own: the person picks them.
 *
 * 🚨 An appointment Google no longer returns is MARKED, never deleted
 * (`upstreamMissingAt`), and only when it sat INSIDE the window just read and
 * that read was complete: outside the window nothing was measured, and a
 * truncated read measured only part of it.
 *
 * @module widgets/agenda/agendaGoogleSync
 */
import { clearSyncMark, mutateAgenda, loadAgenda, readAgendaState } from './agendaStore';
import { isSeries, newEventId, normalizeAttendees, normalizeEvent, sameAttendees, type AgendaData, type AgendaEvent } from './agendaShared';
import { withDeadlineCode } from '../../../lib/ipcTimeout';
import { readGoogleCalendarChoice } from './agendaSourcePrefs';

export const GOOGLE_SOURCE_PREFIX = 'google:';

/** How far back and ahead one sync reads. */
export const SYNC_BACK_MS = 30 * 86_400_000;
export const SYNC_AHEAD_MS = 180 * 86_400_000;

export function googleSourceId(calendarId: string, eventId: string): string {
  return `${GOOGLE_SOURCE_PREFIX}${calendarId}:${eventId}`;
}

/** Whether an appointment was imported from Google. */
export function isFromGoogle(event: Pick<AgendaEvent, 'sourceId'>): boolean {
  return !!event.sourceId && event.sourceId.startsWith(GOOGLE_SOURCE_PREFIX);
}

/** The calendar and event a Google `sourceId` names, or null. Neither id carries a colon. */
export function parseGoogleSourceId(sourceId: string | undefined): { calendarId: string; eventId: string } | null {
  if (!sourceId || !sourceId.startsWith(GOOGLE_SOURCE_PREFIX)) return null;
  const rest = sourceId.slice(GOOGLE_SOURCE_PREFIX.length);
  const cut = rest.lastIndexOf(':');
  if (cut <= 0 || cut === rest.length - 1) return null;
  return { calendarId: rest.slice(0, cut), eventId: rest.slice(cut + 1) };
}

export interface FetchedWindow {
  events: CalendarEventDTO[];
  from: number;
  to: number;
  truncated: boolean;
}

export interface MergeOutcome {
  data: AgendaData;
  added: number;
  updated: number;
  /** Newly marked as not found in Google this time. */
  missing: number;
  /** Local edits not yet sent that Google replaced, because Google changed the event later. */
  conflicts: number;
}

/** The fields Google owns, read off a DTO, in the shape `normalizeEvent` reads. */
function ownedFields(dto: CalendarEventDTO): Partial<AgendaEvent> {
  const attendees = normalizeAttendees(dto.attendees);
  return {
    title: dto.title,
    startAt: dto.startAt,
    ...(dto.endAt !== undefined ? { endAt: dto.endAt } : {}),
    ...(dto.allDay ? { allDay: true } : {}),
    ...(dto.location ? { location: dto.location } : {}),
    ...(dto.description ? { description: dto.description } : {}),
    ...(dto.htmlLink ? { sourceUrl: dto.htmlLink } : {}),
    ...(dto.meetUrl ? { meetUrl: dto.meetUrl } : {}),
    // Google owns who is invited and how each answered (doc 154): a re-sync
    // brings the new answers in. Normalised HERE so the comparison below sees
    // the shape the file will hold, not Google's.
    ...(attendees ? { attendees } : {}),
  };
}

/** Scalar fields Google owns, compared with `!==`. */
const OWNED_KEYS = ['title', 'startAt', 'endAt', 'allDay', 'location', 'description', 'sourceUrl', 'meetUrl'] as const;

/**
 * The next file, and what changed. Pure; returns the SAME `data` when nothing
 * did, so `mutateAgenda` writes nothing.
 */
export function mergeGoogleEvents(data: AgendaData, fetched: FetchedWindow, now: number, calendarId?: string): MergeOutcome {
  const bySource = new Map<string, number>();
  data.events.forEach((e, i) => { if (e.sourceId) bySource.set(e.sourceId, i); });
  const m: GoogleMerge = {
    bySource,
    events: [...data.events],
    seen: new Set<string>(),
    calendars: new Set<string>(calendarId ? [calendarId] : []),
    dismissed: new Set(data.dismissedSources ?? []),
    added: 0,
    updated: 0,
    missing: 0,
    conflicts: 0,
  };

  for (const dto of fetched.events) mergeOneGoogle(m, dto, now);

  // Only a complete read of the window can say an appointment is gone from it.
  if (!fetched.truncated) markMissingGoogle(m, fetched, now);

  const { events, added, updated, missing, conflicts } = m;
  if (added === 0 && updated === 0 && missing === 0) return { data, added, updated, missing, conflicts };
  return { data: { ...data, events }, added, updated, missing, conflicts };
}

/** What one merge carries from event to event: the next list and its counts. */
interface GoogleMerge {
  bySource: Map<string, number>;
  events: AgendaEvent[];
  seen: Set<string>;
  calendars: Set<string>;
  dismissed: Set<string>;
  added: number;
  updated: number;
  missing: number;
  conflicts: number;
}

/** One event Google returned: filed, updated, kept, or skipped. */
function mergeOneGoogle(m: GoogleMerge, dto: CalendarEventDTO, now: number): void {
  const { events } = m;
  const sid = googleSourceId(dto.calendarId, dto.id);
  m.calendars.add(dto.calendarId);
  if (m.seen.has(sid)) return;
  m.seen.add(sid);
  // Deleted here by the person: it stays deleted here.
  if (m.dismissed.has(sid)) return;
  const at = m.bySource.get(sid);
  if (at === undefined) {
    const fresh = normalizeEvent({ id: newEventId(), ...ownedFields(dto), sourceId: sid, createdAt: now, updatedAt: now });
    if (fresh) { events.push(fresh); m.added += 1; }
    return;
  }
  const current = events[at];
  if (!current) return;
  // A local edit not yet in Google is kept, unless Google changed the event
  // after it: then the last change wins, and it is counted.
  let googleWins = false;
  if (current.syncPending !== undefined) {
    if (dto.updated === undefined || dto.updated <= current.syncPending) {
      if (current.upstreamMissingAt !== undefined) {
        const { upstreamMissingAt: _m, ...back } = current;
        events[at] = back;
        m.updated += 1;
      }
      return;
    }
    googleWins = true;
  }
  const owned = ownedFields(dto);
  // 🚨 The list of people is an ARRAY: compared by reference it would differ
  // on every sync, and every sync would rewrite the file (doc 154).
  const changed = googleWins
    || current.upstreamMissingAt !== undefined
    || OWNED_KEYS.some((k) => current[k] !== owned[k])
    || !sameAttendees(current.attendees, owned.attendees);
  if (!changed) return;
  const next: Record<string, unknown> = { ...current, updatedAt: now };
  for (const k of OWNED_KEYS) delete next[k];
  delete next.attendees;
  delete next.upstreamMissingAt;
  delete next.syncPending;
  const normalized = normalizeEvent({ ...next, ...owned });
  if (normalized) {
    events[at] = normalized;
    m.updated += 1;
    if (googleWins) m.conflicts += 1;
  }
}

/** The appointments of the calendars read that this complete read did not return, marked. */
function markMissingGoogle(m: GoogleMerge, fetched: FetchedWindow, now: number): void {
  const { events, seen, calendars } = m;
  // The calendars this read covered; with no event at all, the primary one.
  if (calendars.size === 0) calendars.add('primary');
  events.forEach((e, i) => {
    const sid = e.sourceId;
    if (!sid || seen.has(sid) || e.upstreamMissingAt !== undefined) return;
    const fromThisRead = [...calendars].some((c) => sid.startsWith(`${GOOGLE_SOURCE_PREFIX}${c}:`));
    if (!fromThisRead || e.startAt < fetched.from || e.startAt >= fetched.to) return;
    events[i] = { ...e, upstreamMissingAt: now };
    m.missing += 1;
  });
}

/** Every reason a sync can stop, as a code the widget has a sentence for. */
export type SyncErrorCode = string;

export type SyncResult =
  | {
      ok: true; added: number; updated: number; truncated: boolean; at: number;
      /** Newly marked as not found this time. */
      missing: number;
      /** How many Google events the read returned: what makes « nothing new » and « empty » two sentences. */
      read: number;
      /** Every imported appointment marked not found right now, old marks included. */
      missingTotal: number;
      /** Local edits Google replaced because it changed the event later (doc 168 lot 3). */
      conflicts?: number;
      /** Local edits still not accepted by Google after this sync. */
      pending?: number;
      /** Local edits Google refused for good (a calendar shared to read): Google's version is back. */
      refused?: number;
      /** Calendars that refused on their own this time (the others were read). */
      failedCalendars?: Array<{ calendarId: string; error: string }>;
    }
  | { ok: false; error: SyncErrorCode };

type T = (key: string, params?: Record<string, string | number>) => string;

/**
 * What a sync found, in one sentence (the gear's line and the voice say the
 * same). 🚨 It says what IS: « 6 Google appointments, nothing new » and
 * « Google calendar empty over the period » are two different worlds that
 * « 0 added, 0 updated » used to print identically.
 */
export function syncSummary(res: Extract<SyncResult, { ok: true }>, t: T): string {
  const parts: string[] = [];
  if (res.read === 0) parts.push(t('agenda.google.sum.empty'));
  else if (res.added + res.updated === 0) parts.push(t('agenda.google.sum.nothingNew', { read: res.read }));
  else parts.push(t('agenda.google.sum.changed', { read: res.read, added: res.added, updated: res.updated }));
  if (res.missingTotal > 0) parts.push(t('agenda.google.sum.missing', { count: res.missingTotal }));
  if (res.conflicts) parts.push(t('agenda.google.sum.conflicts', { count: res.conflicts }));
  if (res.pending) parts.push(t('agenda.google.sum.pending', { count: res.pending }));
  if (res.refused) parts.push(t('agenda.google.sum.refused', { count: res.refused }));
  if (res.failedCalendars?.length) parts.push(t('agenda.google.sum.failed', { count: res.failedCalendars.length }));
  if (res.truncated) parts.push(t('agenda.google.sum.truncated'));
  return parts.join(' ');
}

/** Imported appointments currently marked not found in Google. */
export function countMissing(data: AgendaData): number {
  return data.events.filter((e) => isFromGoogle(e) && e.upstreamMissingAt !== undefined).length;
}

/** Main bounds each page at 15 s and reads up to four. */
const LIST_TIMEOUT_MS = 70_000;

/** One push is one PATCH, bounded like any calendar call. */
const PUSH_TIMEOUT_MS = 20_000;

/** The appointments with a local edit Google has not accepted yet. */
export function pendingGoogle(events: readonly AgendaEvent[]): AgendaEvent[] {
  return events.filter(e => e.syncPending !== undefined && isFromGoogle(e));
}

/**
 * Refusals the same edit meets again on every try: no right to write on this
 * calendar (a share to read), an edit Google cannot apply. Keeping the mark
 * would retry forever and keep the copy here apart from Google's for good.
 */
const REFUSED_FOR_GOOD = new Set(['FORBIDDEN', 'BAD_REQUEST']);

export interface PushOutcome {
  pushed: number;
  /** Refusals that may pass next time (network, timeout, rate limit): the mark stays. */
  failed: number;
  /** Refused for good: the mark is cleared, the next read puts Google's version back. */
  refused: number;
  lastError: string | null;
}

let pushing: Promise<PushOutcome> | null = null;

/**
 * Sends every pending edit to Google (doc 168 lot 3), one PATCH each.
 *
 * A success clears the mark, but only if no newer edit came in during the
 * call (the mark is compared, not just deleted). A refusal that may pass next
 * time keeps the mark: the next sync tries again and does not overwrite the
 * edit meanwhile. A refusal for good (REFUSED_FOR_GOOD) clears it and is
 * counted: the next read lets Google win.
 * 🎭 NOT_FOUND (deleted in Google) keeps the mark: the sync then marks the
 * appointment missing, the person decides.
 *
 * One push at a time: a call while one runs gets that run's answer (two PATCH
 * of the same edit would cost quota, never data).
 */
export function pushPendingGoogle(): Promise<PushOutcome> {
  if (pushing) return pushing;
  const run = runPush();
  pushing = run;
  void run.then(() => { if (pushing === run) pushing = null; }, () => { if (pushing === run) pushing = null; });
  return run;
}

async function runPush(): Promise<PushOutcome> {
  const status = readAgendaState().status;
  if (status !== 'ready') return { pushed: 0, failed: 0, refused: 0, lastError: null };
  let pushed = 0;
  let failed = 0;
  let refused = 0;
  let lastError: string | null = null;
  for (const event of pendingGoogle(readAgendaState().data.events)) {
    const ids = parseGoogleSourceId(event.sourceId);
    if (!ids) continue;
    const mark = event.syncPending;
    let res: Awaited<ReturnType<typeof window.mnemo.calendar.updateEvent>>;
    try {
      res = await withDeadlineCode(window.mnemo.calendar.updateEvent({
        calendarId: ids.calendarId,
        eventId: ids.eventId,
        title: event.title,
        startAt: event.startAt,
        ...(event.endAt !== undefined ? { endAt: event.endAt } : {}),
        ...(event.allDay ? { allDay: true } : {}),
        ...(event.location ? { location: event.location } : {}),
        ...(event.description ? { description: event.description } : {}),
      }), 'TIMEOUT', PUSH_TIMEOUT_MS);
    } catch (err) {
      failed += 1;
      lastError = err instanceof Error && err.message === 'TIMEOUT' ? 'TIMEOUT' : 'NETWORK';
      console.warn('[AgendaGoogle] push failed:', lastError);
      continue;
    }
    if (!res?.success) {
      lastError = res?.error ?? 'NETWORK';
      console.warn('[AgendaGoogle] push refused:', lastError);
      if (REFUSED_FOR_GOOD.has(lastError)) {
        refused += 1;
        await clearSyncMark(event.id, mark);
      } else {
        failed += 1;
      }
      continue;
    }
    pushed += 1;
    await clearSyncMark(event.id, mark);
  }
  return { pushed, failed, refused, lastError };
}

/**
 * Refusals about the sign-in itself: every calendar would answer the same, and
 * the next step is a consent, so the sync stops on the first one.
 */
const ACCOUNT_WIDE = new Set(['NO_CLIENT', 'NOT_CONNECTED', 'TOKEN_EXPIRED', 'SCOPE_MISSING', 'API_NOT_ENABLED', 'NETWORK_OFFLINE']);

/**
 * One sync: send what is pending, then read each chosen Google calendar and
 * merge it through the store (one write per calendar, or none when nothing
 * changed).
 *
 * 🚨 A calendar that refuses on its own (a share withdrawn: NOT_FOUND,
 * FORBIDDEN) does not stop the others: it is named in `failedCalendars` and
 * the sync line says how many were not read. An Agenda silently missing a
 * calendar reads as complete; an Agenda missing ALL of them because one died
 * is worse. Only a refusal about the sign-in itself stops everything.
 */
export async function syncGoogleCalendar(now: number = Date.now(), calendarIds: readonly string[] = readGoogleCalendarChoice()): Promise<SyncResult> {
  const status = readAgendaState().status;
  if (status === 'idle' || status === 'loading') await loadAgenda();
  if (readAgendaState().status !== 'ready') return { ok: false, error: 'AGENDA_NOT_READY' };
  const push = await pushPendingGoogle();
  const ids = calendarIds.length > 0 ? calendarIds : ['primary'];
  let added = 0; let updated = 0; let missing = 0; let conflicts = 0; let read = 0;
  let truncated = false;
  let lastData: AgendaData | null = null;
  const failedCalendars: Array<{ calendarId: string; error: string }> = [];
  for (const calendarId of ids) {
    let res: Awaited<ReturnType<typeof window.mnemo.calendar.listEvents>>;
    try {
      res = await withDeadlineCode(
        window.mnemo.calendar.listEvents({ from: now - SYNC_BACK_MS, to: now + SYNC_AHEAD_MS, ...(calendarId !== 'primary' ? { calendarId } : {}) }),
        'TIMEOUT', LIST_TIMEOUT_MS,
      );
    } catch (err) {
      const code = err instanceof Error && err.message === 'TIMEOUT' ? 'TIMEOUT' : 'NETWORK';
      console.warn('[AgendaGoogle] list failed:', code);
      failedCalendars.push({ calendarId, error: code });
      continue;
    }
    if (!res?.success || !res.data) {
      const code = res?.error ?? 'NETWORK';
      if (ACCOUNT_WIDE.has(code)) return { ok: false, error: code };
      failedCalendars.push({ calendarId, error: code });
      continue;
    }
    const fetched = res.data;
    let outcome: MergeOutcome | null = null;
    const wrote = await mutateAgenda((data) => {
      outcome = mergeGoogleEvents(data, fetched, now, calendarId);
      return outcome.data;
    });
    const o = outcome as MergeOutcome | null;
    if (!o) return { ok: false, error: 'AGENDA_NOT_READY' };
    if (o.added + o.updated + o.missing > 0 && !wrote) return { ok: false, error: 'WRITE_FAILED' };
    added += o.added; updated += o.updated; missing += o.missing; conflicts += o.conflicts;
    read += fetched.events.length;
    truncated = truncated || fetched.truncated;
    lastData = o.data;
  }
  // Nothing read at all: the first refusal is the answer, not « 0 appointments ».
  const firstFailure = failedCalendars[0];
  if (firstFailure && failedCalendars.length === ids.length) return { ok: false, error: firstFailure.error };
  const finalData = lastData ?? readAgendaState().data;
  return {
    ok: true, added, updated, missing, truncated, at: now, read,
    missingTotal: countMissing(finalData), conflicts, pending: pendingGoogle(readAgendaState().data.events).length,
    ...(push.refused > 0 ? { refused: push.refused } : {}),
    ...(failedCalendars.length > 0 ? { failedCalendars } : {}),
  };
}

/** How far before its start an appointment can be joined. */
export const JOIN_LEAD_MS = 15 * 60_000;
/** An appointment with no end is joinable this long after it starts. */
export const JOIN_DEFAULT_SPAN_MS = 60 * 60_000;

/**
 * The appointment whose video link « rejoins ma réunion » opens: one going on
 * now, else the next one starting within 15 minutes; never one without a link,
 * never a past one. Pure, so the voice and the tests read the same rule.
 */
export function meetingToJoin(events: readonly AgendaEvent[], now: number): AgendaEvent | null {
  let current: { e: AgendaEvent; start: number } | null = null;
  let next: { e: AgendaEvent; start: number } | null = null;
  for (const e of events) {
    if (!e.meetUrl || e.allDay) continue;
    const end = e.endAt ?? e.startAt + JOIN_DEFAULT_SPAN_MS;
    if (e.startAt <= now && now < end) {
      // Two at once: the one that started last is the one being joined.
      if (!current || e.startAt > current.start) current = { e, start: e.startAt };
    } else if (e.startAt > now && e.startAt - now <= JOIN_LEAD_MS) {
      if (!next || e.startAt < next.start) next = { e, start: e.startAt };
    }
  }
  return current?.e ?? next?.e ?? null;
}

/**
 * The appointment on right now, for a recording started now (doc 153 §5):
 * the same rule as `meetingToJoin` without needing a link, so an in-person
 * meeting is linked too. Null when nothing is on.
 */
export function meetingNow(events: readonly AgendaEvent[], now: number): AgendaEvent | null {
  let best: AgendaEvent | null = null;
  for (const e of events) {
    if (e.allDay || isSeries(e)) continue;
    const end = e.endAt ?? e.startAt + JOIN_DEFAULT_SPAN_MS;
    const on = (e.startAt - JOIN_LEAD_MS <= now && now < end);
    if (!on) continue;
    // A video meeting first, then the one that started last.
    if (!best || (!!e.meetUrl && !best.meetUrl) || (!!e.meetUrl === !!best.meetUrl && e.startAt > best.startAt)) best = e;
  }
  return best;
}
