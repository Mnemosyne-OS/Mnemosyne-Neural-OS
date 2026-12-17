// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoAssistCard — the two assistance rules on screen (doc 221).
 *
 * The cap line shows from the first alert (grace) and while locked: the alert
 * IS this line, so it is never dismissable. A refused add flashes the line, so
 * a press that wrote nothing still says why.
 *
 * The pick shows 1 to 3 tasks with their reason. « Another » sets a task aside
 * for this window's life only: a suggestion turned down is not a fact about
 * the task, and writing it to the file would make it one.
 *
 * Renders nothing when both rules are off: no empty frame.
 *
 * 2026-11-14, TODO-1: the cap line carries « Set the cap », which opens
 * Settings › Notifications where the cap is set. A locked list used to say
 * « adding is locked » with no way to the one setting that lifts it.
 *
 * @module widgets/todo/TodoAssistCard
 */
import { useEffect, useMemo, useState } from 'react';
import { Check, Shuffle, Lock, AlertTriangle, SlidersHorizontal } from 'lucide-react';
import { openSettingsAt } from '../../../lib/settingsDeepLink';
import { capState, pickOf, pickTasks, type PickReason } from './todoAssist';
import { onCapRefused } from './todoActions';
import type { TodoData } from './todoShared';

/** How long a refused add keeps the cap line highlighted. */
const FLASH_MS = 2500;

export interface TodoAssistCardProps {
  data: TodoData;
  now: number;
  onDone: (taskId: string) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

const REASON_KEY: Record<PickReason, string> = {
  overdue: 'todo.assist.reason.overdue',
  dueSoon: 'todo.assist.reason.dueSoon',
  old: 'todo.assist.reason.old',
  random: 'todo.assist.reason.random',
  none: 'todo.assist.reason.none',
};

const btn: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 3, padding: '2px 6px', fontSize: 9,
  borderRadius: 4, border: '1px solid var(--border-subtle)', background: 'transparent',
  color: 'var(--text-secondary)', cursor: 'pointer',
};

export default function TodoAssistCard({ data, now, onDone, t }: TodoAssistCardProps) {
  const [skip, setSkip] = useState<ReadonlySet<string>>(() => new Set());
  const [flash, setFlash] = useState(false);
  // A fresh seed only when the person asks for another: a random pick that
  // changed on every render would never stay still long enough to be read.
  const [seed, setSeed] = useState(() => Math.random());

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = onCapRefused(() => {
      setFlash(true);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setFlash(false), FLASH_MS);
    });
    return () => { off(); if (timer) clearTimeout(timer); };
  }, []);

  const cap = useMemo(() => capState(data), [data]);
  const pickOn = pickOf(data).on;
  const picked = useMemo(() => {
    if (!pickOn) return [];
    let s = seed;
    // A small deterministic stream from one seed, so a re-render draws the same.
    const rand = () => { s = (s * 9301 + 49297) % 233280 / 233280; return s; };
    return pickTasks(data, now, rand, skip);
  }, [data, now, skip, seed, pickOn]);

  const showCap = cap.phase === 'grace' || cap.phase === 'locked';
  if (!showCap && !pickOn) return null;

  const locked = cap.phase === 'locked';
  return (
    <div data-testid="todo-assist" style={{
      display: 'flex', flexDirection: 'column', gap: 6, padding: '6px 10px',
      borderBottom: '1px solid var(--border-subtle)', fontSize: 10,
    }}>
      {showCap && (
        <div role="status" data-testid="todo-assist-cap" style={{
          display: 'flex', alignItems: 'center', gap: 6, padding: '4px 6px', borderRadius: 4,
          color: locked ? 'var(--accent-danger)' : 'var(--accent-warning-text, var(--text-primary))',
          border: `1px solid ${flash ? 'currentColor' : 'transparent'}`,
          transition: 'border-color 0.2s',
        }}>
          {locked ? <Lock size={11} /> : <AlertTriangle size={11} />}
          <span style={{ flex: 1, minWidth: 0 }}>
            {flash && <strong>{t('todo.assist.capRefused')} </strong>}
            {locked
              ? t('todo.assist.capLocked', { open: cap.open, unlockAt: cap.unlockAt })
              : t('todo.assist.capGrace', { open: cap.open, max: cap.max, room: cap.room })}
          </span>
          <button
            type="button" style={{ ...btn, flexShrink: 0 }} data-testid="todo-assist-cap-settings"
            onClick={() => openSettingsAt({ page: 'notifications' })}
          >
            <SlidersHorizontal size={10} />{t('todo.capSettings')}
          </button>
        </div>
      )}
      {pickOn && (
        <div data-testid="todo-assist-pick" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: 9, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
            {t('todo.assist.pickTitle')}
          </span>
          {picked.length === 0 ? (
            <span style={{ color: 'var(--text-muted)' }}>{t('todo.assist.empty')}</span>
          ) : picked.map(({ task, reason }) => (
            <div key={task.id} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ flex: 1, minWidth: 0, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {task.num !== undefined && <span style={{ color: 'var(--text-muted)' }}>#{task.num} </span>}
                {task.text}
              </span>
              <span style={{ fontSize: 9, color: reason === 'overdue' ? 'var(--accent-danger)' : 'var(--text-muted)' }}>
                {t(REASON_KEY[reason])}
              </span>
              <button type="button" style={btn} onClick={() => onDone(task.id)} aria-label={t('todo.assist.done')}>
                <Check size={10} />{t('todo.assist.done')}
              </button>
              <button
                type="button" style={btn} aria-label={t('todo.assist.other')}
                onClick={() => { setSkip(prev => new Set(prev).add(task.id)); setSeed(Math.random()); }}
              >
                <Shuffle size={10} />{t('todo.assist.other')}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
