// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * neuralAtlas — the ATLAS layout: one plot per vault, laid side by side on one
 * unbounded board, every memory a dot at a place you can learn.
 *
 * Why it is not a topology and not a force layout:
 *
 * - The nineteen figures answer "what shape is my memory": they read beautifully
 *   and tell you nothing about WHERE a chronicle comes from (the Brain is the
 *   one exception, and it still hides a vault inside a lobe).
 * - Forces answer "what clusters": they also move every dot every time the
 *   population changes, so nothing can be learned by heart. Doc 37 already paid
 *   for that lesson — physics ran for ~20 s after any change and mashed every
 *   figure into the same blob.
 *
 * An atlas is for BROWSING, so its one promise is different: the same memory
 * sits at the same place, in its vault's plot, and the plot is where you left
 * it. Everything here is therefore a pure function of the population — no
 * randomness, no seed, no time, and no dependence on the order nodes arrive in
 * (they stream in batches of ten; the layout sorts before it places).
 *
 * ⚠️ The corollary is honest and worth knowing: while nodes are still STREAMING
 * the population grows, so plots grow and the shelf re-packs. Positions settle
 * when the stream ends, not before.
 */
import { normalizeSpineType } from '../../lib/spineColors';

/** The only fields the layout reads — a `GraphNode` satisfies it. */
export interface AtlasNodeInput {
  id: number;
  vaultId: string;
  vaultName: string;
  spineType: string;
  /** Length of the memory's text; absent when main could not read it. */
  chars?: number;
}

/**
 * How a vault's plot is drawn, and therefore how its dots are arranged.
 *
 * `rect` is a grid read left to right, which is what makes a band of one spine
 * type legible. `disc` is a sunflower (phyllotaxis): even density, no corner,
 * and the plots read as objects rather than as a spreadsheet. Neither is more
 * correct — this is the one setting here that is pure taste, which is why it is
 * a setting.
 */
export type AtlasPlotShape = 'rect' | 'disc';

/** A vault's plot on the board, in world units, top-left anchored. */
export interface AtlasPlot {
  /** How this plot is drawn. Its x/y/w/h stay its BOUNDING BOX either way. */
  shape: AtlasPlotShape;
  /** The vault's workspace id. `''` when the node carried none — never merged. */
  vaultId: string;
  /** What the plot is CALLED: the vault name, or `—` when nothing named it. */
  label: string;
  /** How many nodes of this population are in the plot. NOT the vault's size. */
  count: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Height of the title strip at the top of the plot — the click target. */
  headerH: number;
}

export interface AtlasRect { x: number; y: number; w: number; h: number }

export interface AtlasLayout {
  plots: AtlasPlot[];
  /** Node id → its world position. Only ids present in the input are in here. */
  positions: Map<number, { x: number; y: number }>;
  /** Node id → index into `plots`. */
  plotIndex: Map<number, number>;
  /** The bounding box of every plot — what "fit all" fits. */
  board: AtlasRect;
  /** Distance between two neighbouring dots, in world units. */
  cell: number;
}

export interface AtlasLayoutOptions {
  /** Rectangles (a grid) or discs (a sunflower). */
  shape?: AtlasPlotShape;
  /** World units between two neighbouring dots. */
  cell?: number;
  /** Inner margin of a plot. */
  pad?: number;
  /** Title strip height. */
  header?: number;
  /** Space between two plots. */
  gap?: number;
  /** Width/height the board aims for; screens are wider than tall. */
  aspect?: number;
}

const DEFAULTS = { shape: 'rect' as AtlasPlotShape, cell: 16, pad: 14, header: 26, gap: 44, aspect: 1.7 } as const;

/** A plot's label: what named it, or `—` when nothing did (absent ≠ empty). */
function plotLabel(vaultName: string, vaultId: string): string {
  const name = (vaultName ?? '').trim();
  if (name) return name;
  const id = (vaultId ?? '').trim();
  return id || '—';
}

/**
 * The golden angle. Successive multiples of it never repeat a direction, which
 * is why a sunflower packs evenly instead of forming spokes.
 */
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/**
 * Radius of the i-th dot of a sunflower of `n`, for a disc whose density matches
 * a grid of the same `cell`.
 *
 * With rho = c·√i the n-th dot sits at c·√n, so the disc's area is π·c²·n and the
 * area per dot is π·c². Matching a grid's cell² per dot gives c = cell/√π — the
 * two shapes then hold the same vault at the same density, and switching shape
 * does not silently change how big a vault looks.
 */
function sunflowerSpacing(cell: number): number {
  return cell / Math.sqrt(Math.PI);
}

