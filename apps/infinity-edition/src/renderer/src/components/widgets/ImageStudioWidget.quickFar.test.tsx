// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ImageStudioWidget.quickFar.test.tsx — the far view, wired to the real studio (doc 92 §32).
 *
 * The parts have their own tests; this one holds the joints: the doors the
 * studio already asked for become the composer's models, the near view's model
 * is the one picked by default, a press puts planes on the board and calls the
 * host once per model, and a local model is released after its picture.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/react';
import ImageStudioWidget from './ImageStudioWidget';
import { mockMnemo } from '../../../../test/setup';
import { WIDGET_FOCUS_EVENT } from '../canvas/canvasPan';
import { CAPTURE_ITEMS_EVENT } from '../canvas/captureDoorEvent';

vi.mock('../../hooks/useFarView', () => ({ useFarView: () => true }));

const shell = {
  id: 'image-studio' as never,
  initialX: 0, initialY: 0, zIndex: 1,
  canvasRef: { current: null },
  others: [],
  onFocus: () => {}, onClose: () => {}, onDragEnd: () => {}, onResizeEnd: () => {}, onGuide: () => {},
};

const ROUTES = [
  { route: 'gemini' as const, available: true, models: [
    { id: 'flash-image', label: 'Flash Image', method: 'generateContent' as const, route: 'gemini', supportsMask: false },
  ] },
  { route: 'mnemo' as const, available: false, reason: 'WALLET_LOCKED', models: [] },
  { route: 'local' as const, available: true, models: [
    { id: 'sd15', label: 'SD 1.5', method: 'generateContent' as const, route: 'local', supportsMask: true, refsMax: 0 },
  ] },
];

