// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * notesNeuralMap — the constellation of the WHOLE notes corpus.
 *
 * One dot per note file (chunks of one file collapse into one node), grouped
 * by spine: each spine family owns an angular sector sized by its population,
 * and nodes fill their sector with a golden-ratio low-discrepancy spread —
 * hubs (most connected) toward the center. Deterministic and NEVER
 * force-directed: the same corpus always draws the same sky, so the map can
 * be re-read, not re-learned.
 *
 * Pure module, no React — testable without a DOM.
 *
 * @module components/widgets/notes/notesNeuralMap
 */

import { isNoteFilePath, normalizeNotePath } from './notesResonance';
import { mindmapTitleOf } from './notesMindmap';

export interface ConstellationNode {
  path: string;
  title: string;
  spine: string;
  x: number;
  y: number;
  /** Number of distinct neighbour files. */
  degree: number;
}

export interface ConstellationLink {
  /** Indices into the nodes array. */
  a: number;
  b: number;
  weight: number;
}

export interface ConstellationSpine {
  spine: string;
  count: number;
}

export interface Constellation {
  nodes: ConstellationNode[];
  links: ConstellationLink[];
  /** Every spine present BEFORE hiding — the legend never loses a chip. */
  spines: ConstellationSpine[];
}

export interface ConstellationOptions {
  hiddenSpines?: ReadonlySet<string>;
  rMin?: number;
  rMax?: number;
  maxLinks?: number;
}

const GOLDEN_FRACTION = 0.618033988749895;

interface TopologyLike {
  nodes: Array<{ id: number | string; filePath?: string; spineType?: string }>;
  links: Array<{ source: number | string; target: number | string; weight: number }>;
}

/**
 * Builds the constellation from the scoped topology. Chronicle→file collapse,
 * strongest link per file pair, sector per spine, golden-ratio fill.
 */
export function buildConstellation(topology: TopologyLike, opts: ConstellationOptions = {}): Constellation {
  const hidden = opts.hiddenSpines ?? new Set<string>();
  const rMin = opts.rMin ?? 70;
  const rMax = opts.rMax ?? 340;
  const maxLinks = opts.maxLinks ?? 400;

  const { files, byId } = collectFiles(topology);
  const pairs = pairFiles(topology, byId, files);
  const spines = spinePopulation(files);

  // Sector per VISIBLE spine, width proportional to its visible population.
  const visibleSpines = spines.filter(s => !hidden.has(s.spine));
  const { nodes, indexByKey } = placeStars(files, visibleSpines, rMin, rMax);
  const links = linksBetween(pairs, indexByKey);

  return { nodes, links: links.slice(0, maxLinks), spines };
}

/** One file = one node; the first chronicle met names its spine. */
interface FileEntry { path: string; spine: string; degree: number }

/** File-level pair, strongest chunk link kept. */
interface FilePair { a: string; b: string; weight: number }

/** One entry per note file (by normalized path), and which file each chronicle id belongs to. */
function collectFiles(topology: TopologyLike): { files: Map<string, FileEntry>; byId: Map<string, string> } {
  const files = new Map<string, FileEntry>();
  const byId = new Map<string, string>();
  for (const n of topology.nodes) {
    // A star must be openable: git commits and conversation atoms mirror
    // sources that are not files — they belong to the global Neural Map,
    // never to the notes sky.
    if (!n.filePath || !isNoteFilePath(n.filePath)) continue;
    const key = normalizeNotePath(n.filePath);
    byId.set(String(n.id), key);
    if (!files.has(key)) {
      files.set(key, {
        path: n.filePath.replace(/\\/g, '/'),
        spine: (n.spineType ?? '').toUpperCase() || 'DOC_WATCH',
        degree: 0,
      });
    }
  }
  return { files, byId };
}

/** File-level pairs, strongest chunk link kept; each pair adds one to both files' degree. */
function pairFiles(topology: TopologyLike, byId: Map<string, string>, files: Map<string, FileEntry>): Map<string, FilePair> {
  const pairs = new Map<string, FilePair>();
  for (const link of topology.links) {
    const a = byId.get(String(link.source));
    const b = byId.get(String(link.target));
    if (!a || !b || a === b) continue;
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    const seen = pairs.get(key);
    if (!seen) pairs.set(key, { a, b, weight: link.weight });
    else seen.weight = Math.max(seen.weight, link.weight);
  }
  for (const { a, b } of pairs.values()) {
    const fa = files.get(a);
    const fb = files.get(b);
    if (fa) fa.degree++;
    if (fb) fb.degree++;
  }
  return pairs;
}

/** The legend lists every spine present, hidden or not, most populated first. */
function spinePopulation(files: Map<string, FileEntry>): ConstellationSpine[] {
  const population = new Map<string, number>();
  for (const f of files.values()) population.set(f.spine, (population.get(f.spine) ?? 0) + 1);
  return [...population.entries()]
    .map(([spine, count]) => ({ spine, count }))
    .sort((x, y) => y.count - x.count || x.spine.localeCompare(y.spine));
}

