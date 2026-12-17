// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The cold review's scenarios (verification pass of doc 92 §32-§33), kept as
 * tests once their defects were fixed (§34). Each one was red on the code it
 * was written against.
 * The far view is a switch here, so one test can step closer and back the way
 * a person does (the shipped test pins it to "far").
 */
import { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor, type RenderResult } from '@testing-library/react';
import ImageStudioWidget from './ImageStudioWidget';
import { mockMnemo } from '../../../../test/setup';
import { DOCS_STORAGE_KEY } from './studio/studioDocs';

const far = vi.hoisted(() => ({ on: true }));
vi.mock('../../hooks/useFarView', () => ({ useFarView: () => far.on }));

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
  { route: 'local' as const, available: true, models: [
    { id: 'sd15', label: 'SD 1.5', method: 'generateContent' as const, route: 'local', supportsMask: true, refsMax: 0 },
  ] },
];

let view: RenderResult;
async function mount(strict = false) {
  await act(async () => {
    view = render(strict ? <StrictMode><ImageStudioWidget {...shell} /></StrictMode> : <ImageStudioWidget {...shell} />);
  });
}
async function setFar(on: boolean) {
  far.on = on;
  await act(async () => { view.rerender(<ImageStudioWidget {...shell} />); });
}
/** Every plane the studio wrote to storage when it closed. */
function storedPlanes(): Array<{ id: string; path: string | null; x: number; y: number; status: string; parentId?: string | null }> {
  const raw = localStorage.getItem(DOCS_STORAGE_KEY) ?? '';
  const out: Array<{ id: string; path: string | null; x: number; y: number; status: string }> = [];
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      if (typeof o.id === 'string' && 'prompt' in o && typeof o.x === 'number') out.push(o as never);
      Object.values(o).forEach(walk);
    }
  };
  walk(JSON.parse(raw || '{}'));
  return out;
}
const tiles = (): HTMLElement[] => screen.getAllByTestId(/^studio-quick-tile-/);
const idOf = (tile: HTMLElement): string => tile.getAttribute('data-testid')!.replace('studio-quick-tile-', '');

/** Two pictures from afar: A on the cloud door, B on this machine. Returns their plane ids. */
async function twoPictures(): Promise<{ a: string; b: string }> {
  fireEvent.click(screen.getByTestId('studio-quick-open'));
  await screen.findByTestId('studio-quick-model-gemini|flash-image');
  fireEvent.click(screen.getByTestId('studio-quick-tab-local'));
  fireEvent.click(screen.getByTestId('studio-quick-model-local|sd15'));
  fireEvent.change(screen.getByTestId('studio-quick-prompt'), { target: { value: 'a paper fox' } });
  await act(async () => { fireEvent.click(screen.getByTestId('studio-quick-generate')); });
  await waitFor(() => {
    expect(tiles()).toHaveLength(2);
    for (const t of tiles()) expect(t.getAttribute('data-stage')).toBe('done');
  });
  return { a: idOf(tiles()[0]!), b: idOf(tiles()[1]!) };
}
/** Up close: a press on the board (the studio becomes the active window), then a key. */
async function nearKey(init: KeyboardEventInit, planeId: string) {
  // A press on a plane picks it and makes the studio the active window (a press on the bare board deselects).
  const board = screen.getByTestId('artboard-' + planeId);
  await act(async () => { fireEvent.pointerDown(board); fireEvent.pointerUp(board); });
  await act(async () => { fireEvent.keyDown(document.body, init); });
}

