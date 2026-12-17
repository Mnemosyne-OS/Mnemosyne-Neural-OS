// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BrandKitPanel.test.tsx — choosing a charter without being lied to about it.
 *
 * The picker is a window onto a vault that can hold hundreds of images. Two
 * ways to mislead someone here, and both are held below: showing 48 tiles with
 * no number, which reads as "that is all there is", and offering a filter that
 * looks like it searched the vault when it only narrowed what was loaded.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react';
import BrandKitPanel from './BrandKitPanel';
import { mockMnemo } from '../../../../../test/setup';
import { KIT_MAX_PICKS, type KitState } from './brandKit';

const VAULTS = [{ workspaceId: 'w1', name: 'Brand' }];
const TEXT_VAULTS = [{ id: 'notes', name: 'Notes' }];

const kitState = (picks: Array<{ filePath: string; name: string }> = []): KitState => ({
  kits: [{
    id: 'k1', name: 'Mnemosyne', picks,
    browse: { workspaceId: 'w1', spine: '', pinnedOnly: false },
  }],
  activeId: 'k1',
  enabled: true,
});

const page = (from: number, count: number) => Array.from({ length: count }, (_, i) => ({
  chronicleId: from + i,
  filePath: `C:\\v\\img${from + i}.png`,
  fileName: `img${from + i}.png`,
  thumbDataUrl: 'data:image/png;base64,AAA',
}));

async function mount(state: KitState, onState = vi.fn()) {
  await act(async () => {
    render(<BrandKitPanel state={state} onState={onState} vaults={VAULTS} textVaults={TEXT_VAULTS} refsMax={4} />);
  });
  return onState;
}

