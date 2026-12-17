// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * chronicleRef — what goes back to main for a memory's content: its vault and
 * its CHRONICLE id, never the map id (unique on the map, meaningless in a vault).
 */
import { describe, it, expect } from 'vitest';
import { chronicleRef } from './chronicleRef';

describe('chronicleRef', () => {
  it('sends the vault and the chronicle id', () => {
    expect(chronicleRef({ id: 812, chronicleId: 5, vaultId: 'ws-a' })).toEqual({ vaultId: 'ws-a', id: 5 });
  });

  it('falls back to the node id for a node that carries no chronicle id (hand-built)', () => {
    expect(chronicleRef({ id: 7, vaultId: 'ws-a' })).toEqual({ vaultId: 'ws-a', id: 7 });
  });
});
