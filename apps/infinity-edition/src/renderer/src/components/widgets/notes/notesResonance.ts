// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * notesResonance — which other notes sit close to this one in vector space.
 *
 * The semantic topology comes back as nodes (chronicles, each carrying the file
 * it was ingested from) and weighted links between them. A note "resonates"
 * with another when a link joins a chronicle of one to a chronicle of the
 * other. Matching is done on the FILE PATH, because a note is a file here and
 * a chronicle is what memory made of it.
 *
 * Extracted from the workspace component so the rule can be tested: it was
 * unreachable behind a query that could never return anything (see
 * useNotesGraphData), and nothing said so.
 *
 * @module components/widgets/notes/notesResonance
 */

/** A topology node, reduced to what the resonance needs. */
export interface ResonanceNode {
  id: number | string;
  label?: string;
  filePath?: string;
}

export interface ResonanceLink {
  source: number | string;
  target: number | string;
  weight: number;
}

export interface ResonanceTopology {
  nodes: ResonanceNode[];
  links: ResonanceLink[];
}

export interface ResonanceMatch {
  path: string;
  title: string;
  /** 0-100, the link weight as a percentage. */
  score: number;
}

/** How many neighbours the panel shows. */
export const RESONANCE_LIMIT = 5;

/** Forward slashes, lower case — two spellings of one path must compare equal. */
export function normalizeNotePath(path: string): string {
  return path.replace(/\\/g, '/').toLowerCase();
}
const normalize = normalizeNotePath;

/**
 * True when the path names a real file a human can open. Chronicles also
 * mirror non-file sources under scheme'd pseudo-paths — `git:<hash>` commits,
 * `conversation-fact://<id>` atoms — and those must never appear on a NOTES
 * surface: there is nothing to open. A Windows drive (`C:`) is one letter
 * before the colon; a scheme is two or more.
 */
export function isNoteFilePath(path: string): boolean {
  return !/^[a-z][a-z0-9+.-]+:/i.test(path);
}

/** A readable name for a neighbour: its chronicle label, else its file name. */
function titleOf(node: ResonanceNode): string {
  if (node.label) return node.label;
  const name = (node.filePath ?? '').split(/[\\/]/).pop() ?? '';
  return name.replace(/\.md$/i, '') || 'Note';
}

/**
 * The notes closest to one note, strongest first.
 *
 * @param topology - Nodes and links as the neural map returns them
 * @param notePath - The open note's path
 * @returns At most RESONANCE_LIMIT neighbours, deduplicated by file
 */
export function resonanceFor(topology: ResonanceTopology, notePath: string): ResonanceMatch[] {
  if (!notePath || topology.links.length === 0) return [];
  const target = normalize(notePath);
  const byId = new Map<string, ResonanceNode>();
  for (const node of topology.nodes) byId.set(String(node.id), node);

  const matches: ResonanceMatch[] = [];
  for (const link of topology.links) {
    if (!link) continue;
    const src = byId.get(String(link.source));
    const tgt = byId.get(String(link.target));
    if (!src?.filePath || !tgt?.filePath) continue;
    // A git commit or a conversation atom is not a note — nothing to open.
    if (!isNoteFilePath(src.filePath) || !isNoteFilePath(tgt.filePath)) continue;

    // The neighbour is whichever end is NOT this note. A link between two
    // chronicles of the SAME file is not a neighbour, it is the note itself.
    const srcIsNote = normalize(src.filePath) === target;
    const tgtIsNote = normalize(tgt.filePath) === target;
    if (srcIsNote === tgtIsNote) continue;

    const other = srcIsNote ? tgt : src;
    matches.push({
      path: (other.filePath ?? '').replace(/\\/g, '/'),
      title: titleOf(other),
      score: Math.round(link.weight * 100),
    });
  }

  const best = new Map<string, ResonanceMatch>();
  for (const match of matches) {
    const seen = best.get(match.path);
    // The same pair of files can be linked through several chronicles: keep the
    // strongest, not the first one the scan happened to meet.
    if (!seen || match.score > seen.score) best.set(match.path, match);
  }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, RESONANCE_LIMIT);
}
