// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbTypedStore — the called orb's text field is hidden unless the person
 * asked for it (doc 159 C, Tony 2026-10-15).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readOrbTyped, writeOrbTyped } from './orbTypedStore';

beforeEach(() => { localStorage.removeItem('mnemo:orb_typed'); });

describe('orbTypedStore', () => {
  it('hidden when nothing was ever chosen', () => {
    expect(readOrbTyped()).toBe(false);
  });
  it('shown only by a stored « true », the person’s own choice', () => {
    writeOrbTyped(true);
    expect(readOrbTyped()).toBe(true);
    writeOrbTyped(false);
    expect(readOrbTyped()).toBe(false);
  });
  it('garbage reads as hidden', () => {
    localStorage.setItem('mnemo:orb_typed', 'yes');
    expect(readOrbTyped()).toBe(false);
  });
});
