// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaExternalSync — ICS subscriptions and CalDAV calendars entering the
 * local Agenda (doc 168 lot 4). The same contract as the Google import
 * (agendaGoogleSync, doc 153 §3), for every other calendar:
 *
 * - each appointment is COPIED in with a `sourceId` a re-sync finds it by:
 *   `ics:<source>:<key>` or `caldav:<source>:<resource>:<uid>`, plus
 *   `#<stamp>` for an occurrence of a series (read-only: an occurrence lives in
 *   an override this app does not write);
 * - the source owns title, times, place and note; the person owns the
 *   reminder, the colour and the prep tasks;
 * - one no longer returned is MARKED, never deleted, and only inside a window
 *   read completely;
 * - a delete made here is remembered (`dismissedSources`);
 * - a CalDAV edit made here is marked `syncPending` and written back
 *   (`calendarSources:updateEvent`); while it is pending the sync does not
 *   overwrite it, unless the server changed the event later.
 *
 * @module widgets/agenda/agendaExternalSync
 */
import { clearSyncMark, mutateAgenda, readAgendaState, loadAgenda } from './agendaStore';
import { newEventId, normalizeEvent, type AgendaData, type AgendaEvent } from './agendaShared';
import { withDeadlineCode } from '../../../lib/ipcTimeout';

export const ICS_PREFIX = 'ics:';
export const CALDAV_PREFIX = 'caldav:';
/** One fetch reads a few calendars, each bounded at 15 s by main. */
const FETCH_TIMEOUT_MS = 90_000;
const PUSH_TIMEOUT_MS = 40_000;

/** The same window as the Google sync: 30 days back, 180 ahead. */
export const EXTERNAL_BACK_MS = 30 * 86_400_000;
export const EXTERNAL_AHEAD_MS = 180 * 86_400_000;

/** The key a re-sync finds an appointment of `source` by. */
export function externalSourceId(source: Pick<CalendarSourceDTO, 'id' | 'kind'>, dto: ExternalEventDTO): string {
  if (source.kind === 'ics') return `${ICS_PREFIX}${source.id}:${encodeURIComponent(dto.key)}`;
  const stamp = dto.recurring ? dto.key.slice(dto.key.indexOf('#') + 1) : '';
  return `${CALDAV_PREFIX}${source.id}:${encodeURIComponent(dto.resource ?? '')}:${encodeURIComponent(dto.uid)}${stamp ? `#${stamp}` : ''}`;
}

/** The source of any external appointment, or null. */
export function sourceOfExternal(sourceId: string | undefined): string | null {
  if (!sourceId) return null;
  const prefix = sourceId.startsWith(ICS_PREFIX) ? ICS_PREFIX : sourceId.startsWith(CALDAV_PREFIX) ? CALDAV_PREFIX : null;
  if (!prefix) return null;
  const rest = sourceId.slice(prefix.length);
  const cut = rest.indexOf(':');
  return cut > 0 ? rest.slice(0, cut) : null;
}

/**
 * What a writable CalDAV `sourceId` names, or null: an ICS one, an occurrence
 * of a series (`#`), or anything unreadable.
 */
export function parseCaldavSourceId(sourceId: string | undefined): { source: string; resource: string; uid: string } | null {
  if (!sourceId || !sourceId.startsWith(CALDAV_PREFIX) || sourceId.includes('#')) return null;
  const parts = sourceId.slice(CALDAV_PREFIX.length).split(':');
  if (parts.length !== 3) return null;
  const [source, res, uid] = parts as [string, string, string];
  try {
    const resource = decodeURIComponent(res);
    const decodedUid = decodeURIComponent(uid);
    return source && resource && decodedUid ? { source, resource, uid: decodedUid } : null;
  } catch (err) {
    console.warn('[AgendaExternal] unreadable caldav source id:', err instanceof Error ? err.name : 'error');
    return null;
  }
}

