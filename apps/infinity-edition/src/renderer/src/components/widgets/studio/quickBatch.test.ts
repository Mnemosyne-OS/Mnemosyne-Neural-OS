// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * quickBatch.test.ts — the arithmetic of the far view's batches (doc 92 §32).
 */
import { describe, it, expect } from 'vitest';
import {
  batchRow, doorsOf, filterModels, fitGrid, heightFor, makeJob, modelKey, nextLocal, orderPicks, parsePicks, progressed,
  queuePosition, quickModelsOf, subLineOf, togglePick, withNewBatch, QUICK_MAX_PICKS, type QuickModel, type QuickRouteRow,
} from './quickBatch';

const rows: QuickRouteRow[] = [
  { route: 'mnemo', available: true, models: [{ id: 'flash', label: 'Flash', method: 'generateContent' }] },
  { route: 'gemini', available: false, models: [{ id: 'flash', label: 'Flash', method: 'generateContent' }] },
  { route: 'openrouter', available: true, models: [
    { id: 'seedream', label: 'Seedream', method: 'generateContent', vendor: 'ByteDance' },
    { id: 'seedream', label: 'Seedream', method: 'generateContent', vendor: 'ByteDance' },
  ] },
  { route: 'local', available: true, models: [
    { id: 'sd15', label: 'SD 1.5', method: 'generateContent' },
    { id: 'nitro', label: 'Nitro', method: 'generateContent' },
  ] },
];
const models = quickModelsOf(rows);
const by = (key: string): QuickModel => models.find(m => m.key === key)!;

describe('the models a batch can use', () => {
  it('lists only doors that can draw, each model once', () => {
    expect(models.map(m => m.key)).toEqual(['mnemo|flash', 'openrouter|seedream', 'local|sd15', 'local|nitro']);
  });

  it('marks the local ones, and keeps the maker', () => {
    expect(by('local|sd15').local).toBe(true);
    expect(by('mnemo|flash').local).toBe(false);
    expect(by('openrouter|seedream').vendor).toBe('ByteDance');
  });

  it('answers nothing before the doors have answered', () => {
    expect(quickModelsOf(null)).toEqual([]);
  });
});

describe('the picks', () => {
  it('put the cloud first, then the local ones in the order they were picked', () => {
    const order = orderPicks(['local|nitro', 'mnemo|flash', 'local|sd15'], models).map(m => m.key);
    expect(order).toEqual(['mnemo|flash', 'local|nitro', 'local|sd15']);
  });

  it('drop a model no longer offered, and never draw one model twice', () => {
    const order = orderPicks(['gemini|flash', 'mnemo|flash', 'mnemo|flash'], models).map(m => m.key);
    expect(order).toEqual(['mnemo|flash']);
  });

  it('stop at the cap: each pick is a picture, often billed', () => {
    let picks: string[] = [];
    for (let i = 0; i < QUICK_MAX_PICKS + 3; i += 1) picks = togglePick(picks, `x|${i}`);
    expect(picks).toHaveLength(QUICK_MAX_PICKS);
    expect(togglePick(picks, 'x|0')).toHaveLength(QUICK_MAX_PICKS - 1);
  });

  it('read back from storage defensively', () => {
    expect(parsePicks(null)).toEqual([]);
    expect(parsePicks('not json')).toEqual([]);
    expect(parsePicks('{"a":1}')).toEqual([]);
    expect(parsePicks('["mnemo|flash", 3, "nopipe"]')).toEqual(['mnemo|flash']);
  });
});

describe('a job, step by step', () => {
  const job = makeJob('ab-1', by('local|sd15'), 'a fox', '1:1');

  it('carries its own job id, so each tile reads only its own steps', () => {
    expect(job.jobId).toBe('quick-ab-1');
    expect(modelKey('local', 'sd15')).toBe(job.model.key);
  });

  it('is loading while the engine reports `load`, drawing once it reports `draw`', () => {
    const loading = progressed(job, { pct: 5, stage: 'load' });
    expect(loading.stage).toBe('loading');
    const drawing = progressed(loading, { pct: 41.6, stage: 'draw', preview: 'data:image/jpeg;base64,AA' });
    expect(drawing).toMatchObject({ stage: 'drawing', pct: 42, preview: 'data:image/jpeg;base64,AA' });
    // A step without a preview keeps the last one: the tile does not flash empty.
    expect(progressed(drawing, { pct: 60, stage: 'draw' }).preview).toBe('data:image/jpeg;base64,AA');
  });

  it('ignores a late step once it has its answer', () => {
    const done = { ...job, stage: 'done' as const, pct: 100 };
    expect(progressed(done, { pct: 12, stage: 'draw' })).toBe(done);
  });
});

