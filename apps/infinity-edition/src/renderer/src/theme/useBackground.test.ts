// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * readLayers — background-layer persistence, including the single-id → array
 * migration from older builds. Zero coverage before this file, despite being
 * the one place a bad value silently changes what the canvas paints.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { readLayers, readBrainCfg, useBackground, DEFAULT_BG_CONFIG } from './useBackground';

const KEY = 'mnemo_background';

afterEach(() => {
  localStorage.removeItem(KEY);
  vi.restoreAllMocks();
});

describe('readLayers', () => {
  it('defaults to the grid layer when nothing was ever chosen', () => {
    expect(readLayers()).toEqual(new Set(['grid']));
  });

  it('reads back a modern JSON-array value', () => {
    localStorage.setItem(KEY, JSON.stringify(['neural', 'infinity']));
    expect(readLayers()).toEqual(new Set(['neural', 'infinity']));
  });

  it('migrates a legacy single-id string into a one-element set', () => {
    // Older builds stored the raw id, unquoted-JSON, before layers stacked.
    localStorage.setItem(KEY, 'neuralmap');
    expect(readLayers()).toEqual(new Set(['neuralmap']));
  });

  it('drops unrecognised ids from a stored array rather than keeping junk', () => {
    localStorage.setItem(KEY, JSON.stringify(['grid', 'not-a-real-layer', 'neural']));
    expect(readLayers()).toEqual(new Set(['grid', 'neural']));
  });

  it('falls back to the default on an unrecognised legacy string', () => {
    localStorage.setItem(KEY, 'not-a-real-layer');
    expect(readLayers()).toEqual(new Set(['grid']));
  });

  it('falls back to the default on malformed JSON', () => {
    localStorage.setItem(KEY, '[grid'); // starts with '[' but is not valid JSON
    expect(readLayers()).toEqual(new Set(['grid']));
  });

  it('falls back to the default when storage itself throws', () => {
    // test/setup.ts installs its own in-memory localStorage object on
    // `window` rather than jsdom's native Storage — spy on that object, not
    // Storage.prototype, or the mock never engages.
    vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    expect(readLayers()).toEqual(new Set(['grid']));
  });

  it('keeps the brain layer', () => {
    localStorage.setItem(KEY, JSON.stringify(['brain', 'grid']));
    expect(readLayers()).toEqual(new Set(['brain', 'grid']));
  });
});

describe('readBrainCfg', () => {
  it('gives the defaults when nothing was stored', () => {
    expect(readBrainCfg(undefined)).toEqual(DEFAULT_BG_CONFIG.brain);
  });

  it('reads back what was chosen', () => {
    expect(readBrainCfg({ speed: 2, opacity: 40, quality: 'lite', shape: 'skull' })).toEqual({ speed: 2, opacity: 40, quality: 'lite', shape: 'skull' });
  });

  it('drops an unreadable field alone and keeps the others', () => {
    expect(readBrainCfg({ speed: 'fast', opacity: 40, quality: 'ultra', shape: 'dragon' }))
      .toEqual({ speed: DEFAULT_BG_CONFIG.brain.speed, opacity: 40, quality: DEFAULT_BG_CONFIG.brain.quality, shape: 'brain' });
  });

  it('bounds a value edited by hand', () => {
    expect(readBrainCfg({ speed: 99, opacity: -5 })).toMatchObject({ speed: 3, opacity: 0 });
  });

  it('is the path the hook really reads the stored config through', () => {
    localStorage.setItem('mnemo_background_config', JSON.stringify({ brain: { quality: 'ultra', speed: 2 } }));
    const { result } = renderHook(() => useBackground());
    expect(result.current.config.brain).toEqual({ ...DEFAULT_BG_CONFIG.brain, speed: 2 });
    localStorage.removeItem('mnemo_background_config');
  });
});
