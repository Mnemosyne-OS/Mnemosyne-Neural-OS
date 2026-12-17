// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaQuickParse — « dentiste jeudi 14h », « standup every weekday at 9am »,
 * « 明天下午3点开会 » read into an appointment (doc 168 lot 2; the
 * repetitions were widened in §12.5: weekday sets and ranges, every N days,
 * number words, the nth weekday of the month).
 *
 * No model: a closed vocabulary per language (agendaQuickVocab) plus the
 * weekday and month names `Intl` gives in that language. What is understood
 * is taken OUT of the title, and the form shows it before anything is written
 * (« Compris : jeu. 23 oct. · 14:00 »), with a way to keep the text as typed.
 *
 * 🎭 Nothing is guessed. A bare number is not a time (« 3 pommes »), a month
 * name without a day is not a date (« Réunion Mai »). A text with nothing to
 * understand returns null: the form then behaves as it always did.
 *
 * Rules for what is understood:
 * - a date without a time is an ALL-DAY appointment (the calendar apps' rule);
 * - a time without a date is today, or tomorrow when that time has passed;
 * - a weekday is the next one after today (today's weekday = in a week);
 * - a day and month already past this year is next year's.
 *
 * @module widgets/agenda/agendaQuickParse
 */
import { QUICK_VOCAB, type QuickVocab } from './agendaQuickVocab';
import type { EventRecurrence } from './agendaShared';

export interface QuickParse {
  /** The text with what was understood taken out (never empty: falls back to the text). */
  title: string;
  /**
   * The day the text means (local midnight): the one it names, or for a time
   * alone today, tomorrow when the time has passed. Null when it means none.
   */
  day: { y: number; m: number; d: number } | null;
  /** The text NAMED the day (a date, « demain », a weekday); false for a time alone. */
  daySaid: boolean;
  /** Minutes past midnight, or null when the text named no time. */
  startMinute: number | null;
  endMinute: number | null;
  /** Minutes, from « pendant 2h » / « for 30 min ». */
  durationMinutes: number | null;
  recurrence: EventRecurrence | null;
  /** « Every other week » and « every N weeks »: what the simple kinds cannot say. */
  rrule: string | null;
}

// ── Folding: lower case, Latin accents off, with a map back to the text ───────

interface Folded { text: string; map: number[] }

/** Lower-case, Latin accents removed (Cyrillic and CJK untouched), curly apostrophes straightened. */
export function foldText(input: string): Folded {
  let text = '';
  const map: number[] = [];
  for (let i = 0; i < input.length; i++) {
    const c = input[i] as string;
    let f = c.toLowerCase();
    const code = c.charCodeAt(0);
    if (code >= 0xc0 && code <= 0x24f) f = f.normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (c === '’' || c === '‘') f = "'";
    for (const ch of f) { text += ch; map.push(i); }
  }
  return { text, map };
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Longest first, so « apres-demain » wins over « demain ». */
const alt = (words: readonly string[]) => [...words].sort((a, b) => b.length - a.length).map(escape).join('|');

// ── Names from Intl ───────────────────────────────────────────────────────────

interface IntlNames {
  /** Long weekday names (« jeudi »). */
  weekdays: Array<[string, number]>;
  /** Short ones (« jeu »), which are also ordinary words: read only before a number. */
  weekdaysShort: Array<[string, number]>;
  months: Array<[string, number]>;
}

const intlCache = new Map<string, IntlNames>();

/** Weekday and month names in `lang`, long and short, folded; months also in their « 23 octobre » form. */
function intlNames(lang: string): IntlNames {
  const cached = intlCache.get(lang);
  if (cached) return cached;
  const weekdays: Array<[string, number]> = [];
  const weekdaysShort: Array<[string, number]> = [];
  const months: Array<[string, number]> = [];
  const add = (list: Array<[string, number]>, raw: string, value: number) => {
    const word = foldText(raw).text.replace(/\.$/, '').trim();
    if (word && !list.some(([w, v]) => w === word && v === value)) list.push([word, value]);
  };
  try {
    for (const style of ['long', 'short'] as const) {
      const wf = new Intl.DateTimeFormat(lang, { weekday: style });
      // 2024-01-07 was a Sunday.
      for (let i = 0; i < 7; i++) add(style === 'long' ? weekdays : weekdaysShort, wf.format(new Date(2024, 0, 7 + i)), i);
      const mf = new Intl.DateTimeFormat(lang, { month: style });
      const df = new Intl.DateTimeFormat(lang, { day: 'numeric', month: style });
      for (let m = 0; m < 12; m++) {
        add(months, mf.format(new Date(2024, m, 15)), m);
        // The month as it is written next to a day (Russian genitive « октября »).
        const part = df.formatToParts(new Date(2024, m, 15)).find(p => p.type === 'month');
        if (part) add(months, part.value, m);
      }
    }
  } catch (err) {
    console.warn('[agenda] no Intl names for', lang, err);
  }
  const out = { weekdays, weekdaysShort, months };
  intlCache.set(lang, out);
  return out;
}

/** Whether `lang` (refined by the platform's region) writes the day before the month: 23/10 vs 10/23. */
function dayFirstFor(lang: string, regionHint?: string): boolean {
  const base = lang.slice(0, 2).toLowerCase();
  const tag = regionHint && regionHint.toLowerCase().startsWith(base) ? regionHint : lang;
  try {
    const parts = new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'numeric' }).formatToParts(new Date(2024, 9, 23));
    const d = parts.findIndex(p => p.type === 'day');
    const m = parts.findIndex(p => p.type === 'month');
    return d < m;
  } catch (err) {
    console.warn('[agenda] unreadable locale for date order:', tag, err);
    return base !== 'en';
  }
}

/**
 * The characters that separate a numeric date in this language: `/` always,
 * `.` only where the language itself writes dates with it (« 23.10. » in
 * German, « 23.10 » in Russian). Elsewhere « 7.30 » is a time, never 30 July.
 */
function dateSeparatorsFor(lang: string, regionHint?: string): string {
  const base = lang.slice(0, 2).toLowerCase();
  const tag = regionHint && regionHint.toLowerCase().startsWith(base) ? regionHint : lang;
  try {
    const parts = new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'numeric' }).formatToParts(new Date(2024, 9, 23));
    return parts.some(p => p.type === 'literal' && p.value.includes('.')) ? '[/.]' : '/';
  } catch (err) {
    console.warn('[agenda] unreadable locale for date separators:', tag, err);
    return '/';
  }
}

