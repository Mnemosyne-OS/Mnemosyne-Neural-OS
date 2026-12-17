// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PromisePlanDialog — the promises a meeting made, in front of the human
 * BEFORE any of them exists (doc 154 lot 2).
 *
 * The sibling of TaskPlanDialog and AppointmentPlanDialog: each promise shows
 * which way it goes (« I promised » / « promised to me »), who the other side
 * is, what was promised and by when. Every field can be fixed, a promise can be
 * dropped, and the one button that writes names the count of what it WILL
 * write. A promise becomes a To-do task carrying the person, the deadline when
 * one was said, and the recording it was heard in.
 *
 * 🎭 No deadline is an empty date field, never a made-up day. A deadline said
 * as a DAY is shown as a date alone (no midnight). What the model gave that
 * could not be used is COUNTED under the list: no direction, past the cap, a
 * deadline nobody could read, an Agenda that could not lend an email.
 *
 * 🚨 Nothing is written here; `onCreate` is the caller's. A refusal, or a throw,
 * keeps the dialog open with the failure on screen.
 *
 * @module widgets/recorder/PromisePlanDialog
 */
import { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Handshake, Trash2, X } from 'lucide-react';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import { fromLocalInputValue, toLocalInputValue } from '../agenda/agendaDateInput';
import type { TodoCategory, PromiseSource } from '../todo/todoShared';
import type { ImportResult, TaskPlan } from '../todo/todoPlan';
import { planBackdrop, planChip, planField, planIconBtn, planLabel, planPanel } from '../../ui/planDialogStyles';
import { itemEmail, promisesToPlannedTasks, type PromiseItem } from './meetingPromises';

