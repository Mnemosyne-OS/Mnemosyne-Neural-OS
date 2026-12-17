// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * settingsLayout — the VALUES the tabbed settings pages share (Voice, Images,
 * Appearance…, 2026-10-22): the card grid and the remembered tab.
 *
 * Values only, no component: a component file that also exports values is a
 * Fast Refresh boundary ([[fast-refresh-mixed-exports]]). The components are
 * SettingsCard.tsx and SettingsTabs.tsx.
 *
 * @module settings/settingsLayout
 */
import type { CSSProperties } from 'react';

/**
 * The cards of one page or tab: side by side as soon as two fit in the
 * 1 400 px settings column, one column on a narrow window.
 */
export const settingsCardGrid: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 440px), 1fr))',
  gap: 16,
  alignItems: 'start',
};

/**
 * The line under a setting's name that says what it does or how far it got
 * (a switch's effect, a tool's purpose, a download's progress). It is read
 * before deciding, so it takes the Settings secondary size and colour, never
 * the 10 to 10.5 px muted grey each page used to pick for itself
 * (2026-11-14, settings-toggle-10px). Spread it, then add the margins.
 */
export const settingsSub: CSSProperties = {
  fontSize: 12,
  color: 'var(--text-secondary)',
  lineHeight: 1.45,
};

/** The tab last opened on a page, a per-viewer convenience: lost storage opens the first. */
export function readSettingsTab<T extends string>(key: string, tabs: readonly T[]): T {
  const first = tabs[0] as T;
  try {
    const v = localStorage.getItem(key);
    return (tabs as readonly string[]).includes(v ?? '') ? (v as T) : first;
  } catch (err) {
    console.warn(`[settings] could not read the last tab (${key}):`, err);
    return first;
  }
}

/** Remember the tab a person opened; a refused write is logged and the next visit opens the first tab. */
export function writeSettingsTab(key: string, tab: string): void {
  try { localStorage.setItem(key, tab); }
  catch (err) { console.warn(`[settings] could not remember the tab (${key}):`, err); }
}
