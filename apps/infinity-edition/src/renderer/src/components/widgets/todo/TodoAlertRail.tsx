// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoAlertRail — the surface that makes an alarm impossible to miss.
 *
 * The pinned card already flashes, but a card can be behind a maximised window,
 * off the edge of a panned board, or on another desktop. The rail is anchored to
 * the SCREEN: whatever the canvas is doing, a ringing reminder is at the top of
 * it, with the two answers a person actually has — later, or done.
 *
 * ⚖️ It has no close button, and that is the one deliberate rudeness in this
 * feature. A dismissable alert is a notification; the user asked for an alarm.
 * "Later" is one click away and does exactly what closing it would mean, except
 * that it is honest about coming back.
 *
 * 🪤 Every count on screen is the REAL count. Only three cards fit, so a fourth
 * ringing task is announced in words — a list silently cut under a correct
 * total is worse than a wrong total, because the screen then asserts two
 * incompatible things at once.
 */
import { Suspense } from 'react';
import { AlarmClock } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { SNOOZE_MINUTES } from './todoAlarm';
import SnoozeWheel from './SnoozeWheel';
import type { RingingTask } from './useTodoAlarms';
import { useNavSide, alertRailInsets } from '../../../theme/useNavSide';
import { openAgendaWidget } from '../../../lib/plannerDeepLink';
import { dayKey } from '../agenda/agendaShared';
import { dropInstant, useAlertDrag } from '../agenda/alertDrag';

/** Drawn only during a drag: lazy, like the Agenda rail's (agenda/AgendaAlertRail). */
const AlertDragGhost = lazyWithRetry(() => import('../agenda/AlertDragGhost'), { name: 'AlertDragGhost' });

/** Above the widgets and the space-pan surface, below nothing that matters. */
const RAIL_Z = 9700;

/** How many ringing reminders are shown as cards before the rest are counted. */
const VISIBLE_CARDS = 3;

export interface TodoAlertRailProps {
  ringing: RingingTask[];
  /** The name of a list, resolved by the caller: a list is named by the person
   *  who made it, so there is no locale key to look up here any more. */
  listLabel: (key: string) => string;
  onComplete: (taskId: string, at: { x: number; y: number }) => void;
  onSnooze: (taskId: string, minutes: number) => void;
  onDismiss: (taskId: string) => void;
  /**
   * The card was dragged onto a day of the Agenda: put the task off to
   * `dueAt`. Absent = the cards cannot be dragged.
   */
  onReschedule?: (taskId: string, dueAt: number) => void;
}

export default function TodoAlertRail({
  ringing, listLabel, onComplete, onSnooze, onDismiss, onReschedule,
}: TodoAlertRailProps) {
  const { t } = useI18n();
  const { side } = useNavSide();
  // A card dragged opens the Agenda on its week; released over a day, the
  // task is due there (agenda/alertDrag).
  const { drag, begin } = useAlertDrag<RingingTask>(
    () => openAgendaWidget({ view: 'week', dayKey: dayKey(Date.now()) }),
    (item, target) => {
      const at = dropInstant(target, item.task.dueAt ?? null);
      if (at !== null) onReschedule?.(item.task.id, at);
    },
  );
  if (ringing.length === 0) return null;
  const insets = alertRailInsets(side);

  const shown = ringing.slice(0, VISIBLE_CARDS);
  const hidden = ringing.length - shown.length;

  return (
    <div
      role="alert"
      aria-live="assertive"
      style={{
        position: 'fixed', top: insets.top, left: '50%', transform: 'translateX(-50%)',
        zIndex: RAIL_Z,
        display: 'flex', flexDirection: 'column', gap: 8,
        width: 'min(460px, calc(100vw - 32px))',
        pointerEvents: 'none',
      }}
    >
      {shown.map(item => { const { task, tab } = item; return (
        <div
          key={task.id}
          className="todo-alert-in"
          data-testid="todo-alert-card"
          onPointerDown={onReschedule ? e => begin(e, item) : undefined}
          title={onReschedule ? t('agenda.drag.cardHint') : undefined}
          style={{
            cursor: onReschedule ? 'grab' : undefined,
            opacity: drag?.payload.task.id === task.id ? 0.45 : 1,
            touchAction: onReschedule ? 'none' : undefined,
            pointerEvents: 'auto',
            display: 'flex', alignItems: 'flex-start', gap: 12,
            padding: '12px 14px',
            borderRadius: 14,
            background: 'var(--bg-panel)',
            border: '1px solid var(--accent-danger)',
            boxShadow: '0 12px 40px rgba(0, 0, 0, 0.45), 0 0 0 4px color-mix(in srgb, var(--accent-danger) 12%, transparent)',
          }}
        >
          <span
            className="todo-alert-bell"
            style={{ display: 'flex', color: 'var(--accent-danger)', marginTop: 2 }}
          >
            <AlarmClock size={20} strokeWidth={2} />
          </span>

          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div>
              <div style={{
                fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.14em',
                textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 3,
              }}>
                {t('todo.ringHeader')} · {listLabel(tab)}
              </div>
              <div style={{
                fontSize: 13, fontWeight: 600, lineHeight: 1.35,
                color: 'var(--text-primary)', wordBreak: 'break-word',
              }}>
                {task.text}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={e => onComplete(task.id, { x: e.clientX, y: e.clientY })}
                style={{
                  background: 'color-mix(in srgb, var(--accent) 14%, transparent)',
                  border: '1px solid var(--accent)',
                  color: 'var(--accent)',
                  fontSize: 10, fontFamily: 'var(--font-mono)', letterSpacing: '0.08em',
                  padding: '5px 12px', borderRadius: 7, cursor: 'pointer',
                }}
              >
                {t('todo.pinDone').toUpperCase()}
              </button>
              {SNOOZE_MINUTES.map(m => (
                <button
                  key={m}
                  type="button"
                  onClick={() => onSnooze(task.id, m)}
                  style={{
                    background: 'var(--bg-input)',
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
                onSnooze={m => onSnooze(task.id, m)}
                style={{
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border-subtle)',
                  color: 'var(--text-secondary)',
                  fontSize: 10, fontFamily: 'var(--font-mono)',
                  padding: '5px 9px', borderRadius: 7,
                }}
              />
              <button
                type="button"
                onClick={() => onDismiss(task.id)}
                title={t('todo.ringDismissHint')}
                style={{
                  background: 'transparent', border: '1px solid var(--border-subtle)',
                  color: 'var(--text-muted)',
                  fontSize: 10, fontFamily: 'var(--font-mono)',
                  padding: '5px 9px', borderRadius: 7, cursor: 'pointer',
                }}
              >
                {t('todo.ringDismiss').toUpperCase()}
              </button>
            </div>
          </div>
        </div>
      ); })}

      {/* Its own boundaries: a ghost still loading or failed must never take
          the ringing cards with it. */}
      {drag && (
        <Suspense fallback={null}>
          <ErrorBoundary fallbackLabel="AlertDragGhost" surface="todo:alert-drag" wrapFallback={() => null}>
            <AlertDragGhost
              x={drag.x} y={drag.y} title={drag.payload.task.text}
              target={drag.target} currentAt={drag.payload.task.dueAt ?? null}
            />
          </ErrorBoundary>
        </Suspense>
      )}

      {hidden > 0 && (
        <div style={{
          pointerEvents: 'auto',
          textAlign: 'center', padding: '6px 10px', borderRadius: 10,
          background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
          fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)',
        }}>
          {t('todo.ringMore', { count: hidden })}
        </div>
      )}
    </div>
  );
}
