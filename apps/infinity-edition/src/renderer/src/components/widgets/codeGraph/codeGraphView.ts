// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * codeGraphView — what the Code graph window shows of a graphify graph
 * (doc 208 §5.12). Pure: no React, no canvas, no IPC.
 *
 * Readable first. graphify's own `graph.html` draws every node at once (3 761
 * on core-engine): a ball nobody can read. Here the view starts from ONE place
 * and grows only where the person clicks:
 *  - `startFromGods`: the most connected pieces, joined by their links;
 *  - `startFromNode`: one node (a search hit) and its direct neighbours;
 *  - `expandNode`: a click on a shown node adds ITS direct neighbours.
 * At most `MAX_NODES` are on screen. Every opened node knows how many of its
 * neighbours are not shown (`hidden`), so the window can say it instead of
 * pretending the graph ends there.
 *
 * Positions are computed here, deterministically: the same clicks always draw
 * the same picture, and a node already shown never moves when another opens.
 *
 * @module widgets/codeGraph/codeGraphView
 */

/** Nodes on screen at most. Past it an expansion adds nothing and says so. */
export const MAX_NODES = 80;

/** A node as the window holds it. */
export interface ViewNode {
  id: string;
  /** Stable number for the neural engine, which keys its nodes by number. */
  num: number;
  node: CodeGraphNode;
  x: number;
  y: number;
  /** True once its neighbours were asked for. */
  expanded: boolean;
  /** Its direct neighbours not on screen; null until it is opened (unknown, never 0). */
  hidden: number | null;
}

export interface CodeGraphViewState {
  nodes: Map<string, ViewNode>;
  /** `source>target` → link; one per pair. */
  links: Map<string, CodeGraphLink>;
  /** Next number handed to a node. */
  nextNum: number;
  /** Neighbours the cap kept off screen at the LAST expansion (0 = none). */
  capRefused: number;
}

export function emptyView(): CodeGraphViewState {
  return { nodes: new Map(), links: new Map(), nextNum: 1, capRefused: 0 };
}

const linkKey = (l: CodeGraphLink): string => `${l.source}>${l.target}`;

/** Most connected first, then by name: the same input gives the same order. */
function byDegreeThenLabel(a: CodeGraphNode, b: CodeGraphNode): number {
  return b.degree - a.degree || a.label.localeCompare(b.label) || a.id.localeCompare(b.id);
}

/** Spacing the layout keeps between two nodes, in world units (a label needs room). */
export const MIN_GAP = 74;

/** Points on a circle of `radius` around (cx, cy), from angle `from` over `span`. */
function arc(count: number, cx: number, cy: number, radius: number, from: number, span: number): Array<{ x: number; y: number }> {
  const full = span >= Math.PI * 2 - 1e-9;
  const step = count <= 1 ? 0 : span / (full ? count : count - 1);
  const start = count <= 1 ? from + span / 2 : from;
  return Array.from({ length: count }, (_, i) => ({
    x: cx + Math.cos(start + step * i) * radius,
    y: cy + Math.sin(start + step * i) * radius,
  }));
}

/**
 * Ring positions for `count` nodes around (cx, cy): rows of radius growing by
 * MIN_GAP, each row holding as many as its circumference fits. `span` < 2π is a
 * fan facing `facing` (radians), so a branch grows away from where it came from.
 */
export function ringLayout(count: number, cx: number, cy: number, facing: number, span: number, firstRadius: number): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  let radius = firstRadius;
  while (out.length < count) {
    const fits = Math.max(1, Math.floor((radius * span) / MIN_GAP));
    const take = Math.min(fits, count - out.length);
    out.push(...arc(take, cx, cy, radius, facing - span / 2, span));
    radius += MIN_GAP;
  }
  return out;
}

/**
 * Pushes the NEW nodes apart from every node closer than MIN_GAP; nodes
 * already shown never move. A fixed number of passes: deterministic.
 */
function settle(state: CodeGraphViewState, fresh: ReadonlySet<string>): void {
  const all = [...state.nodes.values()];
  for (let pass = 0; pass < 30; pass++) {
    let moved = false;
    for (const a of all) {
      if (!fresh.has(a.id)) continue;
      for (const b of all) {
        if (a === b) continue;
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const d = Math.hypot(dx, dy);
        if (d >= MIN_GAP) continue;
        // Two nodes on the same point part along a direction fixed by their numbers.
        const ux = d > 1e-6 ? dx / d : Math.cos(a.num);
        const uy = d > 1e-6 ? dy / d : Math.sin(a.num);
        const push = (MIN_GAP - d) / (fresh.has(b.id) ? 2 : 1);
        a.x += ux * push;
        a.y += uy * push;
        moved = true;
      }
    }
    if (!moved) break;
  }
}

function addNode(state: CodeGraphViewState, node: CodeGraphNode, x: number, y: number): ViewNode {
  const v: ViewNode = { id: node.id, num: state.nextNum++, node, x, y, expanded: false, hidden: null };
  state.nodes.set(node.id, v);
  return v;
}

