// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The name the orb addresses the person by comes from the profile's `userName`
 * (the key ProfilePage writes), never from a `name` key the profile does not have.
 */
import { describe, it, expect } from 'vitest';
import { spokenUserName } from './spokenRequest';

describe('spokenUserName', () => {
  it('reads userName, trimmed', () => {
    expect(spokenUserName({ userName: ' Tony ', ai: { name: 'Irina' } })).toBe('Tony');
  });

  it('never takes another key for the name', () => {
    expect(spokenUserName({ name: 'Irina-Infinity' })).toBe('');
  });

  it('answers empty for no profile or a name that is not text', () => {
    expect(spokenUserName(null)).toBe('');
    expect(spokenUserName({ userName: 42 })).toBe('');
  });
});
