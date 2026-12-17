// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaAlertRail — the surface that makes an appointment's reminder
 * impossible to miss. The Todo rail's twin (todo/TodoAlertRail), anchored to
 * the SCREEN, with the three answers a person has about an appointment:
 * later, got it, or done. "Done" silences the ring like "got it" and marks
 * the occurrence as done; the appointment stays in the agenda either way.
 *
 * ⚖️ No close button, on purpose (doc 96 §4): a dismissable alert is a
 * notification; the user asked for an alarm. "Got it" is one click away and
 * silences this occurrence only — the next one is armed on its own.
 *
 * 🪤 Every count on screen is the REAL count: three cards, then the rest in
 * words. Portalled to document.body by its host, like the Todo's, because the
 * world plane is transformed and would swallow a `fixed` child.
 */
import { Suspense } from 'react';
import { CalendarClock, Check } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { formatDelay } from '../todo/todoAlarm';
import SnoozeWheel from '../todo/SnoozeWheel';
import { SNOOZE_MINUTES } from './agendaAlarm';
import type { RingingEvent } from './useAgendaAlarms';
import { useNavSide, alertRailInsets } from '../../../theme/useNavSide';
import { openAgendaWidget } from '../../../lib/plannerDeepLink';
import { dayKey } from './agendaShared';
import { dropInstant, useAlertDrag } from './alertDrag';

/**
 * Drawn only while a card is dragged, which is a gesture and not a paint, so it
 * stays out of the boot graph (2026-11-10). The drop is read from the DOM
 * (alertDrag), so a ghost whose chunk failed costs the hint, never the drop.
 */
const AlertDragGhost = lazyWithRetry(() => import('./AlertDragGhost'), { name: 'AlertDragGhost' });

/** Above the widgets and the space-pan surface; below the Todo rail's own
 *  stack it shares the top of the screen with — offset so the two never overlap. */
const RAIL_Z = 9690;
const VISIBLE_CARDS = 3;

export interface AgendaAlertRailProps {
  ringing: RingingEvent[];
  now: number;
  onSnooze: (eventId: string, key: string, minutes: number) => void;
  onDismiss: (eventId: string, key: string) => void;
  /** Silences the ring AND marks this occurrence as done. */
  onComplete: (eventId: string, key: string) => void;
  /**
   * The card was dragged onto a day of the Agenda: put this occurrence off to
   * `startAt`. Absent = the cards cannot be dragged.
   */
  onReschedule?: (eventId: string, occStart: number, startAt: number) => void;
}

