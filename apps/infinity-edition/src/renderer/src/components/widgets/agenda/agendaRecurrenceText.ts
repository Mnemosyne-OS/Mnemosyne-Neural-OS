// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaRecurrenceText — a series said in words, the same way on the card,
 * the row and the editor (doc 168 lot 2): « Toutes les 2 semaines · lun., mer. ·
 * jusqu'au 31 déc. ».
 *
 * Weekday and month names come from `Intl` in the app language, never from a
 * translated list, so they cannot drift out of step across the 7 locale files.
 *
 * @module widgets/agenda/agendaRecurrenceText
 */
import { ruleOf } from './agendaSeries';
import type { AgendaEvent } from './agendaShared';
import type { RFreq } from './agendaRRule';

type T = (key: string, params?: Record<string, string | number>) => string;

const UNIT: Record<RFreq, 'day' | 'week' | 'month' | 'year'> = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' };
const SIMPLE_KIND: Record<RFreq, string> = { DAILY: 'daily', WEEKLY: 'weekly', MONTHLY: 'monthly', YEARLY: 'yearly' };

/** Short weekday name of 0 = Sunday … 6 = Saturday, in `lang`. */
export function weekdayName(weekday: number, lang: string, style: 'short' | 'long' = 'short'): string {
  // 2024-01-07 was a Sunday.
  return new Intl.DateTimeFormat(lang, { weekday: style }).format(new Date(2024, 0, 7 + weekday));
}

/** « le 2e mardi », « le dernier vendredi » — `nth` 1..5 or -1. */
export function nthWeekdayText(nth: number, weekday: number, lang: string, t: T): string {
  return t('agenda.rrule.nthDay', { nth: t(`agenda.rrule.nth.${nth === -1 ? 'last' : nth}`), weekday: weekdayName(weekday, lang, 'long') });
}

/**
 * The series of `event` in one line, or null for a one-off. An event whose
 * rule cannot be read says the plain word for « repeats » rather than nothing:
 * the calendar must not look like a one-off when it is not.
 */
export function recurrenceText(
  event: Pick<AgendaEvent, 'recurrence' | 'rrule' | 'startAt' | 'recurrenceUntil'>,
  lang: string,
  t: T,
): string | null {
  const rule = ruleOf(event);
  if (!rule) return event.rrule ? t('agenda.recurrence.custom') : null;
  const parts: string[] = [];
  parts.push(rule.interval === 1
    ? t(`agenda.recurrence.${SIMPLE_KIND[rule.freq]}`)
    : t(`agenda.rrule.everyN.${UNIT[rule.freq]}`, { n: rule.interval }));

  const plainDays = rule.byDay?.filter(d => d.nth === undefined) ?? [];
  const nthDays = rule.byDay?.filter(d => d.nth !== undefined) ?? [];
  if (rule.bySetPos?.length === 1 && plainDays.length > 0) {
    // « le dernier jour ouvré » and friends: the position applies to the set.
    const pos = rule.bySetPos[0] as number;
    parts.push(t('agenda.rrule.setPos', { nth: t(`agenda.rrule.nth.${pos === -1 ? 'last' : pos}`), days: plainDays.map(d => weekdayName(d.weekday, lang)).join(', ') }));
  } else {
    // A weekly series on its own start's weekday says nothing new.
    const onlyStartDay = rule.freq === 'WEEKLY' && plainDays.length === 1 && plainDays[0]?.weekday === new Date(event.startAt).getDay();
    if (plainDays.length > 0 && !onlyStartDay) parts.push(plainDays.map(d => weekdayName(d.weekday, lang)).join(', '));
    for (const d of nthDays) parts.push(nthWeekdayText(d.nth as number, d.weekday, lang, t));
  }
  if (rule.byMonthDay?.length) {
    parts.push(rule.byMonthDay.map(n => (n === -1 ? t('agenda.rrule.lastDay') : t('agenda.rrule.monthDay', { day: n }))).join(', '));
  }
  if (rule.byMonth?.length) {
    const fmt = new Intl.DateTimeFormat(lang, { month: 'short' });
    parts.push(rule.byMonth.map(m => fmt.format(new Date(2024, m - 1, 1))).join(', '));
  }
  const until = Math.min(rule.until ?? Infinity, event.recurrenceUntil ?? Infinity);
  if (Number.isFinite(until)) {
    parts.push(t('agenda.rrule.until', { date: new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(until)) }));
  } else if (rule.count !== undefined) {
    parts.push(t('agenda.rrule.count', { n: rule.count }));
  }
  return parts.join(' · ');
}
