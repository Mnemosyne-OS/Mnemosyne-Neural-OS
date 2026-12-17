// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { pickModelForRefs, type RefsRoute } from './refsModel';

const R = (route: string, models: Array<[string, number]>, available = true): RefsRoute =>
  ({ route, available, models: models.map(([id, refsMax]) => ({ id, refsMax })) });

describe('refsModel — a model that can carry the kit (doc 92 §24)', () => {
  it('stays on the chosen door when one of its models can', () => {
    const routes = [R('openrouter', [['inclusionai/ming-image-0.1-design', 0], ['qwen/qwen-image-3', 4]]), R('gemini', [['gemini-3.1-flash-image', 14]])];
    expect(pickModelForRefs(routes, 'openrouter', 2)).toEqual({ route: 'openrouter', modelId: 'qwen/qwen-image-3' });
  });

  it('prefers the known good ones, then the one that carries the most', () => {
    const routes = [R('openrouter', [['x/many', 16], ['google/gemini-3.1-flash-image', 14], ['y/few', 4]])];
    expect(pickModelForRefs(routes, 'openrouter', 3)?.modelId).toBe('google/gemini-3.1-flash-image');
    const unknown = [R('openrouter', [['a/four', 4], ['b/sixteen', 16]])];
    expect(pickModelForRefs(unknown, 'openrouter', 3)?.modelId).toBe('b/sixteen');
  });

  it('never picks a model that declares too few, whatever the list says', () => {
    const routes = [R('openrouter', [['google/gemini-3.1-flash-image', 2], ['z/ten', 10]])];
    expect(pickModelForRefs(routes, 'openrouter', 5)?.modelId).toBe('z/ten');
  });

  it('crosses to another AVAILABLE door only when this one has nothing', () => {
    const routes = [R('openrouter', [['ming', 0]]), R('vertex', [['imagen', 8]], false), R('gemini', [['gemini-3.1-flash-image', 14]])];
    expect(pickModelForRefs(routes, 'openrouter', 1)).toEqual({ route: 'gemini', modelId: 'gemini-3.1-flash-image' });
  });

  it('nothing anywhere, or nothing needed: null', () => {
    expect(pickModelForRefs([R('openrouter', [['ming', 0]])], 'openrouter', 1)).toBeNull();
    expect(pickModelForRefs([R('gemini', [['g', 14]])], 'gemini', 0)).toBeNull();
  });
});
