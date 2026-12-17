// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoDoneConfirmDialog — « mark this task as done? », asked before a tick.
 *
 * Anchored to the SCREEN like the pin offer: the tick can come from a widget
 * row, a pinned card or the alert rail. Enter answers yes, Escape no.
 *
 * 🚨 THE CHECKBOX BINDS TO ONE BUTTON. It says « don't ask again », so it is
 * read when YES is pressed and ignored on NO (same rule as the pin offer). The
 * line under it names where the choice is changed back.
 */
import { useEffect, useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import type { DoneQuestion } from './todoUndo';

/** Over the pin offer (9650), under the alert rail (9700). */
const CONFIRM_Z = 9660;

export interface TodoDoneConfirmDialogProps {
  question: DoneQuestion;
  onAnswer: (yes: boolean, remember: boolean) => void;
}

export default function TodoDoneConfirmDialog({ question, onAnswer }: TodoDoneConfirmDialogProps) {
  const { t } = useI18n();
  const [remember, setRemember] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A key aimed at a field elsewhere (a note being typed) is that field's:
      // Enter must not tick a task and swallow a newline.
      const el = e.target as HTMLElement | null;
      if (el && el !== document.body && !el.closest?.('[data-testid="todo-confirm-done"]')
        && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      if (e.key === 'Escape') { e.preventDefault(); onAnswer(false, false); }
      else if (e.key === 'Enter') { e.preventDefault(); onAnswer(true, remember); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onAnswer, remember]);

  const button: React.CSSProperties = {
    fontSize: 10, fontFamily: 'var(--font-mono)', letterSpacing: '0.08em',
    padding: '6px 12px', borderRadius: 7, cursor: 'pointer',
  };

  return (
    <div
      role="dialog"
      aria-label={t('todo.confirmDone.title')}
      data-testid="todo-confirm-done"
      className="todo-alert-in"
      style={{
        position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)',
        zIndex: CONFIRM_Z,
        width: 'min(380px, calc(100vw - 32px))',
        display: 'flex', flexDirection: 'column', gap: 10,
        padding: '12px 14px', borderRadius: 14,
        background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
        boxShadow: 'var(--shadow-widget)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
        <span style={{ display: 'flex', color: 'var(--accent)', marginTop: 1 }}>
          <CheckCircle2 size={18} strokeWidth={2} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{
            fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.14em',
            textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 3,
          }}>
            {t('todo.confirmDone.title')}
          </div>
          <div style={{ fontSize: 12, fontWeight: 600, lineHeight: 1.35, color: 'var(--text-primary)', wordBreak: 'break-word' }}>
            {question.text}
          </div>
        </div>
        <button
          type="button"
          onClick={() => onAnswer(false, false)}
          title={t('todo.confirmDone.no')}
          aria-label={t('todo.confirmDone.no')}
          style={{ background: 'transparent', border: 'none', padding: 2, color: 'var(--text-muted)', cursor: 'pointer', display: 'flex' }}
        >
          <X size={14} />
        </button>
      </div>

      <label style={{
        display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer',
        fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)',
      }}>
        <input
          type="checkbox"
          checked={remember}
          onChange={e => setRemember(e.target.checked)}
          data-testid="todo-confirm-done-remember"
          style={{ accentColor: 'var(--accent)', cursor: 'pointer', margin: 0 }}
        />
        {t('todo.confirmDone.dontAsk')}
      </label>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <button
          type="button"
          autoFocus
          data-testid="todo-confirm-done-yes"
          onClick={() => onAnswer(true, remember)}
          style={{
            ...button, flex: 1,
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
            background: 'color-mix(in srgb, var(--accent) 14%, transparent)',
            border: '1px solid var(--accent)', color: 'var(--accent)',
          }}
        >
          {t('todo.confirmDone.yes').toUpperCase()}
        </button>
        <button
          type="button"
          data-testid="todo-confirm-done-no"
          onClick={() => onAnswer(false, false)}
          style={{ ...button, background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}
        >
          {t('todo.confirmDone.no').toUpperCase()}
        </button>
      </div>

      <div style={{ fontSize: 9, lineHeight: 1.4, color: 'var(--text-muted)' }}>
        {t('todo.confirmDone.note')}
      </div>
    </div>
  );
}
