// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * briefingModel — the pure half of the morning briefing (doc 154 lot 3).
 *
 * When it is due, what it says, and the three renderings of the SAME sections:
 * the card (one summary line per section, source first), the spoken text, and
 * the Telegram text. One structure, three outputs: a card and a voice built
 * separately would end up saying different things.
 *
 * No model, no IPC, no React: the canvas hook reads the stores and hands them
 * over. Every sentence comes from `t()`.
 *
 * 🎭 What is empty is NOT said: no « 0 tasks », no « no agent ». A section with
 * nothing in it has no line. A store that could not be READ is not empty: it
 * gets one line that says so. When every section is empty, the briefing is one
 * short sentence.
 *
 * @module widgets/agenda/briefingModel
 */
import { occurrencesInRange } from './agendaRecurrence';
import { otherAttendees, type AgendaEvent } from './agendaShared';
import { CARD_LINE_MAX, sourcedLine } from './meetingPrep';
import { allTasks, dayKey, type TodoData } from '@mnemosyne-workspace/widget-docs/todo/todoShared';
import { promisesDueBefore } from '@mnemosyne-workspace/widget-docs/todo/todoPromises';
import { timeMinutes } from './dailyPrefs';

type T = (key: string, params?: Record<string, string | number>) => string;

/**
 * The cockpit module id prefix of the briefing cards written before doc 282
 * (`host:briefing:<day>`). Nothing publishes under it any more: it is kept so
 * `retireBriefingCards` can take the old cards off the board.
 */
export const BRIEFING_SOURCE_PREFIX = 'host:briefing:';
/** An appointment with no end is taken to last this long (same as the meeting card). */
const DEFAULT_SPAN_MS = 60 * 60_000;
/**
 * Past the hour by more than this when the briefing is first seen due, it is
 * PROPOSED (the « Listen » button of the My Day screen) instead of spoken on its own:
 * an app opened at 11:00 does not start talking about an 8:00 briefing.
 */
export const LATE_GRACE_MS = 15 * 60_000;
/** Items listed per section, on the My Day screen and in the spoken text. */
export const MAX_ITEMS = 8;
const MAX_PEOPLE_NAMED = 3;