// ── The parser ────────────────────────────────────────────────────────────────

interface Span { start: number; end: number }

export interface QuickParseOptions {
  /** The platform locale (navigator.language), for the day/month order of 23/10. */
  regionHint?: string;
  /**
   * The text is a repetition by construction (the voice's `repeat` slot): a
   * weekday range alone (« du lundi au vendredi ») is then the series of
   * those days. In free text it could as well be one week (« stage du lundi
   * au vendredi »), so it needs a word like « tous les jours » in front.
   */
  asRepeat?: boolean;
}

/** RRULE day codes, 0 = Sunday. */
const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;

/** The first day on or after `from` that is the `nth` (1..4, -1 = last) `weekday` of its month. */
function nthWeekdayFrom(from: Date, nth: number, weekday: number): Date {
  for (let i = 0; i < 62; i++) {
    const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i);
    if (d.getDay() !== weekday) continue;
    const inMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    if (nth === -1 ? d.getDate() + 7 > inMonth : Math.ceil(d.getDate() / 7) === nth) return d;
  }
  return from;
}

const spanOf = (m: RegExpExecArray): Span => ({ start: m.index, end: m.index + m[0].length });

/**
 * One reading in progress: the folded text, the spans already taken out of
 * the title, and the words of its language. Each step below reads from it in
 * turn; the ORDER of the steps is the order of priority (a span taken by one
 * is never read again by a later one).
 */
interface Reader {
  input: string;
  lang: string;
  base: string;
  cjk: boolean;
  vocab: QuickVocab;
  opts: QuickParseOptions;
  text: string;
  map: number[];
  used: Span[];
  /** Words no rule may read, kept in the title: an ambiguous repetition, a bare weekday range. */
  blocked: Span[];
  taken: (s: number, e: number) => boolean;
  /** First match of `pattern` that does not overlap what was taken and that `accept` agrees with. */
  find: (pattern: string, accept?: (m: RegExpExecArray) => boolean) => RegExpExecArray | null;
  /** `find`, and the match is marked taken. */
  take: (pattern: string, accept?: (m: RegExpExecArray) => boolean) => RegExpExecArray | null;
  /** A word boundary for alphabetic languages; none for Chinese (no spaces). */
  B: string;
  E: string;
  S: string;
  prep: string;
  names: IntlNames;
  longWords: Array<[string, number]>;
  longAlt: string;
  weekdayAlt: string;
  weekdayOf: (word: string) => number | undefined;
  startOfToday: Date;
}

