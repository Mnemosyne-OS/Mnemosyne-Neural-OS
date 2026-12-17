// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * neuralDrawerState — what the Neural Map's settings drawer remembers between
 * sessions: whether it was open, and which of its sections were unfolded.
 *
 * Pure `.ts` on purpose: the drawer component imports these, and a `.tsx` that
 * exports a component AND values breaks Fast Refresh for every importer.
 *
 * Storage is best-effort. A private window, cleared site data, or a browser
 * that throws on the accessor must all render the drawer correctly with the
 * defaults — and say so in the console rather than fail silently (rule 7).
 */

export const DRAWER_OPEN_KEY = 'mnemo:graph_drawer_open';
export const DRAWER_SECTIONS_KEY = 'mnemo:graph_drawer_sections';

/**
 * The drawer's own width, in px — lives here rather than in `NeuralDrawer.tsx`
 * itself: both that component and `NeuralGraphControls.tsx` (the toolbar that
 * slides left with the drawer) need the number, and a `.tsx` exporting a value
 * alongside its component is the Fast-Refresh trap this file's header warns
 * about. Kept as a plain constant, not a CSS var, because both callers need it
 * as a NUMBER (arithmetic on `right`/`translateX`), not a paintable string.
 */
export const DRAWER_WIDTH = 292;

/**
 * The sections, in the order the drawer stacks them.
 *
 * No `primes` fold: restored on 2026-09-04, judged on 2026-09-08 — « je les
 * avais remis pour voir et là ça ne fait rien sur le graphe, aucune incidence ».
 * The family and the seed only turn the azimuth around each figure's pole,
 * which the eye cannot tell apart. The values still exist in the settings hook
 * (a stored choice keeps driving the layout as before); only the fold is gone.
 * A stored `primes` entry in the fold list is dropped by `readOpenSections`.
 */
export const DRAWER_SECTION_KEYS = ['presets', 'density', 'geometry', 'motion', 'render', 'legend'] as const;
export type DrawerSectionKey = typeof DRAWER_SECTION_KEYS[number];

/** Unfolded on a first open: the figure and what the colours mean. */
const DEFAULT_OPEN_SECTIONS: ReadonlyArray<DrawerSectionKey> = ['geometry', 'legend'];

/** The subset of `window.localStorage` the drawer uses — injectable for tests. */
export interface DrawerStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function isSectionKey(v: unknown): v is DrawerSectionKey {
  return typeof v === 'string' && (DRAWER_SECTION_KEYS as ReadonlyArray<string>).includes(v);
}

/** Closed by default: the graph comes first, the knobs are one click away. */
export function readDrawerOpen(storage: DrawerStorage): boolean {
  try {
    return storage.getItem(DRAWER_OPEN_KEY) === 'true';
  } catch (err) {
    console.warn('[NeuralDrawer] could not read the open flag:', err);
    return false;
  }
}

export function writeDrawerOpen(storage: DrawerStorage, open: boolean): void {
  try {
    storage.setItem(DRAWER_OPEN_KEY, String(open));
  } catch (err) {
    console.warn('[NeuralDrawer] could not persist the open flag:', err);
  }
}

/**
 * Which sections are unfolded. Unknown names in storage are dropped (a section
 * renamed in code must not leave a ghost entry that can never be toggled), and
 * anything unreadable falls back to the defaults.
 */
export function readOpenSections(storage: DrawerStorage): Set<DrawerSectionKey> {
  try {
    const raw = storage.getItem(DRAWER_SECTIONS_KEY);
    if (raw === null) return new Set(DEFAULT_OPEN_SECTIONS);
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set(DEFAULT_OPEN_SECTIONS);
    return new Set(parsed.filter(isSectionKey));
  } catch (err) {
    console.warn('[NeuralDrawer] could not read the open sections:', err);
    return new Set(DEFAULT_OPEN_SECTIONS);
  }
}

export function writeOpenSections(storage: DrawerStorage, open: ReadonlySet<DrawerSectionKey>): void {
  try {
    storage.setItem(DRAWER_SECTIONS_KEY, JSON.stringify([...open]));
  } catch (err) {
    console.warn('[NeuralDrawer] could not persist the open sections:', err);
  }
}

/** A new set with `key` folded if it was unfolded, and unfolded otherwise. */
export function toggleSection(open: ReadonlySet<DrawerSectionKey>, key: DrawerSectionKey): Set<DrawerSectionKey> {
  const next = new Set(open);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}
