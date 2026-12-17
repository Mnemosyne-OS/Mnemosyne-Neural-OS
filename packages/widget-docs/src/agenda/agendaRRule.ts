// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaRRule — the RFC 5545 recurrence rules the Agenda understands (doc 168
 * lot 2): reading an `RRULE` value, writing one back, and walking the dates it
 * produces inside a window.
 *
 * Written here rather than taken from a library: this package is compiled into
 * the app's renderer, its main process AND the headless MCP daemon, and a
 * dependency here is a dependency of all three (doc 168 §3, revised).
 *
 * What is understood: FREQ (DAILY, WEEKLY, MONTHLY, YEARLY), INTERVAL, COUNT,
 * UNTIL, BYDAY (with an ordinal in a month or a year: `2TU`, `-1FR`),
 * BYMONTHDAY (negative from the end), BYMONTH, BYSETPOS and WKST. That covers
 * what the Agenda's own editor writes and what calendar feeds commonly carry.
 *
 * 🎭 A rule with any OTHER part (BYHOUR, BYWEEKNO, FREQ=HOURLY…) is not
 * understood, and `parseRRule` returns null: the caller then shows the first
 * date only. Guessing the rest would draw dates the calendar never had — and
 * ring alarms for them.
 *
 * Dates follow the LOCAL wall clock of the first occurrence: a weekly 9:00
 * stays at 9:00 across a clock change. Months that lack the day asked for are
 * skipped (RFC 5545), never clamped: « the 31st » has no February occurrence.
 *
 * @module widgets/agenda/agendaRRule
 */

export type RFreq = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
const FREQS: readonly RFreq[] = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'];

/** One BYDAY entry: a weekday (0 = Sunday … 6 = Saturday), with an ordinal or not. */
export interface RDay {
  weekday: number;
  /** `2` = the second in the month (or year), `-1` = the last. Absent = every one. */
  nth?: number;
}

export interface RRule {
  freq: RFreq;
  /** 1 or more. */
  interval: number;
  count?: number;
  /** Epoch ms, inclusive. */
  until?: number;
  byDay?: RDay[];
  byMonthDay?: number[];
  /** 1 = January. */
  byMonth?: number[];
  bySetPos?: number[];
  /** The first day of a week for WEEKLY with an interval; Monday unless said. */
  wkst: number;
}