function makeReader(input: string, lang: string, now: number, opts: QuickParseOptions): Reader | null {
  const base = lang.slice(0, 2).toLowerCase();
  const vocab: QuickVocab | undefined = QUICK_VOCAB[base];
  if (!vocab || !input.trim()) return null;
  const cjk = base === 'zh';
  const { text, map } = foldText(input);
  const used: Span[] = [];
  const blocked: Span[] = [];
  const taken = (s: number, e: number) => used.some(u => s < u.end && e > u.start) || blocked.some(u => s < u.end && e > u.start);

  const B = cjk ? '' : '(?<![\\p{L}\\p{N}])';
  const E = cjk ? '' : '(?![\\p{L}\\p{N}])';
  const S = cjk ? '\\s*' : '\\s+';
  const prep = vocab.preps.length ? `(?:(?:${alt(vocab.preps)})${S})?` : '';

  const find = (pattern: string, accept: (m: RegExpExecArray) => boolean = () => true): RegExpExecArray | null => {
    const re = new RegExp(pattern, 'gu');
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (m[0].length === 0) { re.lastIndex += 1; continue; }
      if (!taken(m.index, m.index + m[0].length) && accept(m)) return m;
    }
    return null;
  };
  const take = (pattern: string, accept?: (m: RegExpExecArray) => boolean): RegExpExecArray | null => {
    const m = find(pattern, accept);
    if (m) used.push(spanOf(m));
    return m;
  };

  const names = intlNames(lang);
  // 🎭 A SHORT weekday (« sam », « jeu », « mar », « sun ») is also an ordinary
  // word: « Déjeuner avec Sam demain » is not on Saturday. It counts only right
  // before a number (« sam 10h », « Mon 3pm », « jeu. 23/10 »). Chinese short
  // names (« 周一 ») mean nothing else and stay strong.
  const longWords: Array<[string, number]> = [...names.weekdays, ...vocab.weekdayExtra, ...(cjk ? names.weekdaysShort : [])];
  const shortWords = cjk ? [] : names.weekdaysShort.filter(([w]) => !longWords.some(([l]) => l === w));
  const weekdayWords = [...longWords, ...shortWords];
  const weekdayOf = (word: string) => weekdayWords.find(([w]) => w === word.replace(/\.$/, ''))?.[1];
  const longAlt = alt(longWords.map(([w]) => w));
  const weekdayAlt = shortWords.length > 0
    ? `${longAlt}|(?:${alt(shortWords.map(([w]) => w))})\\.?(?=\\s*\\d)`
    : longAlt;
  const startOfToday = new Date(new Date(now).getFullYear(), new Date(now).getMonth(), new Date(now).getDate());

  return {
    input, lang, base, cjk, vocab, opts, text, map, used, blocked, taken, find, take,
    B, E, S, prep, names, longWords, longAlt, weekdayAlt, weekdayOf, startOfToday,
  };
}

// ── 1. Repetitions ────────────────────────────────────────────────────────────

/** What the repetition words set, filled step by step. */
interface Repetition {
  recurrence: EventRecurrence | null;
  rrule: string | null;
  /** The first day of a rule that picks its own days (« le premier mardi du mois »). */
  ruleDay: Date | null;
}

const isUnset = (rep: Repetition) => rep.recurrence === null && rep.rrule === null;
const weeklyOn = (rep: Repetition, days: number[]) => { rep.recurrence = { kind: 'weekly', weekdays: days }; };

/** `N` in a pattern: digits or a number word (« deux », « 两 »). */
const withN = (vocab: QuickVocab, p: string) => {
  const numberAlt = ['\\d{1,2}', ...vocab.numbers.map(([w]) => escape(w))].join('|');
  return escape(p).replace(/N/g, `(${numberAlt})`);
};
const numberOf = (vocab: QuickVocab, m: RegExpExecArray): number | null => {
  const raw = m.slice(1).find(v => v !== undefined);
  if (raw === undefined) return null;
  if (/^\d+$/.test(raw)) return Number(raw);
  return vocab.numbers.find(([w]) => w === raw)?.[1] ?? null;
};

/**
 * « tous les lundis ET jeudis », « mondays, wednesdays and fridays »,
 * « 每周一和周四 »: the weekdays listed after the first one, read from the end
 * of its match. Each one read is taken out of the title.
 */
function listedAfter(r: Reader, first: number, end: number): number[] {
  const { vocab, cjk, S, E, text } = r;
  const days = [first];
  if (!vocab.listJoin.length) return days;
  const join = cjk ? `\\s*(?:${alt(vocab.listJoin)})\\s*` : `(?:\\s*,\\s*|\\s+(?:${alt(vocab.listJoin)})\\s+)`;
  const art = vocab.listArticles.length ? `(?:(?:${alt(vocab.listArticles)})${S})?` : '';
  const re = new RegExp(`^${join}${art}(${r.longAlt})${E}`, 'u');
  let at = end;
  for (;;) {
    const m = re.exec(text.slice(at));
    const wd = m?.[1] !== undefined ? r.weekdayOf(m[1]) : undefined;
    if (!m || wd === undefined || r.taken(at, at + m[0].length)) break;
    r.used.push({ start: at, end: at + m[0].length });
    if (!days.includes(wd)) days.push(wd);
    at += m[0].length;
  }
  return days;
}

/** 1a. What is not read, and keeps the words around it from being read. */
function blockAmbiguousRepeats(r: Reader): void {
  const { vocab, B, E, text } = r;
  if (!vocab.ambiguousRepeat.length) return;
  const re = new RegExp(`${B}(?:${alt(vocab.ambiguousRepeat)})${E}`, 'gu');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) r.blocked.push(spanOf(m));
}

