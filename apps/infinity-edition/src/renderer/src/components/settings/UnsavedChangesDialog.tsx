// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * UnsavedChangesDialog — « Enregistrer / Ne pas enregistrer / Annuler », asked
 * when someone leaves a Settings page that holds unsaved changes (doc 154 §8.1).
 *
 * Portaled to the body: Settings can live inside the transformed canvas plane,
 * and a dialog drawn there is painted at the board's zoom.
 *
 * Escape and a click outside mean « Annuler » (stay): the only choice that
 * loses nothing. While the save runs the three buttons are off, so a second
 * press cannot save twice or leave mid-save.
 *
 * @module settings/UnsavedChangesDialog
 */
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Loader2 } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';

interface Props {
  /** The page's save is running. */
  saving: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onCancel: () => void;
}

// Glass built from the theme's own text colour, so it reads on both themes
// (style-cartouche §1); the primary action is the same glass tinted green.
const glassBtn: React.CSSProperties = {
  background: 'color-mix(in srgb, var(--text-primary) 7%, transparent)',
  border: '1px solid color-mix(in srgb, var(--text-primary) 16%, transparent)',
  backdropFilter: 'blur(16px) saturate(170%)',
  color: 'var(--text-secondary)',
  borderRadius: 8, padding: '6px 12px', fontSize: 12, cursor: 'pointer',
  display: 'inline-flex', alignItems: 'center', gap: 6,
};
const primaryBtn: React.CSSProperties = {
  ...glassBtn,
  background: 'color-mix(in srgb, var(--accent-green) 22%, transparent)',
  border: '1px solid color-mix(in srgb, var(--accent-green) 60%, transparent)',
  color: 'var(--text-primary)',
};

/** The three-way question. */
export default function UnsavedChangesDialog({ saving, onSave, onDiscard, onCancel }: Props): JSX.Element {
  const { t } = useI18n();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // The dialog's key, even while the save runs (nobody leaves then).
      // Capture phase and stopped here: the board leaves its solo view on an
      // Escape heard on window (SpatialCanvas), and heard this one too
      // (second pass, 2026-11-14).
      e.preventDefault();
      e.stopPropagation();
      if (!saving) onCancel();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onCancel, saving]);

  return createPortal(
    <div
      data-testid="settings-leave-veil"
      onClick={() => { if (!saving) onCancel(); }}
      style={{
        position: 'fixed', inset: 0, zIndex: 13600,
        background: 'color-mix(in srgb, var(--bg-panel) 55%, transparent)',
        backdropFilter: 'blur(6px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-leave-title"
        data-testid="settings-leave-dialog"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(380px, calc(100vw - 32px))',
          background: 'color-mix(in srgb, var(--bg-panel) 82%, transparent)',
          border: '1px solid color-mix(in srgb, var(--text-primary) 14%, transparent)',
          backdropFilter: 'blur(20px) saturate(170%)',
          borderRadius: 14, padding: '18px 18px 14px',
          boxShadow: 'var(--shadow-widget)', fontFamily: 'var(--font-family)',
        }}
      >
        <div id="settings-leave-title" style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-primary)' }}>
          {t('settings.leave.title')}
        </div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap', marginTop: 18 }}>
          <button type="button" data-testid="settings-leave-cancel" disabled={saving} onClick={onCancel} style={glassBtn}>
            {t('settings.leave.cancel')}
          </button>
          <button type="button" data-testid="settings-leave-discard" disabled={saving} onClick={onDiscard} style={glassBtn}>
            {t('settings.leave.discard')}
          </button>
          <button type="button" data-testid="settings-leave-save" disabled={saving} onClick={onSave} style={primaryBtn} autoFocus>
            {saving ? <Loader2 size={12} className="mnemo-spin" /> : null}
            {t('settings.leave.save')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
