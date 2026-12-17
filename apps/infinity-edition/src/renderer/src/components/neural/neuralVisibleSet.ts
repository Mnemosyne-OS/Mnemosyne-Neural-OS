// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * neuralVisibleSet — WHO gets drawn this frame, and which links hold them
 * together.
 *
 * Two rules, in order:
 *  1. [VAULT-LENS] a node is hidden when its spine type is hidden OR its origin
 *     vault is. Hiding then CASCADES: a node whose every link lands on a hidden
 *     node is hidden too, so switching off a legend entry never leaves isolated
 *     dots floating on the canvas.
 *  2. Only the largest connected component survives — satellites would be blown
 *     to the far edges by cluster repulsion at high thresholds. EXCEPT when
 *     `allComponents` is asked (the 2D constellation): its own layout places
 *     every component and its gravity holds them in, and with "inter-vault
 *     links only" the graph falls into dozens of small pieces — keeping the
 *     largest showed ~16 memories out of hundreds (terrain, 2026-09-29).
 *
 * The answer depends ONLY on the topology and the two filter sets, never on the
 * animation: the same inputs give the same set forever. It used to be recomputed
 * on every animation frame — two Sets, three filtered arrays, an adjacency map
 * and a full depth-first search, sixty times a second, for an answer that
 * changes when the human toggles a legend entry. `memoVisibleSet` keeps the last
 * answer and returns it until one of its four inputs is REPLACED (the graph
 * hooks always assign new arrays/sets rather than mutating, which is what makes
 * identity a sound key).
 */
import { normalizeSpineType } from '../../lib/spineColors';
import type { GraphNode, GraphLink } from './neuralTypes';
import { largestComponentIds } from './neuralGraphUtils';

export interface VisibleSet {
  /** Nodes to project and draw. */
  nodes: GraphNode[];
  /** Links whose two endpoints are both in `nodes` — what physics may pull on. */
  links: GraphLink[];
}

/** What the human took off the map, whatever the view. */
export interface MapFilters {
  /** Vaults turned off in the legend's VAULTS lens. */
  hiddenVaults: ReadonlySet<string>;
  /** Kinds of memory turned off in the legend. */
  hiddenSpines: ReadonlySet<string>;
  /** The attention's weights, by vault NAME. Absent = 100 (doc 59 §6.8), never 0. */
  vaultWeights: Readonly<Record<string, number>>;
  /**
   * The atlas's placed dots: its size floor holds the others back before the
   * layout. Undefined in the views that have no such floor.
   */
  placed?: ReadonlyMap<number, unknown>;
}

/**
 * Whether a memory is on the map at all: its vault is on and not muted, its
 * kind is not hidden, and the atlas placed it.
 *
 * ONE copy of the rule, because every surface that names or paints a memory
 * has to agree with the painters: the search offered dots that were not on the
 * board, and the far view (NeuralFar) must not paint a vault the human turned
 * off. The painters themselves keep their own passes (they also cascade).
 */
export function isShownOnMap(n: GraphNode, f: MapFilters): boolean {
  if (f.hiddenVaults.has(n.vaultId)) return false;
  if ((f.vaultWeights[n.vaultName] ?? 100) === 0) return false;
  if (f.hiddenSpines.size > 0 && f.hiddenSpines.has(normalizeSpineType(n.spineType))) return false;
  return !f.placed || f.placed.has(n.id);
}

/**
 * Applies both rules. Pure: it reads the arrays and returns new ones (or the
 * inputs themselves when nothing is filtered out).
 */
