// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chronicleRef — the chronicle a map node stands for, as main reads it.
 *
 * A node's `id` is its id ON THE MAP, unique across vaults (main's
 * `graphIdOf`). The chronicle's own id repeats from one vault to the next, so
 * anything that goes back to main for the memory itself (its content, a copy)
 * sends the pair: the vault and the chronicle id. Sending `node.id` there read
 * the chronicle that happens to carry that number in that vault — another
 * memory, or none.
 */
import type { GraphNode } from './neuralTypes';

export function chronicleRef(node: Pick<GraphNode, 'id' | 'chronicleId' | 'vaultId'>): { vaultId: string; id: number } {
  return { vaultId: node.vaultId, id: node.chronicleId ?? node.id };
}