/** The resource path any CalDAV `sourceId` carries, occurrences (`#…`) included; null when unreadable. */
function caldavResourceOf(sourceId: string): string | null {
  const parts = sourceId.slice(CALDAV_PREFIX.length).split(':');
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    return decodeURIComponent(parts[1]) || null;
  } catch (err) {
    console.warn('[AgendaExternal] unreadable caldav resource:', err instanceof Error ? err.name : 'error');
    return null;
  }
}

/** The path of each calendar a read covered, ending with a slash (`/cal/work` is not `/cal/work-private/`). */
function calendarPaths(urls: readonly string[] | undefined): string[] {
  const out: string[] = [];
  for (const url of urls ?? []) {
    try {
      const path = new URL(url).pathname;
      out.push(path.endsWith('/') ? path : `${path}/`);
    } catch (err) {
      console.warn('[AgendaExternal] unreadable calendar url:', err instanceof Error ? err.name : 'error');
    }
  }
  return out;
}

export interface ExternalMerge {
  data: AgendaData;
  added: number;
  updated: number;
  missing: number;
  conflicts: number;
}

const OWNED_KEYS = ['title', 'startAt', 'endAt', 'allDay', 'location', 'description', 'sourceUrl'] as const;

function owned(dto: ExternalEventDTO): Partial<AgendaEvent> {
  return {
    title: dto.title,
    startAt: dto.startAt,
    ...(dto.endAt !== undefined ? { endAt: dto.endAt } : {}),
    ...(dto.allDay ? { allDay: true } : {}),
    ...(dto.location ? { location: dto.location } : {}),
    ...(dto.description ? { description: dto.description } : {}),
    ...(dto.url ? { sourceUrl: dto.url } : {}),
  };
}

/** The next file, and what changed. Pure; the SAME `data` when nothing did. */
export function mergeExternalEvents(
  data: AgendaData,
  source: Pick<CalendarSourceDTO, 'id' | 'kind'>,
  fetched: { events: ExternalEventDTO[]; from: number; to: number; calendars?: readonly string[] },
  now: number,
): ExternalMerge {
  const prefix = `${source.kind === 'ics' ? ICS_PREFIX : CALDAV_PREFIX}${source.id}:`;
  const bySource = new Map<string, number>();
  data.events.forEach((e, i) => { if (e.sourceId) bySource.set(e.sourceId, i); });
  const m: ExternalRun = {
    bySource,
    dismissed: new Set(data.dismissedSources ?? []),
    events: [...data.events],
    seen: new Set<string>(),
    added: 0, updated: 0, missing: 0, conflicts: 0,
  };

  for (const dto of fetched.events) mergeOneExternal(m, source, dto, now);

  // 🎭 « Not found » is judged only where this read looked. For CalDAV that
  // is per calendar: one switched off, or one that refused this time, was
  // not read, so its appointments are not measured (doc 168 §7.4).
  const readPaths = source.kind === 'caldav' ? calendarPaths(fetched.calendars) : null;
  markMissingExternal(m, prefix, readPaths, fetched, now);

  const { events, added, updated, missing, conflicts } = m;
  if (added + updated + missing === 0) return { data, added, updated, missing, conflicts };
  return { data: { ...data, events }, added, updated, missing, conflicts };
}

/** What one merge carries from event to event: the next list and its counts. */
interface ExternalRun {
  bySource: Map<string, number>;
  dismissed: Set<string>;
  events: AgendaEvent[];
  seen: Set<string>;
  added: number;
  updated: number;
  missing: number;
  conflicts: number;
}

