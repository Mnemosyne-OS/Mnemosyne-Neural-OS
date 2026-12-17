// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * notesMindmap — the whole-corpus mind map behind NoteMindmapView.
 *
 * Two kinds of connection, merged into one graph:
 * - SEMANTIC: the vector topology's links, resolved chronicle→file exactly
 *   like the resonance panel (a note is a file; a chronicle is what memory
 *   made of it). Strongest link per file pair wins.
 * - WIKI: the [[wiki-link]] backlinks the human wrote. A deliberate link
 *   outranks a computed similarity, so wiki (and both) sort before semantic.
 *
 * The layout is radial and DETERMINISTIC — center, ring of direct neighbours,
 * ring of their neighbours — never force-directed: the point is a map you can
 * re-read, not a hairball that reshuffles on every open.
 *
 * Pure module, no React: everything here is testable without a DOM.
 *
 * @module components/widgets/notes/notesMindmap
 */

import { isNoteFilePath, normalizeNotePath, type ResonanceTopology } from './notesResonance';

export type MindmapEdgeKind = 'semantic' | 'wiki' | 'both';

export interface MindmapNeighbor {
  path: string;
  kind: MindmapEdgeKind;
  /** Semantic cosine 0..1; a pure wiki link carries 1 (a human said so). */
  weight: number;
}

export interface MindmapAdjacency {
  /** Normalized path → neighbours, strongest/most deliberate first. */
  neighbors: Map<string, MindmapNeighbor[]>;
  /** Normalized path → display path (original casing/slashes preserved). */
  displayPaths: Map<string, string>;
}

export interface MindmapPlacedNode {
  path: string;
  title: string;
  ring: 0 | 1 | 2;
  x: number;
  y: number;
}

export interface MindmapPlacedEdge {
  from: string;
  to: string;
  kind: MindmapEdgeKind;
  weight: number;
}

export interface MindmapLayout {
  nodes: MindmapPlacedNode[];
  edges: MindmapPlacedEdge[];
}

/** A readable name for a node: its file name without the extension. */
export function mindmapTitleOf(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? '';
  return name.replace(/\.(md|mdx|txt)$/i, '') || 'Note';
}

const kindRank: Record<MindmapEdgeKind, number> = { both: 0, wiki: 1, semantic: 2 };

function mergeKind(a: MindmapEdgeKind | undefined, b: MindmapEdgeKind): MindmapEdgeKind {
  if (!a) return b;
  if (a === b) return a;
  return 'both';
}

/**
 * Builds the note-to-note graph from the vector topology and the wiki
 * backlinks map.
 *
 * @param topology - Nodes and links as the neural map returns them
 * @param backlinksMap - lowercased wiki-link target title → source note paths
 * @param titleToPath - lowercased note title (file name, no extension) → path
 */
export function buildMindmapAdjacency(
  topology: ResonanceTopology,
  backlinksMap: Record<string, string[]>,
  titleToPath: Record<string, string>,
): MindmapAdjacency {
  const displayPaths = new Map<string, string>();
  const remember = (raw: string): string => {
    const norm = normalizeNotePath(raw);
    if (!displayPaths.has(norm)) displayPaths.set(norm, raw.replace(/\\/g, '/'));
    return norm;
  };

  // pairKey → { kind, weight } with the strongest semantic link kept.
  const pairs = new Map<string, { a: string; b: string; kind: MindmapEdgeKind; weight: number }>();
  const addPair = (rawA: string, rawB: string, kind: MindmapEdgeKind, weight: number): void => {
    const a = remember(rawA);
    const b = remember(rawB);
    if (a === b) return; // two chronicles of one file are the file itself
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    const seen = pairs.get(key);
    if (!seen) {
      pairs.set(key, { a, b, kind, weight });
      return;
    }
    seen.kind = mergeKind(seen.kind, kind);
    seen.weight = Math.max(seen.weight, weight);
  };

  const byId = new Map<string, string>();
  for (const node of topology.nodes) {
    // Scheme'd pseudo-paths (git:<hash>, conversation-fact://…) are not notes.
    if (node.filePath && isNoteFilePath(node.filePath)) byId.set(String(node.id), node.filePath);
  }
  for (const link of topology.links) {
    if (!link) continue;
    const src = byId.get(String(link.source));
    const tgt = byId.get(String(link.target));
    if (!src || !tgt) continue;
    addPair(src, tgt, 'semantic', Math.max(0, Math.min(1, link.weight)));
  }

  for (const [targetTitle, sources] of Object.entries(backlinksMap)) {
    const targetPath = titleToPath[targetTitle];
    if (!targetPath) continue; // link to a note that does not exist (yet)
    for (const source of sources) addPair(source, targetPath, 'wiki', 1);
  }

  const neighbors = new Map<string, MindmapNeighbor[]>();
  const push = (from: string, to: string, kind: MindmapEdgeKind, weight: number): void => {
    let list = neighbors.get(from);
    if (!list) { list = []; neighbors.set(from, list); }
    list.push({ path: to, kind, weight });
  };
  for (const { a, b, kind, weight } of pairs.values()) {
    push(a, b, kind, weight);
    push(b, a, kind, weight);
  }
  for (const list of neighbors.values()) {
    list.sort((x, y) => kindRank[x.kind] - kindRank[y.kind] || y.weight - x.weight);
  }

  return { neighbors, displayPaths };
}

