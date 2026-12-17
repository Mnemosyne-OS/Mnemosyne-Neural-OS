// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/models/embedGpuOffer.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

/** Why the offer is made: nothing to re-embed, or a large wave about to go to the CPU. */
export type OfferReason = 'empty' | 'big';

/** What the shell's card is told, pushed on `embedSpace:offer`. */
export interface CardOffer {
  reason: OfferReason;
  gpuName: string;
  /** Vectors already encoded on the CPU, all vaults: what the switch re-encodes. */
  rows: number;
  /** Files of the wave that raised the offer. */
  files: number;
  vaultName: string;
  /** Model bytes still to download, counted to the byte. */
  modelBytes: number;
  /** Engine bytes at most; 0 when an engine valid for this card is installed. */
  engineBytesMax: number;
  /** The engine and both files are there: the offer is a switch, no download. */
  installed: boolean;
}
