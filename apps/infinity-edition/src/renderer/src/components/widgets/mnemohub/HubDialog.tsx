// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * HubDialog — the one dialog shell of MnemoHub: the scrim, the panel, Escape.
 *
 * Eight dialogs each hand-rolled the same two boxes and three of them their own
 * Escape listener. One shell now, with the two behaviours that really differ
 * kept as props instead of copies:
 *
 * - Escape cancels (doc 87 §7: Escape or Cancel), unless `canCancel` is false —
 *   a dialog mid-write must not drop the answer it is waiting for.
 * - A press on the scrim cancels ONLY where `dismissOnBackdrop` says so: the
 *   house rule for a portaled dialog is "never a click outside", and the older
 *   confirmations that did close that way keep doing so until someone decides.
 *
 * @module mnemohub/HubDialog
 */
import { useEffect, type CSSProperties, type ReactNode } from 'react';

interface HubDialogProps {
  /** Accessible name of the dialog. */
  label: string;
  onCancel: () => void;
  /** False while cancelling would lose work in flight (Escape then waits). */
  canCancel?: boolean;
  /** True only for the confirmations that already closed on a scrim press. */
  dismissOnBackdrop?: boolean;
  /** 'absolute' covers the widget; 'fixed' covers the window. */
  layer?: 'absolute' | 'fixed';
  zIndex?: number;
  /** Merged over the default panel box (width, border, gap…). */
  panelStyle?: CSSProperties;
  children: ReactNode;
}

const PANEL: CSSProperties = {
  width: '100%', maxWidth: '420px', maxHeight: '100%', boxSizing: 'border-box',
  display: 'flex', flexDirection: 'column', gap: '12px', padding: '20px',
  borderRadius: '16px', background: 'var(--bg-panel)',
  border: '1px solid var(--border-subtle)', boxShadow: 'var(--shadow-widget)',
};

export function HubDialog({
  label, onCancel, canCancel = true, dismissOnBackdrop = false,
  layer = 'absolute', zIndex = 130, panelStyle, children,
}: HubDialogProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && canCancel) onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel, canCancel]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onClick={dismissOnBackdrop ? () => { if (canCancel) onCancel(); } : undefined}
      style={{
        position: layer, inset: 0, zIndex, display: 'flex',
        alignItems: 'center', justifyContent: 'center', padding: '20px',
        background: 'var(--overlay-scrim, rgba(0, 0, 0, 0.55))', boxSizing: 'border-box',
      }}
    >
      <div onClick={dismissOnBackdrop ? e => e.stopPropagation() : undefined} style={{ ...PANEL, ...panelStyle }}>
        {children}
      </div>
    </div>
  );
}
