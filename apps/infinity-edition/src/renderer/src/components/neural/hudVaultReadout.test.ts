// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * hudVaultReadout.test — the HUD's vault list stops growing, and says so.
 *
 * It printed one line per vault with no ceiling: on the install that prompted
 * this, 43 names ran down most of the height of the map. Cutting the list is
 * the easy half; the half worth a test is that the remainder is COUNTED. A
 * readout showing six of forty-three without a word is a lie about the figure
 * it describes, and it is a readout — its whole job is to be true.
 */
import { describe, it, expect } from 'vitest';
import { hudVaultReadout, HUD_VAULT_NAMES_MAX } from './neuralTypes';

/** The measured install: 43 vaults under the configured root. */
const REAL = Array.from({ length: 43 }, (_, i) => `Vault ${i + 1}`);

describe('hudVaultReadout', () => {
  it('prints the cap and counts the rest', () => {
    const hud = hudVaultReadout(REAL);
    expect(hud.names).toHaveLength(HUD_VAULT_NAMES_MAX);
    expect(hud.more).toBe(43 - HUD_VAULT_NAMES_MAX);
    // Nothing vanishes between the two halves.
    expect(hud.names.length + hud.more).toBe(REAL.length);
  });

  it('prints everything and counts nothing when it all fits', () => {
    const four = REAL.slice(0, 4);
    expect(hudVaultReadout(four)).toEqual({ names: four, more: 0 });
  });

  it('is exact at the boundary', () => {
    const exact = REAL.slice(0, HUD_VAULT_NAMES_MAX);
    expect(hudVaultReadout(exact).more).toBe(0);
    expect(hudVaultReadout(REAL.slice(0, HUD_VAULT_NAMES_MAX + 1)).more).toBe(1);
  });

  // ⚠️ No reordering: the readout says which vaults are in the figure, and
  // ranking them would need a size the topology does not hand over.
  it('keeps the order it was given', () => {
    expect(hudVaultReadout(['Zebra', 'Alpha', 'Mike'], 3).names)
      .toEqual(['Zebra', 'Alpha', 'Mike']);
  });

  it('reads an absent or empty list as nothing to print, not as a remainder', () => {
    expect(hudVaultReadout(undefined)).toEqual({ names: [], more: 0 });
    expect(hudVaultReadout([])).toEqual({ names: [], more: 0 });
  });

  it('counts everything as a remainder rather than printing past a cap of zero', () => {
    expect(hudVaultReadout(REAL, 0)).toEqual({ names: [], more: 43 });
  });
});
