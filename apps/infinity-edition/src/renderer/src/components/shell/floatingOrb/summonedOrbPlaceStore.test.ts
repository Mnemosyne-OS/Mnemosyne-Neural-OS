// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * summonedOrbPlaceStore — where the person put the called orb (doc 159 §10).
 * Absent or garbage = the board decides; never a made-up corner.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readSummonedOrbPlace, writeSummonedOrbPlace } from './summonedOrbPlaceStore';

beforeEach(() => { localStorage.removeItem('mnemo:orb_summoned_place'); });

describe('summonedOrbPlaceStore', () => {
  it('absent until she is moved, kept once she is, forgotten when put back', () => {
    expect(readSummonedOrbPlace()).toBeNull();
    expect(writeSummonedOrbPlace({ cx: 120, cy: 340 })).toBe(true);
    expect(readSummonedOrbPlace()).toEqual({ cx: 120, cy: 340 });
    writeSummonedOrbPlace(null);
    expect(readSummonedOrbPlace()).toBeNull();
  });

  it('garbage reads as absent', () => {
    for (const raw of ['not json', '{"cx":"12","cy":40}', '{"cx":12}', 'null', '{"cx":null,"cy":3}']) {
      localStorage.setItem('mnemo:orb_summoned_place', raw);
      if (raw === 'not json') {
        const warn = console.warn;
        console.warn = () => {};
        try { expect(readSummonedOrbPlace()).toBeNull(); } finally { console.warn = warn; }
      } else {
        expect(readSummonedOrbPlace()).toBeNull();
      }
    }
  });
});
