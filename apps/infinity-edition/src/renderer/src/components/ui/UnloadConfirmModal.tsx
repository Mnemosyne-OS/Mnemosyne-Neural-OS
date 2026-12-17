// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * UnloadConfirmModal — "drop this engine?", and the box that stops it asking.
 *
 * The glyph row in the distant diagnostics view is a one-click unload, and one
 * click from across the board is easy to land by accident. The dialog names
 * WHAT is about to be dropped and what dropping costs, which is the only reason
 * this is a question at all: nothing is deleted and the engine reloads on its
 * next request, so the honest thing to say is "you will wait", not "are you
 * sure".
 *
 * The checkbox writes the preference only when the human CONFIRMS. Ticking it
 * and then cancelling means "not this one, and stop asking" — a reading nobody
 * intends, and one that would silently arm every future click from a dialog
 * that was dismissed.
 *
 * @module components/ui/UnloadConfirmModal
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

export interface UnloadConfirmModalProps {
  /** Human-readable name of what is about to be dropped. */
  what: string;
  onCancel: () => void;
  /** `skip` = the box was ticked; the caller persists it. */
  onConfirm: (skip: boolean) => void;
  t: (key: string) => string;
}

export default function UnloadConfirmModal({ what, onCancel, onConfirm, t }: UnloadConfirmModalProps) {
  const [skip, setSkip] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return createPortal(
    <div
      onClick={onCancel}
      style={{
        position: 'fixed', inset: 0, zIndex: 13600,
        background: 'rgba(8,8,12,0.55)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        animation: 'mnemoTipFade 160ms ease',
      }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          width: 'min(380px, 92vw)',
          background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
          borderRadius: 12, padding: '18px 18px 14px',
          boxShadow: 'var(--shadow-widget)', fontFamily: 'var(--font-family)',
        }}
      >
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
          {t('runtimeConfirm.title')}
        </div>
        <p style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '8px 0 0' }}>{what}</p>
        <p style={{ fontSize: 11, color: 'var(--text-muted)', margin: '6px 0 0', lineHeight: 1.5 }}>
          {t('runtimeConfirm.cost')}
        </p>

        <label style={{
          display: 'flex', alignItems: 'center', gap: 8, marginTop: 14,
          fontSize: 11.5, color: 'var(--text-secondary)', cursor: 'pointer', userSelect: 'none',
        }}>
          <input
            type="checkbox"
            checked={skip}
            onChange={e => setSkip(e.target.checked)}
            style={{ accentColor: 'var(--accent-success-text)', cursor: 'pointer' }}
          />
          {t('runtimeConfirm.dontAsk')}
        </label>

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
          <button onClick={onCancel} style={btnStyle}>{t('runtimeConfirm.cancel')}</button>
          <button
            onClick={() => onConfirm(skip)}
            style={{ ...btnStyle, borderColor: 'var(--widget-active-border)', color: 'var(--text-primary)' }}
          >
            {t('runtimeConfirm.confirm')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

const btnStyle: React.CSSProperties = {
  padding: '7px 14px', borderRadius: 8,
  background: 'transparent', border: '1px solid var(--border-subtle)',
  color: 'var(--text-secondary)', fontSize: 11.5,
  fontFamily: 'var(--font-family)', cursor: 'pointer',
};
