// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * notesKanban — the board logic behind NoteKanbanView.
 *
 * A card's column is its EFFECTIVE spine: the human's frontmatter choice
 * when there is one, else what the engine classified the note as (read from
 * the vector topology, which carries spineType per chronicle), else the Auto
 * inbox. Dragging a card to a column pins the choice into the frontmatter;
 * dragging it to the Auto column removes the line and hands the note back to
 * the engine. The board must never hide a note: columns are the union of the
 * picker's types and every spine actually present.
 *
 * Pure module, no React — testable without a DOM.
 *
 * @module components/widgets/notes/notesKanban
 */

import { normalizeNotePath } from './notesResonance';

/** Column id for "no spine chosen, engine unknown" — never a real taxon. */
export const AUTO_COLUMN = '__AUTO__';

export interface KanbanCardMeta {
  path: string;
  name: string;
  /** The frontmatter spine — '' when the human never chose one. */
  chosenSpine: string;
  /** What the engine classified the note as — '' when memory has no entry. */
  engineSpine: string;
  tags: string[];
  summary: string;
  rawContent: string;
}

/** The column a card belongs to: choice > engine classification > Auto inbox. */
export function effectiveColumn(card: Pick<KanbanCardMeta, 'chosenSpine' | 'engineSpine'>): string {
  return card.chosenSpine || card.engineSpine || AUTO_COLUMN;
}

/** True when the card sits in its column by engine classification, not choice. */
export function isAutoClassified(card: Pick<KanbanCardMeta, 'chosenSpine' | 'engineSpine'>): boolean {
  return !card.chosenSpine && !!card.engineSpine;
}

/**
 * Normalized file path → the engine's spine, read from the topology nodes
 * (each chronicle carries the spineType memory gave it).
 */
export function engineSpineByPath(
  nodes: Array<{ filePath?: string; spineType?: string }>,
): Map<string, string> {
  const map = new Map<string, string>();
  for (const node of nodes) {
    if (!node.filePath || !node.spineType) continue;
    map.set(normalizeNotePath(node.filePath), node.spineType.toUpperCase());
  }
  return map;
}

/**
 * Column order: only columns that actually hold cards — an empty column is
 * noise, and the per-card select reaches every spine so no drop target that
 * matters is lost. The Auto inbox leads when populated (it is the "to sort"
 * pile and the unpin drop target); the rest follow busiest first, so no note
 * can be invisible just because its engine spine has no picker entry.
 */
export function buildColumns(cards: KanbanCardMeta[]): string[] {
  const counts = new Map<string, number>();
  for (const card of cards) {
    const col = effectiveColumn(card);
    counts.set(col, (counts.get(col) ?? 0) + 1);
  }
  const spines = [...counts.keys()]
    .filter(c => c !== AUTO_COLUMN)
    .sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || a.localeCompare(b));
  return counts.has(AUTO_COLUMN) ? [AUTO_COLUMN, ...spines] : spines;
}

/** Case-insensitive card filter on the title and the #tags. */
export function filterCards(cards: KanbanCardMeta[], query: string): KanbanCardMeta[] {
  const q = query.trim().toLowerCase();
  if (!q) return cards;
  const tagQuery = q.startsWith('#') ? q.slice(1) : null;
  return cards.filter(card => {
    if (tagQuery !== null) return card.tags.some(t => t.toLowerCase().includes(tagQuery));
    return card.name.toLowerCase().includes(q)
      || card.tags.some(t => t.toLowerCase().includes(q));
  });
}

/** A summary is what the human wrote — markup and frontmatter never reach it. */
export function kanbanSummary(body: string, maxChars = 80): string {
  const clean = body
    .replace(/<\/?[a-zA-Z][^>\n]{0,300}>/g, ' ')
    .replace(/[#*`[\]\r\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.length > maxChars ? `${clean.slice(0, maxChars).trim()}...` : clean;
}
