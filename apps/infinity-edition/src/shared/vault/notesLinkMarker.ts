// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * notesLinkMarker.ts — how a folder linked from the Notes widget is recognised,
 * and the repair of the links written before 2026-10-21.
 *
 * The Notes bind flow wrote `description: 'Sovereign Notes Folder (Linked)'`
 * and `customSpine: 'DOCUMENT'` on every folder it linked. Ingestion answers
 * from the watched folder BEFORE the classifier (customSpine, then the
 * description through the core's `analyzeDescriptionForSpine`), so every note
 * of a linked Obsidian vault was DOCUMENT forever, whatever the 1.9.1 rule
 * said (an outside tester, 21/10). Tony's call the same day: the widget stops
 * declaring a spine, its markdown follows the NOTE rule.
 *
 * 🚨 Removing `customSpine` alone is not enough: the old description contains
 *    « note », which the analyzer maps to RESEARCH_NOTE for the whole folder.
 *    The new marker names no spine (no keyword of the analyzer, and a space so
 *    it is never taken as a bare spine id); a test pins it against the analyzer.
 * 🚨 Only the pair the widget itself wrote is repaired (old description AND
 *    customSpine DOCUMENT): a folder a person re-declared keeps their choice.
 *
 * No imports: the renderer bundles this file (the selfHostedUrl lesson).
 */

/** What the Notes widget writes on a folder it links, from 2026-10-21. Names no spine. */
export const NOTES_LINK_MARKER = 'Sovereign Folder (Linked)';

/** What it wrote before: still recognised, never written again. */
export const NOTES_LINK_MARKER_LEGACY = 'Sovereign Notes Folder (Linked)';

/** True for a folder linked from the Notes widget, old or new marker. */
export function isNotesLinkDescription(description: unknown): boolean {
  return description === NOTES_LINK_MARKER || description === NOTES_LINK_MARKER_LEGACY;
}

/** A watched folder as the manifest holds it: only the two fields the repair reads. */
export interface LinkTargetLike {
  description?: string;
  customSpine?: string;
}

/**
 * The widget's own old declaration, rewritten: new marker, no customSpine.
 * Returns a NEW list and how many targets changed; a target a person
 * re-declared (another spine, or the old marker without DOCUMENT) is kept.
 */
export function repairNotesLinkTargets<T extends LinkTargetLike>(targets: readonly T[]): { targets: T[]; changed: number } {
  let changed = 0;
  const out = targets.map(t => {
    if (t?.description !== NOTES_LINK_MARKER_LEGACY) return t;
    if (String(t.customSpine ?? '').trim().toUpperCase() !== 'DOCUMENT') return t;
    changed++;
    const { customSpine: _dropped, ...rest } = t;
    return { ...rest, description: NOTES_LINK_MARKER } as T;
  });
  return { targets: out, changed };
}