beforeEach(() => {
  localStorage.setItem('mnemo_lang', 'en');
  mockMnemo.theia.galleryImages.mockResolvedValue({
    success: true, data: { images: page(0, 3), total: 3, categories: null },
  });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('what the picker admits', () => {
  it('says how many are shown out of how many the vault holds', async () => {
    mockMnemo.theia.galleryImages.mockResolvedValue({
      success: true, data: { images: page(0, 48), total: 130, categories: null },
    });
    await mount(kitState());
    // 🚨 A grid that stops at 48 with no number reads as the whole vault.
    expect(await screen.findByText('48 shown of 130')).toBeInTheDocument();
  });

  it('offers more only when the vault says there IS more', async () => {
    await mount(kitState());
    await screen.findByText('3 shown of 3');
    expect(screen.queryByText('More')).not.toBeInTheDocument();
  });

  it('appends the next page rather than replacing the one you were reading', async () => {
    mockMnemo.theia.galleryImages
      .mockResolvedValueOnce({ success: true, data: { images: page(0, 48), total: 60, categories: null } })
      // The host pays the COUNT on the first page only: a later page answers
      // null, and that must not wipe the total.
      .mockResolvedValueOnce({ success: true, data: { images: page(48, 12), total: null, categories: null } });
    await mount(kitState());
    fireEvent.click(await screen.findByText('More'));
    expect(await screen.findByText('60 shown of 60')).toBeInTheDocument();
    expect(mockMnemo.theia.galleryImages.mock.calls[1][0].offset).toBe(48);
  });

  it('never claims to have searched the vault, only what is loaded', async () => {
    mockMnemo.theia.galleryImages.mockResolvedValue({
      success: true, data: { images: page(0, 3), total: 130, categories: null },
    });
    await mount(kitState());
    const box = await screen.findByPlaceholderText('Filter the loaded ones…');
    fireEvent.change(box, { target: { value: 'img2' } });
    // 🚨 NOT '1 shown of 130': that would claim the filter searched the whole
    // vault. It counts against what is LOADED, which is all it touched.
    expect(await screen.findByText('1 of 3 loaded')).toBeInTheDocument();
    expect(screen.queryByText(/of 130/)).not.toBeInTheDocument();
    // No second call: nothing was asked of the vault.
    expect(mockMnemo.theia.galleryImages).toHaveBeenCalledTimes(1);
  });

  it('says the vault list is empty instead of rendering an empty selector', async () => {
    // "No vault holds indexed images" and "this is broken" look identical
    // otherwise.
    await act(async () => {
      render(<BrandKitPanel state={kitState()} onState={vi.fn()} vaults={[]} textVaults={TEXT_VAULTS} refsMax={4} />);
    });
    expect(await screen.findByText(/no vault holds indexed images/i)).toBeInTheDocument();
  });

  it('shows the reason a browse failed, never an empty grid', async () => {
    mockMnemo.theia.galleryImages.mockResolvedValue({ success: false, error: 'VAULT_NOT_MOUNTED' });
    await mount(kitState());
    expect(await screen.findByText('VAULT_NOT_MOUNTED')).toBeInTheDocument();
  });
});

describe('ticking a picture', () => {
  it('adds it to the kit', async () => {
    const onState = await mount(kitState());
    fireEvent.click(await screen.findByLabelText('img1.png'));
    await waitFor(() => expect(onState).toHaveBeenCalled());
    const next = onState.mock.calls[0]![0] as KitState;
    expect(next.kits[0]!.picks.map(p => p.name)).toEqual(['img1.png']);
  });

  it('says the kit is full rather than evicting an earlier choice', async () => {
    const picks = Array.from({ length: KIT_MAX_PICKS }, (_, i) => ({
      filePath: `C:\\v\\p${i}.png`, name: `p${i}.png`,
    }));
    const onState = await mount(kitState(picks));
    expect(await screen.findByText(/kit is full/i)).toBeInTheDocument();
    fireEvent.click(await screen.findByLabelText('img1.png'));
    // togglePick returns the SAME kit at the cap, so the state is unchanged.
    const next = onState.mock.calls[0]?.[0] as KitState | undefined;
    expect(next?.kits[0]!.picks).toHaveLength(KIT_MAX_PICKS);
  });
});

describe('a picture goes onto the board by dragging it (doc 92 §28)', () => {
  it('each thumbnail carries its path, and says it can be dragged', async () => {
    await mount(kitState());
    const tile = await screen.findByTestId('kit-image-1');
    expect(tile.getAttribute('draggable')).toBe('true');
    const store = new Map<string, string>();
    const dt = { effectAllowed: 'none', setData: (k: string, v: string) => store.set(k, v), getData: (k: string) => store.get(k) ?? '', types: [] };
    fireEvent.dragStart(tile, { dataTransfer: dt });
    expect(store.get('application/x-mnemo-kit-image')).toBe('C:\\v\\img1.png');
    expect(screen.getByText('Drag a picture onto the board to use it there.')).toBeInTheDocument();
  });
});

describe('a picture added to the folder while the panel is open (doc 92 §29)', () => {
  it('shows as a loading tile, and the grid reloads itself when the pass over this vault lands', async () => {
    let onEvent: ((e: Record<string, string>) => void) | null = null;
    let onIndex: ((p: { vaultName: string; derived: number; failed: number; done: number; total: number; finished?: true }) => void) | null = null;
    mockMnemo.docwatch.onEvent.mockImplementation((cb: typeof onEvent) => { onEvent = cb; return () => {}; });
    mockMnemo.theia.onIndexProgress.mockImplementation((cb: typeof onIndex) => { onIndex = cb; return () => {}; });
    await mount(kitState());
    await screen.findByTestId('kit-image-1');
    act(() => { onEvent?.({ type: 'ingested', vaultId: 'w1', vaultName: 'Brand', fileName: 'new.png', filePath: 'C:/v/new.png' }); });
    expect(screen.getByTestId('kit-arrivals').textContent).toContain('new.png');
    expect(screen.getByText('1 new picture(s) being prepared…')).toBeInTheDocument();

    mockMnemo.theia.galleryImages.mockResolvedValue({
      success: true,
      data: { images: [...page(0, 3), { chronicleId: 99, filePath: 'C:/v/new.png', fileName: 'new.png', thumbDataUrl: 'data:image/png;base64,AAA' }], total: 4, categories: null },
    });
    // A pass over ANOTHER vault reloads nothing.
    const calls = mockMnemo.theia.galleryImages.mock.calls.length;
    await act(async () => { onIndex?.({ vaultName: 'Photos', derived: 1, failed: 0, done: 1, total: 1, finished: true }); });
    expect(mockMnemo.theia.galleryImages.mock.calls.length).toBe(calls);
    await act(async () => { onIndex?.({ vaultName: 'Brand', derived: 1, failed: 0, done: 1, total: 1, finished: true }); });
    await screen.findByTestId('kit-image-99');
    expect(screen.queryByTestId('kit-arrivals')).toBeNull();
  });
});

describe('the kit reads as pictures, and comes out of the palette (doc 92 §30)', () => {
  it('shows the chosen pictures as thumbnails, and one press takes one out', async () => {
    mockMnemo.stickers.fileThumb.mockResolvedValue({ success: true, data: 'data:image/png;base64,AAA' });
    const onState = await mount(kitState([{ filePath: 'C:/v/logo.png', name: 'logo.png' }, { filePath: 'C:/v/mark.png', name: 'mark.png' }]));
    expect(screen.getByText('In the kit · 2/' + KIT_MAX_PICKS)).toBeInTheDocument();
    expect(await screen.findByAltText('logo.png')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Remove logo.png from the kit'));
    const next = onState.mock.calls.at(-1)?.[0] as KitState;
    expect(next.kits[0]!.picks.map(p => p.name)).toEqual(['mark.png']);
  });

  it('an empty kit says how to fill it', async () => {
    await mount(kitState());
    expect(screen.getByText('Click a picture below to add it to the kit.')).toBeInTheDocument();
  });

  it('a pick whose file is gone is marked, never shown as a blank', async () => {
    mockMnemo.stickers.fileThumb.mockResolvedValue({ success: false, error: 'ENOENT' });
    await mount(kitState([{ filePath: 'C:/v/gone.png', name: 'gone.png' }]));
    await waitFor(() => expect(screen.getByTitle('gone.png · file not found')).toBeInTheDocument());
  });

  it('one icon detaches it, and only where it can be detached', async () => {
    const onDetach = vi.fn();
    await act(async () => {
      render(<BrandKitPanel state={kitState()} onState={vi.fn()} vaults={VAULTS} textVaults={TEXT_VAULTS} refsMax={4} onDetach={onDetach} />);
    });
    fireEvent.click(screen.getByLabelText('Detach the kit'));
    expect(onDetach).toHaveBeenCalledTimes(1);
    cleanup();
    await mount(kitState());
    expect(screen.queryByLabelText('Detach the kit')).toBeNull();
  });
});