beforeEach(() => {
  far.on = true;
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

describe('far delete against the undo history', () => {
  it('control: "delete completely" from afar leaves no plane for that file', async () => {
    await mount();
    const { a } = await twoPictures();
    fireEvent.click(screen.getByTestId(`studio-quick-delete-${a}`));
    await act(async () => { fireEvent.click(screen.getByTestId('studio-quick-delete-disk')); });
    expect(mockMnemo.theia.generationDiscard).toHaveBeenCalledWith('C:/gen/flash-image.png');
    view.unmount();
    expect(storedPlanes().map(p => p.path)).not.toContain('C:/gen/flash-image.png');
  });

  it('a picture deleted COMPLETELY from afar does not come back, fileless, on a later Ctrl+Z', async () => {
    await mount();
    const { a, b } = await twoPictures();
    // Open B (its plane is picked), step closer, remove it with the keyboard:
    // an ordinary undoable step, whose snapshot holds every plane, A included.
    fireEvent.click(screen.getByTestId(`studio-quick-tile-${b}`));
    await setFar(false);
    await nearKey({ key: 'Delete' }, b);
    expect(screen.queryByTestId('artboard-' + b)).toBeNull();
    // Back afar: A is judged and deleted from the disk.
    await setFar(true);
    fireEvent.click(screen.getByTestId(`studio-quick-delete-${a}`));
    await act(async () => { fireEvent.click(screen.getByTestId('studio-quick-delete-disk')); });
    expect(mockMnemo.theia.generationDiscard).toHaveBeenCalledWith('C:/gen/flash-image.png');
    // Closer again: Ctrl+Z, to get B back.
    await setFar(false);
    await act(async () => { fireEvent.pointerDown(screen.getByTestId('studio-world')); });
    await act(async () => { fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true }); });
    view.unmount();
    const planes = storedPlanes();
    // Control: the undo did run, B is back.
    expect(planes.map(p => p.path)).toContain('C:/gen/sd15.png');
    // Desired: A's file is gone from the disk, so A must not be a plane again.
    expect(planes.map(p => p.path)).not.toContain('C:/gen/flash-image.png');
  });

  it('"off the board" from afar is one undoable step, like its twin up close: Ctrl+Z takes back THAT one first', async () => {
    // Written as « does not come back on an unrelated Ctrl+Z » against a removal
    // that went round the history. It now goes THROUGH it (§34): the last act
    // is undone first, then the one before, in order, the file still on disk.
    await mount();
    const { a, b } = await twoPictures();
    fireEvent.click(screen.getByTestId(`studio-quick-tile-${b}`));
    await setFar(false);
    await nearKey({ key: 'Delete' }, b);
    expect(screen.queryByTestId('artboard-' + b)).toBeNull();
    await setFar(true);
    fireEvent.click(screen.getByTestId(`studio-quick-delete-${a}`));
    await act(async () => { fireEvent.click(screen.getByTestId('studio-quick-delete-plan')); });
    expect(mockMnemo.theia.generationDiscard).not.toHaveBeenCalled();
    await setFar(false);
    await act(async () => { fireEvent.pointerDown(screen.getByTestId('studio-world')); });
    await act(async () => { fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true }); });
    expect(screen.getByTestId('artboard-' + a)).toBeTruthy();
    expect(screen.queryByTestId('artboard-' + b)).toBeNull();
    await act(async () => { fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true }); });
    expect(screen.getByTestId('artboard-' + b)).toBeTruthy();
  });
});

describe('drawing again when the first plane is gone', () => {
  it('"draw again" on a tile whose plane was removed up close still lands below the work, not at the origin', async () => {
    await mount();
    const { a } = await twoPictures();
    fireEvent.click(screen.getByTestId(`studio-quick-tile-${a}`));
    await setFar(false);
    await nearKey({ key: 'Delete' }, a);
    expect(screen.queryByTestId('artboard-' + a)).toBeNull();
    await setFar(true);
    await act(async () => { fireEvent.click(screen.getByTestId(`studio-quick-again-${a}`)); });
    await waitFor(() => expect(mockMnemo.theia.generateImage).toHaveBeenCalledTimes(3));
    await waitFor(() => { for (const t of tiles()) expect(t.getAttribute('data-stage')).toBe('done'); });
    view.unmount();
    const planes = storedPlanes();
    const redrawn = planes.filter(p => p.path === 'C:/gen/flash-image.png');
    expect(redrawn).toHaveLength(1);
    expect({ x: redrawn[0]!.x, y: redrawn[0]!.y }).not.toEqual({ x: 0, y: 0 });
  });
});

