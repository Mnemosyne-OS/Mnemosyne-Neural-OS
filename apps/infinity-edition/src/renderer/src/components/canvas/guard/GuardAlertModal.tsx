// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GuardAlertModal — the full-screen alert Sentinel shows on a trigger
 * (doc 152 §5.3), and the same window the Settings « Test » button opens.
 *
 * Portalled to `document.body`, above everything the shell paints. Closing it
 * (the button or Escape) hides the window and leaves Sentinel armed: the
 * window speaks to whoever is in the room, and the person in the room is not
 * the one who decides whether the Guard stays on.
 *
 * @module components/canvas/guard/GuardAlertModal
 */
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../../i18n/useI18n';

export default function GuardAlertModal({ title, text, onClose }: {
  title: string;
  text: string;
  onClose: () => void;
}) {
  const { t } = useI18n();

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="guard-alert-title"
      data-testid="guard-alert"
      style={{
        position: 'fixed', inset: 0, zIndex: 2147483000,
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24,
        background: 'color-mix(in srgb, var(--accent-danger) 22%, var(--bg-void))',
        backdropFilter: 'blur(14px)',
      }}
    >
      <div style={{
        maxWidth: 720, width: '100%', textAlign: 'center',
        display: 'flex', flexDirection: 'column', gap: 18, alignItems: 'center',
        padding: '36px 28px', borderRadius: 18,
        background: 'var(--bg-panel)', border: '1px solid var(--accent-danger)',
        boxShadow: '0 0 60px color-mix(in srgb, var(--accent-danger) 45%, transparent)',
      }}>
        {title && (
          <h1 id="guard-alert-title" style={{ margin: 0, fontSize: 'clamp(28px, 6vw, 56px)', fontWeight: 700, color: 'var(--accent-danger)' }}>
            {title}
          </h1>
        )}
        {text && <p style={{ margin: 0, fontSize: 'clamp(16px, 2.6vw, 24px)', lineHeight: 1.4, color: 'var(--text-primary)' }}>{text}</p>}
        <button
          type="button"
          autoFocus
          onClick={onClose}
          style={{
            marginTop: 8, padding: '8px 22px', borderRadius: 8, fontSize: 14, cursor: 'pointer',
            background: 'var(--bg-surface)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)',
          }}
        >
          {t('guard.alert.close')}
        </button>
      </div>
    </div>,
    document.body,
  );
}