const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;
const KNOWN_PARTS = new Set(['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'BYDAY', 'BYMONTHDAY', 'BYMONTH', 'BYSETPOS', 'WKST']);

/** The most a COUNT may say; a larger one is clamped to this value. */
export const MAX_COUNT = 5000;

function intList(v: string, min: number, max: number, allowNegative: boolean): number[] | null {
  const out: number[] = [];
  for (const part of v.split(',')) {
    if (!/^[+-]?\d+$/.test(part)) return null;
    const n = Number(part);
    if (n === 0 || Math.abs(n) < min || Math.abs(n) > max || (!allowNegative && n < 0)) return null;
    if (!out.includes(n)) out.push(n);
  }
  return out.length > 0 ? out : null;
}

/**
 * An UNTIL value: `20261231T235959Z` (UTC), `20261231T120000` (local wall
 * clock) or `20261231` (the whole local day, inclusive). Null when unreadable.
 */
export function parseUntil(v: string): number | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?$/.exec(v);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  const Y = Number(y); const M = Number(mo) - 1; const D = Number(d);
  if (h === undefined) {
    const end = new Date(Y, M, D + 1, 0, 0, 0, 0).getTime() - 1;
    return new Date(Y, M, D).getMonth() === M ? end : null;
  }
  const at = z === 'Z'
    ? Date.UTC(Y, M, D, Number(h), Number(mi), Number(s))
    : new Date(Y, M, D, Number(h), Number(mi), Number(s)).getTime();
  return Number.isFinite(at) ? at : null;
}

/**
 * Reads an RRULE value (with or without its `RRULE:` prefix). Null when it is
 * malformed or carries a part this module does not understand.
 */
export function parseRRule(raw: unknown): RRule | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim().replace(/^RRULE:/i, '');
  if (!text || text.length > 500) return null;
  const parts = new Map<string, string>();
  for (const chunk of text.split(';')) {
    if (!chunk) continue;
    const eq = chunk.indexOf('=');
    if (eq <= 0) return null;
    const key = chunk.slice(0, eq).toUpperCase();
    if (!KNOWN_PARTS.has(key) || parts.has(key)) return null;
    parts.set(key, chunk.slice(eq + 1).toUpperCase());
  }
  const freq = parts.get('FREQ') as RFreq | undefined;
  if (!freq || !FREQS.includes(freq)) return null;
  const rule: RRule = { freq, interval: 1, wkst: 1 };

  const interval = parts.get('INTERVAL');
  if (interval !== undefined) {
    if (!/^\d+$/.test(interval) || Number(interval) < 1 || Number(interval) > 1000) return null;
    rule.interval = Number(interval);
  }
  const count = parts.get('COUNT');
  const until = parts.get('UNTIL');
  // RFC 5545: the two must not both appear.
  if (count !== undefined && until !== undefined) return null;
  if (count !== undefined) {
    if (!/^\d+$/.test(count) || Number(count) < 1) return null;
    rule.count = Math.min(MAX_COUNT, Number(count));
  }
  if (until !== undefined) {
    const at = parseUntil(until);
    if (at === null) return null;
    rule.until = at;
  }
  const byDay = parts.get('BYDAY');
  if (byDay !== undefined) {
    const days: RDay[] = [];
    for (const item of byDay.split(',')) {
      const m = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(item);
      if (!m) return null;
      const weekday = DAY_CODES.indexOf(m[2] as typeof DAY_CODES[number]);
      const nth = m[1] !== undefined ? Number(m[1]) : undefined;
      if (nth !== undefined && (nth === 0 || Math.abs(nth) > 53)) return null;
      // An ordinal only means something inside a month or a year.
      if (nth !== undefined && freq !== 'MONTHLY' && freq !== 'YEARLY') return null;
      if (!days.some(d => d.weekday === weekday && d.nth === nth)) days.push(nth !== undefined ? { weekday, nth } : { weekday });
    }
    if (days.length === 0) return null;
    rule.byDay = days;
  }
  const byMonthDay = parts.get('BYMONTHDAY');
  if (byMonthDay !== undefined) {
    const list = intList(byMonthDay, 1, 31, true);
    if (!list) return null;
    rule.byMonthDay = list;
  }
  const byMonth = parts.get('BYMONTH');
  if (byMonth !== undefined) {
    const list = intList(byMonth, 1, 12, false);
    if (!list) return null;
    rule.byMonth = list;
  }
  const bySetPos = parts.get('BYSETPOS');
  if (bySetPos !== undefined) {
    const list = intList(bySetPos, 1, 366, true);
    if (!list) return null;
    rule.bySetPos = list;
  }
  const wkst = parts.get('WKST');
  if (wkst !== undefined) {
    const i = DAY_CODES.indexOf(wkst as typeof DAY_CODES[number]);
    if (i < 0) return null;
    rule.wkst = i;
  }
  return rule;
}

function pad(n: number, w = 2): string {
  return String(n).padStart(w, '0');
}

/** The canonical RRULE value of a rule (no `RRULE:` prefix). UNTIL is written in UTC. */
export function formatRRule(rule: RRule): string {
  const parts = [`FREQ=${rule.freq}`];
  if (rule.interval > 1) parts.push(`INTERVAL=${rule.interval}`);
  if (rule.count !== undefined) parts.push(`COUNT=${rule.count}`);
  if (rule.until !== undefined) {
    const d = new Date(rule.until);
    parts.push(`UNTIL=${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`);
  }
  if (rule.byDay?.length) parts.push(`BYDAY=${rule.byDay.map(d => `${d.nth ?? ''}${DAY_CODES[d.weekday]}`).join(',')}`);
  if (rule.byMonthDay?.length) parts.push(`BYMONTHDAY=${rule.byMonthDay.join(',')}`);
  if (rule.byMonth?.length) parts.push(`BYMONTH=${rule.byMonth.join(',')}`);
  if (rule.bySetPos?.length) parts.push(`BYSETPOS=${rule.bySetPos.join(',')}`);
  if (rule.wkst !== 1) parts.push(`WKST=${DAY_CODES[rule.wkst]}`);
  return parts.join(';');
}

// ── Walking the dates ─────────────────────────────────────────────────────────

/** A calendar date, before the time of day is applied. Month is 0-based. */
interface YMD { y: number; m: number; d: number }

function daysInMonth(y: number, m: number): number {
  return new Date(y, m + 1, 0).getDate();
}

function weekdayOf(y: number, m: number, d: number): number {
  return new Date(y, m, d).getDay();
}

/** The days of month `m` that a BYDAY entry names (an ordinal picks one, from either end). */
function monthDaysForByDay(y: number, m: number, day: RDay): number[] {
  const all: number[] = [];
  const n = daysInMonth(y, m);
  for (let d = 1; d <= n; d++) if (weekdayOf(y, m, d) === day.weekday) all.push(d);
  if (day.nth === undefined) return all;
  const pick = day.nth > 0 ? all[day.nth - 1] : all[all.length + day.nth];
  return pick !== undefined ? [pick] : [];
}

