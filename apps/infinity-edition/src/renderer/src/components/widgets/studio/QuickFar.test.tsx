// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * QuickFar.test.tsx — the far view's target, its tiles, its composer and the
 * delete question (doc 92 §32-§33).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within, act } from '@testing-library/react';
import QuickFar, { type QuickFarProps } from './QuickFar';
import { makeJob, type QuickJob, type QuickModel } from './quickBatch';

const t = (k: string, vars?: Record<string, string | number>): string =>
  (vars ? `${k}:${Object.values(vars).join(',')}` : k);

const model = (route: QuickModel['route'], id: string, label = id.toUpperCase(), vendor = ''): QuickModel => ({
  key: `${route}|${id}`, route, id, label, method: 'generateContent', vendor, local: route === 'local',
});

const MODELS = [
  model('mnemo', 'flash'),
  model('gemini', 'nano-pro-a', 'Nano Banana Pro'),
  model('gemini', 'nano-pro-b', 'Nano Banana Pro'),
  model('openai', 'gpt'),
  model('local', 'sd15'),
  model('local', 'nitro'),
];

function setup(over: Partial<QuickFarProps> = {}, composer: Partial<QuickFarProps['composer']> = {}) {
  const props: QuickFarProps = {
    jobs: [],
    pictureOf: () => null,
    draft: '',
    pickCount: 0,
    onOpenPlane: vi.fn(),
    onRemove: vi.fn(),
    onRetry: vi.fn(),
    onClear: vi.fn(),
    onAgain: vi.fn(),
    onKeep: vi.fn(),
    keptOf: () => null,
    onDelete: vi.fn(async () => null),
    fileShared: () => false,
    errorText: code => `err:${code}`,
    doorLabel: r => `door:${r}`,
    t,
    children: <div data-testid="scenery">the board</div>,
    ...over,
    composer: {
      models: MODELS,
      picks: [],
      onPicks: vi.fn(),
      prompt: '',
      onPrompt: vi.fn(),
      aspect: '',
      onAspect: vi.fn(),
      aspects: ['1:1', '16:9'],
      onAssist: vi.fn(),
      assisting: false,
      ownWords: null,
      onRestoreWords: vi.fn(),
      assistError: null,
      onGenerate: vi.fn(),
      kitName: null,
      onOpenStudio: vi.fn(),
      doorLabel: r => `door:${r}`,
      t,
      modelsState: 'ready',
      modelsError: null,
      onRetryModels: vi.fn(),
      ...composer,
    },
  };
  render(<QuickFar {...props} />);
  return props;
}

const open = () => fireEvent.click(screen.getByTestId('studio-quick-open'));
const job = (id: string, m: QuickModel, change: Partial<QuickJob> = {}): QuickJob =>
  ({ ...makeJob(id, m, 'a fox', '1:1'), ...change });

afterEach(() => { cleanup(); });

describe('QuickFar — from afar', () => {
  it('shows the board as scenery when no batch is on screen', () => {
    setup();
    expect(screen.getByTestId('scenery')).toBeTruthy();
    expect(screen.queryByTestId('studio-quick-tiles')).toBeNull();
    expect(screen.getByTestId('studio-quick-open').textContent).toContain('imageStudio.quick.create');
  });

  it('names what the next press will draw: the words, and how many models', () => {
    setup({ draft: 'a paper fox in the rain', pickCount: 3 });
    const target = screen.getByTestId('studio-quick-open');
    expect(target.textContent).toContain('a paper fox in the rain');
    expect(target.textContent).toContain('×3');
  });

  it('opens the composer at screen size, outside the plane', () => {
    setup();
    open();
    const composer = screen.getByTestId('studio-quick-composer');
    // Portalled: not inside the far view, which is painted at the board's zoom.
    expect(screen.getByTestId('studio-quick-far').contains(composer)).toBe(false);
    expect(screen.getByTestId('studio-quick-open').getAttribute('aria-expanded')).toBe('true');
  });

  it('closes the composer on a press anywhere else', () => {
    setup();
    open();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByTestId('studio-quick-composer')).toBeNull();
  });
});

