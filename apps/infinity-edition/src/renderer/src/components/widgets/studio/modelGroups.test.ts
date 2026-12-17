// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { groupByVendor } from './modelGroups';

type M = { id: string; vendor?: string };

describe('groupByVendor', () => {
  it('leaves a single-vendor route flat', () => {
    expect(groupByVendor<M>([{ id: 'a' }, { id: 'b' }])).toBeNull();
    expect(groupByVendor<M>([])).toBeNull();
  });

  it('groups by maker, in order of first appearance', () => {
    const g = groupByVendor<M>([
      { id: 'a', vendor: 'OpenAI' }, { id: 'b', vendor: 'Google' }, { id: 'c', vendor: 'OpenAI' },
    ])!;
    expect(g.map(x => [x.vendor, x.models.map(m => m.id)])).toEqual([
      ['OpenAI', ['a', 'c']], ['Google', ['b']],
    ]);
  });

  it('keeps a model with no maker, last, instead of hiding it', () => {
    const g = groupByVendor<M>([{ id: 'x' }, { id: 'a', vendor: 'OpenAI' }])!;
    expect(g.at(-1)).toEqual({ vendor: '', models: [{ id: 'x' }] });
  });
});