/**
 * Splits a population on a minimum text length.
 *
 * 🎭 A memory whose length main could NOT read (`chars` absent) is KEPT. The
 * filter's promise is "hide the short ones", and hiding what nobody measured
 * would quietly delete real memories from a board whose whole job is saying
 * what is in there. Only a measured length can fail the test.
 */
export function filterBySize<T extends { chars?: number }>(
  nodes: ReadonlyArray<T>,
  minChars: number,
): { kept: T[]; hidden: number } {
  if (!Number.isFinite(minChars) || minChars <= 0) return { kept: [...nodes], hidden: 0 };
  const kept: T[] = [];
  let hidden = 0;
  for (const n of nodes) {
    if (typeof n.chars === 'number' && n.chars < minChars) hidden++;
    else kept.push(n);
  }
  return { kept, hidden };
}

/**
 * Drops the vaults the human turned off.
 *
 * 🚨 It runs BEFORE the layout, and that is the whole point. The frame already
 * refuses to paint a hidden vault, so the board looked right either way — but
 * with the plot still in the layout its rectangle stayed reserved, and the board
 * kept an empty hole where a vault used to be. "Hide this vault" means the space
 * comes back to the others.
 *
 * ⚠️ Hidden SPINES are deliberately not filtered here: hiding a kind of memory
 * is a lens over each plot (you see which cells were of that kind), not a vault
 * leaving the board.
 */
export function filterHiddenVaults<T extends { vaultId: string }>(
  nodes: ReadonlyArray<T>,
  hiddenVaults: ReadonlySet<string>,
): T[] {
  if (hiddenVaults.size === 0) return [...nodes];
  return nodes.filter(n => !hiddenVaults.has(n.vaultId));
}

/**
 * Drops the vaults the attention has muted (weight 0, set from the Pad).
 *
 * Same reason as `filterHiddenVaults`, from the other switch: the frame already
 * skipped a muted vault, but its plot stayed in the layout, so the board kept a
 * hole where it used to be. The key is the vault NAME, the one the attention
 * broadcast carries (the frame and projectNodes read it the same way); a vault
 * with no weight answers at 100.
 */
export function filterMutedVaults<T extends { vaultName: string }>(
  nodes: ReadonlyArray<T>,
  weights: Readonly<Record<string, number>>,
): T[] {
  if (Object.keys(weights).length === 0) return [...nodes];
  return nodes.filter(n => (weights[n.vaultName] ?? 100) !== 0);
}

/**
 * One shelf packing: plots left to right in the order given, wrapping when the
 * next one would pass `targetW`. Rows are as tall as their tallest plot.
 *
 * Exported for the layout only; the search above calls it once per candidate
 * width, which is why it allocates nothing but the boxes.
 */
function packShelf(
  measured: ReadonlyArray<{ w: number; h: number }>,
  gap: number,
  targetW: number,
): { boxes: AtlasRect[]; w: number; h: number } {
  const boxes: AtlasRect[] = [];
  let penX = 0;
  let penY = 0;
  let rowH = 0;
  let widest = 0;

  for (const m of measured) {
    if (penX > 0 && penX + m.w > targetW) {
      penX = 0;
      penY += rowH + gap;
      rowH = 0;
    }
    boxes.push({ x: penX, y: penY, w: m.w, h: m.h });
    penX += m.w + gap;
    rowH = Math.max(rowH, m.h);
    widest = Math.max(widest, penX - gap);
  }

  return { boxes, w: widest, h: penY + rowH };
}

/**
 * Groups the population by vault and places every dot.
 *
 * Ordering is fixed in three places, all of them tie-broken to the end so that
 * two calls on the same population cannot disagree:
 *   1. plots by node count descending, then by vault id ascending;
 *   2. inside a plot, by normalized spine type, then by id — so the same KIND of
 *      memory forms a readable band instead of being sprinkled;
 *   3. the shelf packs plots in that order, left to right, wrapping on width.
 */
export function layoutAtlas(
  nodes: ReadonlyArray<AtlasNodeInput>,
  options: AtlasLayoutOptions = {},
): AtlasLayout {
  const shape = options.shape ?? DEFAULTS.shape;
  const cell = options.cell ?? DEFAULTS.cell;
  const pad = options.pad ?? DEFAULTS.pad;
  const header = options.header ?? DEFAULTS.header;
  const gap = options.gap ?? DEFAULTS.gap;
  const aspect = options.aspect ?? DEFAULTS.aspect;

  const empty: AtlasLayout = {
    plots: [],
    positions: new Map(),
    plotIndex: new Map(),
    board: { x: 0, y: 0, w: 0, h: 0 },
    cell,
  };
  if (nodes.length === 0) return empty;

  const ordered = groupByVault(nodes);
  const spacing = sunflowerSpacing(cell);
  const measured = measurePlots(ordered, { shape, cell, pad, header, spacing });
  const boxes = chooseShelf(measured, gap, aspect);
  const { plots, positions, plotIndex } = placeDots(measured, boxes, { shape, cell, pad, header, spacing });
  return {
    plots,
    positions,
    plotIndex,
    board: boardOf(plots),
    cell,
  };
}