/** 1b. « le premier mardi du mois », « the last friday of every month », « 每月第一个周二 ». */
function readNthWeekdayOfMonth(r: Reader, rep: Repetition): void {
  const { vocab, cjk, B, E, S } = r;
  if (!vocab.ordinals.length || !vocab.ofMonth.length) return;
  const ord = alt(vocab.ordinals.map(([w]) => w));
  const lead = vocab.ordinalLead.length ? `(?:(?:${alt(vocab.ordinalLead)})${S})?` : '';
  const m = cjk
    ? r.take(`(?:${alt(vocab.ofMonth)})(${ord})(${r.longAlt})`)
    : r.take(`${B}${lead}(${ord})${S}(${r.longAlt})${S}(?:${alt(vocab.ofMonth)})${E}`);
  const nth = m?.[1] !== undefined ? vocab.ordinals.find(([w]) => w === m[1])?.[1] : undefined;
  const wd = m?.[2] !== undefined ? r.weekdayOf(m[2]) : undefined;
  if (nth !== undefined && wd !== undefined) {
    rep.rrule = `FREQ=MONTHLY;BYDAY=${nth}${DAY_CODES[wd]}`;
    rep.ruleDay = nthWeekdayFrom(r.startOfToday, nth, wd);
  }
}

/**
 * 1c. A weekday range, « du lundi au vendredi », « 周一到周五 ». A series only
 * with a word that says so in front (« tous les jours du lundi au vendredi »)
 * or in a repetition slot; alone it may be one week, so it is left as words.
 */
function readWeekdayRange(r: Reader, rep: Repetition): void {
  const { vocab, cjk, B, E, S } = r;
  if (!isUnset(rep) || !vocab.weekdayRangeJoin.length) return;
  const rangeWords: Array<[string, number]> = [...r.longWords, ...vocab.rangeWeekdays];
  const rangeAlt = alt(rangeWords.map(([w]) => w));
  const rangeOf = (w: string) => rangeWords.find(([x]) => x === w)?.[1];
  const lead = alt([...vocab.daily, ...vocab.weekly, ...vocab.everyWeekday]);
  const open = vocab.weekdayRangeOpen.length ? `(?:(?:${alt(vocab.weekdayRangeOpen)})${S})?` : '';
  const join = cjk
    ? `\\s*(?:${alt(vocab.weekdayRangeJoin)}|-|~)\\s*`
    : `(?:\\s*-\\s*|${S}(?:${alt(vocab.weekdayRangeJoin)})${S})`;
  const m = r.find(`${B}(?:(${lead})${S})?${open}(${rangeAlt})${join}(${rangeAlt})${E}`);
  const from = m?.[2] !== undefined ? rangeOf(m[2]) : undefined;
  const to = m?.[3] !== undefined ? rangeOf(m[3]) : undefined;
  if (!m || from === undefined || to === undefined) return;
  if (m[1] !== undefined || r.opts.asRepeat) {
    const days: number[] = [];
    for (let d = from; ; d = (d + 1) % 7) { days.push(d); if (d === to) break; }
    weeklyOn(rep, days);
    r.used.push(spanOf(m));
  } else {
    r.blocked.push(spanOf(m));
  }
}

/**
 * 1d. Monday to Friday by name: « every weekday », « en semaine », « 每个工作日 ».
 * (« en semaine 42 » is a week number, not the weekdays.)
 */
function readWorkdays(r: Reader, rep: Repetition): void {
  const { vocab, cjk, B, E } = r;
  if (isUnset(rep) && vocab.workdays.length && r.take(`${B}(?:${alt(vocab.workdays)})${E}${cjk ? '' : '(?!\\s*\\d)'}`)) {
    weeklyOn(rep, [1, 2, 3, 4, 5]);
  }
}

/** 1e. Every N days, every other day. « tous les quinze jours » is every two weeks. */
function readEveryNDays(r: Reader, rep: Repetition): void {
  const { vocab, B, E } = r;
  if (!isUnset(rep)) return;
  const everyND = vocab.everyNDays.map((p) => withN(vocab, p)).join('|');
  const mD = everyND ? r.take(`${B}(?:${everyND})${E}`) : null;
  const n = mD ? numberOf(vocab, mD) : vocab.everyOtherDay.length && r.take(`${B}(?:${alt(vocab.everyOtherDay)})${E}`) ? 2 : null;
  if (n === null || n < 1) return;
  const weeks = vocab.daysAsWeeks.find(([d]) => d === n)?.[1] ?? (n % 7 === 0 ? n / 7 : null);
  if (weeks === 1) weeklyOn(rep, []);
  else if (weeks !== null) rep.rrule = `FREQ=WEEKLY;INTERVAL=${weeks}`;
  else if (n === 1) rep.recurrence = { kind: 'daily' };
  else rep.rrule = `FREQ=DAILY;INTERVAL=${n}`;
}

/** 1f. Every N weeks, every other week. */
function readEveryNWeeks(r: Reader, rep: Repetition): void {
  const { vocab, B, E } = r;
  if (!isUnset(rep)) return;
  const everyN = vocab.everyNWeeks.map((p) => withN(vocab, p)).join('|');
  const mN = everyN ? r.take(`${B}(?:${everyN})${E}`) : null;
  const n = mN ? numberOf(vocab, mN) : null;
  if (n === 1) weeklyOn(rep, []);
  else if (n !== null && n > 1) rep.rrule = `FREQ=WEEKLY;INTERVAL=${n}`;
  else if (!mN && r.take(`${B}(?:${alt(vocab.everyOtherWeek)})${E}`)) rep.rrule = 'FREQ=WEEKLY;INTERVAL=2';
}