export default function AgendaAlertRail({ ringing, now, onSnooze, onDismiss, onComplete, onReschedule }: AgendaAlertRailProps) {
  const { t } = useI18n();
  const { side } = useNavSide();
  // A card dragged opens the Agenda on its week; released over a day, the
  // appointment goes there (alertDrag). All-day appointments keep no hour.
  const { drag, begin } = useAlertDrag<RingingEvent>(
    () => openAgendaWidget({ view: 'week', dayKey: dayKey(Date.now()) }),
    (item, target) => {
      const at = dropInstant(item.event.allDay ? { ...target, minute: 0 } : target, item.start);
      if (at !== null) onReschedule?.(item.event.id, item.start, at);
    },
  );
  if (ringing.length === 0) return null;
  const insets = alertRailInsets(side);

  const shown = ringing.slice(0, VISIBLE_CARDS);
  const hidden = ringing.length - shown.length;
  const units = { d: t('todo.unitShort.d'), h: t('todo.unitShort.h'), m: t('todo.unitShort.m'), s: t('todo.unitShort.s') };

  return (
    <div
      role="alert"
      aria-live="assertive"
      data-testid="agenda-alert-rail"
      style={{
        position: 'fixed', top: insets.top, right: insets.right,
        zIndex: RAIL_Z,
        display: 'flex', flexDirection: 'column', gap: 8,
        width: 'min(420px, calc(100vw - 32px))',
        pointerEvents: 'none',
      }}
    >
      {shown.map(item => {
        const { event, key, start } = item;
        const when = new Date(start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const left = start - now;
        return (
          <div
            key={`${event.id}:${key}`}
            className="todo-alert-in"
            data-testid="agenda-alert-card"
            onPointerDown={onReschedule ? e => begin(e, item) : undefined}
            title={onReschedule ? t('agenda.drag.cardHint') : undefined}
            style={{
              cursor: onReschedule ? 'grab' : undefined,
              opacity: drag?.payload.key === key ? 0.45 : 1,
              touchAction: onReschedule ? 'none' : undefined,
              pointerEvents: 'auto',
              display: 'flex', alignItems: 'flex-start', gap: 12,
              padding: '12px 14px',
              borderRadius: 14,
              background: 'var(--bg-panel)',
              border: '1px solid var(--accent-danger)',
              boxShadow: '0 12px 40px rgba(0, 0, 0, 0.45), 0 0 0 4px rgba(255, 68, 68, 0.12)',
            }}
          >
            <span className="todo-alert-bell" style={{ display: 'flex', color: 'var(--accent-danger)', marginTop: 2 }}>
              <CalendarClock size={20} strokeWidth={2} />
            </span>

            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div>
                <div style={{
                  fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.14em',
                  textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 3,
                }}>
                  {t('agenda.ringHeader')} · {when} · {left > 0 ? t('agenda.ringIn', { delay: formatDelay(left, units) }) : t('agenda.ringNow')}
                </div>
                <div style={{
                  fontSize: 13, fontWeight: 600, lineHeight: 1.35,
                  color: 'var(--text-primary)', wordBreak: 'break-word',
                }}>
                  {event.title}
                </div>
                {event.location && (
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>{event.location}</div>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                {SNOOZE_MINUTES.map(m => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => onSnooze(event.id, key, m)}
                    style={{
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--border-subtle)',
                      color: 'var(--text-secondary)',
                      fontSize: 10, fontFamily: 'var(--font-mono)',
                      padding: '5px 9px', borderRadius: 7, cursor: 'pointer',
                    }}
                  >
                    +{m}{t('todo.unitShort.m')}
                  </button>
                ))}
                <SnoozeWheel
                  onSnooze={m => onSnooze(event.id, key, m)}
                  style={{
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-subtle)',
                    color: 'var(--text-secondary)',
                    fontSize: 10, fontFamily: 'var(--font-mono)',
                    padding: '5px 9px', borderRadius: 7,
                  }}
                />
                <button
                  type="button"
                  onClick={() => onDismiss(event.id, key)}
                  title={t('agenda.ringDismissHint')}
                  style={{
                    background: 'transparent', border: '1px solid var(--accent)',
                    color: 'var(--accent)',
                    fontSize: 10, fontFamily: 'var(--font-mono)', letterSpacing: '0.08em',
                    padding: '5px 12px', borderRadius: 7, cursor: 'pointer',
                  }}
                >
                  {t('agenda.ringDismiss').toUpperCase()}
                </button>
                <button
                  type="button"
                  data-testid="agenda-alert-done"
                  onClick={() => onComplete(event.id, key)}
                  title={t('agenda.ringDoneHint')}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: 4,
                    background: 'color-mix(in srgb, var(--accent) 14%, transparent)',
                    border: '1px solid var(--accent)',
                    color: 'var(--accent)',
                    fontSize: 10, fontFamily: 'var(--font-mono)', letterSpacing: '0.08em',
                    padding: '5px 12px', borderRadius: 7, cursor: 'pointer',
                  }}
                >
                  <Check size={11} strokeWidth={2.5} />
                  {t('agenda.ringDone').toUpperCase()}
                </button>
              </div>
            </div>
          </div>
        );
      })}

      {hidden > 0 && (
        <div
          data-testid="agenda-alert-more"
          style={{
            pointerEvents: 'auto',
            textAlign: 'center', padding: '6px 10px', borderRadius: 10,
            background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
            fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)',
          }}
        >
          {t('agenda.ringMore', { count: hidden })}
        </div>
      )}

      {/* Its own boundaries: a ghost still loading or failed must never take
          the ringing cards with it. */}
      {drag && (
        <Suspense fallback={null}>
          <ErrorBoundary fallbackLabel="AlertDragGhost" surface="agenda:alert-drag" wrapFallback={() => null}>
            <AlertDragGhost
              x={drag.x} y={drag.y} title={drag.payload.event.title}
              target={drag.payload.event.allDay && drag.target ? { ...drag.target, minute: 0 } : drag.target}
              currentAt={drag.payload.start}
            />
          </ErrorBoundary>
        </Suspense>
      )}
    </div>
  );
}
