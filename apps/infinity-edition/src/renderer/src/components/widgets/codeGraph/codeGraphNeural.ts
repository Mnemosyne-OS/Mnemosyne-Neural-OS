// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * codeGraphNeural — the adapter from the Code graph's view to the neural map's
 * engine (doc 208 §5.12; engine: docs 26 and 37). House brick first: the
 * window paints with the map's own `drawSynapses` and `drawNodes`; only what
 * the map has no use for lives here (a label on EVERY node, the camera).
 *
 * The engine's nodes carry memory fields (`spineType`, `vaultId`,
 * `vectorDim`). For a code node:
 *  - `spineType` = its graphify group (`g:12`), which `groupColor` turns into a
 *    colour: one colour per group, the engine's `colorOf` hook;
 *  - `vaultId` / `vaultName` = its file; `vectorDim` = 'none' (no vector);
 *  - `id` = the view's stable number (the engine keys nodes by number).
 * A link graphify guessed (INFERRED, AMBIGUOUS) sets the engine's `dashed`.
 *
 * @module widgets/codeGraph/codeGraphNeural
 */
import type { GraphLink, GraphNode } from '../../neural/neuralTypes';
import type { ProjectedNode } from '../../neural/canvasGraphTypes';
import { isGuessed, type CodeGraphViewState, type ViewNode } from './codeGraphView';

/**
 * One colour per graphify group, cycled. Hex only: the engine appends an alpha
 * byte to the colour (`col + 'ee'`). Canvas colours cannot read CSS variables
 * per frame; the window's chrome uses the theme's variables.
 */
export const GROUP_COLORS = [
  '#4dd0e1', '#ffb300', '#ba68c8', '#66bb6a', '#ff7043', '#42a5f5',
  '#f06292', '#d4e157', '#26a69a', '#ab47bc', '#ffca28', '#8d6e63',
] as const;
const NO_GROUP_COLOR = '#90a4ae';

/** The engine's `spineType` for a graphify group. */
export function groupKey(community: number | null): string {
  return community === null ? 'g:none' : `g:${community}`;
}

/** A group's colour (the engine's `colorOf`). */
export function groupColor(key: string): string {
  const m = /^g:(\d+)$/.exec(key);
  if (!m) return NO_GROUP_COLOR;
  return GROUP_COLORS[Number(m[1]) % GROUP_COLORS.length] ?? NO_GROUP_COLOR;
}

/** Bigger for more connected nodes, never so big a label is hidden under it. */
export function nodeRadius(degree: number): number {
  return 4 + Math.min(9, Math.sqrt(Math.max(0, degree)));
}

function toGraphNode(v: ViewNode): GraphNode {
  return {
    id: v.num,
    label: v.node.label,
    spineType: groupKey(v.node.community),
    vectorDim: 'none',
    vaultId: v.node.file ?? '',
    vaultName: v.node.file ?? '',
    degree: v.node.degree,
    x: v.x, y: v.y, z: 0, vx: 0, vy: 0, vz: 0,
  };
}

/**
 * The view as the engine's nodes and links. `flowOffsets` keeps each link's
 * comet phase between two frames (keyed `source>target`).
 */
export function toNeural(state: CodeGraphViewState, flowOffsets: Map<string, number> = new Map()): { nodes: GraphNode[]; links: GraphLink[] } {
  const nodes = [...state.nodes.values()].map(toGraphNode);
  const links: GraphLink[] = [];
  for (const [key, l] of state.links) {
    const a = state.nodes.get(l.source);
    const b = state.nodes.get(l.target);
    if (!a || !b) continue;
    const guessed = isGuessed(l);
    links.push({
      source: a.num,
      target: b.num,
      // A found link reads stronger than a guessed one (the engine widens by weight).
      weight: guessed ? 0.35 : 0.75,
      flowOffset: flowOffsets.get(key) ?? 0,
      interVault: false,
      dashed: guessed,
    });
  }
  return { nodes, links };
}

/** Where the window looks: the world point at its centre, and the zoom. */
export interface Camera { x: number; y: number; zoom: number }

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 3;

/** The camera that fits every shown node in a `width` × `height` canvas. */
export function fitCamera(box: { minX: number; minY: number; maxX: number; maxY: number } | null, width: number, height: number): Camera {
  if (!box || width <= 0 || height <= 0) return { x: 0, y: 0, zoom: 1 };
  const margin = 90; // room for the labels at the edges
  const w = Math.max(1, box.maxX - box.minX + margin * 2);
  const h = Math.max(1, box.maxY - box.minY + margin * 2);
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.min(width / w, height / h, 1.4)));
  return { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2, zoom };
}

/** The engine's projected nodes for a flat camera (no depth: scale3 = 1). */
export function projectNodes(nodes: readonly GraphNode[], cam: Camera, width: number, height: number): ProjectedNode[] {
  return nodes.map((n) => ({
    n,
    sx: (n.x - cam.x) * cam.zoom + width / 2,
    sy: (n.y - cam.y) * cam.zoom + height / 2,
    sz: 0,
    scale3: 1,
    r3: nodeRadius(n.degree) * Math.max(0.6, Math.min(1.4, cam.zoom)),
  }));
}

/** The node under a canvas point, the nearest one within its radius plus a margin. */
export function hitTest(projected: readonly ProjectedNode[], x: number, y: number): ProjectedNode | null {
  let best: ProjectedNode | null = null;
  let bestD = Infinity;
  for (const p of projected) {
    const d = Math.hypot(p.sx - x, p.sy - y);
    if (d <= p.r3 + 6 && d < bestD) { best = p; bestD = d; }
  }
  return best;
}

/** Longest label drawn whole; a longer one ends in « … » (the panel shows it whole). */
export const LABEL_CHARS = 34;

/** A node's text: its name, then « +N » when N of its neighbours are not shown. */
export function labelText(label: string, hidden: number | null): string {
  const name = label.length > LABEL_CHARS ? `${label.slice(0, LABEL_CHARS - 1)}…` : label;
  return hidden && hidden > 0 ? `${name}  +${hidden}` : name;
}

/**
 * A readable label under EVERY shown node (the neural map's `drawHubLabels`
 * labels only its hubs: the right call for 10 000 memories, the wrong one for
 * the 80 nodes a person is reading here). `hiddenOf` maps a node number to its
 * neighbours not shown.
 */
export function drawNodeLabels(
  ctx: CanvasRenderingContext2D,
  projected: readonly ProjectedNode[],
  hiddenOf: ReadonlyMap<number, number | null>,
  color: string,
  selected: number | null,
): void {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const p of projected) {
    ctx.font = p.n.id === selected ? 'bold 12px system-ui, sans-serif' : '11px system-ui, sans-serif';
    ctx.fillStyle = color;
    ctx.fillText(labelText(p.n.label, hiddenOf.get(p.n.id) ?? null), p.sx, p.sy + p.r3 + 5);
  }
  ctx.restore();
}