async function mountStudio() {
  await act(async () => { render(<ImageStudioWidget {...shell} />); });
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
  mockMnemo.theia.galleryVaults.mockResolvedValue({ success: true, data: { vaults: [] } });
  mockMnemo.stickers.imageData.mockResolvedValue({ success: true, data: 'data:image/png;base64,AAA' });
  mockMnemo.theia.generateImage.mockImplementation(async (req: { model?: { id: string } }) => ({
    success: true, data: { path: `C:/gen/${req.model?.id}.png`, model: req.model?.id ?? '', savedTo: null },
  }));
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('the studio from afar', () => {
  it('opens on the quick target, with the near view model already picked', async () => {
    await mountStudio();
    fireEvent.click(screen.getByTestId('studio-quick-open'));
    const flash = await screen.findByTestId('studio-quick-model-gemini|flash-image');
    expect(flash.getAttribute('aria-pressed')).toBe('true');
    // A door that cannot draw is not offered here: its reason lives in the near view.
    expect(screen.queryByTestId('studio-quick-model-mnemo|flash-image')).toBeNull();
  });

  it('draws one picture per picked model, lands each on its own plane, and releases the local one', async () => {
    await mountStudio();
    fireEvent.click(screen.getByTestId('studio-quick-open'));
    await screen.findByTestId('studio-quick-model-gemini|flash-image');
    fireEvent.click(screen.getByTestId('studio-quick-tab-local'));
    fireEvent.click(screen.getByTestId('studio-quick-model-local|sd15'));
    fireEvent.change(screen.getByTestId('studio-quick-prompt'), { target: { value: 'a paper fox' } });
    const go = screen.getByTestId('studio-quick-generate');
    expect(go.textContent).toContain('2');
    await act(async () => { fireEvent.click(go); });

    await waitFor(() => expect(mockMnemo.forge.unload).toHaveBeenCalled());
    type Sent = { route: string; model: { id: string }; jobId: string; preview?: boolean; prompt: string };
    const calls: Sent[] = (mockMnemo.theia.generateImage.mock.calls as unknown as Array<[Sent]>).map(c => c[0]);
    expect(calls.map(c => `${c.route}|${c.model.id}`).sort()).toEqual(['gemini|flash-image', 'local|sd15']);
    for (const c of calls) {
      expect(c.prompt).toBe('a paper fox');
      expect(c.jobId).toMatch(/^quick-/);
    }
    // Only the local engine is asked for its steps.
    expect(calls.find(c => c.route === 'local')?.preview).toBe(true);
    expect(calls.find(c => c.route === 'gemini')?.preview).toBeUndefined();
    // Two jobs, two different planes: never one file for two models.
    expect(new Set(calls.map(c => c.jobId)).size).toBe(2);

    await waitFor(() => {
      const tiles = screen.getAllByTestId(/^studio-quick-tile-/);
      expect(tiles).toHaveLength(2);
      for (const tile of tiles) expect(tile.getAttribute('data-stage')).toBe('done');
    });
  });

  it('a finished tile takes the camera to its plane', async () => {
    const focus = vi.fn();
    window.addEventListener(WIDGET_FOCUS_EVENT, focus);
    try {
      await mountStudio();
      fireEvent.click(screen.getByTestId('studio-quick-open'));
      await screen.findByTestId('studio-quick-model-gemini|flash-image');
      fireEvent.change(screen.getByTestId('studio-quick-prompt'), { target: { value: 'a moon' } });
      await act(async () => { fireEvent.click(screen.getByTestId('studio-quick-generate')); });
      const tile = await waitFor(() => {
        const el = screen.getAllByTestId(/^studio-quick-tile-/)[0]!;
        expect(el.getAttribute('data-stage')).toBe('done');
        return el;
      });
      fireEvent.click(tile);
      expect(focus).toHaveBeenCalledTimes(1);
      expect((focus.mock.calls[0]![0] as CustomEvent).detail).toEqual({ id: 'image-studio' });
    } finally {
      window.removeEventListener(WIDGET_FOCUS_EVENT, focus);
    }
  });
});

describe('judging a picture from afar (doc 92 §33)', () => {
  /** One cloud picture drawn and landed; its tile, once done. */
  async function onePicture(): Promise<HTMLElement> {
    await mountStudio();
    fireEvent.click(screen.getByTestId('studio-quick-open'));
    await screen.findByTestId('studio-quick-model-gemini|flash-image');
    fireEvent.change(screen.getByTestId('studio-quick-prompt'), { target: { value: 'a moon' } });
    await act(async () => { fireEvent.click(screen.getByTestId('studio-quick-generate')); });
    return waitFor(() => {
      const el = screen.getAllByTestId(/^studio-quick-tile-/)[0]!;
      expect(el.getAttribute('data-stage')).toBe('done');
      return el;
    });
  }
  const idOf = (tile: HTMLElement): string => tile.getAttribute('data-testid')!.replace('studio-quick-tile-', '');

  it('"delete completely" erases the file and takes the picture off', async () => {
    const tile = await onePicture();
    const id = idOf(tile);
    fireEvent.click(screen.getByTestId(`studio-quick-delete-${id}`));
    await act(async () => { fireEvent.click(screen.getByTestId('studio-quick-delete-disk')); });
    expect(mockMnemo.theia.generationDiscard).toHaveBeenCalledWith('C:/gen/flash-image.png');
    expect(screen.queryByTestId(`studio-quick-tile-${id}`)).toBeNull();
  });

  it('"off the board" leaves the file where it is', async () => {
    const tile = await onePicture();
    const id = idOf(tile);
    fireEvent.click(screen.getByTestId(`studio-quick-delete-${id}`));
    await act(async () => { fireEvent.click(screen.getByTestId('studio-quick-delete-plan')); });
    expect(mockMnemo.theia.generationDiscard).not.toHaveBeenCalled();
    expect(screen.queryByTestId(`studio-quick-tile-${id}`)).toBeNull();
  });

  it('a file the host could not erase keeps its picture, and says why', async () => {
    mockMnemo.theia.generationDiscard.mockResolvedValueOnce({ success: false, error: 'NOT_IN_STAGING' });
    const tile = await onePicture();
    const id = idOf(tile);
    fireEvent.click(screen.getByTestId(`studio-quick-delete-${id}`));
    await act(async () => { fireEvent.click(screen.getByTestId('studio-quick-delete-disk')); });
    expect(screen.getByTestId('studio-quick-delete-error').textContent).toContain('NOT_IN_STAGING');
    expect(screen.getByTestId(`studio-quick-tile-${id}`)).toBeTruthy();
  });

  it('draws again on the same model, beside the first', async () => {
    const tile = await onePicture();
    fireEvent.click(screen.getByTestId(`studio-quick-again-${idOf(tile)}`));
    await waitFor(() => expect(screen.getAllByTestId(/^studio-quick-tile-/)).toHaveLength(2));
    const sent = (mockMnemo.theia.generateImage.mock.calls as unknown as Array<[{ model: { id: string } }]>).map(c => c[0].model.id);
    expect(sent).toEqual(['flash-image', 'flash-image']);
  });

  it('lists only the local models whose weights are on this disk', async () => {
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: [
      ...ROUTES.slice(0, 2),
      { route: 'local' as const, available: true, models: [
        { id: 'sd15', label: 'SD 1.5', method: 'generateContent' as const, route: 'local', supportsMask: true, refsMax: 0, onDisk: true },
        { id: 'org-repo', label: 'Not here', method: 'generateContent' as const, route: 'local', supportsMask: true, refsMax: 0, onDisk: false },
      ] },
    ] } });
    await mountStudio();
    fireEvent.click(screen.getByTestId('studio-quick-open'));
    await screen.findByTestId('studio-quick-model-gemini|flash-image');
    fireEvent.click(screen.getByTestId('studio-quick-tab-local'));
    expect(screen.getByTestId('studio-quick-model-local|sd15')).toBeTruthy();
    expect(screen.queryByTestId('studio-quick-model-local|org-repo')).toBeNull();
  });

  it('"keep" hands the picture to the vault picker, and the tile says kept only once it is IN a vault', async () => {
    const handed: unknown[] = [];
    const onItems = (e: Event): void => { handed.push((e as CustomEvent).detail); };
    window.addEventListener(CAPTURE_ITEMS_EVENT, onItems);
    try {
      const tile = await onePicture();
      const id = idOf(tile);
      await act(async () => { fireEvent.click(screen.getByTestId(`studio-quick-keep-${id}`)); });
      expect(handed).toHaveLength(1);
      expect(handed[0]).toMatchObject({ door: 'studio', items: [expect.objectContaining({ suggestedName: 'flash-image.png' })] });
      // The picker was only opened: the person may still cancel there.
      expect(screen.queryByTestId(`studio-quick-kept-${id}`)).toBeNull();
      // Another file landing elsewhere says nothing about this one.
      act(() => { window.dispatchEvent(new CustomEvent('mnemo:capture-pending', { detail: { workspaceId: 'w', count: 1, names: ['other.png'], vaultLabel: 'Photos' } })); });
      expect(screen.queryByTestId(`studio-quick-kept-${id}`)).toBeNull();
      // The capture announces this file in a vault: now it is kept, and where.
      act(() => { window.dispatchEvent(new CustomEvent('mnemo:capture-pending', { detail: { workspaceId: 'w', count: 1, names: ['flash-image.png'], vaultLabel: 'Photos' } })); });
      expect(screen.getByTestId(`studio-quick-kept-${id}`).textContent).toContain('Photos');
      expect(screen.queryByTestId(`studio-quick-keep-${id}`)).toBeNull();
    } finally {
      window.removeEventListener(CAPTURE_ITEMS_EVENT, onItems);
    }
  });
});

describe('the picks, remembered (doc 92 §32)', () => {
  it('a pick emptied by hand stays empty: the near view model does not come back on its own', async () => {
    await mountStudio();
    fireEvent.click(screen.getByTestId('studio-quick-open'));
    const flash = await screen.findByTestId('studio-quick-model-gemini|flash-image');
    expect(flash.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(flash);
    expect(screen.getByTestId('studio-quick-model-gemini|flash-image').getAttribute('aria-pressed')).toBe('false');
    cleanup();
    await mountStudio();
    fireEvent.click(screen.getByTestId('studio-quick-open'));
    const again = await screen.findByTestId('studio-quick-model-gemini|flash-image');
    expect(again.getAttribute('aria-pressed')).toBe('false');
    expect((screen.getByTestId('studio-quick-generate') as HTMLButtonElement).disabled).toBe(true);
  });
});