describe('QuickFar — the tiles', () => {
  it('a waiting local model shows its turn, and can be taken out', () => {
    const p = setup({ jobs: [job('a', MODELS[4]!, { stage: 'loading', startedAt: 1 }), job('b', MODELS[5]!)] });
    const tile = screen.getByTestId('studio-quick-tile-b');
    expect(tile.getAttribute('data-stage')).toBe('queued');
    expect(tile.textContent).toContain('imageStudio.quick.queued:1');
    fireEvent.click(screen.getByTestId('studio-quick-remove-b'));
    expect(p.onRemove).toHaveBeenCalledWith('quick-b');
    // A model already loading cannot be taken out from here.
    expect(screen.queryByTestId('studio-quick-remove-a')).toBeNull();
  });

  it('a local picture forms from its steps, with its percentage', () => {
    setup({ jobs: [job('a', MODELS[4]!, { stage: 'drawing', pct: 42, preview: 'data:image/jpeg;base64,AA', startedAt: 1 })] });
    const tile = screen.getByTestId('studio-quick-tile-a');
    const img = tile.querySelector('img.qs-latent') as HTMLImageElement;
    expect(img.getAttribute('src')).toBe('data:image/jpeg;base64,AA');
    expect(tile.textContent).toContain('42 %');
    expect((tile.querySelector('.qs-bar > i') as HTMLElement).style.width).toBe('42%');
  });

  it('a cloud picture shows a clock, never a percentage nobody measured', () => {
    setup({ jobs: [job('a', MODELS[0]!, { stage: 'drawing', startedAt: Date.now() - 12_000 })] });
    const tile = screen.getByTestId('studio-quick-tile-a');
    expect(tile.textContent).toMatch(/imageStudio\.quick\.seconds:1[12]/);
    expect(tile.textContent).not.toContain('%');
    expect(tile.querySelector('.qs-bar')).toBeNull();
  });

  it('a finished picture opens its plane', () => {
    const p = setup({
      jobs: [job('a', MODELS[0]!, { stage: 'done', pct: 100 })],
      pictureOf: id => (id === 'a' ? 'data:image/png;base64,BB' : null),
    });
    const tile = screen.getByTestId('studio-quick-tile-a');
    expect((tile.querySelector('img.qs-develop') as HTMLImageElement).getAttribute('src')).toBe('data:image/png;base64,BB');
    fireEvent.click(tile);
    expect(p.onOpenPlane).toHaveBeenCalledWith('a');
  });

  it('a local picture says while its model is being let go', () => {
    setup({ jobs: [job('a', MODELS[4]!, { stage: 'done', released: false })] });
    expect(screen.getByTestId('studio-quick-tile-a').textContent).toContain('imageStudio.quick.releasing');
  });

  it('a failed picture says why, can be tried again, and goes without a question', () => {
    const p = setup({ jobs: [job('a', MODELS[3]!, { stage: 'failed', error: 'NO_API_KEY' })] });
    expect(screen.getByTestId('studio-quick-tile-a').textContent).toContain('err:NO_API_KEY');
    fireEvent.click(screen.getByTestId('studio-quick-retry-a'));
    expect(p.onRetry).toHaveBeenCalledWith('quick-a');
    // No file behind a failure: nothing to ask about it.
    fireEvent.click(screen.getByTestId('studio-quick-delete-a'));
    expect(screen.queryByTestId('studio-quick-delete-dialog')).toBeNull();
    expect(p.onDelete).toHaveBeenCalledWith('quick-a', 'plan');
  });

  it('a finished picture can be drawn again and kept', () => {
    const p = setup({ jobs: [job('a', MODELS[0]!, { stage: 'done' })] });
    fireEvent.click(screen.getByTestId('studio-quick-again-a'));
    expect(p.onAgain).toHaveBeenCalledWith('quick-a');
    fireEvent.click(screen.getByTestId('studio-quick-keep-a'));
    expect(p.onKeep).toHaveBeenCalledWith('a');
    // Neither act opens the plane: they sit beside the picture, not on it.
    expect(p.onOpenPlane).not.toHaveBeenCalled();
  });

  it('a kept picture says where, and offers no second keep', () => {
    setup({ jobs: [job('a', MODELS[0]!, { stage: 'done' })], keptOf: () => 'Photos' });
    expect(screen.getByTestId('studio-quick-kept-a').textContent).toBe('imageStudio.quick.kept · Photos');
    expect(screen.queryByTestId('studio-quick-keep-a')).toBeNull();
  });

  it('kept somewhere unnamed still says kept', () => {
    setup({ jobs: [job('a', MODELS[0]!, { stage: 'done' })], keptOf: () => '' });
    expect(screen.getByTestId('studio-quick-kept-a').textContent).toBe('imageStudio.quick.kept');
  });

  it('deleting a picture asks what happens to its FILE, and does what was answered', async () => {
    const p = setup({ jobs: [job('a', MODELS[0]!, { stage: 'done' })] });
    fireEvent.click(screen.getByTestId('studio-quick-delete-a'));
    const dialog = screen.getByTestId('studio-quick-delete-dialog');
    expect(screen.getByTestId('studio-quick-far').contains(dialog)).toBe(false);
    expect(p.onDelete).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByTestId('studio-quick-delete-disk')); });
    expect(p.onDelete).toHaveBeenCalledWith('quick-a', 'disk');
    expect(screen.queryByTestId('studio-quick-delete-dialog')).toBeNull();
  });

  it('"off the board only" is its own answer', async () => {
    const p = setup({ jobs: [job('a', MODELS[0]!, { stage: 'done' })] });
    fireEvent.click(screen.getByTestId('studio-quick-delete-a'));
    await act(async () => { fireEvent.click(screen.getByTestId('studio-quick-delete-plan')); });
    expect(p.onDelete).toHaveBeenCalledWith('quick-a', 'plan');
  });

  it('a file that could not be deleted is said, and the question stays', async () => {
    setup({ jobs: [job('a', MODELS[0]!, { stage: 'done' })], onDelete: vi.fn(async () => 'EBUSY') });
    fireEvent.click(screen.getByTestId('studio-quick-delete-a'));
    await act(async () => { fireEvent.click(screen.getByTestId('studio-quick-delete-disk')); });
    expect(screen.getByTestId('studio-quick-delete-error').textContent).toContain('err:EBUSY');
    expect(screen.getByTestId('studio-quick-delete-dialog')).toBeTruthy();
  });

  it('cancel and Escape leave the picture alone', () => {
    const p = setup({ jobs: [job('a', MODELS[0]!, { stage: 'done' })] });
    fireEvent.click(screen.getByTestId('studio-quick-delete-a'));
    fireEvent.click(screen.getByTestId('studio-quick-delete-cancel'));
    expect(screen.queryByTestId('studio-quick-delete-dialog')).toBeNull();
    fireEvent.click(screen.getByTestId('studio-quick-delete-a'));
    // Focus sits in the question, so Escape is typed there.
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(screen.queryByTestId('studio-quick-delete-dialog')).toBeNull();
    expect(p.onDelete).not.toHaveBeenCalled();
  });

  it('a file another plane still shows is not offered to erase', () => {
    setup({ jobs: [job('a', MODELS[0]!, { stage: 'done' })], fileShared: () => true });
    fireEvent.click(screen.getByTestId('studio-quick-delete-a'));
    const disk = screen.getByTestId('studio-quick-delete-disk') as HTMLButtonElement;
    expect(disk.disabled).toBe(true);
    expect(disk.textContent).toContain('imageStudio.quick.deleteShared');
    expect((screen.getByTestId('studio-quick-delete-plan') as HTMLButtonElement).disabled).toBe(false);
  });

  it('keys typed in the question never reach the studio', () => {
    const seen = vi.fn();
    window.addEventListener('keydown', seen);
    try {
      setup({ jobs: [job('a', MODELS[0]!, { stage: 'done' })] });
      fireEvent.click(screen.getByTestId('studio-quick-delete-a'));
      fireEvent.keyDown(screen.getByTestId('studio-quick-delete-plan'), { key: 'Delete' });
      expect(seen).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', seen);
    }
  });

  it('offers to close the results only once one is finished', () => {
    setup({ jobs: [job('a', MODELS[0]!, { stage: 'drawing', startedAt: 1 })] });
    expect(screen.queryByTestId('studio-quick-clear')).toBeNull();
    cleanup();
    const p = setup({ jobs: [job('a', MODELS[0]!, { stage: 'done' })] });
    fireEvent.click(screen.getByTestId('studio-quick-clear'));
    expect(p.onClear).toHaveBeenCalled();
  });
});

