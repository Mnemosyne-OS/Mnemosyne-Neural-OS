// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * vaultNotice — what an answer says about the vaults it did NOT read.
 *
 * The list used to be printed whole. These assertions are about the moment it
 * stops being printable.
 */
import { describe, it, expect } from 'vitest';
import { NOTICE_NAME_CAP, summarizeVaultNames, convLockText } from './vaultNotice';

describe('summarizeVaultNames', () => {
  it('prints a short list whole', () => {
    expect(summarizeVaultNames(['A', 'B'])).toEqual({ shown: ['A', 'B'], extra: 0 });
  });

  it('keeps the name when counting would cost the same room', () => {
    // cap + 1 names: "+1 autre" is no shorter than the name it hides.
    const names = ['A', 'B', 'C', 'D'];
    expect(summarizeVaultNames(names)).toEqual({ shown: names, extra: 0 });
  });

  it('starts counting at the fifth', () => {
    expect(summarizeVaultNames(['A', 'B', 'C', 'D', 'E'])).toEqual({ shown: ['A', 'B', 'C'], extra: 2 });
  });

  it('a 1200-vault install prints three names and a number, never a list', () => {
    const many = Array.from({ length: 1200 }, (_, i) => `V${i}`);
    const out = summarizeVaultNames(many);
    expect(out.shown).toHaveLength(NOTICE_NAME_CAP);
    expect(out.extra).toBe(1200 - NOTICE_NAME_CAP);
  });

  it('drops blanks instead of printing an empty name', () => {
    expect(summarizeVaultNames(['A', '', '   '])).toEqual({ shown: ['A'], extra: 0 });
  });

  it('nothing withheld renders nothing', () => {
    expect(summarizeVaultNames([])).toEqual({ shown: [], extra: 0 });
  });
});

describe('convLockText — the lock names its vaults and the day it was set (doc 77 R6)', () => {
  const t = (key: string, p?: Record<string, string | number>) =>
    key === 'chat.convLocked' ? `rests on ${p?.vaults}`
      : key === 'chat.convLockedSince' ? `since ${p?.date}`
        : key === 'chat.andMoreVaults' ? `+${p?.n}` : key;

  it('says the day the lock was set', () => {
    const line = convLockText({ vaults: ['Journal'], since: '2026-08-10T09:00:00.000Z' }, t, 'en');
    expect(line).toMatch(/^rests on Journal since .*2026/);
  });

  it('leaves the day out when it cannot be read, never prints today', () => {
    expect(convLockText({ vaults: ['Journal'], since: 'not a date' }, t, 'en')).toBe('rests on Journal');
    expect(convLockText({ vaults: ['Journal'] }, t, 'en')).toBe('rests on Journal');
  });

  it('counts past the cap instead of listing every vault', () => {
    const line = convLockText({ vaults: ['A', 'B', 'C', 'D', 'E', 'F'] }, t, 'en');
    expect(line).toBe('rests on A · B · C +3');
  });
});
