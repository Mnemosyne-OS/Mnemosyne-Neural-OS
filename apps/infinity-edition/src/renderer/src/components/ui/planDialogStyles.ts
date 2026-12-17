// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * planDialogStyles — the look the three « plan » dialogs share: the To-do's
 * TaskPlanDialog, and the recorder's PromisePlanDialog and
 * AppointmentPlanDialog (doc 96 §13, doc 153 §5, doc 154 lot 2).
 *
 * They were three copies of the same backdrop, panel, field, chip and icon
 * button, and a copy is a second answer that drifts the first time one of them
 * is fixed (the To-do's veil was still a hard-coded black). Styles only: the
 * three dialogs differ in what they edit, and their structure stays theirs.
 *
 * @module components/ui/planDialogStyles
 */
import type { CSSProperties } from 'react';

/** Over the app, like the vault dialog and the quick-add. */
export const PLAN_DIALOG_Z = 9999;

/** The veil: the theme's void colour, half-transparent. */
export const planBackdrop: CSSProperties = {
  position: 'fixed', inset: 0, zIndex: PLAN_DIALOG_Z,
  background: 'color-mix(in srgb, var(--bg-void) 55%, transparent)',
  backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center',
};

/** The dialog's own box. */
export const planPanel: CSSProperties = {
  width: 'min(560px, calc(100vw - 32px))', maxHeight: 'calc(100vh - 48px)', boxSizing: 'border-box',
  display: 'flex', flexDirection: 'column', background: 'var(--bg-panel)',
  border: '1px solid var(--border-subtle)', borderRadius: 14, boxShadow: 'var(--shadow-widget)',
  fontFamily: 'var(--font-family)', color: 'var(--text-primary)',
};

/** A text, date or time field. */
export const planField: CSSProperties = {
  flex: 1, minWidth: 0, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
  borderRadius: 7, padding: '7px 10px', fontSize: 12, color: 'var(--text-primary)', outline: 'none', fontFamily: 'inherit',
};

/** A bare icon button (close, remove). */
export const planIconBtn: CSSProperties = {
  background: 'transparent', border: 'none', padding: 4, color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', flex: '0 0 auto',
};

/** A small uppercase section label. */
export const planLabel: CSSProperties = {
  fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.14em',
  textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 600,
};

/** A pill that can be chosen (a list, a direction); `color` tints it when on. */
export function planChip(on: boolean, color = 'var(--accent)'): CSSProperties {
  return {
    display: 'flex', alignItems: 'center', gap: 6,
    padding: '5px 10px', borderRadius: 999,
    background: on ? `color-mix(in srgb, ${color} 18%, transparent)` : 'transparent',
    border: `1px solid ${on ? color : 'var(--border-subtle)'}`,
    color: on ? color : 'var(--text-secondary)',
    fontSize: 11, fontWeight: on ? 700 : 500, fontFamily: 'inherit', cursor: 'pointer',
  };
}

// ── Liquid glass (the house default for new surfaces, skill style-cartouche) ─

/** The green of what is CHOSEN: never the host's accent, which may be blue. */
export const CHOSEN_GREEN = 'var(--accent-success-text, var(--success))';

/** A glass button: translucent light, a shine on the top edge, never a solid fill. */
export const glassBtn: CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 9,
  fontSize: 12, fontFamily: 'inherit', cursor: 'pointer', color: 'var(--text-primary)',
  background: 'color-mix(in srgb, var(--text-primary) 7%, transparent)',
  border: '1px solid color-mix(in srgb, var(--text-primary) 16%, transparent)',
  backdropFilter: 'blur(16px) saturate(170%)',
  boxShadow: 'inset 0 1px 0 color-mix(in srgb, var(--text-primary) 18%, transparent)',
};

/** The main action: still glass, tinted green so it is found first. */
export const glassPrimary: CSSProperties = {
  ...glassBtn,
  background: `color-mix(in srgb, ${CHOSEN_GREEN} 24%, transparent)`,
  border: `1px solid color-mix(in srgb, ${CHOSEN_GREEN} 60%, transparent)`,
};
