// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * focusLinkTargets — which nodes a `mnemo:focus-link` event is about.
 *
 * `EpiphanyWidget` raises that event as `{ sourceId, targetId, spark }` when a
 * person picks a discovered connection, and both graph renderers answer it: the
 * 2D canvas throws a burst of sparks out of each end, and since 2026-09-04 the
 * WebGL one does too.
 *
 * The decision lives here, out of both renderers, because it is the part that
 * can be wrong without anything looking wrong. The ids arrive from another
 * widget and are not guaranteed to be numbers — `useGraphInteraction` has run
 * them through `Number()` since it was written — and a graph that does not hold
 * an id must produce NO burst rather than one at the origin, which would point
 * at a memory that is not on screen.
 *
 * It is a plain module, not a hook or a component, so both renderers can share
 * one answer and it can be tested without a GL context.
 */
import type { GraphNode } from './neuralTypes';

/**
 * The shape `EpiphanyWidget` sends. Both ids are `unknown` on purpose.
 *
 * 🚨 The ids are CHRONICLE ids, which repeat from one vault to the next, while
 * the map's node ids are unique (main's `graphIdOf`). An end is matched on its
 * chronicle id AND, when the event names it, its vault's name — without the
 * vault, chronicle 5 of vault A and chronicle 5 of vault B are the same match.
 */
export interface FocusLinkDetail {
  sourceId?: unknown;
  targetId?: unknown;
  /** Display names of the two ends' vaults (the node's `vaultName`). */
  sourceVault?: unknown;
  targetVault?: unknown;
}

/**
 * The nodes to burst, in the order the event named them.
 *
 * Returns fewer than two when the graph does not hold an end, and an empty
 * array when it holds neither — never a placeholder.
 */
export function focusLinkTargets(
  detail: FocusLinkDetail | undefined,
  nodes: readonly GraphNode[],
): GraphNode[] {
  if (!detail) return [];
  const out: GraphNode[] = [];
  const ends: [unknown, unknown][] = [[detail.sourceId, detail.sourceVault], [detail.targetId, detail.targetVault]];
  for (const [raw, vault] of ends) {
    // `Number(null)` is 0 and `Number('')` is 0: a missing id must not resolve
    // to the node whose id happens to be zero.
    if (raw === null || raw === undefined || raw === '') continue;
    const id = Number(raw);
    if (!Number.isFinite(id)) continue;
    const inVault = typeof vault === 'string' && vault !== '' ? vault : null;
    const node = nodes.find(n => (n.chronicleId ?? n.id) === id && (inVault === null || n.vaultName === inVault));
    if (node) out.push(node);
  }
  return out;
}
