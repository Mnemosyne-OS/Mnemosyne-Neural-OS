// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaRecurrenceEditor — the « Personnalisé… » series editor of the add
 * and edit form (doc 168 lot 2): every N units, which weekdays, which day of
 * the month, and when it ends. The line under it says the result in words,
 * the same words the card will use, so what is saved is read before it is.
 */
import type { RFreq } from './agendaRRule';
import {
  MAX_EDITOR_COUNT, MAX_INTERVAL, ruleFromDraft, weekdayPosition,
  type EndMode, type MonthMode, type RecurrenceDraft,
} from './agendaRecurrenceDraft';
import { nthWeekdayText, recurrenceText, weekdayName } from './agendaRecurrenceText';
import { seriesFields } from './agendaSeries';

const FREQS: RFreq[] = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'];
const UNIT: Record<RFreq, string> = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' };

export interface AgendaRecurrenceEditorProps {
  draft: RecurrenceDraft;
  onChange: (next: RecurrenceDraft) => void;
  /** The series' first start: what « the 23rd » and « the 4th Thursday » are read from. */
  startAt: number;
  lang: string;
  weekStartsMonday: boolean;
  wide: boolean;
  t: (key: string, params?: Record<string, string | number>) => string;
}

export default function AgendaRecurrenceEditor({ draft, onChange, startAt, lang, weekStartsMonday, wide, t }: AgendaRecurrenceEditorProps) {
  const set = (patch: Partial<RecurrenceDraft>) => onChange({ ...draft, ...patch });
  const fontSize = wide ? 12 : 10;
  const field: React.CSSProperties = {
    background: wide ? 'var(--bg-surface)' : 'var(--bg-input)', border: '1px solid var(--border-subtle)',
    borderRadius: wide ? 6 : 4, padding: wide ? '6px 8px' : '3px 6px', fontSize, color: 'var(--text-primary)', fontFamily: 'inherit',
  };
  const chip = (on: boolean): React.CSSProperties => ({
    fontSize, padding: wide ? '5px 9px' : '3px 7px', borderRadius: 12, cursor: 'pointer', fontFamily: 'inherit',
    color: on ? 'var(--text-primary)' : 'var(--text-muted)',
    background: on ? 'color-mix(in srgb, var(--success) 20%, transparent)' : 'transparent',
    border: `1px solid ${on ? 'color-mix(in srgb, var(--success) 60%, transparent)' : 'var(--border-subtle)'}`,
  });
  const order = weekStartsMonday ? [1, 2, 3, 4, 5, 6, 0] : [0, 1, 2, 3, 4, 5, 6];
  const pos = weekdayPosition(startAt);
  const rule = ruleFromDraft(draft, startAt);
  const saved = seriesFields(rule, startAt);
  const summary = recurrenceText({
    startAt,
    ...(saved.recurrence ? { recurrence: saved.recurrence } : {}),
    ...(saved.rrule ? { rrule: saved.rrule } : {}),
    ...(saved.recurrenceUntil !== null ? { recurrenceUntil: saved.recurrenceUntil } : {}),
  }, lang, t);

  return (
    <div data-testid="agenda-recurrence-editor" style={{ display: 'flex', flexDirection: 'column', gap: wide ? 10 : 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize, color: 'var(--text-muted)' }}>
        <span>{t('agenda.rrule.every')}</span>
        <input
          type="number" min={1} max={MAX_INTERVAL} value={draft.interval}
          data-testid="agenda-rrule-interval"
          aria-label={t('agenda.rrule.every')}
          onChange={e => set({ interval: Math.max(1, Math.min(MAX_INTERVAL, Number(e.target.value) || 1)) })}
          style={{ ...field, width: 52 }}
        />
        <select
          value={draft.freq}
          data-testid="agenda-rrule-unit"
          onChange={e => set({ freq: e.target.value as RFreq })}
          style={field}
        >
          {FREQS.map(f => <option key={f} value={f}>{t(`agenda.rrule.unit.${UNIT[f]}`)}</option>)}
        </select>
      </div>

      {draft.freq === 'WEEKLY' && (
        <div role="group" aria-label={t('agenda.rrule.unit.week')} style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {order.map(wd => {
            const on = draft.weekdays.includes(wd);
            return (
              <button
                key={wd} type="button" aria-pressed={on} data-weekday={wd}
                onClick={() => {
                  const next = on ? draft.weekdays.filter(d => d !== wd) : [...draft.weekdays, wd];
                  // Never zero days: the last one stays chosen.
                  if (next.length > 0) set({ weekdays: next });
                }}
                style={chip(on)}
              >
                {weekdayName(wd, lang)}
              </button>
            );
          })}
        </div>
      )}

      {draft.freq === 'MONTHLY' && (
        <div role="radiogroup" style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {(['day', 'nth', ...(pos.isLast ? ['last'] : [])] as MonthMode[]).map(mode => (
            <button key={mode} type="button" role="radio" aria-checked={draft.monthMode === mode} data-month-mode={mode}
              onClick={() => set({ monthMode: mode })} style={chip(draft.monthMode === mode)}>
              {mode === 'day'
                ? t('agenda.rrule.monthDay', { day: new Date(startAt).getDate() })
                : nthWeekdayText(mode === 'last' ? -1 : pos.nth, pos.weekday, lang, t)}
            </button>
          ))}
        </div>
      )}

      <div role="radiogroup" style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
        {(['never', 'until', 'count'] as EndMode[]).map(mode => (
          <button key={mode} type="button" role="radio" aria-checked={draft.end === mode} data-end-mode={mode}
            onClick={() => set({ end: mode })} style={chip(draft.end === mode)}>
            {t(`agenda.rrule.end.${mode}`)}
          </button>
        ))}
        {draft.end === 'until' && (
          <input type="date" value={draft.until} data-testid="agenda-rrule-until"
            onChange={e => set({ until: e.target.value })} style={field} />
        )}
        {draft.end === 'count' && (
          <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize, color: 'var(--text-muted)' }}>
            <input type="number" min={1} max={MAX_EDITOR_COUNT} value={draft.count} data-testid="agenda-rrule-count"
              aria-label={t('agenda.rrule.end.count')}
              onChange={e => set({ count: Math.max(1, Math.min(MAX_EDITOR_COUNT, Number(e.target.value) || 1)) })}
              style={{ ...field, width: 60 }} />
            {t('agenda.rrule.times')}
          </span>
        )}
      </div>

      {summary && (
        <div data-testid="agenda-rrule-summary" style={{ fontSize, color: 'var(--text-secondary, var(--text-muted))' }}>
          {summary}
        </div>
      )}
    </div>
  );
}