describe('QuickComposer — a rewrite refused for want of credit', () => {
  const credits = () => window.mnemo.credits as unknown as { purchaseOptions: ReturnType<typeof vi.fn> };
  const NO_PACKS = { success: true, data: { enabled: false, packs: [], license: null } };

  it('shows the packs under the failure; another failure shows none', async () => {
    credits().purchaseOptions.mockResolvedValue({
      success: true, data: { enabled: true, packs: [{ id: 'p5', usdMicro: 5_000_000, url: 'https://checkout.example/p5' }], license: null },
    });
    try {
      setup({}, { prompt: 'a fox', assistError: { text: 'no credit grant', credit: 'no_account' } });
      open();
      expect(screen.getByTestId('studio-quick-assist-error').textContent).toBe('no credit grant');
      const composer = screen.getByTestId('studio-quick-composer');
      expect(await within(composer).findByRole('button', { name: '$5' })).toBeTruthy();

      cleanup();
      setup({}, { prompt: 'a fox', assistError: { text: 'bad key', credit: null } });
      open();
      expect(screen.getByTestId('studio-quick-assist-error').textContent).toBe('bad key');
      // Let the packs' read settle: a door that would come late must not come at all.
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });
      expect(screen.queryByRole('button', { name: '$5' }), 'packs under a failure buying does not fix').toBeNull();
      expect(screen.queryByTestId('studio-quick-credit-packs')).toBeNull();
    } finally {
      credits().purchaseOptions.mockResolvedValue(NO_PACKS);
    }
  });
});