/** A vault's nodes, and what its plot is called. */
interface VaultGroup { label: string; nodes: AtlasNodeInput[] }

/** A plot measured: its vault, its nodes, its grid columns or disc radius, its size. */
interface MeasuredPlot { vaultId: string; label: string; nodes: AtlasNodeInput[]; cols: number; radius: number; w: number; h: number }

/** The settings the measure and the placing share. */
interface PlotGeometry { shape: AtlasPlotShape; cell: number; pad: number; header: number; spacing: number }

/** ── 1. group ── the nodes by vault, biggest vault first, ties by vault id. */
function groupByVault(nodes: ReadonlyArray<AtlasNodeInput>): Array<[string, VaultGroup]> {
  const groups = new Map<string, VaultGroup>();
  for (const n of nodes) {
    const key = n.vaultId ?? '';
    let g = groups.get(key);
    if (!g) {
      g = { label: plotLabel(n.vaultName, key), nodes: [] };
      groups.set(key, g);
    }
    g.nodes.push(n);
  }

  return [...groups.entries()].sort((a, b) =>
    b[1].nodes.length - a[1].nodes.length || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

/** ── 2. measure ── each plot's size, as a disc or as a grid. */
function measurePlots(ordered: Array<[string, VaultGroup]>, geo: PlotGeometry): MeasuredPlot[] {
  const { shape, cell, pad, header, spacing } = geo;
  return ordered.map(([vaultId, g]) => {
    const count = g.nodes.length;
    if (shape === 'disc') {
      // The last dot sits at spacing·√n; half a cell of air and the padding put
      // the outline clear of it.
      const radius = spacing * Math.sqrt(count) + cell * 0.5 + pad;
      return {
        vaultId,
        label: g.label,
        nodes: g.nodes,
        cols: 0,
        radius,
        w: radius * 2,
        h: header + radius * 2,
      };
    }
    // Slightly wider than square: a plot is read left to right like everything
    // else on the board, and a tall thin column packs badly on a shelf.
    const cols = Math.max(1, Math.ceil(Math.sqrt(count * 1.6)));
    const rows = Math.max(1, Math.ceil(count / cols));
    return {
      vaultId,
      label: g.label,
      nodes: g.nodes,
      cols,
      radius: 0,
      w: pad * 2 + cols * cell,
      h: header + pad * 2 + rows * cell,
    };
  });
}

/** ── 3. pack ── the shelf, at the width that reads best (see below). Returns each plot's box. */
function chooseShelf(measured: MeasuredPlot[], gap: number, aspect: number): AtlasRect[] {
  // A shelf needs a width to wrap at, and estimating it from the total area is
  // WRONG in the only way that shows: it assumes a perfect packing, so six equal
  // plots came out two per row and the board was taller than the screen it has
  // to fit (measured: 676 × 826 for a target aspect of 1.7). So the width is not
  // estimated, it is CHOSEN: every candidate is a real number of plots on the
  // first row, each one is packed for real, and the winner is the board whose
  // aspect is closest to the target. Thirty vaults is thirty cheap packings, and
  // the answer is exact instead of nearly right.
  const candidates: number[] = [];
  let run = 0;
  for (const m of measured) {
    run += m.w + gap;
    candidates.push(run);
  }

  let best: { boxes: AtlasRect[]; w: number; h: number; cost: number } | null = null;
  for (const targetW of candidates) {
    const packed = packShelf(measured, gap, targetW);
    // Compared in log space: a board twice too wide and one twice too tall are
    // equally wrong, which a plain difference of ratios does not say.
    const ratio = packed.h > 0 ? packed.w / packed.h : aspect;
    const cost = Math.abs(Math.log(Math.max(ratio, 1e-6)) - Math.log(aspect));
    if (!best || cost < best.cost) best = { ...packed, cost };
  }
  return best?.boxes ?? [];
}

/** Each plot at its box, and every dot of it at its place in the plot. */
function placeDots(
  measured: MeasuredPlot[],
  boxes: AtlasRect[],
  geo: PlotGeometry,
): { plots: AtlasPlot[]; positions: Map<number, { x: number; y: number }>; plotIndex: Map<number, number> } {
  const { shape, cell, pad, header, spacing } = geo;
  const plots: AtlasPlot[] = [];
  const positions = new Map<number, { x: number; y: number }>();
  const plotIndex = new Map<number, number>();

  measured.forEach((m, index) => {
    const box = boxes[index] ?? { x: 0, y: 0, w: m.w, h: m.h };
    const plot: AtlasPlot = {
      shape,
      vaultId: m.vaultId,
      label: m.label,
      count: m.nodes.length,
      x: box.x,
      y: box.y,
      w: m.w,
      h: m.h,
      headerH: header,
    };
    plots.push(plot);

    const inner = [...m.nodes].sort((a, b) => {
      const ta = normalizeSpineType(a.spineType);
      const tb = normalizeSpineType(b.spineType);
      if (ta !== tb) return ta < tb ? -1 : 1;
      return a.id - b.id;
    });

    // Same order in both shapes, so a vault's memories keep their kind together
    // either way: a grid reads it as a band, a sunflower as an arm of the spiral.
    inner.forEach((n, i) => {
      if (shape === 'disc') {
        const rho = spacing * Math.sqrt(i + 0.5);
        const theta = i * GOLDEN_ANGLE;
        positions.set(n.id, {
          x: plot.x + m.radius + rho * Math.cos(theta),
          y: plot.y + header + m.radius + rho * Math.sin(theta),
        });
      } else {
        const col = i % m.cols;
        const row = Math.floor(i / m.cols);
        positions.set(n.id, {
          x: plot.x + pad + (col + 0.5) * cell,
          y: plot.y + header + pad + (row + 0.5) * cell,
        });
      }
      plotIndex.set(n.id, index);
    });
  });
  return { plots, positions, plotIndex };
}

/** The bounding box of every plot. */
function boardOf(plots: AtlasPlot[]): AtlasRect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of plots) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x + p.w);
    maxY = Math.max(maxY, p.y + p.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/**
 * The camera that puts `rect` inside a `viewW`×`viewH` canvas.
 *
 * 🎭 A rect nobody could measure (zero or negative extent) gets scale 1 and is
 * centred — never a division that returns Infinity and paints the board at a
 * scale no one chose.
 */
export function fitRect(
  rect: AtlasRect,
  viewW: number,
  viewH: number,
  opts: { pad?: number; maxScale?: number } = {},
): { x: number; y: number; scale: number } {
  const pad = opts.pad ?? 40;
  const maxScale = opts.maxScale ?? 2;
  const w = rect.w > 0 ? rect.w : 0;
  const h = rect.h > 0 ? rect.h : 0;
  const usableW = Math.max(1, viewW - pad * 2);
  const usableH = Math.max(1, viewH - pad * 2);
  const scale = w > 0 && h > 0
    ? Math.max(0.02, Math.min(usableW / w, usableH / h, maxScale))
    : 1;
  return {
    scale,
    x: viewW / 2 - scale * (rect.x + w / 2),
    y: viewH / 2 - scale * (rect.y + h / 2),
  };
}

/**
 * Which plot a world point is in, and whether it landed on the title strip.
 *
 * The strip is the one place a click means "show me this vault": inside the
 * plot body a click belongs to the dots.
 */
export function plotAt(
  plots: ReadonlyArray<AtlasPlot>,
  worldX: number,
  worldY: number,
): { plot: AtlasPlot; index: number; onHeader: boolean } | null {
  for (let i = 0; i < plots.length; i++) {
    const p = plots[i];
    if (!p) continue;
    if (worldX < p.x || worldX > p.x + p.w || worldY < p.y || worldY > p.y + p.h) continue;
    return { plot: p, index: i, onHeader: worldY <= p.y + p.headerH };
  }
  return null;
}

/** A plot's rect — what "fit this vault" fits. */
export function plotRect(plot: AtlasPlot): AtlasRect {
  return { x: plot.x, y: plot.y, w: plot.w, h: plot.h };
}

/**
 * How many links each node carries in THIS population.
 *
 * `GraphNode.degree` is stamped at load from the degree map of whatever links
 * the first return carried — and links stream in AFTER the nodes, so it is
 * mostly zero when the atlas first draws. The dots' size would then say
 * "nothing is connected" about a graph full of synapses.
 */
export function degreesOf(
  links: ReadonlyArray<{ source: number; target: number }>,
): Map<number, number> {
  const deg = new Map<number, number>();
  for (const l of links) {
    deg.set(l.source, (deg.get(l.source) ?? 0) + 1);
    deg.set(l.target, (deg.get(l.target) ?? 0) + 1);
  }
  return deg;
}