/** 1g. « tous les lundis (et jeudis) », « every monday »; then the plain series words and plural weekdays. */
function readEveryWeekdayAndSeries(r: Reader, rep: Repetition): void {
  const { vocab, base, B, E, S } = r;
  const mEvery = isUnset(rep) && vocab.everyWeekday.length
    ? r.take(`${B}(?:${alt(vocab.everyWeekday)})${S}(${r.weekdayAlt})${E}`)
    : null;
  if (mEvery?.[1] !== undefined) {
    const wd = r.weekdayOf(mEvery[1]);
    if (wd !== undefined) weeklyOn(rep, listedAfter(r, wd, mEvery.index + mEvery[0].length));
  }
  if (!isUnset(rep)) return;
  if (r.take(`${B}(?:${alt(vocab.daily)})${E}`)) rep.recurrence = { kind: 'daily' };
  else if (r.take(`${B}(?:${alt(vocab.weekly)})${E}`)) rep.recurrence = { kind: 'weekly', weekdays: [] };
  else if (r.take(`${B}(?:${alt(vocab.monthly)})${E}`)) rep.recurrence = { kind: 'monthly' };
  else if (r.take(`${B}(?:${alt(vocab.yearly)})${E}`)) rep.recurrence = { kind: 'yearly' };
  // « mondays », « montags », « по понедельникам »: a plural weekday alone repeats.
  const plural = vocab.weekdayExtra.filter(([w]) => /s$|ам$/.test(w) && base !== 'pt');
  const mPlural = isUnset(rep) && plural.length ? r.take(`${B}(?:(?:${alt(vocab.everyWeekday)})${S})?(${alt(plural.map(([w]) => w))})${E}`) : null;
  if (mPlural?.[1] !== undefined) {
    const wd = plural.find(([w]) => w === mPlural[1])?.[1];
    if (wd !== undefined) weeklyOn(rep, listedAfter(r, wd, mPlural.index + mPlural[0].length));
  }
}

/**
 * 1. Repetitions (they carry weekday words, so they go first). Each longer
 * form runs before the shorter one it contains: « tous les jours » is in
 * « tous les jours ouvrés », « every month » in « the last friday of every month ».
 */
function readRepetitions(r: Reader): Repetition {
  const rep: Repetition = { recurrence: null, rrule: null, ruleDay: null };
  blockAmbiguousRepeats(r);
  readNthWeekdayOfMonth(r, rep);
  readWeekdayRange(r, rep);
  readWorkdays(r, rep);
  readEveryNDays(r, rep);
  readEveryNWeeks(r, rep);
  readEveryWeekdayAndSeries(r, rep);
  return rep;
}

/** A weekly series on named days starts on the soonest of them (today counts); null for any other series. */
function firstSeriesWeekday(recurrence: EventRecurrence | null, startOfToday: Date): number | null {
  const named = recurrence?.kind === 'weekly' ? (recurrence as { weekdays: number[] }).weekdays : [];
  if (named.length === 0) return null;
  const dow = startOfToday.getDay();
  return named.reduce((best, d) => ((d - dow + 7) % 7 < (best - dow + 7) % 7 ? d : best), named[0] as number);
}

// ── 2-4. The day: relative, a weekday, an explicit date ───────────────────────

/** 2. Relative days (« demain », « tomorrow », « 后天 »): the offset from today, or null. */
function readRelativeDay(r: Reader): number | null {
  const { vocab, B, E, prep } = r;
  const mRel = r.take(`${B}${prep}(${alt(vocab.relative.map(([w]) => w))})${E}`);
  return mRel?.[1] !== undefined ? vocab.relative.find(([w]) => w === mRel[1])?.[1] ?? null : null;
}

/** 3. A weekday (« jeudi », « next friday », « 下周一 »), or null. */
function readWeekday(r: Reader): number | null {
  const { base, cjk, B, E, prep } = r;
  const next = base === 'zh' ? '(下)?' : '(?:(?:next|prochain|proximo|nachsten|naechsten|proxima|следующий|следующую|следующее)\\s+)?';
  const after = base === 'fr' ? '(?:\\s+prochain)?' : '';
  const mWd = r.take(`${B}${prep}${next}(${r.weekdayAlt})${after}${E}`);
  if (!mWd) return null;
  const word = cjk ? mWd[2] : mWd[1];
  return (word !== undefined ? r.weekdayOf(word) : undefined) ?? null;
}

interface ExplicitDate { y: number | null; m: number; d: number }

