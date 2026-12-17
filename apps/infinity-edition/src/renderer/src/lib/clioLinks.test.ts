// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { MAX_CLIO_CHIPS, clioMomentsOf } from './clioLinks';

describe('clioMomentsOf', () => {
  it('reads the moments off the sources MnemoClio poured, parts of one moment once', () => {
    expect(clioMomentsOf([
      { sourceRef: 'mnemo-clio:Q142:1780' },
      { sourceRef: 'mnemo-clio:Q142:1780:1' },
      { sourceRef: 'mnemo-clio:Q17:-500' },
    ])).toEqual([
      { country: 'Q142', year: 1780, intent: 'goto:Q142:1780' },
      { country: 'Q17', year: -500, intent: 'goto:Q17:-500' },
    ]);
  });

  it('anything else is not a moment: no chip', () => {
    expect(clioMomentsOf([{ sourceRef: 'mnemo-law:co:12' }, {}, { sourceRef: 'mnemo-clio:Q1:0' }, { sourceRef: 'mnemo-clio:x:1780' }])).toEqual([]);
    expect(clioMomentsOf(null)).toEqual([]);
  });

  it('capped: past a few chips are noise', () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ sourceRef: `mnemo-clio:Q142:${1700 + i * 10}` }));
    expect(clioMomentsOf(many).length).toBe(MAX_CLIO_CHIPS);
  });
});