/** The days of month `m` that BYMONTHDAY names; an impossible one (31 in April) is skipped. */
function monthDaysForByMonthDay(y: number, m: number, list: number[]): number[] {
  const n = daysInMonth(y, m);
  const out: number[] = [];
  for (const v of list) {
    const d = v > 0 ? v : n + v + 1;
    if (d >= 1 && d <= n && !out.includes(d)) out.push(d);
  }
  return out;
}

/** The candidate days of one month, from BYMONTHDAY and BYDAY (both = their intersection). */
function candidatesInMonth(y: number, m: number, rule: RRule, anchorDay: number): number[] {
  const fromMonthDay = rule.byMonthDay ? monthDaysForByMonthDay(y, m, rule.byMonthDay) : null;
  const fromDay = rule.byDay ? Array.from(new Set(rule.byDay.flatMap(d => monthDaysForByDay(y, m, d)))) : null;
  let days: number[];
  if (fromMonthDay && fromDay) days = fromMonthDay.filter(d => fromDay.includes(d));
  else if (fromMonthDay) days = fromMonthDay;
  else if (fromDay) days = fromDay;
  else days = anchorDay <= daysInMonth(y, m) ? [anchorDay] : [];
  return days.sort((a, b) => a - b);
}

function applySetPos(dates: YMD[], setPos: number[] | undefined): YMD[] {
  if (!setPos) return dates;
  const out: YMD[] = [];
  for (const p of setPos) {
    const pick = p > 0 ? dates[p - 1] : dates[dates.length + p];
    if (pick && !out.includes(pick)) out.push(pick);
  }
  return out.sort((a, b) => a.y - b.y || a.m - b.m || a.d - b.d);
}

/** The dates of one period (`p` periods after the first), sorted, before any range check. */
function periodDates(rule: RRule, anchor: YMD, p: number): YMD[] {
  const monthOk = (m: number) => !rule.byMonth || rule.byMonth.includes(m + 1);
  let dates: YMD[] = [];
  switch (rule.freq) {
    case 'DAILY': {
      const at = new Date(anchor.y, anchor.m, anchor.d + p * rule.interval);
      const day = { y: at.getFullYear(), m: at.getMonth(), d: at.getDate() };
      const wd = at.getDay();
      const md = rule.byMonthDay ? monthDaysForByMonthDay(day.y, day.m, rule.byMonthDay) : null;
      if (monthOk(day.m) && (!md || md.includes(day.d)) && (!rule.byDay || rule.byDay.some(b => b.weekday === wd))) dates = [day];
      break;
    }
    case 'WEEKLY': {
      // The week (starting on WKST) that holds the first occurrence, then every `interval` weeks.
      const back = (weekdayOf(anchor.y, anchor.m, anchor.d) - rule.wkst + 7) % 7;
      const weekStart = new Date(anchor.y, anchor.m, anchor.d - back + p * rule.interval * 7);
      const weekdays = rule.byDay ? rule.byDay.map(b => b.weekday) : [weekdayOf(anchor.y, anchor.m, anchor.d)];
      for (let i = 0; i < 7; i++) {
        const at = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + i);
        if (weekdays.includes(at.getDay()) && monthOk(at.getMonth())) dates.push({ y: at.getFullYear(), m: at.getMonth(), d: at.getDate() });
      }
      break;
    }
    case 'MONTHLY': {
      const first = new Date(anchor.y, anchor.m + p * rule.interval, 1);
      const y = first.getFullYear(); const m = first.getMonth();
      if (monthOk(m)) dates = candidatesInMonth(y, m, rule, anchor.d).map(d => ({ y, m, d }));
      break;
    }
    case 'YEARLY': {
      const y = anchor.y + p * rule.interval;
      if (rule.byDay && !rule.byMonth && !rule.byMonthDay) {
        // BYDAY in a year with no month: every such weekday of the year, an ordinal counting in the year.
        for (const b of rule.byDay) {
          const all: YMD[] = [];
          for (let m = 0; m < 12; m++) {
            for (let d = 1; d <= daysInMonth(y, m); d++) if (weekdayOf(y, m, d) === b.weekday) all.push({ y, m, d });
          }
          const picked = b.nth === undefined ? all : [b.nth > 0 ? all[b.nth - 1] : all[all.length + b.nth]].filter((x): x is YMD => !!x);
          for (const x of picked) if (!dates.some(e => e.m === x.m && e.d === x.d)) dates.push(x);
        }
      } else {
        const months = rule.byMonth ? rule.byMonth.map(m => m - 1) : [anchor.m];
        for (const m of months) {
          const days = (rule.byMonthDay || rule.byDay) ? candidatesInMonth(y, m, rule, anchor.d) : (anchor.d <= daysInMonth(y, m) ? [anchor.d] : []);
          for (const d of days) dates.push({ y, m, d });
        }
      }
      dates.sort((a, b) => a.m - b.m || a.d - b.d);
      break;
    }
  }
  return applySetPos(dates, rule.bySetPos);
}