export function computeVisibleSet(
  nodes: GraphNode[],
  links: GraphLink[],
  nodeMap: Map<number, GraphNode>,
  hidden: Set<string>,
  hiddenV: Set<string>,
  allComponents = false,
): VisibleSet {
  const isNodeHidden = (n: GraphNode): boolean =>
    (hidden.size > 0 && hidden.has(normalizeSpineType(n.spineType))) ||
    (hiddenV.size > 0 && hiddenV.has(n.vaultId));

  let visible: GraphNode[] = nodes;
  if (hidden.size > 0 || hiddenV.size > 0) {
    // No cascade over a constellation: its drawn links may be only the bridges
    // between vaults ("inter-vault only"), and a cascade over those would take
    // every memory without a bridge off its island.
    if (allComponents) {
      visible = nodes.filter(n => !isNodeHidden(n));
    } else if (links.length > 0) {
      const visibleConnected = new Set<number>();
      for (const l of links) {
        const src = nodeMap.get(l.source);
        const tgt = nodeMap.get(l.target);
        if (src && tgt && !isNodeHidden(src) && !isNodeHidden(tgt)) {
          visibleConnected.add(l.source);
          visibleConnected.add(l.target);
        }
      }
      const cascaded = nodes.filter(n => !isNodeHidden(n) && visibleConnected.has(n.id));
      // Fallback: if cascade filtered everything, keep any non-hidden node
      visible = cascaded.length > 0
        ? cascaded
        : nodes.filter(n => !isNodeHidden(n));
    } else {
      visible = nodes.filter(n => !isNodeHidden(n));
    }
  }

  // Keep only the largest connected component so satellite nodes don't
  // get blasted to extreme positions by cluster repulsion at high thresholds.
  let visibleLinks: GraphLink[] = links;
  if (visible.length > 0 && links.length > 0) {
    const projIds = new Set(visible.map(n => n.id));
    const projLinks = links.filter(l => projIds.has(l.source) && projIds.has(l.target));
    const mainIds = allComponents ? projIds : largestComponentIds(visible, projLinks);
    if (mainIds.size < visible.length) {
      visible = visible.filter(n => mainIds.has(n.id));
      visibleLinks = projLinks.filter(l => mainIds.has(l.source) && mainIds.has(l.target));
    } else {
      visibleLinks = projLinks;
    }
  }

  // No visible node means nothing for physics to pull on — never hand it links
  // whose endpoints are not in the set (the old code filtered by the FINAL node
  // ids, which is empty here).
  if (visible.length === 0) visibleLinks = [];

  return { nodes: visible, links: visibleLinks };
}

/** The four inputs whose IDENTITY decides whether the answer can be reused. */
interface Memo extends VisibleSet {
  srcNodes: GraphNode[];
  srcLinks: GraphLink[];
  srcHidden: Set<string>;
  srcHiddenV: Set<string>;
  srcAll: boolean;
}

/** A cache slot — one per graph instance (the backdrop and the widget each
 *  render their own NeuralGraph, and they must not share an answer). */
export interface VisibleSetCache { current: Memo | null }

export function createVisibleSetCache(): VisibleSetCache {
  return { current: null };
}

/**
 * `computeVisibleSet`, recomputed only when one of its inputs is replaced.
 *
 * Identity, not deep equality, is the key on purpose: useNeuralGraph assigns a
 * NEW array whenever nodes or links change (streaming batches, a threshold
 * change, a vault filter) and a NEW Set whenever a legend entry is toggled. A
 * cache that compared contents would cost more than the work it saves.
 */
export function memoVisibleSet(
  cache: VisibleSetCache,
  nodes: GraphNode[],
  links: GraphLink[],
  nodeMap: Map<number, GraphNode>,
  hidden: Set<string>,
  hiddenV: Set<string>,
  allComponents = false,
): VisibleSet {
  const c = cache.current;
  if (
    c &&
    c.srcNodes === nodes &&
    c.srcLinks === links &&
    c.srcHidden === hidden &&
    c.srcHiddenV === hiddenV &&
    c.srcAll === allComponents
  ) {
    return c;
  }
  const fresh = computeVisibleSet(nodes, links, nodeMap, hidden, hiddenV, allComponents);
  cache.current = {
    ...fresh,
    srcNodes: nodes,
    srcLinks: links,
    srcHidden: hidden,
    srcHiddenV: hiddenV,
    srcAll: allComponents,
  };
  return fresh;
}
