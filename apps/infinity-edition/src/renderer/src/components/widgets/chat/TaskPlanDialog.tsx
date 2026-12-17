// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TaskPlanDialog — the plan the model read out of the conversation, in front
 * of the human, BEFORE any of it exists.
 *
 * Same shape as Melete's course plan: nothing is made until the plan is agreed.
 * The person can fix a task's wording, drop one, rename a step, pick the list —
 * an existing one, or a new one named after the model's suggestion — and decide
 * whether the steps become section headers. The one button that writes names
 * the count; closing the dialog writes nothing.
 *
 * Portalled to the body (the chat may be a small box on a zoomed-out board),
 * closed by `useDismissOnOutside` — pointerdown outside or Escape, the house
 * brick. The backdrop stops pointerdown so the canvas pan does not read the
 * press as a drag.
 *
 * 🚨 Nothing is written here. `onCreate` is the widget's, and the dialog stays
 * open on a refusal with the refusal on screen — a dialog that vanished on a
 * failed write would be the failure with an animation.
 *
 * @module widgets/chat/TaskPlanDialog
 */
import { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ListTodo, Plus, X, Trash2 } from 'lucide-react';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import { CAT_COLORS, catColorAt, type TodoCategory } from '../todo/todoShared';
import { MAX_PLAN_TASKS, type TaskPlan, type ImportResult } from '../todo/todoPlan';
import type { TaskPlanDraft, TaskPlanStep } from './taskPlan';
import {
  planBackdrop, planChip as chip, planIconBtn as iconBtn, planLabel as labelStyle, planPanel,
} from '../../ui/planDialogStyles';