/** Periods between the first occurrence and `at`, rounded down; used to skip ahead. */
function periodsBefore(rule: RRule, anchorAt: number, at: number): number {
  if (at <= anchorAt) return 0;
  const a = new Date(anchorAt);
  const b = new Date(at);
  let units: number;
  switch (rule.freq) {
    case 'DAILY': units = Math.floor((at - anchorAt) / 86_400_000); break;
    case 'WEEKLY': units = Math.floor((at - anchorAt) / 604_800_000); break;
    case 'MONTHLY': units = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth()); break;
    case 'YEARLY': units = b.getFullYear() - a.getFullYear(); break;
  }
  return Math.max(0, Math.floor(units / rule.interval) - 1);
}

/** The most periods one walk visits, whatever the window: a malformed rule never hangs a render. */
export const MAX_PERIODS = 20_000;

export interface ExpandOptions {
  /** Stop after this many results. */
  max: number;
  /** Day keys (`YYYY-MM-DD`) that do not occur. They still count toward COUNT (RFC 5545). */
  excluded?: ReadonlySet<string>;
  /** An extra end (the event's own `recurrenceUntil`), inclusive. */
  until?: number;
  /** Turns an instant into the day key `excluded` is written in. */
  dayKeyOf: (at: number) => string;
}

/**
 * Every start of the series inside [rangeStart, rangeEnd], ascending.
 *
 * The first occurrence is `dtstart` only when the rule produces it (a rule and
 * a start that disagree yield the rule's dates). COUNT is counted from the
 * start of the series, so a counted rule is walked from its beginning; an
 * uncounted one skips ahead to the window.
 */
export function expandRRule(
  dtstart: number,
  rule: RRule,
  rangeStart: number,
  rangeEnd: number,
  opts: ExpandOptions,
): number[] {
  const out: number[] = [];
  if (!Number.isFinite(dtstart) || rangeEnd < rangeStart || opts.max <= 0) return out;
  const t = new Date(dtstart);
  const anchor: YMD = { y: t.getFullYear(), m: t.getMonth(), d: t.getDate() };
  const [H, Mi, S, Ms] = [t.getHours(), t.getMinutes(), t.getSeconds(), t.getMilliseconds()];
  const until = Math.min(rule.until ?? Infinity, opts.until ?? Infinity);
  let produced = 0;
  let p = rule.count === undefined ? periodsBefore(rule, dtstart, rangeStart) : 0;
  for (let guard = 0; guard < MAX_PERIODS; guard++, p++) {
    const dates = periodDates(rule, anchor, p);
    for (const day of dates) {
      const at = new Date(day.y, day.m, day.d, H, Mi, S, Ms).getTime();
      if (at < dtstart) continue;
      if (at > until || at > rangeEnd) return out;
      produced += 1;
      if (at >= rangeStart && !opts.excluded?.has(opts.dayKeyOf(at))) {
        out.push(at);
        if (out.length >= opts.max) return out;
      }
      if (rule.count !== undefined && produced >= rule.count) return out;
    }
    // A period past the window or the end with no date in it still moves the walk on.
    const periodStart = periodStartAt(rule, anchor, p + 1);
    if (periodStart > rangeEnd || periodStart > until) return out;
  }
  return out;
}

/** The first instant of period `p` (for knowing when a walk has passed the window). */
function periodStartAt(rule: RRule, anchor: YMD, p: number): number {
  switch (rule.freq) {
    case 'DAILY': return new Date(anchor.y, anchor.m, anchor.d + p * rule.interval).getTime();
    case 'WEEKLY': {
      const back = (weekdayOf(anchor.y, anchor.m, anchor.d) - rule.wkst + 7) % 7;
      return new Date(anchor.y, anchor.m, anchor.d - back + p * rule.interval * 7).getTime();
    }
    case 'MONTHLY': return new Date(anchor.y, anchor.m + p * rule.interval, 1).getTime();
    case 'YEARLY': return new Date(anchor.y + p * rule.interval, 0, 1).getTime();
  }
}

