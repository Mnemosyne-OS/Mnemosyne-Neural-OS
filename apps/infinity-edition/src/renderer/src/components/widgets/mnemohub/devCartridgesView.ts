// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Shapes and styles shared by DevCartridgesSection and its pieces
 * (DevCartridgesParts): a linked folder as main reads it, the list's two views,
 * and the row, card and pill styles. No React components here (Fast Refresh).
 */
import type { CSSProperties } from 'react';

/** One linked dev folder, as main reads its manifest (`plugins:getLinkedDev`). */
export interface LinkedDev {
  path: string;
  id?: string;
  displayName?: string;
  version?: string;
  repository?: string;
  valid: boolean;
  error?: string;
}

/** Rows (one line per app, the project follow-up) or the larger cards. */
export type DevListView = 'rows' | 'cards';

/** One repository dry run: 'checking' while running, then a display string. */
export interface RepoCheck { state: 'checking' | 'ok' | 'error'; text: string }

/** A cartridge being unlinked that still owns memory: the question asked first. */
export interface PendingUnlink { cart: LinkedDev; chronicles: number; images?: number }

export const cardStyle: CSSProperties = {
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
  borderRadius: '8px', padding: '10px 12px', display: 'flex', alignItems: 'center', gap: '10px',
};

/** One segment of the cards/rows switch: the icon only, its name in the tooltip. */
export function viewBtn(on: boolean): CSSProperties {
  return {
    width: 26, height: 24, padding: 0, display: 'inline-grid', placeItems: 'center',
    background: on ? 'var(--active-bg)' : 'transparent', border: 'none',
    color: on ? 'var(--text-primary)' : 'var(--text-muted)', cursor: on ? 'default' : 'pointer', outline: 'none',
  };
}

/** A one-line app row: the state colour on the left edge, every fact on one line. */
export const rowStyle: CSSProperties = {
  display: 'flex', alignItems: 'center', gap: '6px 12px', flexWrap: 'wrap',
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '6px',
  padding: '5px 10px', minHeight: '38px', boxSizing: 'border-box',
};

export const pillStyle = (tone: string): CSSProperties => ({
  flexShrink: 0, fontSize: '0.66rem', fontWeight: 700, letterSpacing: '0.02em', padding: '2px 8px', borderRadius: '999px',
  color: tone, border: `1px solid ${tone}`, background: `color-mix(in srgb, ${tone} 14%, transparent)`, whiteSpace: 'nowrap',
});
