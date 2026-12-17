// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoPinCard — one task lifted out of the backlog and left ON the canvas.
 *
 * This is the whole point of pinning: a task inside a list is one line among
 * twenty, in a window that is usually closed. Pinned, it is a card on the plane
 * you cannot open the app without seeing — at whatever size you drag it to.
 *
 * It wears {@link OrnamentFrame}, the same shell every clock, photo and sticker
 * on this plane wears, so it drags, scales, tilts, freezes and right-clicks like
 * everything else there. Writing a second interaction shell for it would have
 * given the board one object that behaves differently from all the others.
 *
 * 🚨 THE CARD IS A VIEW, NOT A COPY. Text, colour, description and done-state
 * are read from the task every render — rename it in the widget and the card
 * says the new name in the same frame. A card holding its own copy of the text
 * is a second truth, and the two would part ways the first time either was
 * edited.
 */
import { useCallback } from 'react';
import { Bell, BellOff, Check, Clock, AlarmClock } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import OrnamentFrame from '../../canvas/ornaments/OrnamentFrame';
import { msUntilRing, formatDelay, SNOOZE_MINUTES } from './todoAlarm';
import SnoozeWheel from './SnoozeWheel';
import { PIN_MIN_SCALE, PIN_MAX_SCALE, isNote, type Task } from './todoShared';

/** World-pixel width of a card at scale 1. Wide enough for a real sentence,
 *  narrow enough that three of them do not become the wallpaper. */
const CARD_W = 260;

export interface TodoPinCardProps {
  /** Name of the list the task lives in, resolved by the caller — a list is
   *  named by the person who made it, not by a locale key. */
  listLabel: string;
  task: Task;
  ringing: boolean;
  /** Shared tick — the countdown and the engine must read the same clock. */
  now: number;
  onMove: (x: number, y: number) => void;
  onScale: (scale: number) => void;
  onRotate: (rot: number) => void;
  onToggleLock: (locked: boolean) => void;
  onUnpin: () => void;
  onComplete: (at: { x: number; y: number }) => void;
  onSnooze: (minutes: number) => void;
  onDismissRing: () => void;
  onToggleAlarm: () => void;
}

/**
 * The alarm line's four honest states: off, no next ring (a dash), due, or the
 * delay to the next ring. A task with no alarm has no line.
 */
function alarmLineOf(
  task: Task,
  remaining: number | null,
  units: Parameters<typeof formatDelay>[1],
  t: (key: string, params?: Record<string, string | number>) => string,
): string | null {
  if (!task.alarm) return null;
  if (!task.alarm.enabled) return t('todo.alarmOff');
  if (remaining === null) return '—';
  if (remaining <= 0) return t('todo.alarmDue');
  return t('todo.alarmIn', { delay: formatDelay(remaining, units) });
}