/** One appointment the source returned: filed, updated, kept, or skipped. */
function mergeOneExternal(m: ExternalRun, source: Pick<CalendarSourceDTO, 'id' | 'kind'>, dto: ExternalEventDTO, now: number): void {
  const { events } = m;
  const sid = externalSourceId(source, dto);
  if (m.seen.has(sid)) return;
  m.seen.add(sid);
  if (m.dismissed.has(sid)) return;
  const at = m.bySource.get(sid);
  if (at === undefined) {
    const fresh = normalizeEvent({ id: newEventId(), ...owned(dto), sourceId: sid, createdAt: now, updatedAt: now });
    if (fresh) { events.push(fresh); m.added += 1; }
    return;
  }
  const current = events[at];
  if (!current) return;
  let sourceWins = false;
  if (current.syncPending !== undefined) {
    if (dto.updated === undefined || dto.updated <= current.syncPending) {
      if (current.upstreamMissingAt !== undefined) {
        const { upstreamMissingAt: _m, ...back } = current;
        events[at] = back;
        m.updated += 1;
      }
      return;
    }
    sourceWins = true;
  }
  const next = owned(dto);
  const changed = sourceWins || current.upstreamMissingAt !== undefined || OWNED_KEYS.some(k => current[k] !== next[k]);
  if (!changed) return;
  const base: Record<string, unknown> = { ...current, updatedAt: now };
  for (const k of OWNED_KEYS) delete base[k];
  delete base.upstreamMissingAt;
  delete base.syncPending;
  const normalized = normalizeEvent({ ...base, ...next });
  if (normalized) {
    events[at] = normalized;
    m.updated += 1;
    if (sourceWins) m.conflicts += 1;
  }
}

/** The appointments of this source, inside the window read, that the read did not return: marked. */
function markMissingExternal(
  m: ExternalRun,
  prefix: string,
  readPaths: string[] | null,
  fetched: { from: number; to: number },
  now: number,
): void {
  const { events, seen } = m;
  events.forEach((e, i) => {
    const sid = e.sourceId;
    if (!sid || !sid.startsWith(prefix) || seen.has(sid) || e.upstreamMissingAt !== undefined) return;
    if (e.startAt < fetched.from || e.startAt >= fetched.to) return;
    if (readPaths) {
      const resource = caldavResourceOf(sid);
      if (!resource || !readPaths.some(p => resource.startsWith(p))) return;
    }
    events[i] = { ...e, upstreamMissingAt: now };
    m.missing += 1;
  });
}

export interface SourceSyncResult {
  id: string;
  ok: boolean;
  error?: string;
  at: number;
  read: number;
  skipped: number;
  added: number;
  updated: number;
  missing: number;
  conflicts: number;
  /** CalDAV calendars of this source that refused on their own (the others were read). */
  failedCalendars?: number;
}

/** One source: fetch the window, merge it in one write (or none). */
export async function syncOneSource(source: CalendarSourceDTO, now: number = Date.now()): Promise<SourceSyncResult> {
  const empty = { id: source.id, at: now, read: 0, skipped: 0, added: 0, updated: 0, missing: 0, conflicts: 0 };
  let res: Awaited<ReturnType<typeof window.mnemo.calendarSources.fetch>>;
  try {
    res = await withDeadlineCode(window.mnemo.calendarSources.fetch({ id: source.id, from: now - EXTERNAL_BACK_MS, to: now + EXTERNAL_AHEAD_MS }), 'TIMEOUT', FETCH_TIMEOUT_MS);
  } catch (err) {
    const code = err instanceof Error && err.message === 'TIMEOUT' ? 'TIMEOUT' : 'NETWORK';
    console.warn('[AgendaExternal] fetch failed:', code);
    return { ...empty, ok: false, error: code };
  }
  if (!res?.success || !res.data) return { ...empty, ok: false, error: res?.error ?? 'NETWORK' };
  const fetched = res.data;
  let outcome: ExternalMerge | null = null;
  const wrote = await mutateAgenda((data) => {
    outcome = mergeExternalEvents(data, source, fetched, now);
    return outcome.data;
  });
  const o = outcome as ExternalMerge | null;
  if (!o) return { ...empty, ok: false, error: 'AGENDA_NOT_READY' };
  if (o.added + o.updated + o.missing > 0 && !wrote) return { ...empty, ok: false, error: 'WRITE_FAILED' };
  return {
    ...empty, ok: true, read: fetched.events.length, skipped: fetched.skipped, added: o.added, updated: o.updated, missing: o.missing, conflicts: o.conflicts,
    ...(fetched.failedCalendars?.length ? { failedCalendars: fetched.failedCalendars.length } : {}),
  };
}

/** CalDAV appointments with a local edit the server has not accepted yet. */
export function pendingCaldav(events: readonly AgendaEvent[]): AgendaEvent[] {
  return events.filter(e => e.syncPending !== undefined && parseCaldavSourceId(e.sourceId) !== null);
}

