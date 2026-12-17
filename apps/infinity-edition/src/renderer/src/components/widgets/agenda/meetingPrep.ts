// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * meetingPrep — the pure half of the meeting card and the person's sheet
 * (doc 154 lot 1).
 *
 * Which appointment gets a card, when; which past meeting is « the last one »;
 * which past meetings were WITH a person; and the card itself, line by line.
 * No React, no store, no IPC: the hook on the canvas (`useMeetingPrep`) and
 * the publisher (`meetingPrepPublish`) feed it what they read.
 *
 * 🚨 Every line of the card names its source FIRST (« Agenda — … »,
 * « Enregistrement 12 oct. — … », « NOTES · devis.md · 3 oct. »). The card
 * cuts a line at 80 characters with an ellipsis; a source written last would
 * be the part that is cut.
 *
 * @module widgets/agenda/meetingPrep
 */
import { isSeries, otherAttendees, type AgendaAttendee, type AgendaEvent } from './agendaShared';
import { occurrencesInRange } from './agendaRecurrence';
import { foldText, samePerson, personKey, type PersonRef } from '@mnemosyne-workspace/widget-docs/todo/todoPeople';

// « The same person » is one rule for the Agenda and the To-do's promises
// (doc 154 lot 2): it lives in widget-docs, re-exported here so nothing moved.
export { foldText, samePerson, personKey, type PersonRef };

/**
 * The card's own cut (`MAX_LINE` in cockpitModel, pinned equal by a test).
 * Not imported: this module rides in the canvas's boot graph through the
 * prep hook, and the cockpit model is kept out of it (doc 110).
 */
export const CARD_LINE_MAX = 80;

/** Every meeting card publishes under its own module id that starts with this. */
export const PREP_SOURCE_PREFIX = 'host:meeting-prep:';
/** An appointment with no end is taken to last this long. */
export const PREP_DEFAULT_SPAN_MS = 60 * 60_000;

/** One occurrence that is due a card. */
export interface DuePrep {
  event: AgendaEvent;
  start: number;
  end: number;
  /** `${eventId}@${start}` — one card per occurrence, never two. */
  key: string;
}

/**
 * Whether an appointment is worth preparing: it has somebody in it besides
 * the owner, or a video link. A dentist reminder is not a meeting.
 *
 * ⚖️ Decided 2026-10-14: when EVERY other participant declined, no card —
 * there is nobody to meet, whatever the link says.
 */
export function preparable(event: AgendaEvent): boolean {
  if (event.allDay) return false;
  const others = otherAttendees(event);
  if (others.length > 0 && others.every((a) => a.response === 'declined')) return false;
  return others.length > 0 || !!event.meetUrl;
}

export function prepKey(eventId: string, start: number): string {
  return `${eventId}@${start}`;
}

export function prepSourceId(key: string): string {
  return `${PREP_SOURCE_PREFIX}${key}`;
}

/**
 * The occurrences whose card is due NOW: `leadMin` minutes before the start,
 * until the start. A card is never raised for a meeting already under way —
 * opening the app at 14:20 for a 14:00 meeting is not « 10 minutes before ».
 * `leadMin === null` = the person switched the card off.
 */