export default function TodoPinCard({
  listLabel, task, ringing, now,
  onMove, onScale, onRotate, onToggleLock, onUnpin,
  onComplete, onSnooze, onDismissRing, onToggleAlarm,
}: TodoPinCardProps) {
  const { t } = useI18n();
  const pin = task.pin;
  const accent = task.color || 'var(--accent)';
  const remaining = msUntilRing(task.alarm, now);
  const units = {
    d: t('todo.unitShort.d'), h: t('todo.unitShort.h'),
    m: t('todo.unitShort.m'), s: t('todo.unitShort.s'),
  };

  const complete = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    onComplete({ x: e.clientX, y: e.clientY });
  }, [onComplete]);

  if (!pin) return null;

  // The alarm line has four honest states, and "no next ring" is one of them:
  // a disabled alarm shows a dash, never a countdown to something that will not
  // happen. A task with no alarm shows nothing at all.
  const alarmLine = alarmLineOf(task, remaining, units, t);

  return (
    <OrnamentFrame
      id={`todo-pin-${task.id}`}
      x={pin.x}
      y={pin.y}
      rot={pin.rot}
      locked={pin.locked}
      title={task.text}
      sizing={{ mode: 'scale', value: pin.scale, min: PIN_MIN_SCALE, max: PIN_MAX_SCALE, onChange: onScale }}
      onMove={onMove}
      onRotate={onRotate}
      onToggleLock={onToggleLock}
      onRemove={onUnpin}
    >
      {() => (
        <div
          className={ringing ? 'todo-pin-ringing' : undefined}
          style={{
            width: CARD_W,
            boxSizing: 'border-box',
            padding: '12px 14px 10px',
            borderRadius: 14,
            background: 'var(--bg-panel)',
            border: ringing
              ? '2px solid var(--accent-danger)'
              : '1px solid var(--border-subtle)',
            borderLeft: `4px solid ${ringing ? 'var(--accent-danger)' : accent}`,
            boxShadow: 'var(--shadow-widget)',
            display: 'flex', flexDirection: 'column', gap: 8,
          }}
        >
          {/* List badge + alarm glyph */}
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
          }}>
            <span style={{
              fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.14em',
              textTransform: 'uppercase', color: 'var(--text-muted)',
            }}>
              {listLabel}
            </span>
            <button
              type="button"
              onPointerDown={e => e.stopPropagation()}
              onClick={e => { e.stopPropagation(); onToggleAlarm(); }}
              title={task.alarm?.enabled ? t('todo.alarmMute') : t('todo.alarmUnmute')}
              aria-label={task.alarm?.enabled ? t('todo.alarmMute') : t('todo.alarmUnmute')}
              aria-pressed={!!task.alarm?.enabled}
              style={{
                display: task.alarm ? 'flex' : 'none',
                alignItems: 'center', justifyContent: 'center',
                width: 22, height: 22, padding: 0, borderRadius: 6,
                background: 'transparent', border: 'none', cursor: 'pointer',
                color: ringing
                  ? 'var(--accent-danger)'
                  : task.alarm?.enabled ? 'var(--accent)' : 'var(--text-muted)',
              }}
            >
              {task.alarm?.enabled
                ? <Bell size={14} strokeWidth={2} />
                : <BellOff size={14} strokeWidth={2} />}
            </button>
          </div>

          {/* The task itself — the reason the card exists, sized to be read
              from across the board rather than leaned into. */}
          <div style={{
            fontSize: 15, lineHeight: 1.32, fontWeight: 600,
            color: task.completed ? 'var(--text-muted)' : 'var(--text-primary)',
            textDecoration: task.completed ? 'line-through' : 'none',
            wordBreak: 'break-word',
          }}>
            {task.text}
          </div>

          {task.description && (
            <div style={{
              fontSize: 10.5, lineHeight: 1.4, color: 'var(--text-muted)',
              fontFamily: 'var(--font-mono)',
              display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
            }}>
              {task.description}
            </div>
          )}

          {/* Alarm readout */}
          {alarmLine && (
            <div style={{
              display: 'flex', alignItems: 'center', gap: 6,
              fontSize: 10, fontFamily: 'var(--font-mono)',
              color: ringing ? 'var(--accent-danger)' : 'var(--text-muted)',
              fontVariantNumeric: 'tabular-nums',
            }}>
              {ringing ? <AlarmClock size={12} strokeWidth={2} /> : <Clock size={12} strokeWidth={1.8} />}
              <span>{alarmLine}</span>
            </div>
          )}

          {/* Actions. On a ringing card the snooze row appears above them, so
              the answer to the alarm is where the alarm is — never only in a
              banner the user has to go find. */}
          {ringing && (
            <div
              onPointerDown={e => e.stopPropagation()}
              style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}
            >
              {SNOOZE_MINUTES.map(m => (
                <button
                  key={m}
                  type="button"
                  onClick={e => { e.stopPropagation(); onSnooze(m); }}
                  style={{
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-subtle)',
                    color: 'var(--text-secondary)',
                    fontSize: 9, fontFamily: 'var(--font-mono)',
                    padding: '3px 7px', borderRadius: 5, cursor: 'pointer',
                  }}
                >
                  +{m}{t('todo.unitShort.m')}
                </button>
              ))}
              <SnoozeWheel
                onSnooze={onSnooze}
                style={{
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border-subtle)',
                  color: 'var(--text-secondary)',
                  fontSize: 9, fontFamily: 'var(--font-mono)',
                  padding: '3px 7px', borderRadius: 5,
                }}
              />
              <button
                type="button"
                onClick={e => { e.stopPropagation(); onDismissRing(); }}
                style={{
                  background: 'transparent', border: '1px solid var(--border-subtle)',
                  color: 'var(--text-muted)',
                  fontSize: 9, fontFamily: 'var(--font-mono)',
                  padding: '3px 7px', borderRadius: 5, cursor: 'pointer',
                }}
              >
                {t('todo.ringDismiss').toUpperCase()}
              </button>
            </div>
          )}

          {/* A note has nothing to tick (doc 170): no button that does nothing. */}
          {!isNote(task) && <button
            type="button"
            onPointerDown={e => e.stopPropagation()}
            onClick={complete}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
              width: '100%', padding: '6px 0', borderRadius: 8,
              background: task.completed ? 'transparent' : 'color-mix(in srgb, var(--accent) 12%, transparent)',
              border: `1px solid ${task.completed ? 'var(--border-subtle)' : 'var(--accent)'}`,
              color: task.completed ? 'var(--text-muted)' : 'var(--accent)',
              fontSize: 10, fontFamily: 'var(--font-mono)', letterSpacing: '0.1em',
              cursor: 'pointer',
            }}
          >
            <Check size={12} strokeWidth={2.4} />
            {(task.completed ? t('todo.pinReopen') : t('todo.pinDone')).toUpperCase()}
          </button>}
        </div>
      )}
    </OrnamentFrame>
  );
}