/** Each visible spine's sector, filled with its files, hubs toward the centre. */
function placeStars(
  files: Map<string, FileEntry>,
  visibleSpines: ConstellationSpine[],
  rMin: number,
  rMax: number,
): { nodes: ConstellationNode[]; indexByKey: Map<string, number> } {
  const visibleTotal = visibleSpines.reduce((sum, s) => sum + s.count, 0);
  const nodes: ConstellationNode[] = [];
  const indexByKey = new Map<string, number>();
  let sectorStart = -Math.PI / 2;

  for (const { spine, count } of visibleSpines) {
    const width = visibleTotal > 0 ? (2 * Math.PI * count) / visibleTotal : 0;
    // Hubs first — they land toward the center of the sky.
    const members = [...files.entries()]
      .filter(([, f]) => f.spine === spine)
      .sort(([ka, fa], [kb, fb]) => fb.degree - fa.degree || ka.localeCompare(kb));
    members.forEach(([key, f], j) => {
      // (j+1)·φ mod 1 — low-discrepancy fill of the sector, never on its edge.
      const angle = sectorStart + width * (((j + 1) * GOLDEN_FRACTION) % 1);
      const radius = rMin + (rMax - rMin) * Math.sqrt((j + 0.5) / members.length);
      indexByKey.set(key, nodes.length);
      nodes.push({
        path: f.path,
        title: mindmapTitleOf(f.path),
        spine,
        x: Math.cos(angle) * radius,
        y: Math.sin(angle) * radius,
        degree: f.degree,
      });
    });
    sectorStart += width;
  }
  return { nodes, indexByKey };
}

/** The links between placed stars, strongest first. */
function linksBetween(pairs: Map<string, FilePair>, indexByKey: Map<string, number>): ConstellationLink[] {
  const links: ConstellationLink[] = [];
  for (const { a, b, weight } of pairs.values()) {
    const ia = indexByKey.get(a);
    const ib = indexByKey.get(b);
    if (ia === undefined || ib === undefined) continue;
    links.push({ a: ia, b: ib, weight });
  }
  links.sort((x, y) => y.weight - x.weight);
  return links;
}

// ── The legend, bounded ──────────────────────────────────────────────────────
//
// `spines` has no ceiling: `SpineType` is `string` (dev-vault.ts), so a family
// is whatever a note or a DocWatch target declares. The legend rendered all of
// them as a wrapping chip row, which at ten families already takes two lines
// above the map and at a hundred would take the map.
//
// Measured on the workspace that prompted this (242 notes, 10 families): the
// top four hold 227 of them and the remaining six chips share 15. Half the
// strip was spent on 6% of the notes.

/**
 * How many family chips stay on the strip.
 *
 * ⚠️ A declared number, not a derived one: the honest derivation would measure
 * the strip's width against the rendered chip widths, and nothing here can do
 * that. Six keeps one line at the narrowest width the notes window allows, and
 * everything past it stays one press away — never gone.
 */
export const SPINE_CHIPS_MAX = 6;

export interface SpineLegendChip {
  spine: string;
  count: number;
  hidden: boolean;
}

export interface SpineLegend {
  /** Drawn on the strip, count-descending. Never longer than the cap. */
  chips: SpineLegendChip[];
  /** Behind the overflow control, count-descending. */
  overflow: SpineLegendChip[];
}

/*
 * ⛔ No `hiddenTotal` here, deliberately. It was returned for a day and READ BY
 * NOTHING: the strip states its own hidden families (dashed chips) and the
 * overflow control states the ones it could not seat, so the total is already
 * on screen in two halves and a third number had no consumer. A field written
 * and never read is the dead-promise family — the next pass would have kept it
 * alive because it looked like a contract.
 *
 * ⚖️ What it LOOKED useful for is a real gap that is not this module's to
 * close: the all-families toggle only flips to "show all" once EVERY family is
 * hidden, so at eight of ten hidden it still offers to hide more. Raised as a
 * decision rather than changed here (QUALITY_SWEEP_DECISIONS.md).
 */

/**
 * Splits the families into the ones on the strip and the ones behind it.
 *
 * 🚨 A HIDDEN family is forced onto the strip, whatever its rank. The map is
 * then missing its notes, and a filter doing that from inside a collapsed
 * control is a map quietly short of 68 notes with nothing on screen to say so.
 * Beyond the cap that is no longer possible, and the overflow control carries
 * the hidden count instead.
 *
 * Display order stays count-descending in both halves, so toggling a chip that
 * is already on the strip never makes it jump somewhere else.
 *
 * @param spines - Every family present, count-descending (as `constellation` returns them)
 * @param hidden - Families currently toggled off
 * @param cap - How many chips the strip holds
 * @returns The two halves
 */
export function buildSpineLegend(
  spines: ReadonlyArray<ConstellationSpine>,
  hidden: ReadonlySet<string>,
  cap: number = SPINE_CHIPS_MAX,
): SpineLegend {
  const room = Math.max(1, Math.floor(cap));
  const byCount = [...spines].sort(
    (x, y) => y.count - x.count || x.spine.localeCompare(y.spine),
  );

  // Hidden families claim their seats first; the rest fill what is left. A
  // family in `hidden` that is no longer present is simply not there to seat.
  const seated = new Set<string>();
  for (const s of byCount) {
    if (seated.size >= room) break;
    if (hidden.has(s.spine)) seated.add(s.spine);
  }
  for (const s of byCount) {
    if (seated.size >= room) break;
    seated.add(s.spine);
  }

  const chips: SpineLegendChip[] = [];
  const overflow: SpineLegendChip[] = [];
  for (const s of byCount) {
    const entry = { spine: s.spine, count: s.count, hidden: hidden.has(s.spine) };
    (seated.has(s.spine) ? chips : overflow).push(entry);
  }

  return { chips, overflow };
}
