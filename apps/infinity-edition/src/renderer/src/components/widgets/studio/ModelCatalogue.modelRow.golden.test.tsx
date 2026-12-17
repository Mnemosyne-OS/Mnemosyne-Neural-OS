// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ModelCatalogue's `modelRow`, pinned before it moves out of the component
 * (CONVENTIONS §4.3).
 *
 * Each scenario renders the catalogue with one set of props and records the
 * whole DOM, then clicks and blurs every button in turn and records the calls
 * that reach the props and the bridge. The rows cover: idle, the running
 * download (with and without a percentage or a stage), another row busy, a
 * failed download (with and without the host's error), a stopped one, the
 * armed delete, gated rows with and without an account, the suggested model,
 * and both the grouped and the flat sorts.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, afterEach } from 'vitest';
import { join } from 'node:path';
import { render, fireEvent, cleanup } from '@testing-library/react';
import ModelCatalogue, { type ModelCatalogueProps } from './ModelCatalogue';
import type { Catalogue, CatalogueModel, SortMode } from './localModels';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

afterEach(() => { cleanup(); });

function model(id: string, over: Partial<CatalogueModel> = {}): CatalogueModel {
  return {
    id, repo: `org/${id}`, label: `Model ${id}`, license: `licence of ${id}`,
    category: 'illustration', approxBytes: 4_200_000_000, fit: 'comfortable', ready: false, gated: false,
    ...over,
  };
}

const MODELS: CatalogueModel[] = [
  model('a'),
  model('b', { category: 'anime', fit: 'slow', ready: true }),
  model('c', { category: 'photo', fit: 'tight', gated: true }),
  model('d', { category: 'photo', fit: 'unknown', gated: true, ready: true }),
  model('e', { category: 'fast', approxBytes: 900_000_000 }),
  model('f', { category: 'heavy' }),
];

function catalogue(over: Partial<Catalogue> = {}): Catalogue {
  return {
    cancelledModel: null,
    machine: { totalRamGb: 32, vramGb: 8 },
    models: MODELS,
    hf: { present: false, savedAt: null, seal: 'sealed', tokenUrl: 'https://hf.example/token' },
    recommended: 'a',
    custom: [{ id: 'x1', source: 'org/x1', label: 'Custom one', isLocalPath: false }],
    engineInstalled: true,
    depsReady: true,
    device: 'cuda',
    activeJob: null,
    lastFailure: null,
    ...over,
  };
}

interface Scenario {
  name: string;
  cat?: Partial<Catalogue>;
  busy?: string | null;
  pct?: number | null;
  stage?: string;
  sort?: SortMode;
  confirmingDelete?: string | null;
}

const SCENARIOS: Scenario[] = [
  { name: 'idle, grouped by category' },
  { name: 'idle, sorted flat', sort: 'machine' },
  { name: 'running with a percentage and a stage', busy: 'a', pct: 42, stage: 'unet' },
  { name: 'running with a percentage, no stage', busy: 'a', pct: 7, stage: '' },
  { name: 'running, total unknown, a stage', busy: 'e', pct: null, stage: 'resolving' },
  { name: 'running, total unknown, no stage', busy: 'e', pct: null, stage: '' },
  { name: 'another job holds the engine', busy: 'deps', pct: null, stage: '' },
  {
    name: 'a failed download, with the host error',
    cat: { lastFailure: { kind: 'model', modelId: 'a', error: 'disk full', at: 1 } },
  },
  {
    name: 'a failed download while busy is not shown as failed',
    busy: 'e', pct: 3,
    cat: { lastFailure: { kind: 'model', modelId: 'a', error: 'disk full', at: 1 } },
  },
  {
    name: 'a failure of another kind is not the row s',
    cat: { lastFailure: { kind: 'deps', modelId: 'a', error: 'pip', at: 1 } },
  },
  { name: 'a stopped download', cat: { cancelledModel: 'f' } },
  {
    name: 'stopped and failed on the same row: failed wins',
    cat: { cancelledModel: 'a', lastFailure: { kind: 'model', modelId: 'a', error: 'x', at: 1 } },
  },
  { name: 'the delete is armed', confirmingDelete: 'b' },
  { name: 'the delete is armed while busy', confirmingDelete: 'b', busy: 'a', pct: 50 },
  {
    name: 'gated rows with an account',
    cat: { hf: { present: true, savedAt: 1, seal: 'sealed', tokenUrl: 'https://hf.example/token' } },
    sort: 'quality',
  },
  { name: 'gated rows, no hf state at all', cat: { hf: undefined, recommended: 'c' } },
  { name: 'the suggested model is already ready', cat: { recommended: 'b' }, sort: 'fast' },
  {
    name: 'a failure on a gated row without an account',
    cat: { lastFailure: { kind: 'model', modelId: 'c', error: '403', at: 1 } },
  },
];

function play(s: Scenario): unknown {
  const calls: unknown[] = [];
  // A handler given straight to `onClick` receives the click itself: its type is
  // what it says, its time stamp would make the record depend on the clock.
  const arg = (a: unknown) => (a && typeof a === 'object' && 'nativeEvent' in a ? `event:${(a as unknown as { type: string }).type}` : a);
  const log = (name: string) => (...args: unknown[]) => { calls.push([name, ...args.map(arg)]); };
  const bridge = window.mnemo as unknown as Record<string, unknown>;
  const before = bridge['openExternal'];
  bridge['openExternal'] = (url: string) => { calls.push(['openExternal', url]); return Promise.resolve(); };
  try {
    const cat = catalogue(s.cat);
    const props: ModelCatalogueProps = {
      cat,
      busy: s.busy ?? null,
      pct: s.pct === undefined ? null : s.pct,
      stage: s.stage ?? '',
      sort: s.sort ?? 'category',
      // The panel owns the order; the test keeps the catalogue's.
      sorted: cat.models,
      onSort: log('onSort'),
      onDownload: log('onDownload'),
      onCancel: log('onCancel'),
      onDelete: log('onDelete'),
      confirmingDelete: s.confirmingDelete ?? null,
      onArmDelete: log('onArmDelete'),
      onRemove: log('onRemove'),
      source: '',
      onSource: log('onSource'),
      onAdd: log('onAdd'),
    };
    const { container } = render(<ModelCatalogue {...props} />);
    const html = container.innerHTML;
    const buttons = Array.from(container.querySelectorAll('button'));
    buttons.forEach((b, i) => {
      calls.push(['click', i, b.getAttribute('aria-label') ?? b.textContent]);
      fireEvent.click(b);
      fireEvent.blur(b);
    });
    cleanup();
    return { html, calls };
  } finally {
    bridge['openExternal'] = before;
  }
}

const GOLDEN = join(__dirname, 'ModelCatalogue.modelRow.golden.json');

describe('ModelCatalogue.modelRow, pinned (golden)', () => {
  it('every row draws and answers exactly as it did before the move', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