export function duePreps(events: readonly AgendaEvent[], now: number, leadMin: number | null): DuePrep[] {
  if (leadMin === null || !(leadMin > 0)) return [];
  const lead = leadMin * 60_000;
  const out: DuePrep[] = [];
  for (const event of events) {
    if (!preparable(event)) continue;
    for (const occ of occurrencesInRange(event, now, now + lead, 4)) {
      if (occ.start - lead > now || occ.start <= now) continue;
      const end = occ.end ?? occ.start + PREP_DEFAULT_SPAN_MS;
      out.push({ event, start: occ.start, end, key: prepKey(event.id, occ.start) });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** The people of an appointment, owner left out, as references. */
export function peopleOf(event: Pick<AgendaEvent, 'attendees'>): PersonRef[] {
  return otherAttendees(event).map((a: AgendaAttendee) => ({
    ...(a.name ? { name: a.name } : {}),
    ...(a.email ? { email: a.email } : {}),
  }));
}

/** Whether `person` is among the participants of `event`. */
export function isWith(event: Pick<AgendaEvent, 'attendees'>, person: PersonRef): boolean {
  if (!personKey(person)) return false;
  return peopleOf(event).some((p) => samePerson(p, person));
}

/** A recording, reduced to what this module reads. */
export interface RecordingRef {
  id: string;
  startedAt: string;
  meeting?: { eventId: string; title: string };
}

/** One past meeting, with the recordings made during it. */
export interface PastMeeting {
  eventId: string;
  title: string;
  startAt: number;
  recordingIds: string[];
}

function recordingsFor(eventId: string, recordings: readonly RecordingRef[]): string[] {
  return recordings
    .filter((r) => r.meeting?.eventId === eventId)
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
    .map((r) => r.id);
}

/**
 * The past meetings WITH this person, newest first: appointments that list
 * them and started before `now`, each with the recordings linked to it by
 * `meeting.eventId` (doc 153 §5 — declared at REC, never inferred from dates).
 */
export function pastMeetingsWith(
  person: PersonRef,
  events: readonly AgendaEvent[],
  recordings: readonly RecordingRef[],
  now: number,
  limit = 8,
): PastMeeting[] {
  return events
    .filter((e) => e.startAt < now && !isSeries(e) && isWith(e, person))
    .sort((a, b) => b.startAt - a.startAt)
    .slice(0, limit)
    .map((e) => ({ eventId: e.id, title: e.title, startAt: e.startAt, recordingIds: recordingsFor(e.id, recordings) }));
}

/**
 * The last meeting « like this one »: the most recent past appointment with
 * the SAME title, or sharing at least one participant. Null when there is none.
 */
export function lastMeetingFor(
  event: AgendaEvent,
  start: number,
  events: readonly AgendaEvent[],
  recordings: readonly RecordingRef[],
): PastMeeting | null {
  const title = foldText(event.title);
  const people = peopleOf(event);
  let best: AgendaEvent | null = null;
  for (const e of events) {
    if (e.id === event.id || isSeries(e) || e.startAt >= start) continue;
    const sameTitle = foldText(e.title) === title;
    const sharesPeople = peopleOf(e).some((p) => people.some((q) => samePerson(p, q)));
    if (!sameTitle && !sharesPeople) continue;
    if (!best || e.startAt > best.startAt) best = e;
  }
  return best ? { eventId: best.id, title: best.title, startAt: best.startAt, recordingIds: recordingsFor(best.id, recordings) } : null;
}

/** The first line of a Markdown note worth reading on a card, or null. */
export function noteHeadline(note: string | undefined): string | null {
  if (!note) return null;
  for (const raw of note.split(/\r?\n/)) {
    const line = raw.replace(/^[#>*\-\s]+/, '').replace(/[*_`]/g, '').trim();
    if (line.length >= 3) return line;
  }
  return null;
}

/** Joins a source and its content so the SOURCE survives the card's cut. */
export function sourcedLine(source: string, content: string, max: number = CARD_LINE_MAX): string {
  const head = `${source} — `;
  const room = max - head.length;
  if (room < 8) return source.slice(0, max);
  const body = content.replace(/\s+/g, ' ').trim();
  return head + (body.length > room ? body.slice(0, room - 1).trimEnd() + '…' : body);
}

/** The last segment of a path, either separator. */
export function baseName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

type T = (key: string, params?: Record<string, string | number>) => string;

/** A recall line as main hands it over (the preload contract's own type). */
export type RecallLine = RecallLineDTO;

/** Where one recall line came from, in a form a reader can check: vault · file · date. */
export function recallSource(line: RecallLine, lang: string): string {
  const parts = [line.vault];
  if (line.filePath) parts.push(baseName(line.filePath));
  if (line.date) {
    const t = Date.parse(line.date);
    if (Number.isFinite(t)) parts.push(new Date(t).toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' }));
  }
  return parts.join(' · ');
}

/** What the subject recall answered: lines, or a named failure. */
export type TopicRecall =
  | { status: 'lines'; lines: RecallLine[] }
  | { status: 'error'; error: string }
  /** The embedder is off this machine: nothing was asked, the card offers a button (the click consents). */
  | { status: 'ask' }
  /** The title has no content word to search (« RDV Léa »): nothing asked, nothing said. */
  | { status: 'unsearchable' };

export interface PrepContext {
  last: PastMeeting | null;
  /** The note of the last meeting's newest recording, when one was written. */
  lastNote: string | null;
  topic: TopicRecall;
}

/** The card payload the cockpit store sanitizes. Pure. */
export function prepCardFrom(due: DuePrep, ctx: PrepContext, t: T, lang: string, now: number): Record<string, unknown> {
  const fmtTime = (at: number) => new Date(at).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
  const fmtDay = (at: number) => new Date(at).toLocaleDateString(lang, { day: 'numeric', month: 'short' });
  const people = peopleOf(due.event);
  const lines: string[] = [];

  if (people.length > 0) {
    const names = people.map((p) => p.name ?? p.email ?? '').filter(Boolean).join(', ');
    lines.push(sourcedLine(t('prep.src.agenda'), t('prep.line.with', { names })));
  }
  if (ctx.last) {
    const recorded = ctx.last.recordingIds.length > 0;
    const src = recorded
      ? t('prep.src.recording', { date: fmtDay(ctx.last.startAt) })
      : t('prep.src.agendaOn', { date: fmtDay(ctx.last.startAt) });
    const headline = noteHeadline(ctx.lastNote ?? undefined);
    lines.push(sourcedLine(src, headline ? t('prep.line.lastNote', { title: ctx.last.title, note: headline }) : t('prep.line.last', { title: ctx.last.title })));
  }
  const topic = ctx.topic;
  if (topic.status === 'lines') {
    if (topic.lines.length === 0) {
      lines.push(t('prep.line.memoryNothing'));
    } else {
      for (const l of topic.lines.slice(0, 4 - lines.length)) lines.push(sourcedLine(recallSource(l, lang), l.excerpt));
    }
  } else if (topic.status === 'error') {
    lines.push(t('prep.line.memoryError', { code: topic.error }));
  }
  // 'ask' and 'unsearchable' write no line: the first draws a button on the
  // card, the second has nothing to say.

  const end = due.end;
  return {
    id: due.key,
    title: due.event.title,
    mark: {
      label: 'CAL',
      tint: null,
      svg: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
    },
    status: t('prep.status', { start: fmtTime(due.start), end: fmtTime(end) }),
    seenAt: new Date(now).toISOString(),
    // A card published ONCE, dated: its module going quiet afterwards is
    // not news, so no silence line and no dimming (cockpitModel `snapshot`).
    snapshot: true,
    lines: lines.slice(0, 4),
    tone: 'alert',
    attention: true,
    meeting: { eventId: due.event.id, startAt: due.start, people, ...(topic.status === 'ask' ? { askTopic: true } : {}) },
  };
}
