// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * api/shared.styles.ts — Shared style constants for API settings sub-components.
 * Using CSS custom properties so all styles adapt to the active theme automatically.
 */
import type React from 'react';

/** Full-width text input — e.g. API key fields. */
export const inputStyle: React.CSSProperties = {
  width: '100%',
  background: 'var(--bg-input)',
  border: '1px solid var(--border-subtle)',
  borderRadius: '8px',
  padding: '9px 12px',
  color: 'var(--text-primary)',
  fontSize: '13px',
  outline: 'none',
  boxSizing: 'border-box',
};

/** Full-width secondary action button — e.g. Download / Cancel. */
export const dlBtnStyle: React.CSSProperties = {
  width: '100%',
  padding: '8px 12px',
  borderRadius: '7px',
  fontSize: '12px',
  cursor: 'pointer',
  background: 'var(--bg-surface)',
  border: '1px solid var(--border-subtle)',
  color: 'var(--text-secondary)',
  transition: 'all 150ms ease-out',
  textAlign: 'center' as const,
};

/**
 * Full-width PRIMARY action — the one thing a row is waiting for.
 *
 * `dlBtnStyle` is the secondary look: same surface and same border as the model
 * cards around it, so under a selected model the Download button read as one more
 * card in the list (field report 2026-09-26: « fais un vrai bouton », and a
 * download was started without the person seeing where the control was). A model
 * that is not on disk cannot answer anything, so fetching it is the primary action
 * of that state and has to look like one: filled, accent-coloured, heavier text.
 */
export const dlPrimaryBtnStyle: React.CSSProperties = {
  width: '100%',
  padding: '10px 14px',
  borderRadius: '8px',
  fontSize: '13px',
  fontWeight: 600,
  cursor: 'pointer',
  background: 'var(--accent-info-bg)',
  border: '1px solid var(--accent-info-border)',
  color: 'var(--accent-info-text)',
  transition: 'all 150ms ease-out',
  textAlign: 'center' as const,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '8px',
};