/** 4. An explicit date: 23/10, 23/10/2026, 23 octobre, October 23, 10月23日. */
function readExplicitDate(r: Reader): ExplicitDate | null {
  const { names, cjk, B, E, prep, lang, opts } = r;
  const monthAlt = alt(names.months.map(([w]) => w));
  const monthOf = (word: string) => names.months.find(([w]) => w === word)?.[1];
  const dayFirst = dayFirstFor(lang, opts.regionHint);
  const sep = dateSeparatorsFor(lang, opts.regionHint);
  if (cjk) {
    const m = r.take('(?:(\\d{4})年)?(\\d{1,2})月(\\d{1,2})[日号]');
    return m ? { y: m[1] ? Number(m[1]) : null, m: Number(m[2]) - 1, d: Number(m[3]) } : null;
  }
  // A number pair is a date only when it can be one: « 14.30 Uhr » and
  // « 7.30 pm » are times, and the dot only separates a date in the
  // languages that write dates with it.
  const num = r.take(`${B}${prep}(\\d{1,2})${sep}(\\d{1,2})(?:${sep}(\\d{2,4}))?${E}(?!\\s*(?:uhr|h\\b|am\\b|pm\\b|a\\.m\\.|p\\.m\\.))`, m => {
    const a = Number(m[1]); const b = Number(m[2]);
    const [d, mo] = dayFirst ? [a, b] : [b, a];
    return d >= 1 && d <= 31 && mo >= 1 && mo <= 12;
  });
  if (num) {
    const a = Number(num[1]); const b = Number(num[2]);
    const y = num[3] ? Number(num[3].length === 2 ? `20${num[3]}` : num[3]) : null;
    return dayFirst ? { y, m: b - 1, d: a } : { y, m: a - 1, d: b };
  }
  if (!monthAlt) return null;
  const dm = r.take(`${B}${prep}(\\d{1,2})(?:er|st|nd|rd|th|\\.)?(?:\\s+de)?\\s+(${monthAlt})\\.?(?:\\s+(?:de\\s+)?(\\d{4}))?${E}`);
  const md = dm ? null : r.take(`${B}${prep}(${monthAlt})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?${E}`);
  if (dm?.[2] !== undefined) {
    const m = monthOf(dm[2]);
    return m !== undefined ? { y: dm[3] ? Number(dm[3]) : null, m, d: Number(dm[1]) } : null;
  }
  if (md?.[1] !== undefined) {
    const m = monthOf(md[1]);
    return m !== undefined ? { y: md[3] ? Number(md[3]) : null, m, d: Number(md[2]) } : null;
  }
  return null;
}

// ── 5. Times and a duration ───────────────────────────────────────────────────

