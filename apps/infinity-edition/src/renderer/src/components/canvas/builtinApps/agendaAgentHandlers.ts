// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaAgentHandlers — the Agenda on the agent door (doc 149 §19), so the
 * orb drives it by voice: an appointment taken by the words of its title, a
 * day and a time as the person says them (voiceDate computes the date: the
 * planner does not know today's).
 *
 * Every write goes through the Agenda store's own calls (`addEvent`,
 * `editEvent`, `detachAndMove`), so it works with the window closed. A write
 * the disk refused throws `WRITE_FAILED`, never reports done.
 *
 * ⛔ No delete, no cancel: never by voice. « Annule le dentiste » opens its
 *    card (`open`), and the delete button stays a gesture of the hand.
 * ⛔ A whole series is never moved by voice (moving its anchor moves every
 *    week of it). ONE occurrence is (doc 168 §12): the one on the day said,
 *    else the next, through the grid's own « this time only ».
 * 🚨 A repeat said is understood WHOLE or refused (`readRepeat`). Measured
 *    before writing it: « tous les jours ouvrés » parses as every day with
 *    « ouvrés » left over, and « le premier mardi du mois » as one Tuesday.
 *    A series nobody said is a calendar that lies every week.
 *
 * Google Calendar (doc 153): `joinMeeting` opens the link the appointment
 * carries (the same rule as the row's « Rejoindre », `meetingToJoin`). `sync`
 * reads Google AND the iCloud / CalDAV / ICS sources (doc 168 lot 4), one
 * line per source; a source that refused is named, never reported done.
 *
 * @module components/canvas/builtinApps/agendaAgentHandlers
 */
import { loadAgenda, readAgenda, readAgendaState } from '../../widgets/agenda/agendaStore';
import { addEvent, detachAndMove, editEvent, findEvent } from '../../widgets/agenda/agendaActions';
import { nextOccurrence, occurrencesInRange } from '../../widgets/agenda/agendaRecurrence';
import { defaultAlarm, isSeries, type AgendaEvent, type EventRecurrence } from '../../widgets/agenda/agendaShared';
import { lockReasonFor } from '../../widgets/agenda/agendaWeekModel';
import { parseQuickEntry } from '../../widgets/agenda/agendaQuickParse';
import { expandRRule, parseRRule } from '../../widgets/agenda/agendaRRule';
import { recurrenceText } from '../../widgets/agenda/agendaRecurrenceText';
import { readDefaultAlarmMinutes } from '../../widgets/agenda/agendaPrefs';
import { syncExternalSources } from '../../widgets/agenda/agendaExternalSync';
import { sourceErrorText } from '../../widgets/agenda/agendaSourceErrors';
import { openAgendaDay, openAgendaWidget } from '../../../lib/plannerDeepLink';
import { meetingToJoin, syncGoogleCalendar, syncSummary } from '../../widgets/agenda/agendaGoogleSync';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { pickByWords, spokenList, type Picked } from './builtinMatch';
import { dayKeyOf, parseVoiceDay, parseVoiceTime, saysNextWeek } from './voiceDate';
import { fail, type BuiltinCtx, type BuiltinHandler } from './todoAgentHandlers';
import type { AgentCallResult } from '../../widgets/cartridgeAgentClients';

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const done = (result: Record<string, unknown>) => ({ ok: true as const, result });
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** At most this many appointments said aloud. */
const SPOKEN_EVENTS = 6;
const DAY_MS = 86_400_000;
/** « Am I free at 2 pm » with no length said: an hour. */
const FREE_DEFAULT_MINUTES = 60;
/** An appointment without an end holds this long, for « am I free ». */
const POINT_MINUTES = 30;
/** Google codes meaning « not set up », said only when no other source exists. */
const GOOGLE_NOT_SET_UP = new Set(['NO_CLIENT', 'NOT_CONNECTED']);

async function ready(): Promise<string | null> {
  const status = readAgendaState().status;
  if (status === 'idle' || status === 'loading') await loadAgenda();
  const after = readAgendaState().status;
  return after === 'ready' ? null : `FILE_${after.toUpperCase()}: the calendar file could not be read`;
}

const badDay = (said: string) => `BAD_DAY: "${said}" is not a day the app can read; say « tomorrow », « thursday », « october 16 » (or the same in the person's language) or YYYY-MM-DD`;
const badTime = (said: string) => `BAD_TIME: "${said}" is not a time the app can read; say « 3 pm », « 9:30 » or « 15 h »`;
const badRepeat = (said: string, left?: string) => `BAD_REPEAT: "${said}" is not a repeat the app understands${left ? ` (it did not understand "${left}")` : ''}; say « every monday », « every weekday », « every day », « every 2 weeks », « the first tuesday of the month » (or the same in the person's language), or leave repeat out`;

/** « jeudi 16 octobre » in the person's language. */
function dayLabel(d: Date, lang: string): string {
  return d.toLocaleDateString(lang, { weekday: 'long', day: 'numeric', month: 'long' });
}
function timeLabel(at: number, lang: string): string {
  return new Date(at).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
}
/** « jeudi 16 octobre à 15:00 », or the day alone for a whole-day appointment. */
function whenLabel(at: number, allDay: boolean, ctx: BuiltinCtx): string {
  const day = dayLabel(new Date(at), ctx.lang);
  return allDay ? day : ctx.t('voiceAgent.builtin.agendaWhen', { day, time: timeLabel(at, ctx.lang) });
}

/** « dans 2 heures », « dans 15 minutes », « demain »: the words of the language (Intl). */
export function spokenIn(ms: number, lang: string): string {
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return rtf.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (hours < 36) return rtf.format(hours, 'hour');
  return rtf.format(Math.round(hours / 24), 'day');
}

/** The appointments of [from, to), each occurrence once, in time order. */
function occurrences(from: number, to: number): Array<{ event: AgendaEvent; start: number; end: number | null }> {
  const out: Array<{ event: AgendaEvent; start: number; end: number | null }> = [];
  for (const event of readAgenda().events) {
    for (const o of occurrencesInRange(event, from, to - 1)) out.push({ event, start: o.start, end: o.end });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** « 10:00 réunion, dentiste » — what a day holds, said. */
function spokenDay(list: Array<{ event: AgendaEvent; start: number }>, ctx: BuiltinCtx): string {
  const more = (n: number) => ctx.t('voiceAgent.builtin.more', { count: n });
  return spokenList(list.map((o) => (o.event.allDay ? o.event.title : `${o.event.title} ${timeLabel(o.start, ctx.lang)}`)), SPOKEN_EVENTS, more);
}

/**
 * The spoken day and time readers (voiceDate) know French, English and
 * Spanish; the typed quick entry's reader (doc 168 lot 2) knows all seven
 * languages. In the other four it is asked FIRST (« 3 Uhr nachmittags » would
 * otherwise read as 3:00 in the morning), in those three it takes over what
 * the spoken reader could not read. Either way, nothing read is a refusal.
 */
const SPOKEN_READER_LANGS = new Set(['fr', 'en', 'es']);
const spokenFirst = (lang: string) => SPOKEN_READER_LANGS.has(lang.slice(0, 2).toLowerCase());

function quickDay(said: string, ctx: BuiltinCtx): Date | null {
  const p = said ? parseQuickEntry(said, ctx.lang, ctx.now().getTime()) : null;
  return p?.daySaid && p.day ? new Date(p.day.y, p.day.m, p.day.d) : null;
}

function readDay(said: string, ctx: BuiltinCtx): { ok: true; day: Date } | { ok: false; error: string } {
  const day = spokenFirst(ctx.lang)
    ? parseVoiceDay(said, ctx.now()) ?? quickDay(said, ctx)
    : quickDay(said, ctx) ?? parseVoiceDay(said, ctx.now());
  return day ? { ok: true, day } : { ok: false, error: badDay(said) };
}

/** The time said: hours and minutes, `'none'` when nothing was said, null when unreadable. */
function readTime(said: string, ctx: BuiltinCtx): { h: number; m: number } | 'none' | null {
  if (!said.trim()) return 'none';
  const quick = () => {
    const p = parseQuickEntry(said, ctx.lang, ctx.now().getTime());
    return p && p.startMinute !== null ? { h: Math.floor(p.startMinute / 60), m: p.startMinute % 60 } : null;
  };
  return spokenFirst(ctx.lang) ? parseVoiceTime(said) ?? quick() : quick() ?? parseVoiceTime(said);
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const nextDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);

/** What is on a day, as a result with its spoken line. */
function dayAnswer(day: Date, ctx: BuiltinCtx): Record<string, unknown> {
  const from = day.getTime();
  const list = occurrences(from, nextDay(day).getTime());
  const label = dayLabel(day, ctx.lang);
  return {
    day: dayKeyOf(day),
    events: list.map((o) => ({ title: o.event.title, start: new Date(o.start).toISOString(), allDay: !!o.event.allDay })),
    say: list.length ? ctx.t('voiceAgent.builtin.agendaDay', { day: label, events: spokenDay(list, ctx) }) : ctx.t('voiceAgent.builtin.agendaDayEmpty', { day: label }),
  };
}

/** A series the voice may write, read from the repeat words as said. */
export type RepeatRead =
  | { ok: true; series: { recurrence: EventRecurrence } | { rrule: string }; startMinute: number | null; day: Date | null }
  | { ok: false; error: string };

/**
 * The repeat words, through the same reader as the typed quick entry (doc 168
 * lot 2, seven languages). 🚨 Understood WHOLE or refused: the reader takes
 * out what it understood and keeps the rest as the title, so any word left
 * over is a part of the series nobody wrote (see the module header).
 */
export function readRepeat(said: string, lang: string, now: number): RepeatRead {
  // A repetition by construction: « du lundi au vendredi » alone is the series of those days.
  const parse = parseQuickEntry(said, lang, now, { asRepeat: true });
  if (!parse || (!parse.recurrence && !parse.rrule)) return { ok: false, error: badRepeat(said) };
  // The reader falls back to the whole text when it took everything out.
  const left = parse.title.trim();
  if (left !== said.trim() && /[\p{L}\p{N}]/u.test(left)) return { ok: false, error: badRepeat(said, left) };
  const day = parse.daySaid && parse.day ? new Date(parse.day.y, parse.day.m, parse.day.d) : null;
  return {
    ok: true,
    series: parse.rrule ? { rrule: parse.rrule } : { recurrence: parse.recurrence as EventRecurrence },
    startMinute: parse.startMinute,
    day,
  };
}

/**
 * The appointment the words name. The coming ones first (« le dentiste » is
 * the next one, not last year's). A series and the times moved out of it
 * (`seriesId`) share a title and are ONE appointment to the person: only the
 * series is offered, else « le yoga » would answer « which one, Yoga or Yoga ».
 */
function pickAppointment(said: string, now: number): Picked<AgendaEvent> {
  const all = readAgenda().events;
  const coming = all.filter((e) => (e.endAt ?? e.startAt) >= now - DAY_MS || isSeries(e));
  const pool = coming.length ? coming : all;
  const ids = new Set(pool.map((e) => e.id));
  const roots = pool.filter((e) => !(e.seriesId && ids.has(e.seriesId)));
  return pickByWords(said, roots, (e) => e.title, { one: 'appointment', many: 'appointments', code: 'NO_EVENT' });
}

/**
 * The first date of `rrule` from `from` on: a rule that picks its own days
 * (« le premier mardi du mois ») starts on its first date, never on a day it
 * does not hold. The day itself when the rule cannot be read or has no date.
 */
function firstRuleDay(rrule: string, from: Date): Date {
  const rule = parseRRule(rrule);
  if (!rule) return from;
  const start = from.getTime();
  const [first] = expandRRule(start, rule, start, start + 400 * DAY_MS, { max: 1, dayKeyOf: (at) => dayKeyOf(new Date(at)) });
  return first !== undefined ? startOfDay(new Date(first)) : from;
}

/** The first day from `from` on that falls on one of `weekdays` (0 = Sunday). */
function onWeekdays(from: Date, weekdays: readonly number[]): Date {
  for (let i = 0; i < 7; i++) {
    const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i);
    if (weekdays.includes(d.getDay())) return d;
  }
  return from;
}

/** A repeat the voice understood whole. */
type RepeatSaid = Extract<RepeatRead, { ok: true }>;
type Refusal = { ok: false; error: string };
type Args = Record<string, unknown>;

/** The day a new appointment goes on: said, from the repeat words, today, or from the time alone. */
function addDay(a: Args, ctx: BuiltinCtx, now: Date, repeat: RepeatSaid | null, time: { h: number; m: number } | 'none'): { ok: true; day: Date } | Refusal {
  let day: Date;
  if (str(a.day)) {
    const d = readDay(str(a.day), ctx);
    if (!d.ok) return { ok: false, error: d.error };
    day = d.day;
  } else if (repeat?.day) {
    day = repeat.day;
  } else if (repeat) {
    day = startOfDay(now);
  } else if (time !== 'none') {
    // A time said with no day: today, or tomorrow when that time has passed —
    // the quick entry's rule (doc 168 §5.5), the same boundary (now itself
    // counts as passed). Field 2026-10-25 19:03: « rajoute un rendez-vous pour
    // 10h, je dois aller chez le dentiste ». The day was REQUIRED then, so the
    // planner, forbidden to guess, invented « aujourd'hui » anyway, and the
    // appointment was written nine hours in the past, where its reminder
    // could never ring (doc 168 §12.6).
    const today = startOfDay(now);
    const passed = now.getHours() * 60 + now.getMinutes() >= time.h * 60 + time.m;
    day = passed ? nextDay(today) : today;
  } else {
    return { ok: false, error: 'BAD_ARG: say the day' };
  }
  return { ok: true, day };
}

/** The first day of the series from `day` on: its weekday, or its rule's first date. */
function seriesFirstDay(from: Date, repeat: RepeatSaid | null): Date {
  let day = from;
  // « Tous les lundis » starting on a Wednesday starts on the next Monday.
  const weekdays = repeat && 'recurrence' in repeat.series && repeat.series.recurrence.kind === 'weekly'
    ? repeat.series.recurrence.weekdays ?? [] : [];
  if (weekdays.length) day = onWeekdays(day, weekdays);
  if (repeat && 'rrule' in repeat.series) day = firstRuleDay(repeat.series.rrule, day);
  return day;
}

/** The end said, or the length said; none on a whole day. */
function addEnd(a: Args, ctx: BuiltinCtx, day: Date, startAt: number, allDay: boolean): { ok: true; endAt: number | null } | Refusal {
  let endAt: number | null = null;
  if (!allDay && str(a.endTime)) {
    const end = readTime(str(a.endTime), ctx);
    if (end === null || end === 'none') return { ok: false, error: badTime(str(a.endTime)) };
    endAt = new Date(day.getFullYear(), day.getMonth(), day.getDate(), end.h, end.m).getTime();
    if (endAt <= startAt) return { ok: false, error: `BAD_TIME: it would end at ${str(a.endTime)}, before it starts` };
  } else if (!allDay && num(a.minutes)) {
    endAt = startAt + (num(a.minutes) as number) * 60_000;
  }
  return { ok: true, endAt };
}

/** What `addEvent` is handed for the appointment said. */
function newEventFields(a: Args, title: string, startAt: number, allDay: boolean, endAt: number | null, repeat: RepeatSaid | null, reminder: number | null): Parameters<typeof addEvent>[0] {
  return {
    title, startAt, ...(allDay ? { allDay: true } : {}),
    ...(endAt !== null ? { endAt } : {}),
    ...(str(a.location) ? { location: str(a.location) } : {}),
    ...(str(a.note) ? { description: str(a.note) } : {}),
    ...(repeat ? repeat.series : {}),
    ...(reminder !== null ? { alarm: defaultAlarm(reminder) } : {}),
  };
}

/** The result of an appointment written, with its spoken line. */
function addedAnswer(ctx: BuiltinCtx, title: string, startAt: number, allDay: boolean, repeat: RepeatSaid | null, reminder: number | null): Record<string, unknown> {
  const when = whenLabel(startAt, allDay, ctx);
  const repeatText = repeat ? recurrenceText({ startAt, ...repeat.series }, ctx.lang, ctx.t) : null;
  return {
    title, start: new Date(startAt).toISOString(), allDay,
    ...(repeat ? { repeats: repeatText ?? true } : {}),
    ...(reminder !== null ? { reminderMinutes: reminder } : {}),
    say: repeatText
      ? ctx.t('voiceAgent.builtin.agendaAddedSeries', { title, when, repeat: repeatText })
      : ctx.t('voiceAgent.builtin.agendaAdded', { title, when }),
  };
}

/**
 * Where the occurrence moved FROM: the one-off itself, or for a series the
 * time on the day said (« le yoga de lundi »), else the next one. A time
 * moved out of the series earlier is one of its times too: it is the one
 * that moves when it is the one on that day, or the next.
 */
function occurrenceToMove(
  picked: AgendaEvent,
  a: Args,
  ctx: BuiltinCtx,
  now: number,
): { ok: true; event: AgendaEvent; occStart: number; occEnd: number | null } | Refusal {
  let event = picked;
  let occStart = event.startAt;
  let occEnd: number | null = event.endAt ?? null;
  if (isSeries(event)) {
    const series = event;
    const moved = readAgenda().events.filter((e) => e.seriesId === series.id);
    let from: Date | null = null;
    if (str(a.from)) {
      const f = readDay(str(a.from), ctx);
      if (!f.ok) return { ok: false, error: f.error };
      from = f.day;
    }
    const lo = from ? from.getTime() : now;
    const hi = from ? nextDay(from).getTime() : Infinity;
    const occ = from ? occurrencesInRange(series, lo, hi - 1)[0] ?? null : nextOccurrence(series, now);
    const single = moved.filter((e) => e.startAt >= lo && e.startAt < hi).sort((x, y) => x.startAt - y.startAt)[0];
    if (single && (!occ || single.startAt < occ.start)) {
      event = single;
      occStart = single.startAt; occEnd = single.endAt ?? null;
    } else if (occ) {
      occStart = occ.start; occEnd = occ.end;
    } else {
      return {
        ok: false,
        error: from
          ? `NO_OCCURRENCE: "${series.title}" does not happen on ${dayLabel(from, ctx.lang)}`
          : `NO_OCCURRENCE: "${series.title}" has no coming occurrence`,
      };
    }
  }
  return { ok: true, event, occStart, occEnd };
}

/** The day it moves to: a week after its own, the day said, or its own day. */
function moveDay(old: Date, dayWords: string, ctx: BuiltinCtx): { ok: true; day: Date } | Refusal {
  let day = startOfDay(old);
  if (dayWords && saysNextWeek(dayWords)) {
    // « La semaine prochaine » said of an appointment is a week after ITS day,
    // not after today (doc 168 §12.7: « non, la semaine prochaine » right after
    // « dentiste vendredi » is the Friday after).
    day = new Date(old.getFullYear(), old.getMonth(), old.getDate() + 7);
  } else if (dayWords) {
    const d = readDay(dayWords, ctx);
    if (!d.ok) return { ok: false, error: d.error };
    day = d.day;
  }
  return { ok: true, day };
}

/** ONE time of a series moved, through the grid's own « this time only ». */
async function moveOnce(event: AgendaEvent, occStart: number, startAt: number, endAt: number | null, allDay: boolean, ctx: BuiltinCtx): Promise<AgentCallResult> {
  const singleId = await detachAndMove(event.id, occStart, { startAt, endAt });
  if (!singleId) return fail(`WRITE_FAILED: this time of "${event.title}" could not be moved`);
  return done({
    title: event.title, from: new Date(occStart).toISOString(), start: new Date(startAt).toISOString(), thisTimeOnly: true,
    say: ctx.t('voiceAgent.builtin.agendaMovedOnce', { title: event.title, from: whenLabel(occStart, !!event.allDay, ctx), when: whenLabel(startAt, allDay, ctx) }),
  });
}

export const AGENDA_HANDLERS: Record<string, BuiltinHandler> = {
  add: async (a, ctx) => {
    const refused = await ready();
    if (refused) return fail(refused);
    const title = str(a.title);
    if (!title) return fail('BAD_ARG: say what the appointment is');
    const now = ctx.now();
    let repeat: RepeatSaid | null = null;
    if (str(a.repeat)) {
      const r = readRepeat(str(a.repeat), ctx.lang, now.getTime());
      if (!r.ok) return fail(r.error);
      repeat = r;
    }
    let time = readTime(str(a.time), ctx);
    if (time === null) return fail(badTime(str(a.time)));
    const found = addDay(a, ctx, now, repeat, time);
    if (!found.ok) return fail(found.error);
    const day = seriesFirstDay(found.day, repeat);
    if (time === 'none' && repeat?.startMinute != null) time = { h: Math.floor(repeat.startMinute / 60), m: repeat.startMinute % 60 };
    const allDay = time === 'none';
    const startAt = time === 'none' ? day.getTime() : new Date(day.getFullYear(), day.getMonth(), day.getDate(), time.h, time.m).getTime();
    const end = addEnd(a, ctx, day, startAt, allDay);
    if (!end.ok) return fail(end.error);
    const { endAt } = end;
    // The reminder said, else the one the Agenda's gear sets for every new
    // appointment: one typed and one said get the same default.
    const said = num(a.reminder);
    const reminder = said !== null ? said : readDefaultAlarmMinutes();
    const ok = await addEvent(newEventFields(a, title, startAt, allDay, endAt, repeat, reminder));
    if (!ok) return fail(`WRITE_FAILED: "${title}" could not be written to the calendar`);
    return done(addedAnswer(ctx, title, startAt, allDay, repeat, reminder));
  },

  move: async (a, ctx) => {
    const refused = await ready();
    if (refused) return fail(refused);
    const dayWords = str(a.day);
    const timeWords = str(a.time);
    if (!dayWords && !timeWords) return fail('BAD_ARG: say the new day or the new time');
    const now = ctx.now().getTime();
    const found = pickAppointment(str(a.event), now);
    if (!found.ok) return fail(found.error);
    const time = readTime(timeWords, ctx);
    if (time === null) return fail(badTime(timeWords));

    const which = occurrenceToMove(found.item, a, ctx, now);
    if (!which.ok) return fail(which.error);
    const { event, occStart, occEnd } = which;
    if (lockReasonFor(event)) return fail(`READ_ONLY: "${event.title}" comes from a calendar the person only reads; it moves in that calendar`);

    const old = new Date(occStart);
    const target = moveDay(old, dayWords, ctx);
    if (!target.ok) return fail(target.error);
    const { day } = target;
    const allDay = !!event.allDay && time === 'none';
    const startAt = time === 'none'
      ? (allDay ? day.getTime() : new Date(day.getFullYear(), day.getMonth(), day.getDate(), old.getHours(), old.getMinutes()).getTime())
      : new Date(day.getFullYear(), day.getMonth(), day.getDate(), time.h, time.m).getTime();
    const endAt = occEnd != null ? startAt + (occEnd - occStart) : null;

    if (isSeries(event)) return moveOnce(event, occStart, startAt, endAt, allDay, ctx);

    const ok = await editEvent(event.id, { startAt, endAt, ...(event.allDay && time !== 'none' ? { allDay: false } : {}) });
    const after = findEvent(readAgenda(), event.id);
    if (!ok || !after || after.startAt !== startAt) return fail(`WRITE_FAILED: "${event.title}" could not be moved`);
    return done({ title: event.title, start: new Date(startAt).toISOString(), say: ctx.t('voiceAgent.builtin.agendaMoved', { title: event.title, when: whenLabel(startAt, allDay, ctx) }) });
  },

  open: async (a, ctx) => {
    const refused = await ready();
    if (refused) return fail(refused);
    const found = pickAppointment(str(a.event), ctx.now().getTime());
    if (!found.ok) return fail(found.error);
    openAgendaWidget({ eventId: found.item.id });
    const key = a.toCancel === true ? 'voiceAgent.builtin.agendaOpenedToCancel' : 'voiceAgent.builtin.agendaOpened';
    return done({ title: found.item.title, say: ctx.t(key, { title: found.item.title }) });
  },

  showDay: async (a, ctx) => {
    const refused = await ready();
    if (refused) return fail(refused);
    const d = readDay(str(a.day), ctx);
    if (!d.ok) return fail(d.error);
    openAgendaDay(dayKeyOf(d.day));
    return done(dayAnswer(d.day, ctx));
  },

  showWeek: async (a, ctx) => {
    const refused = await ready();
    if (refused) return fail(refused);
    let from = startOfDay(ctx.now());
    if (str(a.day)) {
      const d = readDay(str(a.day), ctx);
      if (!d.ok) return fail(d.error);
      from = d.day;
    }
    // The week grid of doc 168 lot 1, on the day said.
    openAgendaWidget({ view: 'week', dayKey: dayKeyOf(from) });
    const to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 7).getTime();
    const list = occurrences(from.getTime(), to);
    const more = (n: number) => ctx.t('voiceAgent.builtin.more', { count: n });
    const spoken = spokenList(list.map((o) => `${o.event.title} ${new Date(o.start).toLocaleDateString(ctx.lang, { weekday: 'long' })}${o.event.allDay ? '' : ` ${timeLabel(o.start, ctx.lang)}`}`), SPOKEN_EVENTS, more);
    return done({
      events: list.map((o) => ({ title: o.event.title, start: new Date(o.start).toISOString() })),
      say: list.length ? ctx.t('voiceAgent.builtin.agendaWeek', { events: spoken }) : ctx.t('voiceAgent.builtin.agendaWeekEmpty'),
    });
  },

  showMonth: async (a, ctx) => {
    const refused = await ready();
    if (refused) return fail(refused);
    let day = startOfDay(ctx.now());
    if (str(a.day)) {
      const d = readDay(str(a.day), ctx);
      if (!d.ok) return fail(d.error);
      day = d.day;
    }
    openAgendaWidget({ view: 'month', dayKey: dayKeyOf(day) });
    const from = new Date(day.getFullYear(), day.getMonth(), 1).getTime();
    const to = new Date(day.getFullYear(), day.getMonth() + 1, 1).getTime();
    const count = occurrences(from, to).length;
    const month = day.toLocaleDateString(ctx.lang, { month: 'long', year: 'numeric' });
    return done({
      month: dayKeyOf(day).slice(0, 7), count,
      say: count ? ctx.t('voiceAgent.builtin.agendaMonth', { month, count }) : ctx.t('voiceAgent.builtin.agendaMonthEmpty', { month }),
    });
  },

  day: async (a, ctx) => {
    const refused = await ready();
    if (refused) return fail(refused);
    const d = readDay(str(a.day), ctx);
    if (!d.ok) return fail(d.error);
    return done(dayAnswer(d.day, ctx));
  },

  next: async (_a, ctx) => {
    const refused = await ready();
    if (refused) return fail(refused);
    const now = ctx.now().getTime();
    let best: { event: AgendaEvent; start: number } | null = null;
    for (const event of readAgenda().events) {
      const occ = nextOccurrence(event, now);
      if (occ && (!best || occ.start < best.start)) best = { event, start: occ.start };
    }
    if (!best) return done({ next: null, say: ctx.t('voiceAgent.builtin.agendaNextNone') });
    const allDay = !!best.event.allDay;
    return done({
      next: { title: best.event.title, start: new Date(best.start).toISOString(), allDay },
      say: ctx.t('voiceAgent.builtin.agendaNext', { title: best.event.title, when: whenLabel(best.start, allDay, ctx), in: spokenIn(best.start - now, ctx.lang) }),
    });
  },

  free: async (a, ctx) => {
    const refused = await ready();
    if (refused) return fail(refused);
    const d = readDay(str(a.day), ctx);
    if (!d.ok) return fail(d.error);
    const time = readTime(str(a.time), ctx);
    if (time === null || time === 'none') return fail(badTime(str(a.time)));
    const from = new Date(d.day.getFullYear(), d.day.getMonth(), d.day.getDate(), time.h, time.m).getTime();
    const to = from + (num(a.minutes) ?? FREE_DEFAULT_MINUTES) * 60_000;
    // Every appointment in the file, hidden calendars included: a layer is
    // hidden from the views, it still holds the person's time.
    const sameDay = occurrences(d.day.getTime(), nextDay(d.day).getTime());
    const busy = sameDay.filter((o) => !o.event.allDay && o.start < to && (o.end ?? o.start + POINT_MINUTES * 60_000) > from);
    const wholeDay = sameDay.filter((o) => o.event.allDay);
    const when = whenLabel(from, false, ctx);
    const span = (o: { start: number; end: number | null }) => (o.end != null ? `${timeLabel(o.start, ctx.lang)}–${timeLabel(o.end, ctx.lang)}` : timeLabel(o.start, ctx.lang));
    const more = (n: number) => ctx.t('voiceAgent.builtin.more', { count: n });
    if (busy.length) {
      return done({
        free: false, busy: busy.map((o) => ({ title: o.event.title, start: new Date(o.start).toISOString() })),
        say: ctx.t('voiceAgent.builtin.agendaBusy', { when, events: spokenList(busy.map((o) => `${o.event.title} ${span(o)}`), SPOKEN_EVENTS, more) }),
      });
    }
    return done({
      free: true,
      say: wholeDay.length
        ? ctx.t('voiceAgent.builtin.agendaFreeAllDay', { when, events: spokenList(wholeDay.map((o) => o.event.title), SPOKEN_EVENTS, more) })
        : ctx.t('voiceAgent.builtin.agendaFree', { when }),
    });
  },

  joinMeeting: async (_a, ctx) => {
    const refused = await ready();
    if (refused) return fail(refused);
    const event = meetingToJoin(readAgenda().events, ctx.now().getTime());
    if (!event?.meetUrl) return done({ joined: false, say: ctx.t('voiceAgent.builtin.agendaJoinNone') });
    let res: { success: boolean; error?: string } | undefined;
    try {
      res = await withIpcTimeout(window.mnemo.openExternal(event.meetUrl), 'openExternal');
    } catch (err) {
      return fail(`OPEN_FAILED: the link of "${event.title}" did not open (${err instanceof Error ? err.message : 'error'})`);
    }
    if (res && res.success === false) return fail(`OPEN_FAILED: the link of "${event.title}" was refused (${res.error ?? 'unknown'})`);
    return done({ joined: true, title: event.title, say: ctx.t('voiceAgent.builtin.agendaJoin', { title: event.title }) });
  },

  sync: async (_a, ctx) => {
    const now = ctx.now().getTime();
    const parts: string[] = [];
    const google = await syncGoogleCalendar(now);
    let sources: CalendarSourceDTO[] = [];
    try {
      const res = await withIpcTimeout(window.mnemo.calendarSources.list(), 'calendarSources.list');
      if (res?.success && res.data) sources = res.data.filter((s) => s.enabled);
      else console.warn('[agenda voice] calendar sources unreadable:', res?.error);
    } catch (err) {
      console.warn('[agenda voice] calendar sources unreadable:', err);
    }
    const results = sources.length ? await syncExternalSources(sources, now) : [];
    const nameOf = (id: string) => sources.find((s) => s.id === id)?.name ?? id;
    // 🎭 « done » only when something was read: every source refused is a
    // failure with each refusal named, never a sentence that sounds synced.
    if (!google.ok && !results.some((r) => r.ok)) {
      const refusals = [`Google ${google.error}`, ...results.map((r) => `${nameOf(r.id)} ${r.error ?? 'NETWORK'}`)];
      return fail(`SYNC_FAILED: ${results.length ? refusals.join('; ') : google.error}; the person connects or fixes the calendar in the Agenda window (gear)`);
    }
    // The same sentence as the gear for Google; one line per other source.
    // Google not set up is no news when another calendar was read.
    if (google.ok) parts.push(ctx.t('voiceAgent.builtin.agendaGooglePart', { summary: syncSummary(google, ctx.t) }));
    else if (!GOOGLE_NOT_SET_UP.has(google.error)) parts.push(ctx.t('voiceAgent.builtin.agendaSourceFailed', { name: 'Google', reason: google.error }));
    for (const r of results) {
      parts.push(r.ok
        ? ctx.t('voiceAgent.builtin.agendaSourceSynced', { name: nameOf(r.id), read: r.read, added: r.added })
        : ctx.t('voiceAgent.builtin.agendaSourceFailed', { name: nameOf(r.id), reason: sourceErrorText(r.error ?? 'NETWORK', ctx.t) }));
    }
    return done({
      ...(google.ok
        ? { read: google.read, added: google.added, updated: google.updated, missingTotal: google.missingTotal, truncated: google.truncated }
        : { googleError: google.error }),
      sources: results.map((r) => ({ name: nameOf(r.id), ok: r.ok, ...(r.ok ? { read: r.read, added: r.added } : { error: r.error }) })),
      say: google.ok && !results.length
        ? ctx.t('voiceAgent.builtin.agendaSynced', { summary: syncSummary(google, ctx.t) })
        : ctx.t('voiceAgent.builtin.agendaSyncedAll', { parts: parts.join(' ; ') }),
    });
  },
};