/** What the promises dialog shows and the one function that writes. */
export interface PromisePlanDialogProps {
  /** The promises to confirm, names already matched against the linked appointment. */
  items: readonly PromiseItem[];
  /** Promises the model gave that could not be used (no direction, nothing promised). */
  refused: number;
  /** Promises kept whose deadline could not be read (filed with none). */
  unreadDue: number;
  /** Promises past the cap, never read. */
  overflow: number;
  /** The linked appointment's Agenda could not be read: no email could be looked up. */
  agendaUnread: boolean;
  /** Where they were heard; null = the recording is not known (nothing is invented). */
  source: PromiseSource | null;
  /** Every list, in tab order, names resolved. Empty = nowhere to file: the button is off. */
  lists: ReadonlyArray<{ cat: TodoCategory; label: string }>;
  /** Files the plan; the dialog closes only on `ok`. */
  onCreate: (plan: TaskPlan) => Promise<ImportResult>;
  /** Closes without writing anything. */
  onClose: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

/** `YYYY-MM-DD` of a local day, for a date input. */
function dayInput(at: number): string {
  return toLocalInputValue(at).slice(0, 10);
}

/** The promises a meeting made, editable, written only on the one button. */
export default function PromisePlanDialog({
  items: initial, refused, unreadDue, overflow, agendaUnread, source, lists, onCreate, onClose, t,
}: PromisePlanDialogProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [items, setItems] = useState<PromiseItem[]>(() => initial.map(i => ({ ...i })));
  const [listKey, setListKey] = useState<string | null>(() => lists[0]?.cat.key ?? null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  useDismissOnOutside(!busy, onClose, [panelRef]);

  // The count is what the button WILL write: the same function builds both.
  const planned = useMemo(() => promisesToPlannedTasks(items, source, t), [items, source, t]);
  const count = planned.length;
  const ready = count > 0 && listKey !== null && !busy;

  const patch = (i: number, p: Partial<PromiseItem>) =>
    setItems(prev => prev.map((x, j) => (j === i ? { ...x, ...p } : x)));

  const setDue = (i: number, value: string, allDay: boolean) => {
    if (!value) {
      setItems(prev => prev.map((x, j) => {
        if (j !== i) return x;
        const { dueAt: _gone, allDay: _day, ...rest } = x;
        return rest;
      }));
      return;
    }
    const at = fromLocalInputValue(allDay ? `${value}T00:00` : value);
    if (at !== null) patch(i, { dueAt: at });
  };

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!ready || listKey === null) return;
    setBusy(true);
    setFailure(null);
    try {
      const result = await onCreate({ target: { kind: 'key', key: listKey }, tasks: planned });
      if (result.ok) { onClose(); return; }
      if (result.error === 'CAP_REACHED') { setFailure(t('todo.assist.capRefused')); return; }
      setFailure(result.lists.length > 0 ? `${result.error} · ${result.lists.join(', ')}` : result.error);
    } catch (err) {
      console.error('[PromisePlanDialog] filing failed:', err);
      setFailure(err instanceof Error ? err.message : 'WRITE_FAILED');
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div data-testid="promise-plan-backdrop" onPointerDown={e => e.stopPropagation()} style={planBackdrop}>
      <div ref={panelRef} role="dialog" aria-label={t('promises.title')} data-testid="promise-plan-dialog" style={planPanel}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '16px 20px 10px' }}>
          <span style={{ display: 'flex', color: 'var(--accent)' }}><Handshake size={18} /></span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>{t('promises.title')}</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{t('promises.subtitle')}</div>
          </div>
          <button type="button" onClick={onClose} title={t('recorder.followUp.cancel')} aria-label={t('recorder.followUp.cancel')} style={planIconBtn}>
            <X size={16} />
          </button>
        </div>

        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '4px 20px 8px', display: 'flex', flexDirection: 'column', gap: 12 }}>
            {items.map((item, i) => {
              const email = itemEmail(item);
              return (
                <div key={i} data-testid="promise-plan-item" style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <div role="radiogroup" aria-label={t('promises.direction')} style={{ display: 'flex', gap: 4 }}>
                      {(['mine', 'theirs'] as const).map(dir => (
                        <button
                          key={dir}
                          type="button"
                          role="radio"
                          aria-checked={item.direction === dir}
                          data-testid={`promise-plan-dir-${dir}`}
                          onClick={() => patch(i, { direction: dir })}
                          style={planChip(item.direction === dir)}
                        >
                          {t(dir === 'mine' ? 'promises.mine' : 'promises.theirs')}
                        </button>
                      ))}
                    </div>
                    <span style={{ flex: 1 }} />
                    <button
                      type="button"
                      onClick={() => setItems(prev => prev.filter((_, j) => j !== i))}
                      title={t('recorder.followUp.remove')}
                      aria-label={t('recorder.followUp.remove')}
                      data-testid="promise-plan-remove"
                      style={planIconBtn}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                  <input
                    value={item.what}
                    onChange={e => patch(i, { what: e.target.value })}
                    aria-label={t('promises.what')}
                    placeholder={t('promises.what')}
                    data-testid="promise-plan-what"
                    style={planField}
                  />
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                    <input
                      value={item.person}
                      onChange={e => patch(i, { person: e.target.value })}
                      aria-label={t('promises.person')}
                      placeholder={t('promises.somebody')}
                      data-testid="promise-plan-person"
                      style={{ ...planField, flex: '1 1 160px' }}
                    />
                    <input
                      type={item.allDay ? 'date' : 'datetime-local'}
                      value={item.dueAt === undefined ? '' : item.allDay ? dayInput(item.dueAt) : toLocalInputValue(item.dueAt)}
                      onChange={e => setDue(i, e.target.value, !!item.allDay)}
                      aria-label={t('promises.due')}
                      data-testid="promise-plan-due"
                      style={{ ...planField, flex: '0 0 210px' }}
                    />
                  </div>
                  {email && (
                    <div data-testid="promise-plan-email" style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
                      {email}
                    </div>
                  )}
                </div>
              );
            })}
            {refused > 0 && (
              <div data-testid="promise-plan-refused" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {t('promises.refused', { count: refused })}
              </div>
            )}
            {overflow > 0 && (
              <div data-testid="promise-plan-overflow" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {t('promises.overflow', { count: overflow })}
              </div>
            )}
            {unreadDue > 0 && (
              <div data-testid="promise-plan-unread-due" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {t('promises.unreadDue', { count: unreadDue })}
              </div>
            )}
            {agendaUnread && (
              <div data-testid="promise-plan-agenda-unread" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {t('promises.agendaUnread')}
              </div>
            )}
          </div>

          <div style={{ padding: '10px 20px 0', borderTop: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span style={planLabel}>{t('chat.taskPlan.destination')}</span>
            <div role="radiogroup" aria-label={t('chat.taskPlan.destination')} style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {lists.map(({ cat, label }) => (
                <button
                  key={cat.key}
                  type="button"
                  role="radio"
                  aria-checked={listKey === cat.key}
                  data-testid={`promise-plan-list-${cat.key}`}
                  onClick={() => setListKey(cat.key)}
                  style={planChip(listKey === cat.key, cat.color)}
                >
                  <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', background: cat.color }} />
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ padding: '12px 20px 18px', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {failure && (
              <div role="alert" data-testid="promise-plan-failure" style={{ fontSize: 11, color: 'var(--accent-danger)', lineHeight: 1.4 }}>
                {t('chat.taskPlan.failed', { error: failure })}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="submit"
                disabled={!ready}
                data-testid="promise-plan-create"
                style={{
                  flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                  padding: '10px 14px', borderRadius: 9,
                  background: ready ? 'color-mix(in srgb, var(--accent) 14%, transparent)' : 'transparent',
                  border: `1px solid ${ready ? 'var(--accent)' : 'var(--border-subtle)'}`,
                  color: ready ? 'var(--accent)' : 'var(--text-muted)', fontSize: 11, fontWeight: 700,
                  cursor: ready ? 'pointer' : 'default',
                }}
              >
                <Handshake size={13} />
                {t('promises.create', { count })}
              </button>
              <button type="button" onClick={onClose} style={{
                background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
                fontSize: 11, padding: '10px 14px', borderRadius: 9, cursor: 'pointer',
              }}>
                {t('recorder.followUp.cancel')}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