describe('keys while the composer is open', () => {
  it('Delete pressed with the focus on a model tile of the composer removes no plane', async () => {
    await mount();
    const { a } = await twoPictures();
    // The plane was opened, worked on up close (the studio is the active window), then seen from afar again.
    fireEvent.click(screen.getByTestId(`studio-quick-tile-${a}`));
    await setFar(false);
    await act(async () => { const p = screen.getByTestId('artboard-' + a); fireEvent.pointerDown(p); fireEvent.pointerUp(p); });
    await setFar(true);
    const open = screen.getByTestId('studio-quick-open');
    await act(async () => { fireEvent.pointerDown(open); fireEvent.click(open); });
    const model = await screen.findByTestId('studio-quick-model-gemini|flash-image');
    await act(async () => { fireEvent.pointerDown(model); fireEvent.click(model); });
    await act(async () => { fireEvent.keyDown(model, { key: 'Delete' }); });
    await act(async () => { fireEvent.keyDown(model, { key: 'Backspace' }); });
    view.unmount();
    expect(storedPlanes().map(p => p.path)).toContain('C:/gen/flash-image.png');
  });

  it('same, when the composer was already open before the last press landed outside any window', async () => {
    await mount();
    const { a } = await twoPictures();
    fireEvent.click(screen.getByTestId(`studio-quick-tile-${a}`));
    await setFar(false);
    await act(async () => { const p = screen.getByTestId('artboard-' + a); fireEvent.pointerDown(p); fireEvent.pointerUp(p); });
    await setFar(true);
    // No pointerdown on the target: opened by keyboard (Enter on the focused button is a click).
    await act(async () => { fireEvent.click(screen.getByTestId('studio-quick-open')); });
    const model = await screen.findByTestId('studio-quick-model-gemini|flash-image');
    await act(async () => { fireEvent.pointerDown(model); fireEvent.click(model); });
    await act(async () => { fireEvent.keyDown(model, { key: 'Delete' }); });
    view.unmount();
    expect(storedPlanes().map(p => p.path)).toContain('C:/gen/flash-image.png');
  });
});

describe('StrictMode', () => {
  it('one press bills one call per model under StrictMode, and the tiles still finish', async () => {
    await mount(true);
    await twoPictures();
    expect(mockMnemo.theia.generateImage).toHaveBeenCalledTimes(2);
    expect(mockMnemo.forge.unload).toHaveBeenCalledTimes(1);
  });
});

describe('"delete completely" and a file another plane still shows', () => {
  it('does not erase the file under a duplicate made up close (Ctrl+D shares the staged file)', async () => {
    await mount();
    const { a } = await twoPictures();
    fireEvent.click(screen.getByTestId(`studio-quick-tile-${a}`));
    await setFar(false);
    await nearKey({ key: 'd', ctrlKey: true }, a);
    await setFar(true);
    fireEvent.click(screen.getByTestId(`studio-quick-delete-${a}`));
    await act(async () => { fireEvent.click(screen.getByTestId('studio-quick-delete-disk')); });
    view.unmount();
    const twins = storedPlanes().filter(p => p.path === 'C:/gen/flash-image.png');
    const erased = (mockMnemo.theia.generationDiscard.mock.calls as unknown as Array<[string]>).some(c => c[0] === 'C:/gen/flash-image.png');
    // Control: the duplicate exists.
    expect(twins.length).toBeGreaterThan(0);
    // Desired: a file a plane still shows is not erased (the near view's sweep spares it).
    expect(erased).toBe(false);
  });
});