/** Minutes past midnight of an hour, its minutes and an am/pm word, or null when it is no time of day. */
function parsedTime(vocab: QuickVocab, h: string, mi: string | undefined, ap: string | undefined, half?: boolean): number | null {
  let hour = Number(h);
  const minute = half ? 30 : mi !== undefined ? Number(mi) : 0;
  if (ap) {
    const pm = /^p/.test(ap) || vocab.pm.includes(ap);
    const am = /^a/.test(ap) || vocab.am.includes(ap);
    if (hour < 1 || hour > 12) return null;
    if (pm && hour < 12) hour += 12;
    if (am && hour === 12) hour = 0;
  }
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

/** How one time is written in a language, and how a match of it is read. */
interface TimeGrammar {
  /** One time, in the forms people type: 14h, 14h30, 14:30, 2pm, 2:30 pm, 14 Uhr, 下午3点半. */
  T: string;
  /** Capture groups in `T`. */
  groups: number;
  /** The minutes of the time whose groups start at `offset`, or null. */
  timeFromMatch: (m: RegExpExecArray, offset: number) => number | null;
  /** A bare number is not a time: it needs h, :, am/pm or an hour word. */
  isTimeLike: (s: string) => boolean;
}

function timeGrammar(r: Reader): TimeGrammar {
  const { vocab, cjk } = r;
  const suffix = vocab.hourSuffix.length ? `(?:\\s*(?:${alt(vocab.hourSuffix)}))` : '';
  const T = cjk
    ? `(${alt([...vocab.am, ...vocab.pm])})?\\s*(\\d{1,2})(?:[:：](\\d{2})|(?:${alt(vocab.hourSuffix)})(?:(半)|(\\d{1,2})分?)?)`
    : `(\\d{1,2})(?:(?:h|:|\\.)(\\d{2})?|h)?\\s*(am|pm|a\\.m\\.|p\\.m\\.)?${suffix}`;
  const timeFromMatch = (m: RegExpExecArray, offset: number): number | null => {
    if (cjk) {
      const ap = m[offset];
      const h = m[offset + 1] as string;
      const colonMin = m[offset + 2];
      const half = m[offset + 3] === '半';
      const min = colonMin ?? m[offset + 4];
      return parsedTime(vocab, h, min, ap, half);
    }
    return parsedTime(vocab, m[offset] as string, m[offset + 1], m[offset + 2]?.replace(/\./g, ''), false);
  };
  const isTimeLike = (s: string) => cjk || /[h:.]|am|pm|a\.m|p\.m/.test(s) || (vocab.hourSuffix.length > 0 && new RegExp(alt(vocab.hourSuffix)).test(s));
  return { T, groups: cjk ? 5 : 3, timeFromMatch, isTimeLike };
}

/** « 2-4pm », « 下午3点到5点 »: a first time without its half of the day borrows the second's afternoon. */
function rangeStart(cjk: boolean, rm: RegExpExecArray, groups: number, a: number, b: number): number {
  if (!cjk && rm[3] === undefined && rm[3 + groups] !== undefined && a < 12 * 60 && b >= 12 * 60 && a + 12 * 60 < b) return a + 12 * 60;
  if (cjk && rm[1] === undefined && rm[1 + groups] !== undefined && a < 12 * 60 && b >= 12 * 60) return a + 12 * 60;
  return a;
}

type TimeRead = { startMinute: number | null; endMinute: number | null };

/** 5a. A time range: « de 9h30 à 11h », « 2-4pm », « 3点到5点 ». */
function readTimeRange(r: Reader, g: TimeGrammar): TimeRead | null {
  const { vocab, cjk, B, E, S, text } = r;
  const open = vocab.rangeOpen.length ? `(?:(?:${alt(vocab.rangeOpen)})${S})?` : '';
  const join = `\\s*(?:${alt(vocab.rangeJoin)})\\s*`;
  const range = new RegExp(`${B}${open}${g.T}${join}${g.T}${E}`, 'gu');
  let rm: RegExpExecArray | null;
  while ((rm = range.exec(text)) !== null) {
    if (r.taken(rm.index, rm.index + rm[0].length)) continue;
    const a = g.timeFromMatch(rm, 1);
    const b = g.timeFromMatch(rm, 1 + g.groups);
    if (a === null || b === null) continue;
    if (!g.isTimeLike(rm[0])) continue;
    const start = rangeStart(cjk, rm, g.groups, a, b);
    r.used.push({ start: rm.index, end: rm.index + rm[0].length });
    return { startMinute: start, endMinute: b > start ? b : null };
  }
  return null;
}

/** 5b. Noon or midnight by name. */
function readNoonOrMidnight(r: Reader): TimeRead | null {
  const { vocab, B, E, prep } = r;
  const noonM = r.take(`${B}${prep}(${alt([...vocab.noon, ...vocab.midnight])})${E}`);
  if (noonM?.[1] === undefined) return null;
  return { startMinute: vocab.noon.includes(noonM[1]) ? 12 * 60 : 0, endMinute: null };
}

/** 5c. One time. */
function readOneTime(r: Reader, g: TimeGrammar): TimeRead | null {
  const { B, E, prep, text } = r;
  const one = new RegExp(`${B}${prep}${g.T}${E}`, 'gu');
  let om: RegExpExecArray | null;
  while ((om = one.exec(text)) !== null) {
    if (r.taken(om.index, om.index + om[0].length)) continue;
    if (!g.isTimeLike(om[0].replace(/^\D+/, ''))) continue;
    const v = g.timeFromMatch(om, 1);
    if (v === null) continue;
    r.used.push({ start: om.index, end: om.index + om[0].length });
    return { startMinute: v, endMinute: null };
  }
  return null;
}

/** 5. Times: a range first, then noon or midnight, then one time. */
function readTimes(r: Reader): TimeRead {
  const g = timeGrammar(r);
  return readTimeRange(r, g) ?? readNoonOrMidnight(r) ?? readOneTime(r, g) ?? { startMinute: null, endMinute: null };
}

/** A duration in minutes (« pendant 2h », « for 30 min »), at most a day, or null. */
function readDuration(r: Reader): number | null {
  const { vocab, cjk, B, E } = r;
  const durRe = cjk
    ? `(?:${alt(vocab.durationWords)})?(\\d{1,2})(?:${alt(vocab.hourWords)})(?:(\\d{1,2})(?:${alt(vocab.minuteWords)}))?|(?:${alt(vocab.durationWords)})?(\\d{1,3})(?:${alt(vocab.minuteWords)})`
    : `${B}(?:${alt(vocab.durationWords)})\\s+(?:(\\d{1,2})\\s*(?:${alt(vocab.hourWords)})(?:\\s*(\\d{1,2})(?:\\s*(?:${alt(vocab.minuteWords)}))?)?|(\\d{1,3})\\s*(?:${alt(vocab.minuteWords)}))${E}`;
  const dur = r.take(durRe);
  if (!dur) return null;
  const h = dur[1] !== undefined ? Number(dur[1]) : 0;
  const mi = dur[2] !== undefined ? Number(dur[2]) : dur[3] !== undefined ? Number(dur[3]) : 0;
  const total = h * 60 + mi;
  return total > 0 && total <= 24 * 60 ? total : null;
}

// ── The day and the title ─────────────────────────────────────────────────────

/** The day the words mean, by priority: an explicit date, a rule's first day, a relative day, a weekday, a time alone. */
function dayOf(
  said: { explicit: ExplicitDate | null; ruleDay: Date | null; dayOffset: number | null; weekday: number | null; recurrence: EventRecurrence | null; startMinute: number | null },
  now: number,
): { day: QuickParse['day']; daySaid: boolean } {
  const today = new Date(now);
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const at = (offset: number) => {
    const d = new Date(t0.getFullYear(), t0.getMonth(), t0.getDate() + offset);
    return { y: d.getFullYear(), m: d.getMonth(), d: d.getDate() };
  };
  const { explicit, ruleDay, dayOffset, weekday, recurrence, startMinute } = said;
  if (explicit) {
    let y = explicit.y ?? t0.getFullYear();
    const check = new Date(y, explicit.m, explicit.d);
    // 31/02 is no day; the text keeps its words and nothing is dated from them.
    if (check.getMonth() !== explicit.m || check.getDate() !== explicit.d) return { day: null, daySaid: false };
    if (explicit.y === null && check.getTime() < t0.getTime()) y += 1;
    return { day: { y, m: explicit.m, d: explicit.d }, daySaid: true };
  }
  if (ruleDay) return { day: { y: ruleDay.getFullYear(), m: ruleDay.getMonth(), d: ruleDay.getDate() }, daySaid: true };
  if (dayOffset !== null) return { day: at(dayOffset), daySaid: true };
  if (weekday !== null) {
    let ahead = (weekday - t0.getDay() + 7) % 7;
    if (ahead === 0 && !recurrence) ahead = 7;
    return { day: at(ahead), daySaid: true };
  }
  if (startMinute !== null) {
    // A time alone: today, or tomorrow when it has passed.
    const passed = today.getHours() * 60 + today.getMinutes() >= startMinute;
    return { day: at(passed ? 1 : 0), daySaid: false };
  }
  return { day: null, daySaid: false };
}

/** The text without what was understood, tidied; the whole text when nothing would be left. */
function titleWithout(input: string, map: number[], used: Span[]): string {
  const keep: boolean[] = Array.from({ length: input.length }, () => true);
  for (const u of used) {
    const from = map[u.start] ?? 0;
    const to = (map[u.end - 1] ?? input.length - 1) + 1;
    for (let i = from; i < to; i++) keep[i] = false;
  }
  let title = '';
  for (let i = 0; i < input.length; i++) if (keep[i]) title += input[i];
  title = title.replace(/\s{2,}/g, ' ').replace(/\s+([,.;:!?])/g, '$1').replace(/^[\s,;:–-]+|[\s,;:–-]+$/g, '').trim();
  return title || input.trim();
}

/**
 * Reads `input` in `lang` against the clock `now`. Null when nothing in it is
 * a date, a time, a duration or a repetition. The steps run in priority order:
 * repetitions, a relative day, a weekday, an explicit date, times, a duration.
 */
export function parseQuickEntry(input: string, lang: string, now: number, opts: QuickParseOptions = {}): QuickParse | null {
  const r = makeReader(input, lang, now, opts);
  if (!r) return null;

  const { recurrence, rrule, ruleDay } = readRepetitions(r);
  let weekday = firstSeriesWeekday(recurrence, r.startOfToday);
  const dayOffset = readRelativeDay(r);
  if (weekday === null && dayOffset === null) weekday = readWeekday(r);
  const explicit = readExplicitDate(r);
  const times = readTimes(r);
  const { startMinute } = times;
  let { endMinute } = times;
  const durationMinutes = readDuration(r);

  const understood = recurrence !== null || rrule !== null || dayOffset !== null || weekday !== null
    || explicit !== null || ruleDay !== null || startMinute !== null || durationMinutes !== null;
  if (!understood) return null;

  const { day, daySaid } = dayOf({ explicit, ruleDay, dayOffset, weekday, recurrence, startMinute }, now);
  if (endMinute === null && startMinute !== null && durationMinutes !== null) {
    endMinute = Math.min(24 * 60, startMinute + durationMinutes);
  }
  const title = titleWithout(input, r.map, r.used);
  return { title, day, daySaid, startMinute, endMinute, durationMinutes, recurrence, rrule };
}

/**
 * The start, end and all-day flag a parse gives, completed by what the form
 * already holds. A text naming only a time takes the form's DAY (a slot picked
 * on the grid stays its day), unless that day is today: then it is today, or
 * tomorrow when the time has passed (doc 168 §5.5). A text naming only a day
 * is an all-day appointment. A text naming neither (a repetition, a duration)
 * returns null: the form's own fields stand.
 */
export function resolveQuickTimes(
  parse: QuickParse,
  formStart: number | null,
  now: number = Date.now(),
): { startAt: number; endAt: number | null; allDay: boolean } | null {
  const formDate = formStart !== null ? new Date(formStart) : null;
  const formDay = formDate ? { y: formDate.getFullYear(), m: formDate.getMonth(), d: formDate.getDate() } : null;
  const today = new Date(now);
  const formIsToday = !!formDay && formDay.y === today.getFullYear() && formDay.m === today.getMonth() && formDay.d === today.getDate();
  const day = parse.daySaid || !formDay || formIsToday ? (parse.day ?? formDay) : formDay;
  if (!day) return null;
  if (parse.startMinute === null) {
    if (!parse.daySaid) return null; // nothing about when: the form's own fields stand
    return { startAt: new Date(day.y, day.m, day.d).getTime(), endAt: null, allDay: true };
  }
  const startAt = new Date(day.y, day.m, day.d, 0, parse.startMinute).getTime();
  const endAt = parse.endMinute !== null ? new Date(day.y, day.m, day.d, 0, parse.endMinute).getTime() : null;
  return { startAt, endAt: endAt !== null && endAt > startAt ? endAt : null, allDay: false };
}