/** The most connected note — the default center when no note is open. */
export function mindmapHub(adj: MindmapAdjacency): string | null {
  let best: string | null = null;
  let bestCount = 0;
  for (const [path, list] of adj.neighbors.entries()) {
    if (list.length > bestCount) { best = path; bestCount = list.length; }
  }
  return best;
}

export interface MindmapLayoutOptions {
  ring1Cap?: number;
  ring2PerNode?: number;
  ring2Cap?: number;
  r1?: number;
  r2?: number;
  crossEdgeCap?: number;
}

/**
 * Radial two-ring layout around a center note. Deterministic: same graph,
 * same map. Ring 1 = the center's direct neighbours (capped, strongest
 * first); ring 2 = their neighbours, each fanned inside its parent's angular
 * sector. Cross-links between placed nodes are added last, capped, so the
 * structure stays readable.
 */
export function layoutMindmap(
  centerPath: string,
  adj: MindmapAdjacency,
  opts: MindmapLayoutOptions = {},
): MindmapLayout {
  const ring1Cap = opts.ring1Cap ?? 12;
  const ring2PerNode = opts.ring2PerNode ?? 4;
  const ring2Cap = opts.ring2Cap ?? 36;
  const r1 = opts.r1 ?? 175;
  const r2 = opts.r2 ?? 330;
  const crossEdgeCap = opts.crossEdgeCap ?? 60;

  const center = normalizeNotePath(centerPath);
  const display = (norm: string): string => adj.displayPaths.get(norm) ?? norm;

  const nodes: MindmapPlacedNode[] = [{
    path: display(center), title: mindmapTitleOf(display(center)), ring: 0, x: 0, y: 0,
  }];
  const edges: MindmapPlacedEdge[] = [];
  const placed = new Set<string>([center]);
  const angleOf = new Map<string, number>();

  const ring1 = (adj.neighbors.get(center) ?? []).slice(0, ring1Cap);
  ring1.forEach((n, i) => {
    const theta = -Math.PI / 2 + (i * 2 * Math.PI) / Math.max(ring1.length, 1);
    placed.add(n.path);
    angleOf.set(n.path, theta);
    nodes.push({
      path: display(n.path), title: mindmapTitleOf(display(n.path)), ring: 1,
      x: Math.cos(theta) * r1, y: Math.sin(theta) * r1,
    });
    edges.push({ from: display(center), to: display(n.path), kind: n.kind, weight: n.weight });
  });

  let ring2Count = 0;
  const sector = ring1.length > 0 ? (Math.PI / ring1.length) * 0.75 : 0;
  for (const parent of ring1) {
    if (ring2Count >= ring2Cap) break;
    const theta = angleOf.get(parent.path) ?? 0;
    const children = (adj.neighbors.get(parent.path) ?? [])
      .filter(c => !placed.has(c.path))
      .slice(0, Math.min(ring2PerNode, ring2Cap - ring2Count));
    children.forEach((child, k) => {
      const spread = children.length > 1
        ? theta - sector + (k * 2 * sector) / (children.length - 1)
        : theta;
      placed.add(child.path);
      nodes.push({
        path: display(child.path), title: mindmapTitleOf(display(child.path)), ring: 2,
        x: Math.cos(spread) * r2, y: Math.sin(spread) * r2,
      });
      edges.push({ from: display(parent.path), to: display(child.path), kind: child.kind, weight: child.weight });
      ring2Count++;
    });
  }

  // Faint cross-links between nodes already on the map — the texture of the
  // corpus, capped so it never becomes the drawing.
  const drawn = new Set(edges.map(e => {
    const a = normalizeNotePath(e.from); const b = normalizeNotePath(e.to);
    return a < b ? `${a}|${b}` : `${b}|${a}`;
  }));
  let cross = 0;
  outer: for (const norm of placed) {
    for (const n of adj.neighbors.get(norm) ?? []) {
      if (!placed.has(n.path)) continue;
      const key = norm < n.path ? `${norm}|${n.path}` : `${n.path}|${norm}`;
      if (drawn.has(key)) continue;
      drawn.add(key);
      edges.push({ from: display(norm), to: display(n.path), kind: n.kind, weight: n.weight });
      if (++cross >= crossEdgeCap) break outer;
    }
  }

  return { nodes, edges };
}
