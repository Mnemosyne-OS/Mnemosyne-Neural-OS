// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SettingsConfirmDialog — the question a Settings page asks before a change
 * that loses more than one item: every shortcut back to its factory combo,
 * every window parked off screen pulled back onto it, the whole appearance
 * reset (2026-11-14, findings shortcuts-reset-no-confirm,
 * infinite-board-off-moves-windows, reset-all-button-unreadable).
 *
 * WHY one component: the Appearance page wrote its modal inline, and its
 * confirm button painted --accent-danger-text as its BACKGROUND and
 * --accent-danger-hover as its text, red on red in every theme (about 1.05:1
 * in the light one). The two other questions would have copied it. The house
 * danger trio (--accent-danger-bg / -border / -text, as GpuSection's banner)
 * lives here once.
 *
 * Shape of UnsavedChangesDialog: portaled to the body (Settings can live in
 * the transformed canvas plane, where `position: fixed` follows the plane),
 * Escape and a click on the veil cancel, the theme's variables only. Cancel
 * takes the focus: Enter on a question that destroys must keep. Escape goes
 * no further than the dialog (see the listener).
 *
 * Component only, no value export ([[fast-refresh-mixed-exports]]).
 *
 * @module settings/pages/appearance/SettingsConfirmDialog
 */
import { useEffect, useId, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';

interface Props {
  /** The dialog's name: the label of the control that opened it. */
  title: string;
  /** What the change does and what it loses, in one or two short sentences. */
  body: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

const button: CSSProperties = {
  padding: '8px 16px', borderRadius: 8, fontSize: 13, cursor: 'pointer', fontFamily: 'inherit',
};
const cancelButton: CSSProperties = {
  ...button,
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
};
const dangerButton: CSSProperties = {
  ...button,
  fontWeight: 600,
  background: 'var(--accent-danger-bg)', border: '1px solid var(--accent-danger-border)', color: 'var(--accent-danger-text)',
};

/**
 * The confirmation a Settings page asks before a change that is hard to undo.
 * The danger colours are written here once. Cancel has the focus.
 * Escape and a click on the veil cancel, and the Escape does not reach the board's own listener.
 */
export function SettingsConfirmDialog({ title, body, confirmLabel, cancelLabel, onConfirm, onCancel }: Props): JSX.Element {
  const titleId = useId();
  const bodyId = useId();

  // Escape means « keep »: the only answer that loses nothing (rule 10: the
  // listener leaves with the dialog). Capture phase, and the key stops here:
  // the board leaves its solo view on an Escape heard on window
  // (SpatialCanvas), registered earlier, so one Escape to keep closed the
  // question AND brought the whole board back (second pass, 2026-11-14).
  // LinkDialog keeps its Escape the same way.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onCancel]);

  return createPortal(
    <div
      onClick={onCancel}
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
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        onClick={e => e.stopPropagation()}
        style={{
          width: 'min(440px, calc(100vw - 32px))', boxSizing: 'border-box',
          background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', borderRadius: 12,
          padding: 20, boxShadow: 'var(--shadow-widget)', fontFamily: 'var(--font-family)',
          display: 'flex', flexDirection: 'column', gap: 14,
        }}
      >
        <h3 id={titleId} style={{ margin: 0, fontSize: 15, fontWeight: 600, color: 'var(--text-primary)' }}>{title}</h3>
        <p id={bodyId} style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: 'var(--text-secondary)' }}>{body}</p>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
          <button type="button" autoFocus onClick={onCancel} style={cancelButton}>{cancelLabel}</button>
          <button type="button" onClick={onConfirm} style={dangerButton}>{confirmLabel}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
