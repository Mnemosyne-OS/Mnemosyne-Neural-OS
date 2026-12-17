// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The night sorter's model picker (doc 43 §8). A fabricated catalogue, never
 * the shipped one: the rules are what is pinned, not today's model list.
 */
import { describe, it, expect } from 'vitest';
import { chatModelOf, nocturnalModelChoice } from './nocturnalModelChoice';

const GB = 1e9;
const entry = (id: string, sizeGb: number, tags: string[], minRamGb = 4, task = 'chat') =>
  ({ id, label: `Label ${id}`, task, tags, sizeBytes: sizeGb * GB, minRamGb });

const REGISTRY = [
  entry('big-rec', 5, ['recommended'], 12),
  entry('small-rec', 1.3, ['recommended', 'ultra-light'], 4),
  entry('tiny', 0.5, ['ultra-light'], 2),
  entry('thinker', 0.9, ['recommended', 'reasoning'], 4),
  entry('coder', 0.8, ['recommended', 'code'], 4),
  entry('old', 0.7, ['recommended', 'legacy'], 2),
  entry('embedder', 0.1, ['embedding'], 1, 'embedding'),
];

const choose = (over: Partial<Parameters<typeof nocturnalModelChoice>[0]> = {}) =>
  nocturnalModelChoice({ registry: REGISTRY, installed: [], saved: '', totalRamGb: 16, ...over });

describe('what the picker lists', () => {
  it('lists the downloaded chat models in catalogue order, whatever their tags', () => {
    const c = choose({ installed: [{ id: 'old' }, { id: 'big-rec' }, { id: 'embedder' }] });
    expect(c.installed.map(m => m.id)).toEqual(['big-rec', 'old']);
  });

  it('reads a broken entry as nothing, never as a model', () => {
    expect(chatModelOf(null)).toBeNull();
    expect(chatModelOf({ id: '', task: 'chat' })).toBeNull();
    expect(chatModelOf({ id: 'x', task: 'embedding' })).toBeNull();
    expect(chatModelOf({ id: 'x', task: 'chat', label: '  ', sizeBytes: -1, minRamGb: 'a', tags: [1, 'ok'] }))
      .toEqual({ id: 'x', label: 'x', sizeBytes: null, minRamGb: null, tags: ['ok'] });
  });
});

describe('what the saved value is', () => {
  it('empty is no model', () => {
    expect(choose({ saved: '  ' }).saved).toEqual({ kind: 'none' });
  });

  it('a downloaded catalogue model is local', () => {
    expect(choose({ saved: 'tiny', installed: [{ id: 'tiny' }] }).saved).toEqual({ kind: 'local', id: 'tiny' });
  });

  it('a catalogue model no longer on disk is said missing, and offered back as itself', () => {
    const c = choose({ saved: 'big-rec', installed: [{ id: 'tiny' }] });
    expect(c.saved).toEqual({ kind: 'missing', id: 'big-rec', label: 'Label big-rec' });
    expect(c.offer?.id).toBe('big-rec');
  });

  it('a string the catalogue does not know stays an Ollama tag', () => {
    expect(choose({ saved: 'llama3.2:latest' }).saved).toEqual({ kind: 'ollama', tag: 'llama3.2:latest' });
  });
});

describe('what the picker offers to download', () => {
  it('nothing on disk: the lightest recommended model that only answers', () => {
    // thinker, coder and old are lighter, and each one is the wrong tool.
    expect(choose().offer?.id).toBe('small-rec');
  });

  it('a model already on disk: no offer', () => {
    expect(choose({ installed: [{ id: 'tiny' }] }).offer).toBeNull();
  });

  it('never offers what the machine cannot host', () => {
    const registry = [entry('fits', 3, ['recommended'], 6), entry('too-big', 1, ['recommended'], 32)];
    expect(choose({ registry, totalRamGb: 8 }).offer?.id).toBe('fits');
  });

  it('an unknown amount of memory hides nothing', () => {
    const registry = [entry('big', 3, ['recommended'], 6), entry('huge-ram', 1, ['recommended'], 64)];
    expect(choose({ registry, totalRamGb: null }).offer?.id).toBe('huge-ram');
  });
});