/** Adds the links whose two ends are on screen; one per pair. */
function addLinks(state: CodeGraphViewState, links: readonly CodeGraphLink[]): void {
  for (const l of links) {
    if (!state.nodes.has(l.source) || !state.nodes.has(l.target)) continue;
    const reverse = `${l.target}>${l.source}`;
    if (state.links.has(reverse)) continue;
    state.links.set(linkKey(l), l);
  }
}

/** How many of `id`'s neighbours are on screen: the ends of its links. */
function shownNeighbours(state: CodeGraphViewState, id: string): number {
  let n = 0;
  for (const l of state.links.values()) if (l.source === id || l.target === id) n++;
  return n;
}

/** The god-node start: the central pieces on one circle, joined by their links. */
export function startFromGods(gods: readonly CodeGraphNode[], links: readonly CodeGraphLink[]): CodeGraphViewState {
  const state = emptyView();
  const sorted = [...gods].sort(byDegreeThenLabel).slice(0, MAX_NODES);
  const radius = Math.max(MIN_GAP * 2, (sorted.length * MIN_GAP) / (Math.PI * 2));
  const spots = sorted.length === 1 ? [{ x: 0, y: 0 }] : arc(sorted.length, 0, 0, radius, -Math.PI / 2, Math.PI * 2);
  sorted.forEach((n, i) => {
    const p = spots[i] ?? { x: 0, y: 0 };
    addNode(state, n, p.x, p.y);
  });
  addLinks(state, links);
  return state;
}

/** A search start: one node in the middle, its neighbours around it. */
export function startFromNode(center: CodeGraphNode, neighbors: readonly CodeGraphNode[], total: number, links: readonly CodeGraphLink[]): CodeGraphViewState {
  const state = emptyView();
  addNode(state, center, 0, 0);
  return expandNode(state, center.id, neighbors, total, links);
}

/**
 * Adds the neighbours of a shown node, most connected first, until MAX_NODES.
 * Returns a NEW state; the given one is not touched. Opening a node twice
 * changes nothing (the window does not even ask main again).
 */
export function expandNode(
  prev: CodeGraphViewState,
  id: string,
  neighbors: readonly CodeGraphNode[],
  total: number,
  links: readonly CodeGraphLink[],
  cap: number = MAX_NODES,
): CodeGraphViewState {
  const anchor = prev.nodes.get(id);
  if (!anchor || anchor.expanded) return prev;
  const state: CodeGraphViewState = {
    nodes: new Map([...prev.nodes].map(([k, v]) => [k, { ...v }])),
    links: new Map(prev.links),
    nextNum: prev.nextNum,
    capRefused: 0,
  };
  const at = state.nodes.get(id) as ViewNode;

  const incoming = [...neighbors].filter((n) => !state.nodes.has(n.id)).sort(byDegreeThenLabel);
  const room = Math.max(0, cap - state.nodes.size);
  const placed = incoming.slice(0, room);
  state.capRefused = incoming.length - placed.length;

  // The centre spreads all round; a branch fans out away from the middle.
  const fromCentre = Math.hypot(at.x, at.y) < 1;
  const facing = fromCentre ? -Math.PI / 2 : Math.atan2(at.y, at.x);
  const span = fromCentre ? Math.PI * 2 : (Math.PI * 4) / 3;
  const spots = ringLayout(placed.length, at.x, at.y, facing, span, MIN_GAP * 2);
  const fresh = new Set<string>();
  placed.forEach((n, i) => {
    const p = spots[i] ?? { x: at.x, y: at.y };
    fresh.add(addNode(state, n, p.x, p.y).id);
  });
  settle(state, fresh);
  addLinks(state, links);

  at.expanded = true;
  at.hidden = Math.max(0, total - shownNeighbours(state, id));
  return state;
}

/** Ids on screen, for main to join new neighbours to what is already drawn. */
export function visibleIds(state: CodeGraphViewState): string[] {
  return [...state.nodes.keys()];
}

/** A link is drawn dashed when graphify guessed it (INFERRED or AMBIGUOUS). */
export function isGuessed(l: CodeGraphLink): boolean {
  return l.confidence !== 'EXTRACTED';
}

/** The box that holds every shown node, for « fit to window ». Null when empty. */
export function bounds(state: CodeGraphViewState): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (state.nodes.size === 0) return null;
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const n of state.nodes.values()) {
    minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x);
    minY = Math.min(minY, n.y); maxY = Math.max(maxY, n.y);
  }
  return { minX, minY, maxX, maxY };
}

/**
 * The symbol label code.impact will be asked about, and what to say when there
 * is none: a file, a dependency or a comment has no call chain.
 */
export function nodeKind(n: CodeGraphNode): 'symbol' | 'file' | 'dependency' | 'note' {
  if (n.isFile) return 'file';
  if (n.external || n.fileType === 'concept') return 'dependency';
  if (n.fileType !== 'code') return 'note';
  return 'symbol';
}
