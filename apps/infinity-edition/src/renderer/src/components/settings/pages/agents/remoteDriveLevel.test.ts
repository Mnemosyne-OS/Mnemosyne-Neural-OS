// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The driving level of the remote door (doc 167 §11) is stored as cumulative
 * groups; the page reads it back and changes it without touching the others.
 */
import { describe, expect, it } from 'vitest';
import { driveLevelOf, fullControl, withDriveLevel } from './remoteDriveLevel';

describe('remoteDriveLevel', () => {
  it('reads the highest level whose groups are all on', () => {
    expect(driveLevelOf(['read'])).toBe('none');
    expect(driveLevelOf(['osSee'])).toBe('see');
    expect(driveLevelOf(['osSee', 'osPropose'])).toBe('propose');
    expect(driveLevelOf(['osSee', 'osPropose', 'osDrive'])).toBe('drive');
    // A gap below is not a level: drive without see is read as nothing.
    expect(driveLevelOf(['osDrive'])).toBe('none');
  });

  it('a new level replaces the driving groups and keeps every other one', () => {
    expect(withDriveLevel(['read', 'write', 'osSee', 'osPropose', 'osDrive', 'create'], 'see')).toEqual(['read', 'write', 'create', 'osSee']);
    expect(withDriveLevel(['read', 'osSee'], 'none')).toEqual(['read']);
  });

  it('full control turns on memory, the top level and media, and keeps what was on', () => {
    const groups = fullControl(['developer']);
    for (const g of ['developer', 'read', 'write', 'create', 'osSee', 'osPropose', 'osDrive']) expect(groups).toContain(g);
    expect(driveLevelOf(groups)).toBe('drive');
  });
});