/**
 * Refusals the same edit meets on every try (a calendar shared to read, a
 * repeating event, a server that gives no version to guard the write): the
 * mark is cleared so the next read puts the server's version back, instead of
 * a retry forever and a copy here apart from the server's for good.
 */
const REFUSED_FOR_GOOD = new Set(['FORBIDDEN', 'RECURRING_EDIT', 'READ_ONLY', 'NO_ETAG', 'UNKNOWN_SOURCE']);

/**
 * Sends every pending CalDAV edit; a success clears its mark unless a newer
 * edit came in meanwhile, a refusal for good clears it too (REFUSED_FOR_GOOD),
 * any other refusal keeps it for the next sync.
 */
export async function pushPendingCaldav(): Promise<{ pushed: number; failed: number; refused: number; lastError: string | null }> {
  if (readAgendaState().status !== 'ready') return { pushed: 0, failed: 0, refused: 0, lastError: null };
  let pushed = 0; let failed = 0; let refused = 0; let lastError: string | null = null;
  for (const event of pendingCaldav(readAgendaState().data.events)) {
    const ids = parseCaldavSourceId(event.sourceId);
    if (!ids) continue;
    const mark = event.syncPending;
    let res: Awaited<ReturnType<typeof window.mnemo.calendarSources.updateEvent>>;
    try {
      res = await withDeadlineCode(window.mnemo.calendarSources.updateEvent({
        id: ids.source, resource: ids.resource, uid: ids.uid,
        title: event.title, startAt: event.startAt,
        ...(event.endAt !== undefined ? { endAt: event.endAt } : {}),
        ...(event.allDay ? { allDay: true } : {}),
        ...(event.location ? { location: event.location } : {}),
        ...(event.description ? { description: event.description } : {}),
      }), 'TIMEOUT', PUSH_TIMEOUT_MS);
    } catch (err) {
      failed += 1;
      lastError = err instanceof Error && err.message === 'TIMEOUT' ? 'TIMEOUT' : 'NETWORK';
      console.warn('[AgendaExternal] push failed:', lastError);
      continue;
    }
    if (!res?.success) {
      lastError = res?.error ?? 'NETWORK';
      console.warn('[AgendaExternal] push refused:', lastError);
      if (REFUSED_FOR_GOOD.has(lastError)) { refused += 1; await clearSyncMark(event.id, mark); } else failed += 1;
      continue;
    }
    pushed += 1;
    await clearSyncMark(event.id, mark);
  }
  return { pushed, failed, refused, lastError };
}

/** Every enabled source, one after the other; pending edits are sent first. */
export async function syncExternalSources(sources: readonly CalendarSourceDTO[], now: number = Date.now()): Promise<SourceSyncResult[]> {
  const status = readAgendaState().status;
  if (status === 'idle' || status === 'loading') await loadAgenda();
  if (readAgendaState().status !== 'ready') return [];
  await pushPendingCaldav();
  const out: SourceSyncResult[] = [];
  for (const source of sources.filter(s => s.enabled)) out.push(await syncOneSource(source, now));
  return out;
}

/**
 * « Supprimer aussi dans <source> » for a CalDAV appointment: the server
 * first, the local copy after. Resolves to null on success, else the code.
 */
export async function deleteExternalUpstream(event: AgendaEvent): Promise<string | null> {
  const ids = parseCaldavSourceId(event.sourceId);
  if (!ids) return 'READ_ONLY';
  try {
    const res = await withDeadlineCode(window.mnemo.calendarSources.deleteEvent({ id: ids.source, resource: ids.resource }), 'TIMEOUT', PUSH_TIMEOUT_MS);
    return res?.success ? null : (res?.error ?? 'NETWORK');
  } catch (err) {
    const code = err instanceof Error && err.message === 'TIMEOUT' ? 'TIMEOUT' : 'NETWORK';
    console.warn('[AgendaExternal] delete failed:', code, err instanceof Error ? err.name : 'error');
    return code;
  }
}
