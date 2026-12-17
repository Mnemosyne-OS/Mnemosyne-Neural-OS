// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useGraphPresets — loading a preset keeps the node limit legal for the view.
 *
 * The built-in presets predate the atlas and carry 600-1 500 nodes. Loaded
 * as-is in the atlas they went under its 1 200 floor, and the next mount raised
 * the limit back without a word (doc 37, verification pass of 2026-09-28).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useGraphPresets, type GraphSettingsSetters, type GraphSettingsSnapshot } from './useGraphPresets';
import { clampLimitForView } from './graphView';

const VALUES: GraphSettingsSnapshot = {
  topology: 'cylindrical', primeFamily: 'standard', primeSeed: 1, disablePrimes: false,
  threshold: 0.72, nodeLimit: 1200, expansionScale: 1, cometSpeed: 1, pulseRate: 1,
  autoOrbit: true, autoOrbitSpeed: 0.8, infiniteDepth: false,
};

function setters(extra: Partial<GraphSettingsSetters> = {}): GraphSettingsSetters {
  return {
    setTopology: vi.fn(), setPrimeFamily: vi.fn(), setPrimeSeed: vi.fn(), setDisablePrimes: vi.fn(),
    setThreshold: vi.fn(), setNodeLimit: vi.fn(), setExpansionScale: vi.fn(), setCometSpeed: vi.fn(),
    setPulseRate: vi.fn(), setAutoOrbit: vi.fn(), setAutoOrbitSpeed: vi.fn(), setInfiniteDepth: vi.fn(),
    ...extra,
  };
}

describe('useGraphPresets — the node limit a preset loads', () => {
  beforeEach(() => { localStorage.clear(); });

  it('raises a preset under the atlas floor to the floor, in state and in storage', () => {
    const s = setters({ legalNodeLimit: v => clampLimitForView(v, 'atlas', true) });
    const { result } = renderHook(() => useGraphPresets(VALUES, s));
    act(() => { result.current.handleLoadPreset('default-helix'); }); // carries 600
    expect(s.setNodeLimit).toHaveBeenCalledWith(1200);
    expect(localStorage.getItem('mnemo:graph_node_limit')).toBe('1200');
  });

  it('loads the preset value as-is where the view allows it', () => {
    const s = setters({ legalNodeLimit: v => clampLimitForView(v, '2d', true) });
    const { result } = renderHook(() => useGraphPresets(VALUES, s));
    act(() => { result.current.handleLoadPreset('default-helix'); });
    expect(s.setNodeLimit).toHaveBeenCalledWith(600);
  });
});