describe('QuickComposer — cloud and this machine, apart', () => {
  it('shows ONE cloud door at a time, never this machine beside it', () => {
    setup();
    open();
    const models = screen.getByTestId('studio-quick-models');
    expect(within(models).getByTestId('studio-quick-model-mnemo|flash')).toBeTruthy();
    expect(within(models).queryByTestId('studio-quick-model-gemini|nano-pro-a')).toBeNull();
    expect(within(models).queryByTestId('studio-quick-model-local|sd15')).toBeNull();
    fireEvent.click(screen.getByTestId('studio-quick-door-gemini'));
    expect(within(models).getByTestId('studio-quick-model-gemini|nano-pro-a')).toBeTruthy();
    expect(within(models).queryByTestId('studio-quick-model-mnemo|flash')).toBeNull();
  });

  it('tells two models of one name apart by their id', () => {
    setup();
    open();
    fireEvent.click(screen.getByTestId('studio-quick-door-gemini'));
    expect(screen.getByTestId('studio-quick-model-gemini|nano-pro-a').textContent).toContain('nano-pro-a');
    expect(screen.getByTestId('studio-quick-model-gemini|nano-pro-b').textContent).toContain('nano-pro-b');
  });

  it('opens on the door of the first pick, and counts picks per door', () => {
    setup({}, { picks: ['openai|gpt'] });
    open();
    expect(screen.getByTestId('studio-quick-door-openai').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('studio-quick-door-openai').textContent).toContain('1');
  });

  it('a press picks a model', () => {
    const p = setup();
    open();
    fireEvent.click(screen.getByTestId('studio-quick-model-mnemo|flash'));
    expect(p.composer.onPicks).toHaveBeenCalledWith(['mnemo|flash']);
  });

  it('numbers the local picks in the order they will run', () => {
    setup({}, { picks: ['local|nitro', 'local|sd15'] });
    open();
    fireEvent.click(screen.getByTestId('studio-quick-tab-local'));
    expect(screen.getByTestId('studio-quick-model-local|nitro').getAttribute('data-badge')).toBe('1');
    expect(screen.getByTestId('studio-quick-model-local|sd15').getAttribute('data-badge')).toBe('2');
  });

  it('lists every pick of both places in one row, where one can be taken back', () => {
    const p = setup({}, { picks: ['mnemo|flash', 'local|sd15'] });
    open();
    const row = screen.getByTestId('studio-quick-picks');
    expect(row.textContent).toContain('FLASH');
    expect(row.textContent).toContain('SD15');
    fireEvent.click(screen.getByTestId('studio-quick-unpick-local|sd15'));
    expect(p.composer.onPicks).toHaveBeenCalledWith(['mnemo|flash']);
  });

  it('a door with many models gets a filter', () => {
    const many = Array.from({ length: 14 }, (_, i) => model('openrouter', `m${i}`, i === 3 ? 'Seedream' : `Model ${i}`, 'Maker'));
    setup({}, { models: many });
    open();
    fireEvent.change(screen.getByTestId('studio-quick-filter'), { target: { value: 'seedream' } });
    const tiles = within(screen.getByTestId('studio-quick-models')).getAllByRole('button');
    expect(tiles).toHaveLength(1);
    expect(tiles[0]!.textContent).toContain('Seedream');
  });

  it('counts the pictures on the button, and waits for words', () => {
    setup({}, { picks: ['mnemo|flash', 'local|sd15'], prompt: '' });
    open();
    const go = screen.getByTestId('studio-quick-generate') as HTMLButtonElement;
    expect(go.textContent).toContain('imageStudio.quick.generate:2');
    expect(go.disabled).toBe(true);
  });

  it('generates on the button and on Ctrl+Enter, and closes', () => {
    const p = setup({}, { picks: ['mnemo|flash'], prompt: 'a fox' });
    open();
    fireEvent.keyDown(screen.getByTestId('studio-quick-prompt'), { key: 'Enter', ctrlKey: true });
    expect(p.composer.onGenerate).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('studio-quick-composer')).toBeNull();
  });

  it('asks for no picture without a model', () => {
    setup({}, { picks: [], prompt: 'a fox' });
    open();
    const go = screen.getByTestId('studio-quick-generate') as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    expect(go.textContent).toContain('imageStudio.quick.pickOne');
  });

  it('keeps the typed words one press away after a rewrite', () => {
    const p = setup({}, { prompt: 'a long improved paragraph', ownWords: 'a fox' });
    open();
    fireEvent.click(screen.getByTestId('studio-quick-restore'));
    expect(p.composer.onRestoreWords).toHaveBeenCalled();
  });

  it('says that a brand kit switched on does not ride from here', () => {
    setup({}, { kitName: 'Atelier' });
    open();
    expect(screen.getByTestId('studio-quick-kit').textContent).toContain('imageStudio.quick.kitHome:Atelier');
  });

  it('says the models are being read, never "no model" while they are', () => {
    setup({}, { modelsState: 'loading' });
    open();
    expect(screen.getByTestId('studio-quick-models-loading').textContent).toContain('imageStudio.quick.modelsLoading');
    expect(screen.queryByTestId('studio-quick-none')).toBeNull();
  });

  it('says the models could not be read, and offers to ask again', () => {
    const p = setup({}, { modelsState: 'error', modelsError: 'TIMEOUT' });
    open();
    const box = screen.getByTestId('studio-quick-models-error');
    expect(box.textContent).toContain('imageStudio.quick.modelsFailed:TIMEOUT');
    fireEvent.click(within(box).getByRole('button'));
    expect(p.composer.onRetryModels).toHaveBeenCalled();
  });

  it('keys typed in the composer never reach the studio, and Escape still closes it', () => {
    const seen = vi.fn();
    window.addEventListener('keydown', seen);
    try {
      setup();
      open();
      fireEvent.keyDown(screen.getByTestId('studio-quick-model-mnemo|flash'), { key: 'Delete' });
      expect(seen).not.toHaveBeenCalled();
      fireEvent.keyDown(screen.getByTestId('studio-quick-prompt'), { key: 'Escape' });
      expect(screen.queryByTestId('studio-quick-composer')).toBeNull();
    } finally {
      window.removeEventListener('keydown', seen);
    }
  });

  it('offers the studio when this machine has no downloaded model', () => {
    const p = setup({}, { models: MODELS.filter(m => !m.local) });
    open();
    fireEvent.click(screen.getByTestId('studio-quick-tab-local'));
    expect(screen.getByTestId('studio-quick-none').textContent).toContain('imageStudio.quick.noLocal');
    fireEvent.click(within(screen.getByTestId('studio-quick-none')).getByRole('button'));
    expect(p.composer.onOpenStudio).toHaveBeenCalled();
  });
});
