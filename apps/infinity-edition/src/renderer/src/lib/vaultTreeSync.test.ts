// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * vaultTreeSync.test — every surface that mutates the vault tree announces it,
 * and every surface that displays the tree listens.
 *
 * Read as TEXT (same reason as neuralStandbyGate.test): the defect has no
 * observable symptom in a unit render — the list is simply the one read at
 * mount, and looks perfectly correct until you compare it with disk. Creating a
 * vault used to reach an open chat widget only after closing and reopening it.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');

const EMITTERS: [string, string][] = [
  ['components/widgets/CreateVaultMini.tsx', "reason: 'created'"],
  ['components/settings/pages/vault/CreateVaultModal.tsx', "reason: 'created'"],
  ['components/vault/VaultDangerZone.tsx', "reason: 'deleted'"],
  ['components/vault/VaultDangerZone.tsx', "reason: 'protection'"],
  ['components/vault/VaultStatusCard.tsx', "reason: 'promoted'"],
];

const READERS = [
  'components/widgets/chat/useVaultScope.ts',   // chat scope pill / picker
  'components/widgets/VaultWidget.tsx',         // the Vaults pad
  'components/settings/pages/VaultManager.tsx', // Settings manager
  'components/neural/useNeuralGraph.ts',        // neural map
];

describe('vault tree sync', () => {
  it.each(EMITTERS)('%s broadcasts %s', (file, reason) => {
    const src = read(file);
    expect(src).toContain('emitVaultTreeChanged');
    expect(src).toContain(reason);
  });

  it.each(READERS)('%s re-reads on the broadcast', file => {
    expect(read(file)).toContain('onVaultTreeChanged');
  });

  it('the neural map reloads only for the two reasons that change its node set', () => {
    // A creation adds no nodes (a new vault is empty) — reloading would restage
    // the whole streaming layout for nothing.
    const src = read('components/neural/useNeuralGraph.ts');
    expect(src).toMatch(/reason === 'deleted' \|\| change\.reason === 'promoted'/);
  });

  it('readers never re-broadcast (no loop)', () => {
    for (const file of READERS) {
      expect(read(file), `${file} must not emit while handling the event`)
        .not.toContain('emitVaultTreeChanged');
    }
  });
});
