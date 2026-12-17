// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatOpsDialog — the changes she understood, in front of the human, BEFORE
 * any file moves.
 *
 * Sibling of TaskPlanDialog, and deliberately the same shape: the model
 * proposes, the person reads, one button writes, closing writes nothing. The
 * difference is that these changes can touch things that already exist, so two
 * rules are added here.
 *
 * 🚨 A destructive change is NOT pre-ticked. Deleting a task for good and
 * removing a list are the two irreversible lines this dialog can carry, and a
 * batch where everything is ticked is how one of them gets approved by someone
 * agreeing to the four above it.
 *
 * 🚨 The verdicts land NEXT TO the lines, and the dialog does not close itself.
 * An id can go stale between the draft and the press; a box that vanished on
 * "done" would be reporting a batch nobody checked.
 *
 * @module widgets/chat/ChatOpsDialog
 */
import { useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Wand2, Check, X, AlertTriangle, CalendarClock, ListTodo } from 'lucide-react';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import type { OpsPlanDraft, ProposedChange } from './chatOpsPlan';
import type { ApplyReport } from './chatOpsApply';

const DIALOG_Z = 9999;

export interface ChatOpsDialogProps {
  draft: OpsPlanDraft;
  /** What the person asked, shown so the dialog says what it is answering. */
  request: string | null;
  onApply: (changes: ProposedChange[]) => Promise<ApplyReport>;
  onClose: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

export default function ChatOpsDialog({ draft, request, onApply, onClose, t }: ChatOpsDialogProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  // Everything ticked EXCEPT what cannot be undone.
  const [picked, setPicked] = useState<Set<string>>(
    () => new Set(draft.changes.filter(c => !c.destructive).map(c => c.key)),
  );
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<ApplyReport | null>(null);

  useDismissOnOutside(true, onClose, [panelRef]);

  const chosen = useMemo(() => draft.changes.filter(c => picked.has(c.key)), [draft.changes, picked]);
  const done = report !== null;
  const ready = chosen.length > 0 && !busy && !done;

  const toggle = (key: string) => setPicked(prev => {
    const next = new Set(prev);
    if (!next.delete(key)) next.add(key);
    return next;
  });

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!ready) return;
    setBusy(true);
    const result = await onApply(chosen);
    setBusy(false);
    setReport(result);
  };

  const verdictOf = (key: string) => report?.lines.find(l => l.key === key);

  return createPortal(
    <div
      data-testid="chat-ops-backdrop"
      onPointerDown={e => e.stopPropagation()}
      style={{
        position: 'fixed', inset: 0, zIndex: DIALOG_Z,
        background: 'rgba(0, 0, 0, 0.5)', backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-label={t('chat.ops.title')}
        data-testid="chat-ops-dialog"
        style={{
          width: 'min(560px, calc(100vw - 32px))', maxHeight: 'calc(100vh - 48px)',
          boxSizing: 'border-box', display: 'flex', flexDirection: 'column',
          background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
          borderRadius: 14, boxShadow: 'var(--shadow-widget)',
          fontFamily: 'var(--font-family)', color: 'var(--text-primary)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '16px 20px 10px' }}>
          <span style={{ display: 'flex', color: 'var(--accent)' }}><Wand2 size={18} /></span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>{t('chat.ops.title')}</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {request ? `« ${request} »` : t('chat.ops.subtitle')}
            </div>
          </div>
          <button type="button" onClick={onClose} title={t('chat.ops.cancel')} aria-label={t('chat.ops.cancel')} style={iconBtn}>
            <X size={16} />
          </button>
        </div>

        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '4px 20px 8px', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {draft.changes.length === 0 && (
              <div data-testid="chat-ops-empty" style={{ fontSize: 12, color: 'var(--text-secondary)', padding: '12px 0', lineHeight: 1.5 }}>
                {t('chat.ops.empty')}
              </div>
            )}
            {draft.changes.map(change => (
              <ChangeRow key={change.key} change={change} on={picked.has(change.key)} verdict={verdictOf(change.key)} done={done} busy={busy} toggle={toggle} t={t} />
            ))}

            {/* A draft that quietly shrank reads as the model having understood
                less than it did. */}
            {draft.dropped > 0 && (
              <div data-testid="chat-ops-dropped" style={{ display: 'flex', gap: 6, alignItems: 'flex-start', fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.4, marginTop: 2 }}>
                <AlertTriangle size={12} style={{ marginTop: 1, flex: '0 0 auto' }} />
                {t('chat.ops.dropped', { n: draft.dropped })}
              </div>
            )}
          </div>

          <div style={{ padding: '12px 20px 18px', display: 'flex', flexDirection: 'column', gap: 8, borderTop: '1px solid var(--border-subtle)' }}>
            {done && (
              <div data-testid="chat-ops-summary" style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                {t('chat.ops.summary', { applied: report.applied, failed: report.failed })}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8 }}>
              {!done && (
                <button
                  type="submit"
                  disabled={!ready}
                  data-testid="chat-ops-apply"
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
                  <Check size={13} />
                  {busy ? t('chat.ops.applying') : t('chat.ops.apply', { count: chosen.length })}
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                data-testid="chat-ops-close"
                style={{
                  flex: done ? 1 : '0 0 auto',
                  background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
                  fontSize: 11, fontFamily: 'var(--font-mono)', letterSpacing: '0.08em', textTransform: 'uppercase',
                  padding: '10px 14px', borderRadius: 9, cursor: 'pointer',
                }}
              >
                {done ? t('chat.ops.close') : t('chat.ops.cancel')}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}

/** One proposed change: its tick, its verb and subject, and once applied, its verdict. */
function ChangeRow({ change, on, verdict, done, busy, toggle, t }: {
  change: ProposedChange;
  on: boolean;
  verdict: ApplyReport['lines'][number] | undefined;
  done: boolean;
  busy: boolean;
  toggle: (key: string) => void;
  t: ChatOpsDialogProps['t'];
}) {
  const calendar = change.kind === 'agendaOp' || change.kind === 'newEvent';
  return (
    <label
      data-testid="chat-ops-change"
      style={{
        display: 'flex', alignItems: 'flex-start', gap: 9, padding: '8px 10px',
        borderRadius: 9, cursor: done ? 'default' : 'pointer',
        background: 'var(--bg-surface)',
        border: `1px solid ${change.destructive ? 'var(--accent-danger)' : 'var(--border-subtle)'}`,
        opacity: done && !on ? 0.45 : 1,
      }}
    >
      <input
        type="checkbox"
        checked={on}
        disabled={done || busy}
        onChange={() => toggle(change.key)}
        data-testid={`chat-ops-pick-${change.key}`}
        style={{ accentColor: 'var(--accent)', margin: '2px 0 0' }}
      />
      <span style={{ display: 'flex', marginTop: 1, color: 'var(--text-muted)', flex: '0 0 auto' }}>
        {calendar ? <CalendarClock size={13} /> : <ListTodo size={13} />}
      </span>
      <span style={{ flex: 1, minWidth: 0, fontSize: 12, lineHeight: 1.45 }}>
        <span style={{ color: change.destructive ? 'var(--accent-danger)' : 'var(--accent)', fontWeight: 600 }}>
          {t(`chat.ops.verb.${change.verb}`)}
        </span>
        {' '}
        <span style={{ color: 'var(--text-primary)' }}>{change.subject}</span>
        {change.detail && (
          <span style={{ color: 'var(--text-secondary)' }}> · {change.detail}</span>
        )}
        {verdict && (
          <span
            data-testid="chat-ops-verdict"
            style={{
              display: 'block', marginTop: 3, fontSize: 11,
              fontFamily: 'var(--font-mono)',
              color: verdict.ok ? 'var(--accent)' : 'var(--accent-danger)',
            }}
          >
            {verdict.ok ? t('chat.ops.applied') : `${t('chat.ops.refused')} · ${verdict.error === 'CAP_REACHED' ? t('todo.assist.capRefused') : (verdict.error ?? '')}`}
            {/* What the file holds NOW, when the change renamed the
                thing it touched. The door reports it; showing the
                line's old wording alone would describe the state
                before the press. */}
            {verdict.subject && verdict.subject !== change.subject && ` · ${verdict.subject}`}
          </span>
        )}
      </span>
    </label>
  );
}

const iconBtn: CSSProperties = {
  background: 'transparent', border: 'none', padding: 4,
  color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', flex: '0 0 auto',
};
