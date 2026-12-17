// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { afterEach, describe, expect, it } from 'vitest';
import { formatContext, formatUsd, readFavorites, toggleFavorite, visibleModels } from './cloudModelList';

const MODELS = [
  { id: 'a/coder', label: 'Alpha: Coder', textOut: true },
  { id: 'b/painter', textOut: false },
  { id: 'c/silent' },
  { id: 'd/writer', label: 'Delta Writer', textOut: true },
];

describe('visibleModels', () => {
  it('drops what the provider says answers no text, and keeps a model it says nothing about', () => {
    expect(visibleModels(MODELS, [], '').map((m) => m.id)).toEqual(['a/coder', 'c/silent', 'd/writer']);
  });

  it('puts the starred models first, each group in the provider order', () => {
    expect(visibleModels(MODELS, ['d/writer', 'b/painter'], '').map((m) => m.id)).toEqual(['d/writer', 'a/coder', 'c/silent']);
  });

  it('matches the query on the id or the label, without case', () => {
    expect(visibleModels(MODELS, [], 'DELTA').map((m) => m.id)).toEqual(['d/writer']);
    expect(visibleModels(MODELS, [], 'coder').map((m) => m.id)).toEqual(['a/coder']);
    expect(visibleModels(MODELS, [], 'zzz')).toEqual([]);
  });

  it('shows the whole list when the field already holds a listed model', () => {
    expect(visibleModels(MODELS, [], 'a/coder').map((m) => m.id)).toEqual(['a/coder', 'c/silent', 'd/writer']);
  });
});

describe('formatUsd / formatContext', () => {
  it('writes prices short and without float noise', () => {
    expect(formatUsd(0)).toBe('0');
    expect(formatUsd(3)).toBe('3');
    expect(formatUsd(2.9999999999999996)).toBe('3');
    expect(formatUsd(0.15)).toBe('0.15');
    expect(formatUsd(0.075)).toBe('0.075');
    expect(formatUsd(75)).toBe('75');
  });

  it('writes a context in k or M', () => {
    expect(formatContext(128_000)).toBe('128k');
    expect(formatContext(1_048_576)).toBe('1M');
    expect(formatContext(2_000_000)).toBe('2M');
  });
});

describe('starred models', () => {
  afterEach(() => window.localStorage.removeItem('mnemo.creation.cloudFavorites'));

  it('keeps the stars per provider and takes one back on a second click', () => {
    expect(toggleFavorite('openrouter', 'a/coder')).toEqual(['a/coder']);
    expect(readFavorites('openrouter')).toEqual(['a/coder']);
    expect(readFavorites('openai')).toEqual([]);
    expect(toggleFavorite('openrouter', 'a/coder')).toEqual([]);
    expect(window.localStorage.getItem('mnemo.creation.cloudFavorites')).toBe('{}');
  });

  it('reads an unreadable storage as no star', () => {
    window.localStorage.setItem('mnemo.creation.cloudFavorites', '{not json');
    expect(readFavorites('openrouter')).toEqual([]);
    window.localStorage.setItem('mnemo.creation.cloudFavorites', JSON.stringify({ openrouter: ['ok', 3, ''] }));
    expect(readFavorites('openrouter')).toEqual(['ok']);
  });
});
