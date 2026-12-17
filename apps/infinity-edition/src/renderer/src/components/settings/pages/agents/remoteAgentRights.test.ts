// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { fold, isFullControl, lastCallOf, matchVaults, rightsOf, sharedNames, shortClientId } from './remoteAgentRights';
import { fullControl } from './remoteDriveLevel';

describe('remoteAgentRights (Settings › Agents, redesign of 2026-11-27)', () => {
  it('reads each right from the groups, driving as its cumulative level', () => {
    const r = rightsOf(['read', 'osSee', 'osPropose', 'create']);
    expect(r).toMatchObject({ read: true, write: false, drive: 'propose', create: true, review: false, crossVault: false });
    // A gap in the levels stops at the last full one (doc 167 §12).
    expect(rightsOf(['osSee', 'osDrive']).drive).toBe('see');
  });

  it('full control is every group the button turns on, nothing less', () => {
    expect(isFullControl(fullControl([]))).toBe(true);
    expect(isFullControl(fullControl([]).filter((g) => g !== 'deposit'))).toBe(false);
  });

  it('two agents of the same name are found, a unique one is not', () => {
    const shared = sharedNames([
      { clientId: 'a', clientName: 'Cursor' }, { clientId: 'b', clientName: 'Cursor' }, { clientId: 'c', clientName: 'Nod' }, { clientId: 'd', clientName: null },
    ]);
    expect([...shared]).toEqual(['Cursor']);
    expect(shortClientId('cur-7f3a91')).toBe('3a91');
  });

  it('the last call of an agent is its newest line in the journal', () => {
    const journal = [
      { clientId: 'x', at: '2026-11-27T10:05:00Z', tool: 'b' },
      { clientId: 'y', at: '2026-11-27T10:04:00Z', tool: 'c' },
      { clientId: 'x', at: '2026-11-27T10:00:00Z', tool: 'a' },
    ];
    expect(lastCallOf(journal, 'x')?.tool).toBe('b');
    expect(lastCallOf(journal, 'z')).toBeNull();
  });

  it('the search ignores case and accents, skips what is chosen, and stops at the limit', () => {
    const offer = [{ token: 'REVES', name: 'Rêves' }, { token: 'NOTES', name: 'Notes' }, { token: 'R1', name: 'Recherche' }, { token: 'R2', name: 'Rendus' }];
    expect(fold('Rêves')).toBe('reves');
    expect(matchVaults(offer, 'rêv', new Set(), 8).map((v) => v.token)).toEqual(['REVES']);
    expect(matchVaults(offer, 'r', new Set(['REVES']), 8).map((v) => v.token)).toEqual(['R1', 'R2']);
    expect(matchVaults(offer, '', new Set(), 2)).toHaveLength(2);
    // The token is searched too: a vault shown under another name is still found.
    expect(matchVaults(offer, 'r2', new Set(), 8).map((v) => v.name)).toEqual(['Rendus']);
  });
});