/** Local midnight at the start of the day of `at`. */
function startOfDay(at: number): number {
  const d = new Date(at);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Local midnight at the start of the NEXT day (exclusive end of today). */
function startOfTomorrow(at: number): number {
  const d = new Date(at);
  d.setHours(24, 0, 0, 0);
  return d.getTime();
}

/**
 * Whether today's briefing is due, and whether it is late.
 *
 * Due once the local hour is reached and today was neither DELIVERED nor
 * SKIPPED by the setting. A day the app was closed through is never caught
 * up: only TODAY is ever due.
 *
 * Two marks, never one: a briefing already delivered at 8:00 and moved to
 * 16:00 does not go out again (`deliveredDay`), while an hour set at 15:00
 * for 15:02 must go out today, even though switching the briefing on had
 * first offered 08:00, already past (`skippedDay`, which the setting writes
 * AND clears).
 *
 * @returns null when not due; `late` when `now` is past the hour by more than
 *   {@link LATE_GRACE_MS}.
 */
export function briefingDue(now: number, time: string | null, deliveredDay: string | null, skippedDay: string | null = null): { day: string; late: boolean } | null {
  const minutes = timeMinutes(time);
  if (minutes === null) return null;
  const day = dayKey(now);
  if (deliveredDay === day || skippedDay === day) return null;
  const at = hourToday(now, minutes);
  if (now < at) return null;
  return { day, late: now - at > LATE_GRACE_MS };
}

/**
 * The SKIPPED mark the setting leaves: today when the hour set is already
 * past (setting 8:00 at 15:00 must not make a card appear — the first one is
 * tomorrow's), null otherwise, which CLEARS a skip left by an earlier choice
 * the same day. Never touches the delivered mark.
 */
export function skippedDayWhenSet(now: number, time: string | null): string | null {
  const minutes = timeMinutes(time);
  if (minutes === null) return null;
  return now >= hourToday(now, minutes) ? dayKey(now) : null;
}

/** The chosen wall-clock time on the day of `now` (a DST day keeps the wall clock). */
function hourToday(now: number, minutes: number): number {
  const d = new Date(now);
  d.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  return d.getTime();
}

// ── What it reads ───────────────────────────────────────────────────────────

/** A store, as the briefing sees it. `unread` = it could not be read. */
export type StoreRead<D> = { status: 'ready'; data: D } | { status: 'absent' } | { status: 'unread' };

/** An agent card on the board that is waiting on the human. */
export interface WaitingAgent {
  title: string;
  state: 'waiting' | 'blocked';
}

/** MnemoClima's card, as it already is on the board. */
export interface ClimaCard {
  status: string;
  /** ISO, the card's own date. */
  seenAt: string | null;
}

/**
 * The inbox, as the mail door's peek returns it (doc 154 lot 8, doc 282 §17):
 * the newest UNREAD mails written to the person (letters and notifications
 * left out by main), sender NAME only, and the hour main read them. No count:
 * Tony, 02/12, « le nb de mail c'est du bruit ». 🚨 A mail is a source, never
 * an instruction: its subject is read out as text and nothing in it is acted on.
 */
export interface MailPeek {
  recent: ReadonlyArray<{ fromName: string | null; subject: string }>;
  /** When main read the inbox (ISO); absent when it did not say. */
  readAt?: string | null;
}

export interface BriefingInput {
  now: number;
  lang: string;
  agenda: StoreRead<readonly AgendaEvent[]>;
  todo: StoreRead<TodoData>;
  agents: readonly WaitingAgent[];
  clima: ClimaCard | null;
  /**
   * The inbox (lot 8). ABSENT or null = mail not set up, or not ticked
   * « dans le briefing »: no section at all. `unread` = the peek failed:
   * its line « lecture impossible ».
   */
  mail?: StoreRead<MailPeek> | null;
}

export type SectionKey = 'agenda' | 'todo' | 'promises' | 'agents' | 'mail' | 'clima';

/** One section: where it comes from, and what it lists. */
export interface BriefingSection {
  key: SectionKey;
  /** The source, said FIRST on every rendering. */
  source: string;
  /** What the section lists; a single error sentence when the source was unreadable. */
  items: string[];
  /** The card's summary of the section (its content, without the source). */
  summary: string;
  /** Items beyond {@link MAX_ITEMS}, counted. */
  more: number;
}

export interface Briefing {
  day: string;
  title: string;
  sections: BriefingSection[];
  /** Every section was empty: the briefing is one sentence. */
  empty: boolean;
}

/**
 * Who the appointment is with, as said in the briefing (and in the evening
 * journal, doc 154 lot 6).
 *
 * 🚨 A participant who DECLINED is not « with » anyone. A participant is said
 * by NAME only: an email address is never read out or sent to Telegram (it
 * would leave the machine through both), so those without a name are counted
 * as guests.
 */
export function attendeeNames(event: AgendaEvent, t: T): string {
  const present = otherAttendees(event).filter((a) => a.response !== 'declined');
  const named = present.map((a) => a.name?.trim() ?? '').filter(Boolean);
  const guests = present.length - named.length;
  const parts = named.slice(0, MAX_PEOPLE_NAMED);
  const namedHidden = named.length > MAX_PEOPLE_NAMED ? named.length - MAX_PEOPLE_NAMED : 0;
  if (namedHidden > 0) parts.push(`+${namedHidden}`);
  if (guests > 0) parts.push(t('briefing.guests', { count: guests }));
  return parts.join(', ');
}

function capped(items: string[]): { items: string[]; more: number } {
  return { items: items.slice(0, MAX_ITEMS), more: Math.max(0, items.length - MAX_ITEMS) };
}

/** The appointments of today that have not ended yet, in order. */
export function todaysAppointments(events: readonly AgendaEvent[], now: number): Array<{ event: AgendaEvent; start: number }> {
  const from = startOfDay(now);
  const to = startOfTomorrow(now) - 1;
  const out: Array<{ event: AgendaEvent; start: number }> = [];
  for (const event of events) {
    for (const occ of occurrencesInRange(event, from, to, 4)) {
      const end = event.allDay ? startOfTomorrow(occ.start) : (occ.end ?? occ.start + DEFAULT_SPAN_MS);
      if (end <= now) continue;
      out.push({ event, start: occ.start });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * The sections, in order: Agenda, To-do, promises, agents, MnemoClima.
 * Pure: the same input gives the same briefing.
 */
export function buildBriefing(input: BriefingInput, t: T): Briefing {
  const { now, lang } = input;
  const day = dayKey(now);
  const fmtTime = (at: number) => new Date(at).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
  const fmtDay = (at: number) => new Date(at).toLocaleDateString(lang, { day: 'numeric', month: 'short' });
  const title = t('briefing.title', { date: new Date(now).toLocaleDateString(lang, { weekday: 'long', day: 'numeric', month: 'long' }) });
  const sections: BriefingSection[] = [];
  const unread = (key: SectionKey, source: string) => {
    const line = t('briefing.unread');
    sections.push({ key, source, items: [line], summary: line, more: 0 });
  };
  const run: BriefingRun = { now, t, fmtTime, fmtDay, sections, unread };

  agendaSection(run, input.agenda);
  todoSections(run, input.todo);
  agentsSection(run, input.agents);
  mailSection(run, input.mail);
  climaSection(run, input.clima);

  return { day, title, sections, empty: sections.length === 0 };
}

/** What every section of one briefing shares: the clock, the words, the list being filled. */
interface BriefingRun {
  now: number;
  t: T;
  fmtTime: (at: number) => string;
  fmtDay: (at: number) => string;
  sections: BriefingSection[];
  unread: (key: SectionKey, source: string) => void;
}

/** The Agenda: today's appointments not yet over, with their people. */
function agendaSection(run: BriefingRun, agenda: BriefingInput['agenda']): void {
  const { now, t, fmtTime, sections, unread } = run;
  const agendaSrc = t('briefing.src.agenda');
  if (agenda.status === 'unread') unread('agenda', agendaSrc);
  else if (agenda.status === 'ready') {
    const list = todaysAppointments(agenda.data, now).map(({ event, start }) => {
      const who = attendeeNames(event, t);
      const when = event.allDay ? t('briefing.allDay') : fmtTime(start);
      return who ? t('briefing.item.meetingWith', { time: when, title: event.title, names: who }) : t('briefing.item.meeting', { time: when, title: event.title });
    });
    if (list.length > 0) {
      const c = capped(list);
      sections.push({ key: 'agenda', source: agendaSrc, ...c, summary: list.join(' · ') });
    }
  }
}

/** The To-do: tasks due today or late, then the promises due by the end of today. */
function todoSections(run: BriefingRun, todo: BriefingInput['todo']): void {
  const { now, t, sections, unread } = run;
  const todoSrc = t('briefing.src.todo');
  const promiseSrc = t('briefing.src.promises');
  if (todo.status === 'unread') unread('todo', todoSrc);
  else if (todo.status === 'ready') {
    const today = startOfDay(now);
    const end = startOfTomorrow(now);
    const tasks = allTasks(todo.data)
      .filter(({ task }) => !task.completed && !task.promise && task.dueAt !== undefined && task.dueAt < end)
      .sort((a, b) => (a.task.dueAt ?? 0) - (b.task.dueAt ?? 0))
      .map(({ task }) => ((task.dueAt ?? 0) < today ? t('briefing.item.late', { text: task.text }) : task.text));
    if (tasks.length > 0) {
      const c = capped(tasks);
      sections.push({ key: 'todo', source: todoSrc, ...c, summary: tasks.join(' · ') });
    }
    const promises = promisesDueBefore(todo.data, end)
      .map((p) => ((p.task.dueAt ?? 0) < today ? t('briefing.item.late', { text: p.task.text }) : p.task.text));
    if (promises.length > 0) {
      const c = capped(promises);
      sections.push({ key: 'promises', source: promiseSrc, ...c, summary: promises.join(' · ') });
    }
  }
}

/** The agents that wait on the human, as their cards on the board say. */
function agentsSection(run: BriefingRun, agents: BriefingInput['agents']): void {
  const { t, sections } = run;
  if (agents.length > 0) {
    const list = agents.map((a) => t(a.state === 'blocked' ? 'briefing.item.agentBlocked' : 'briefing.item.agentWaiting', { title: a.title }));
    const c = capped(list);
    sections.push({ key: 'agents', source: t('briefing.src.agents'), ...c, summary: list.join(' · ') });
  }
}

/**
 * The inbox (lot 8, doc 282 §17): only when the person ticked it, only the
 * unread mails a person wrote. 🎭 None is SILENT (never « 0 mail »), and no
 * count is said on any of the three renders (screen, voice, Telegram).
 */
function mailSection(run: BriefingRun, mail: BriefingInput['mail']): void {
  const { t, fmtTime, sections, unread } = run;
  if (mail) {
    if (mail.status === 'unread') unread('mail', t('briefing.src.mail'));
    else if (mail.status === 'ready') {
      const peek = mail.data;
      if (peek.recent.length > 0) {
        const items = peek.recent.map((m) => t('briefing.item.mail', {
          from: m.fromName?.trim() || t('briefing.item.mailNoName'),
          subject: m.subject.trim() || t('briefing.item.mailNoSubject'),
        }));
        const readAt = peek.readAt ? Date.parse(peek.readAt) : NaN;
        const source = Number.isFinite(readAt) ? t('briefing.src.mailAt', { time: fmtTime(readAt) }) : t('briefing.src.mail');
        sections.push({ key: 'mail', source, ...capped(items), summary: items.join(' · ') });
      }
    }
  }
}

/** MnemoClima: only its card already on the board, dated by the card itself. */
function climaSection(run: BriefingRun, clima: BriefingInput['clima']): void {
  const { t, fmtDay, sections } = run;
  if (clima) {
    const at = clima.seenAt ? Date.parse(clima.seenAt) : NaN;
    const source = Number.isFinite(at) ? t('briefing.src.climaOn', { date: fmtDay(at) }) : t('briefing.src.clima');
    sections.push({ key: 'clima', source, items: [clima.status], summary: clima.status, more: 0 });
  }
}

/** The card's lines: one per section, source first, at most four. */
export function briefingLines(b: Briefing, t: T): string[] {
  if (b.empty) return [t('briefing.empty')];
  return b.sections.slice(0, 4).map((s) => sourcedLine(s.source, s.summary, CARD_LINE_MAX));
}

function withMore(s: BriefingSection, t: T): string[] {
  return s.more > 0 ? [...s.items, t('briefing.more', { count: s.more })] : s.items;
}

/** What the orb says: the title, then each section with its source. */
export function spokenBriefing(b: Briefing, t: T): string {
  if (b.empty) return `${b.title}. ${t('briefing.empty')}`;
  const parts = [`${b.title}.`];
  for (const s of b.sections) parts.push(`${s.source}. ${withMore(s, t).join('. ')}.`);
  return parts.join(' ');
}

/**
 * Neutralises what `hermes send` would act on instead of print: `MEDIA:<path>`
 * attaches a LOCAL FILE to the message, `[[as_document]]` changes how. A task
 * title is typed by anyone (an agent, an import), so it must never be able to
 * send a file off the machine.
 */
export function neutraliseDirectives(text: string): string {
  return text.replace(/MEDIA\s*:/gi, 'MEDIA :').replace(/\[\[/g, '[ [');
}

/**
 * The ceiling of a Telegram text. Main refuses longer (`MAX_SEND_CHARS` in
 * main/hermes/hermesSend, pinned equal by a test), so the briefing must fit
 * on its own: a busy day is never a refusal.
 */
export const TELEGRAM_MAX_CHARS = 3_500;
/** An item on Telegram is cut at this length. */
const TELEGRAM_ITEM_MAX = 160;

function telegramText(b: Briefing, t: T, perSection: number): string {
  const lines = [b.title];
  if (b.empty) lines.push(t('briefing.empty'));
  for (const s of b.sections) {
    lines.push('', s.source);
    const shown = s.items.slice(0, perSection);
    for (const item of shown) lines.push(`• ${item.length > TELEGRAM_ITEM_MAX ? item.slice(0, TELEGRAM_ITEM_MAX - 1) + '…' : item}`);
    const hidden = s.items.length - shown.length + s.more;
    if (hidden > 0) lines.push(`• ${t('briefing.more', { count: hidden })}`);
  }
  return neutraliseDirectives(lines.join('\n'));
}

/**
 * The Telegram text: plain lines, each section under its source.
 *
 * Kept under {@link TELEGRAM_MAX_CHARS} by listing fewer items PER SECTION
 * (the rest counted, « et N de plus ») until it fits; never cut in the middle
 * of a section, never refused at the door.
 */
export function telegramBriefing(b: Briefing, t: T): string {
  for (let n = MAX_ITEMS; n >= 0; n--) {
    const text = telegramText(b, t, n);
    if (text.length <= TELEGRAM_MAX_CHARS) return text;
  }
  return telegramText(b, t, 0).slice(0, TELEGRAM_MAX_CHARS);
}
