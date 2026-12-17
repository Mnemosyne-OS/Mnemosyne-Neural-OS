// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaRecurrenceDraft — what the series editor holds while the person
 * fills it, and the rule it becomes (doc 168 lot 2). Pure, out of the .tsx for
 * the Fast Refresh rule.
 *
 * The editor offers what people ask a calendar for: every N days, weeks,
 * months or years; which weekdays; « the 23rd », « the 4th Thursday » or « the
 * last Thursday » of the month; and an end (never, a date, a number of times).
 *
 * @module widgets/agenda/agendaRecurrenceDraft
 */
import { ruleOf } from './agendaSeries';
import { dayKeyEnd, type AgendaEvent } from './agendaShared';
import type { RFreq, RRule } from './agendaRRule';

export type MonthMode = 'day' | 'nth' | 'last';
export type EndMode = 'never' | 'until' | 'count';

export interface RecurrenceDraft {
  freq: RFreq;
  /** 1..99. */
  interval: number;
  /** Weekly only. 0 = Sunday. Empty = the start's own weekday. */
  weekdays: number[];
  /** Monthly only. */
  monthMode: MonthMode;
  end: EndMode;
  /** `YYYY-MM-DD`, for `end === 'until'`. */
  until: string;
  /** For `end === 'count'`. */
  count: number;
}

export const MAX_INTERVAL = 99;
export const MAX_EDITOR_COUNT = 999;

/** Where a start date sits in its month: the 4th Thursday, and whether it is also the last one. */
export function weekdayPosition(at: number): { weekday: number; nth: number; isLast: boolean } {
  const d = new Date(at);
  const nth = Math.ceil(d.getDate() / 7);
  const daysInMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return { weekday: d.getDay(), nth, isLast: d.getDate() + 7 > daysInMonth };
}

function keyOf(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** What « Personnalisé… » opens on: every week, on the start's weekday, no end. */
export function defaultRecurrenceDraft(startAt: number, freq: RFreq = 'WEEKLY'): RecurrenceDraft {
  return {
    freq, interval: 1, weekdays: [new Date(startAt).getDay()], monthMode: 'day',
    end: 'never', until: keyOf(startAt + 30 * 86_400_000), count: 10,
  };
}

/**
 * The draft an existing series opens the editor on, or null when the editor
 * cannot show it without losing part of it (BYMONTH, BYSETPOS, several
 * ordinals…). The form then keeps the stored rule untouched until the person
 * replaces it.
 */
export function draftFromEvent(event: Pick<AgendaEvent, 'recurrence' | 'rrule' | 'startAt' | 'recurrenceUntil'>): RecurrenceDraft | null {
  const rule = ruleOf(event);
  if (!rule || rule.byMonth || rule.bySetPos || rule.wkst !== 1) return null;
  const draft = defaultRecurrenceDraft(event.startAt, rule.freq);
  draft.interval = rule.interval;
  setDraftEnd(draft, rule, event);
  switch (rule.freq) {
    case 'DAILY':
      return rule.byDay || rule.byMonthDay ? null : draft;
    case 'WEEKLY':
      return weeklyDraft(draft, rule, event.startAt);
    case 'MONTHLY':
      return monthlyDraft(draft, rule, event.startAt);
    case 'YEARLY':
      return rule.byDay || rule.byMonthDay ? null : draft;
  }
}

/** The series' end: the earlier of the rule's date and the stored one, else its count. */
function setDraftEnd(draft: RecurrenceDraft, rule: RRule, event: Pick<AgendaEvent, 'recurrenceUntil'>): void {
  const until = Math.min(rule.until ?? Infinity, event.recurrenceUntil ?? Infinity);
  if (Number.isFinite(until)) { draft.end = 'until'; draft.until = keyOf(until); }
  else if (rule.count !== undefined) { draft.end = 'count'; draft.count = rule.count; }
}

/** A weekly rule: its weekdays, or null when it names an ordinal or a month day. */
function weeklyDraft(draft: RecurrenceDraft, rule: RRule, startAt: number): RecurrenceDraft | null {
  if (rule.byMonthDay || rule.byDay?.some(d => d.nth !== undefined)) return null;
  draft.weekdays = rule.byDay ? rule.byDay.map(d => d.weekday).sort((a, b) => a - b) : [new Date(startAt).getDay()];
  return draft;
}

/** A monthly rule: the start's own day, its nth weekday or its last one; null otherwise. */
function monthlyDraft(draft: RecurrenceDraft, rule: RRule, startAt: number): RecurrenceDraft | null {
  if (rule.byMonthDay) {
    return rule.byMonthDay.length === 1 && rule.byMonthDay[0] === new Date(startAt).getDate() && !rule.byDay ? draft : null;
  }
  if (!rule.byDay) return draft;
  const pos = weekdayPosition(startAt);
  const only = rule.byDay.length === 1 ? rule.byDay[0] : undefined;
  if (!only || only.weekday !== pos.weekday) return null;
  if (only.nth === -1) { draft.monthMode = 'last'; return draft; }
  if (only.nth === pos.nth) { draft.monthMode = 'nth'; return draft; }
  return null;
}

/** The rule a finished draft means, for a series starting at `startAt`. */
export function ruleFromDraft(draft: RecurrenceDraft, startAt: number): RRule {
  const interval = Math.max(1, Math.min(MAX_INTERVAL, Math.round(draft.interval) || 1));
  const rule: RRule = { freq: draft.freq, interval, wkst: 1 };
  if (draft.freq === 'WEEKLY') {
    const days = draft.weekdays.length > 0 ? draft.weekdays : [new Date(startAt).getDay()];
    rule.byDay = Array.from(new Set(days)).sort((a, b) => a - b).map(weekday => ({ weekday }));
  }
  if (draft.freq === 'MONTHLY' && draft.monthMode !== 'day') {
    const pos = weekdayPosition(startAt);
    rule.byDay = [{ weekday: pos.weekday, nth: draft.monthMode === 'last' ? -1 : pos.nth }];
  }
  if (draft.end === 'until') {
    const end = dayKeyEnd(draft.until);
    if (end !== null && end >= startAt) rule.until = end;
  } else if (draft.end === 'count') {
    rule.count = Math.max(1, Math.min(MAX_EDITOR_COUNT, Math.round(draft.count) || 1));
  }
  return rule;
}
