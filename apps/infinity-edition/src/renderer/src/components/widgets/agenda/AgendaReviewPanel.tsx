// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaReviewPanel — the last seven days at a glance: what was planned, and a
 * switch per line that says whether it was done. Red is not done.
 *
 * Drawn over the Agenda window's own content (not portalled): it is a page of
 * the window, sized by it, and it follows the board's zoom like the rest.
 *
 * ⛔ Nothing is written from here: a switch hands its line to the widget, which
 * calls the store's actions (the done mark of an occurrence, the tick of a task).
 */
import { CalendarClock, CheckSquare, ListChecks, X } from 'lucide-react';
import type { AgendaReview, ReviewItem } from './agendaReviewModel';
import { dayKeyStart } from './agendaShared';

type Translate = (key: string, params?: Record<string, string | number>) => string;

export interface AgendaReviewPanelProps {
  review: AgendaReview;
  lang: string;
  t: Translate;
  onClose: () => void;
  onToggle: (item: ReviewItem) => void;
}

function dayLabel(key: string, lang: string): string {
  const at = dayKeyStart(key);
  if (at === null) return key;
  return new Date(at).toLocaleDateString(lang, { weekday: 'long', day: 'numeric', month: 'long' });
}

function timeLabel(item: ReviewItem, t: Translate): string {
  if (item.kind === 'event' && item.allDay) return t('agenda.allDay');
  const d = new Date(item.at);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** The switch of one line: the accent when done, the danger colour when not. */
function DoneSwitch({ on, label, onToggle }: { on: boolean; label: string; onToggle: () => void }) {
  const tone = on ? 'var(--accent)' : 'var(--accent-danger)';
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      title={label}
      data-testid="agenda-review-switch"
      onClick={onToggle}
      style={{
        position: 'relative', flexShrink: 0, width: 36, height: 18, borderRadius: 9, padding: 0,
        cursor: 'pointer', border: 'none',
        background: `color-mix(in srgb, ${tone} 18%, transparent)`,
        boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${tone} 55%, transparent)`,
        transition: 'background 150ms, box-shadow 150ms',
      }}
    >
      <span aria-hidden="true" style={{
        position: 'absolute', top: 3, left: on ? 21 : 3, width: 12, height: 12, borderRadius: '50%',
        background: tone, transition: 'left 180ms cubic-bezier(0.16,1,0.3,1), background 150ms',
      }} />
    </button>
  );
}

export default function AgendaReviewPanel({ review, lang, t, onClose, onToggle }: AgendaReviewPanelProps) {
  const missed = review.total - review.done;
  return (
    <div
      role="dialog"
      aria-label={t('agenda.review.title')}
      data-testid="agenda-review-panel"
      style={{
        position: 'absolute', inset: 0, zIndex: 20, display: 'flex', flexDirection: 'column',
        background: 'var(--bg-panel)', color: 'var(--text-primary)',
      }}
    >
      <div style={{
        display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px',
        borderBottom: '1px solid var(--border-subtle)',
      }}>
        <ListChecks size={14} style={{ color: 'var(--accent)', flexShrink: 0 }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 12, fontWeight: 600 }}>{t('agenda.review.title')}</div>
          {review.total > 0 && (
            <div data-testid="agenda-review-count" style={{ fontSize: 10, color: missed > 0 ? 'var(--accent-danger)' : 'var(--text-muted)' }}>
              {t('agenda.review.count', { done: review.done, total: review.total })}
              {missed > 0 ? ` · ${t('agenda.review.missed', { count: missed })}` : ''}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          title={t('agenda.review.close')}
          aria-label={t('agenda.review.close')}
          style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', padding: 4 }}
        >
          <X size={14} />
        </button>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        {review.total === 0 && (
          <div data-testid="agenda-review-empty" style={{ margin: 'auto', fontSize: 11, color: 'var(--text-muted)', textAlign: 'center' }}>
            {t('agenda.review.empty')}
          </div>
        )}
        {review.days.map(day => (
          <div key={day.dayKey} data-testid="agenda-review-day" data-date={day.dayKey} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{
              fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.12em', textTransform: 'uppercase',
              color: 'var(--text-muted)', paddingBottom: 2, borderBottom: '1px solid var(--border-subtle)',
            }}>
              {dayLabel(day.dayKey, lang)}
            </div>
            {day.items.map(item => (
              <div
                key={item.key}
                data-testid="agenda-review-item"
                data-done={item.done ? 'true' : 'false'}
                style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 2px' }}
              >
                <span
                  title={t(item.kind === 'event' ? 'agenda.review.kindEvent' : 'agenda.review.kindTask')}
                  style={{ display: 'flex', flexShrink: 0, color: item.kind === 'event' ? (item.color ?? 'var(--accent)') : 'var(--text-muted)' }}
                >
                  {item.kind === 'event' ? <CalendarClock size={12} /> : <CheckSquare size={12} />}
                </span>
                <span style={{
                  flexShrink: 0, minWidth: 34, fontSize: 10, fontFamily: 'var(--font-mono)',
                  fontVariantNumeric: 'tabular-nums', color: 'var(--text-muted)',
                }}>
                  {timeLabel(item, t)}
                </span>
                <span style={{
                  flex: 1, minWidth: 0, fontSize: 11, wordBreak: 'break-word',
                  color: item.done ? 'var(--text-muted)' : 'var(--text-primary)',
                  textDecoration: item.done ? 'line-through' : undefined,
                }}>
                  {item.title}
                </span>
                <DoneSwitch
                  on={item.done}
                  label={`${item.title} · ${t(item.done ? 'agenda.review.done' : 'agenda.review.notDone')}`}
                  onToggle={() => onToggle(item)}
                />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