export interface TaskPlanDialogProps {
  draft: TaskPlanDraft;
  /** Every list, in tab order, names resolved. */
  lists: ReadonlyArray<{ cat: TodoCategory; label: string }>;
  onCreate: (plan: TaskPlan) => Promise<ImportResult>;
  onClose: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

type Destination = { kind: 'existing'; key: string } | { kind: 'new' };

export default function TaskPlanDialog({ draft, lists, onCreate, onClose, t }: TaskPlanDialogProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [steps, setSteps] = useState<TaskPlanStep[]>(() => draft.steps.map(s => ({ title: s.title, tasks: [...s.tasks] })));
  // A suggestion the model made is offered as a NEW list; without one, the first
  // existing list is preselected so Create alone works.
  const [dest, setDest] = useState<Destination>(() =>
    draft.suggestedList ? { kind: 'new' } : { kind: 'existing', key: lists[0]?.cat.key ?? 'wip' });
  const [newName, setNewName] = useState(draft.suggestedList ?? '');
  // The same rotation todoPlan uses when it creates a list, so the colour the
  // dialog previews is the colour the list gets.
  const [newColor, setNewColor] = useState<string>(() => catColorAt(lists.length));
  const [useGroups, setUseGroups] = useState(true);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Extract<ImportResult, { ok: false }> | null>(null);

  useDismissOnOutside(true, onClose, [panelRef]);

  const count = useMemo(() => steps.reduce((n, s) => n + s.tasks.filter(x => x.trim()).length, 0), [steps]);
  // Said BEFORE the button, not inferred after: the store caps a plan at
  // MAX_PLAN_TASKS and a cut nobody announces reads as tasks the model skipped.
  const overflow = Math.max(0, count - MAX_PLAN_TASKS);
  const multiStep = steps.length > 1 || (steps.length === 1 && !!steps[0]?.title && steps[0].title !== '1');
  const newNameOk = dest.kind !== 'new' || newName.trim().length > 0;
  const ready = count > 0 && newNameOk && !busy;

  const setTask = (si: number, ti: number, text: string) =>
    setSteps(prev => prev.map((s, i) => i !== si ? s : { ...s, tasks: s.tasks.map((x, j) => j === ti ? text : x) }));
  const removeTask = (si: number, ti: number) =>
    setSteps(prev => prev
      .map((s, i) => i !== si ? s : { ...s, tasks: s.tasks.filter((_, j) => j !== ti) })
      .filter(s => s.tasks.length > 0));
  const setTitle = (si: number, title: string) =>
    setSteps(prev => prev.map((s, i) => i !== si ? s : { ...s, title }));

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!ready) return;
    setBusy(true);
    setFailure(null);
    const tasks = steps.flatMap(s => s.tasks
      .map(x => x.trim())
      .filter(Boolean)
      .map(text => (useGroups && multiStep && s.title.trim() ? { text, group: s.title.trim() } : { text })));
    const plan: TaskPlan = {
      target: dest.kind === 'existing'
        ? { kind: 'key', key: dest.key }
        : { kind: 'name', name: newName.trim(), create: true, color: newColor },
      tasks,
    };
    try {
      const result = await onCreate(plan);
      if (result.ok) onClose();
      else setFailure(result);
    } catch (err) {
      // A throw is a refusal too: said, never a button frozen on « busy ».
      console.error('[TaskPlanDialog] filing failed:', err);
      setFailure({ ok: false, error: 'WRITE_FAILED', lists: [] });
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div
      data-testid="task-plan-backdrop"
      onPointerDown={e => e.stopPropagation()}
      style={planBackdrop}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-label={t('chat.taskPlan.title')}
        data-testid="task-plan-dialog"
        style={planPanel}
      >
        {/* ── Head ─────────────────────────────────────────────────────────── */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '16px 20px 10px' }}>
          <span style={{ display: 'flex', color: 'var(--accent)' }}><ListTodo size={18} /></span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>{t('chat.taskPlan.title')}</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{t('chat.taskPlan.subtitle')}</div>
          </div>
          <button type="button" onClick={onClose} title={t('chat.taskPlan.cancel')} aria-label={t('chat.taskPlan.cancel')} style={iconBtn}>
            <X size={16} />
          </button>
        </div>

        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
          {/* ── The plan ───────────────────────────────────────────────────── */}
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '4px 20px 8px', display: 'flex', flexDirection: 'column', gap: 12 }}>
            {steps.length === 0 && (
              <div data-testid="task-plan-empty" style={{ fontSize: 12, color: 'var(--text-secondary)', padding: '12px 0' }}>
                {t('chat.taskPlan.empty')}
              </div>
            )}
            {steps.map((step, si) => (
              <div key={si} data-testid="task-plan-step" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {multiStep && (
                  <input
                    value={step.title}
                    onChange={e => setTitle(si, e.target.value)}
                    aria-label={t('chat.taskPlan.stepName')}
                    data-testid="task-plan-step-title"
                    style={{
                      ...labelStyle, background: 'transparent', border: 'none', borderBottom: '1px solid var(--border-subtle)',
                      padding: '4px 0', outline: 'none', color: 'var(--accent)', width: '100%',
                    }}
                  />
                )}
                {step.tasks.map((task, ti) => (
                  <div key={ti} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span aria-hidden="true" style={{ width: 14, height: 14, borderRadius: 4, border: '1px solid var(--border-subtle)', flex: '0 0 auto' }} />
                    <input
                      value={task}
                      onChange={e => setTask(si, ti, e.target.value)}
                      data-testid="task-plan-task"
                      style={{
                        flex: 1, minWidth: 0, background: 'var(--bg-surface)',
                        border: '1px solid var(--border-subtle)', borderRadius: 7,
                        padding: '7px 10px', fontSize: 12, color: 'var(--text-primary)',
                        outline: 'none', fontFamily: 'inherit',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => removeTask(si, ti)}
                      title={t('chat.taskPlan.remove')}
                      aria-label={t('chat.taskPlan.remove')}
                      data-testid="task-plan-remove"
                      style={iconBtn}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            ))}
          </div>

          {/* ── Where, and how ─────────────────────────────────────────────── */}
          <div style={{ padding: '10px 20px 0', borderTop: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <span style={labelStyle}>{t('chat.taskPlan.destination')}</span>
            <div role="radiogroup" aria-label={t('chat.taskPlan.destination')} style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {lists.map(({ cat, label }) => {
                const on = dest.kind === 'existing' && dest.key === cat.key;
                return (
                  <button
                    key={cat.key}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    data-testid={`task-plan-list-${cat.key}`}
                    onClick={() => setDest({ kind: 'existing', key: cat.key })}
                    style={chip(on, cat.color)}
                  >
                    <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', background: cat.color }} />
                    {label}
                  </button>
                );
              })}
              <button
                type="button"
                role="radio"
                aria-checked={dest.kind === 'new'}
                data-testid="task-plan-list-new"
                onClick={() => setDest({ kind: 'new' })}
                style={chip(dest.kind === 'new', newColor)}
              >
                <Plus size={11} />
                {t('chat.taskPlan.newList')}
              </button>
            </div>

            {dest.kind === 'new' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  autoFocus
                  value={newName}
                  onChange={e => setNewName(e.target.value)}
                  placeholder={t('chat.taskPlan.newListName')}
                  data-testid="task-plan-new-name"
                  style={{
                    flex: 1, minWidth: 0, background: 'var(--bg-surface)',
                    border: `1px solid ${newName.trim() ? newColor : 'var(--border-subtle)'}`, borderRadius: 7,
                    padding: '7px 10px', fontSize: 12, color: 'var(--text-primary)', outline: 'none', fontFamily: 'inherit',
                  }}
                />
                <div role="radiogroup" aria-label={t('todo.lists.color')} style={{ display: 'flex', gap: 5 }}>
                  {CAT_COLORS.map(c => (
                    <button
                      key={c}
                      type="button"
                      role="radio"
                      aria-checked={newColor === c}
                      aria-label={c}
                      onClick={() => setNewColor(c)}
                      style={{
                        width: 16, height: 16, borderRadius: '50%', background: c, padding: 0, cursor: 'pointer',
                        border: newColor === c ? '2px solid var(--text-primary)' : '1px solid rgba(255,255,255,0.2)',
                        boxSizing: 'border-box',
                      }}
                    />
                  ))}
                </div>
              </div>
            )}

            {multiStep && (
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: 'var(--text-secondary)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={useGroups}
                  onChange={e => setUseGroups(e.target.checked)}
                  data-testid="task-plan-groups"
                  style={{ accentColor: 'var(--accent)', margin: 0 }}
                />
                {t('chat.taskPlan.steps')}
                <span style={{ color: 'var(--text-muted)' }}>· {t('chat.taskPlan.stepsHint')}</span>
              </label>
            )}
          </div>

          {/* ── The one button that writes ─────────────────────────────────── */}
          <PlanFooter overflow={overflow} failure={failure} ready={ready} count={count} onClose={onClose} t={t} />
        </form>
      </div>
    </div>,
    document.body,
  );
}

/** The overflow warning, the refusal, and the one button that writes. */
function PlanFooter({ overflow, failure, ready, count, onClose, t }: {
  overflow: number;
  failure: Extract<ImportResult, { ok: false }> | null;
  ready: boolean;
  count: number;
  onClose: () => void;
  t: TaskPlanDialogProps['t'];
}) {
  return (
    <div style={{ padding: '12px 20px 18px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      {overflow > 0 && (
        <div data-testid="task-plan-overflow" style={{ fontSize: 11, color: 'var(--accent-warning-text)', lineHeight: 1.4 }}>
          {t('chat.taskPlan.overflow', { max: MAX_PLAN_TASKS, n: overflow })}
        </div>
      )}
      {failure && (
        <div data-testid="task-plan-failure" style={{ fontSize: 11, color: 'var(--accent-danger)', lineHeight: 1.4 }}>
          {failure.error === 'CAP_REACHED' ? t('todo.assist.capRefused') : t('chat.taskPlan.failed', { error: failure.error })}
          {failure.error !== 'CAP_REACHED' && failure.lists.length > 0 && ` · ${failure.lists.join(', ')}`}
        </div>
      )}
      <div style={{ display: 'flex', gap: 8 }}>
        <button
          type="submit"
          disabled={!ready}
          data-testid="task-plan-create"
          style={{
            flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
            padding: '10px 14px', borderRadius: 9,
            background: ready ? 'rgba(0, 255, 136, 0.14)' : 'transparent',
            border: `1px solid ${ready ? 'var(--accent)' : 'var(--border-subtle)'}`,
            color: ready ? 'var(--accent)' : 'var(--text-muted)',
            fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase',
            fontFamily: 'var(--font-mono)', cursor: ready ? 'pointer' : 'default',
          }}
        >
          <Plus size={13} />
          {t('chat.taskPlan.create', { count })}
        </button>
        <button type="button" onClick={onClose} style={{
          background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
          fontSize: 11, fontFamily: 'var(--font-mono)', letterSpacing: '0.08em', textTransform: 'uppercase',
          padding: '10px 14px', borderRadius: 9, cursor: 'pointer',
        }}>
          {t('chat.taskPlan.cancel')}
        </button>
      </div>
    </div>
  );
}