describe('the local queue', () => {
  const a = makeJob('a', by('local|sd15'), 'p', '');
  const b = makeJob('b', by('local|nitro'), 'p', '');
  const c = makeJob('c', by('mnemo|flash'), 'p', '');

  it('runs the first waiting local job, never a cloud one', () => {
    expect(nextLocal([c, a, b])?.boardId).toBe('a');
    expect(nextLocal([c, { ...a, stage: 'drawing' }, b])?.boardId).toBe('b');
    expect(nextLocal([c])).toBeNull();
  });

  it('numbers the waiting ones from 1', () => {
    expect(queuePosition([c, a, b], b.jobId)).toBe(2);
    expect(queuePosition([c, a, b], c.jobId)).toBeNull();
  });

  it('a new press keeps the pictures still coming and clears the finished ones', () => {
    const kept = withNewBatch([{ ...a, stage: 'done' }, { ...b, stage: 'drawing' }], [c]);
    expect(kept.map(j => j.boardId)).toEqual(['b', 'c']);
  });
});

describe('where the planes go', () => {
  it('heights follow the shape', () => {
    expect(heightFor('16:9', 320)).toBe(180);
    expect(heightFor('', 320)).toBe(320);
    expect(heightFor('0:4', 320)).toBe(320);
  });

  it('lands below everything already on the board, aligned on its left edge', () => {
    const spots = batchRow([{ x: 100, y: 0, w: 320, aspect: '' }, { x: 500, y: 50, w: 320, aspect: '9:16' }], 2, { x: 0, y: 0 });
    const lowest = 50 + Math.round((320 * 16) / 9);
    expect(spots[0]!.x).toBe(100);
    expect(spots[0]!.y).toBeGreaterThan(lowest);
    expect(spots[1]!.x).toBeGreaterThan(spots[0]!.x + 320);
    expect(spots[1]!.y).toBe(spots[0]!.y);
  });

  it('is centred under the eye on an empty board', () => {
    const spots = batchRow([], 2, { x: 1000, y: 1000 }, 300);
    const middle = (spots[0]!.x + spots[1]!.x + 300) / 2;
    expect(middle).toBe(1000);
  });
});

describe('the tile grid', () => {
  it('gives one picture the whole box', () => {
    expect(fitGrid(1, 800, 500, 1, 40, 10)).toEqual({ cols: 1, tileW: 460 });
  });

  it('puts six square pictures on three columns in a wide box', () => {
    expect(fitGrid(6, 900, 600, 1, 30, 10).cols).toBe(3);
  });

  it('answers 0 for a box not measured yet', () => {
    expect(fitGrid(3, 0, 0, 1, 30, 10).tileW).toBe(0);
  });
});

describe('cloud and this machine, apart (doc 92 §33)', () => {
  it('lists a local model only when its weights are on this disk', () => {
    const listed = quickModelsOf([{ route: 'local', available: true, models: [
      { id: 'sd15', label: 'SD 1.5', method: 'generateContent', onDisk: true },
      { id: 'org/repo', label: 'Not yet', method: 'generateContent', onDisk: false },
    ] }]);
    expect(listed.map(m => m.id)).toEqual(['sd15']);
  });

  it('a cloud model is never filtered by a disk', () => {
    const listed = quickModelsOf([{ route: 'openai', available: true, models: [
      { id: 'gpt', label: 'GPT', method: 'generateContent', onDisk: false },
    ] }]);
    expect(listed).toHaveLength(1);
  });

  it('cuts one side into its doors, in the order they came', () => {
    expect(doorsOf(models, false).map(d => d.route)).toEqual(['mnemo', 'openrouter']);
    expect(doorsOf(models, true).map(d => d.route)).toEqual(['local']);
    expect(doorsOf(models, true)[0]!.models).toHaveLength(2);
  });

  it('names the maker, and the id only when two models share a name', () => {
    const a: QuickModel = { ...by('mnemo|flash'), key: 'gemini|a', id: 'nano-a', label: 'Nano', vendor: '' };
    const b: QuickModel = { ...a, key: 'gemini|b', id: 'nano-b' };
    const c: QuickModel = { ...a, key: 'gemini|c', id: 'solo', label: 'Solo', vendor: 'Google' };
    expect(subLineOf(a, [a, b, c])).toBe('nano-a');
    expect(subLineOf(c, [a, b, c])).toBe('Google');
  });

  it('filters by every word typed, across name, maker and id', () => {
    const list = filterModels(models, 'seedream byte');
    expect(list.map(m => m.key)).toEqual(['openrouter|seedream']);
    expect(filterModels(models, '  ')).toHaveLength(models.length);
  });

  it('a new job has no parent; a job drawn again names the plane it came from', () => {
    expect(makeJob('a', by('mnemo|flash'), 'p', '').parentId).toBeNull();
    expect(makeJob('b', by('mnemo|flash'), 'p', '', 'a').parentId).toBe('a');
  });
});
