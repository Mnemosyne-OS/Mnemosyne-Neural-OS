// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FacePicker.test.tsx — the Avatar Studio's Face tab (doc 181 §4, doc 180
 * §10-§12, §15), first written for the Profile card it came from. The padlock
 * follows the license status (false locks, null does not), the « From a photo »
 * tile is disabled under the lock, a face read again (§15 Régénérer) shows its
 * NEW points in its tile, and a tile picked is handed to the avatar.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, act } from '@testing-library/react';
// The read itself (MediaPipe, a 2D canvas) is not jsdom's: it hands out its two stages and a face.
vi.mock('../../canvas/brain/portraitFromPhoto', () => ({
  loadImage: () => Promise.resolve({ naturalWidth: 10, naturalHeight: 10 }),
  portraitFromPhoto: (_img: unknown, _matte: unknown, onStage?: (s: unknown) => void) => {
    onStage?.({ kind: 'landmarks', points: [[1, 2], [3, 4]], width: 10, height: 10 });
    onStage?.({ kind: 'classified', px: new Uint8Array(4), rgba: new Uint8ClampedArray(16), width: 2, height: 2 });
    return Promise.resolve({ ok: true, spec: { map: { b64: 'AA==', w: 1, h: 1 } }, skinCells: 1, hairCells: 0 });
  },
}));
import { FacePicker } from './FacePicker';
import type { ProcessView } from './processView';
import { DEFAULT_AI_FACE } from '../../../theme/aiFaceConfig';
import { __resetCustomFacesForTests, saveCustomFace } from '../../../theme/useCustomFaces';
import type { PortraitSpec } from '@mnemosyne_os/avatar/portraitFigure';

// A fake 2D context per canvas, counting what was drawn on it.
type FakeCtx = { fillRect: ReturnType<typeof vi.fn>; scale: () => void; clearRect: () => void; fillStyle: string; globalAlpha: number };
const ctxOf = new WeakMap<HTMLCanvasElement, FakeCtx>();
const realGetContext = HTMLCanvasElement.prototype.getContext;

const faces = () => window.mnemo.faces as unknown as Record<'list' | 'save' | 'delete', ReturnType<typeof vi.fn>>;
const license = () => window.mnemo.license.getStatus as unknown as ReturnType<typeof vi.fn>;

// Two tiny maps: four cells of 100, then four cells of 50.
const map1 = { b64: btoa(String.fromCharCode(100, 100, 100, 100)), w: 2, h: 2 };
const map2 = { b64: btoa(String.fromCharCode(50, 50, 50, 50)), w: 2, h: 2 };
const specWith = (map: { b64: string; w: number; h: number }) => ({ map, eyes: [], mouth: {} } as unknown as PortraitSpec);

beforeEach(() => {
  __resetCustomFacesForTests();
  localStorage.clear();
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
    let c = ctxOf.get(this);
    if (!c) { c = { fillRect: vi.fn(), scale: () => {}, clearRect: () => {}, fillStyle: '', globalAlpha: 1 }; ctxOf.set(this, c); }
    return c as unknown as CanvasRenderingContext2D;
  } as unknown as typeof HTMLCanvasElement.prototype.getContext;
  faces().list.mockResolvedValue({ success: true, data: [{ id: 'face-aaaaaa', name: 'Mia', createdAt: 1, spec: specWith(map1) }] });
  license().mockResolvedValue({ success: true, data: { licensed: true, source: 'TOKEN' } });
});
afterEach(() => { cleanup(); HTMLCanvasElement.prototype.getContext = realGetContext; vi.clearAllMocks(); });

const onPick = vi.fn();
const Picker = () => <FacePicker face={{ ...DEFAULT_AI_FACE, face: 'woman' }} onPick={onPick} />;

describe('FacePicker', () => {
  it('P1a a face read again (replace in place) redraws its tile with the new map', async () => {
    render(<Picker />);
    const tile = await screen.findByRole('radio', { name: 'Mia' });
    const canvas = tile.querySelector('canvas')!;
    await waitFor(() => expect(canvas.dataset.state).toBe('ready'));
    const before = ctxOf.get(canvas)!.fillRect.mock.calls.length;
    expect(before).toBeGreaterThan(0);

    faces().save.mockResolvedValueOnce({ success: true, data: { id: 'face-aaaaaa', name: 'Mia', createdAt: 1, spec: specWith(map2), source: 'C:/p/mia.jpg' } });
    await act(async () => { await saveCustomFace('Mia', specWith(map2), { replace: 'face-aaaaaa', source: 'C:/p/mia.jpg' }); });

    // The same tile (same id) must have been drawn again: the new points, not the old ones.
    const canvasAfter = screen.getByRole('radio', { name: 'Mia' }).querySelector('canvas')!;
    await waitFor(() => expect(ctxOf.get(canvasAfter)!.fillRect.mock.calls.length).toBeGreaterThan(canvasAfter === canvas ? before : 0));
  });

  it('the animals have their own group next to the faces, and choosing one hands it to the avatar', async () => {
    const { within, fireEvent } = await import('@testing-library/react');
    render(<Picker />);
    const animals = await screen.findByRole('region', { name: 'Animals' });
    const face = screen.getByRole('region', { name: 'Face' });
    const kitten = within(animals).getByRole('radio', { name: 'Kitten' });
    expect(within(face).queryByRole('radio', { name: 'Kitten' })).toBeNull();
    expect(within(face).getByRole('radio', { name: 'Woman' })).toBeInTheDocument();
    fireEvent.click(kitten);
    expect(onPick).toHaveBeenCalledWith('kitten');
    expect(within(face).getByRole('radio', { name: 'Woman' })).toHaveAttribute('aria-checked', 'true');
  });

  // Doc 181 §12: the shipped robots, a section of their own, picked like a built-in face.
  it('the robots have their own group, and choosing one hands its id to the avatar', async () => {
    const { within, fireEvent } = await import('@testing-library/react');
    render(<Picker />);
    const robots = await screen.findByRole('region', { name: 'Robots' });
    expect(within(robots).getAllByRole('radio').map(r => r.textContent)).toEqual(['Rouage', 'Boulon', 'Pixel', 'Vapeur']);
    fireEvent.click(within(robots).getByRole('radio', { name: 'Pixel' }));
    expect(onPick).toHaveBeenCalledWith('robot-pixel');
  });

  it('P1b without a license: a padlock, « From a photo » and « Create a face » disabled, ↻ disabled', async () => {
    license().mockResolvedValue({ success: true, data: { licensed: false, source: 'NONE' } });
    render(<Picker />);
    await screen.findByRole('radio', { name: 'Mia' });
    await waitFor(() => expect(screen.getByText(/An Engramm license is required to make a face/)).toBeInTheDocument());
    const photo = screen.getByText('From a photo').closest('button')!;
    expect(photo).toBeDisabled();
    const create = screen.getByText('Create a face').closest('button')!;
    expect(create).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Regenerate' })).toBeDisabled();
  });

  it('P1c license status unknown (unverified): no padlock, nothing disabled', async () => {
    license().mockResolvedValue({ success: true, data: { licensed: false, unverified: true, source: 'NONE' } });
    render(<Picker />);
    await screen.findByRole('radio', { name: 'Mia' });
    await new Promise(r => setTimeout(r, 20));
    expect(screen.getByText('From a photo').closest('button')!).not.toBeDisabled();
    expect(screen.queryByText(/🔒/)).toBeNull();
  });

  it('P1d licensed: nothing disabled, no padlock', async () => {
    render(<Picker />);
    await screen.findByRole('radio', { name: 'Mia' });
    await new Promise(r => setTimeout(r, 20));
    expect(screen.getByText('From a photo').closest('button')!).not.toBeDisabled();
    expect(screen.queryByText(/🔒/)).toBeNull();
  });

  it('a picture read hands the stage each real step, in order, then nothing once cancelled', async () => {
    const { fireEvent } = await import('@testing-library/react');
    const dialog = window.mnemo.dialog as unknown as Record<'selectFile' | 'readFile', ReturnType<typeof vi.fn>>;
    dialog.selectFile.mockResolvedValue('C:/p/face.png');
    dialog.readFile.mockResolvedValue({ success: true, content: 'data:image/png;base64,AA' });
    (window.mnemo.theia.removeBackground as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ success: false, error: 'no engine' });
    const seen: Array<ProcessView | null> = [];
    render(<FacePicker face={{ ...DEFAULT_AI_FACE, face: 'woman' }} onPick={onPick} onProcess={v => seen.push(v && { ...v })} />);
    await screen.findByRole('radio', { name: 'Mia' });
    fireEvent.click(screen.getByText('From a photo').closest('button')!);
    await screen.findByRole('button', { name: 'Keep' });
    const steps = seen.map(v => v && [v.step, !!v.photo, !!v.matte, v.points?.list.length ?? 0, !!v.classified, !!v.spec].join(','));
    expect(steps).toEqual([
      'cutting,false,false,0,false,false',
      'cutting,true,false,0,false,false',
      'reading,true,false,0,false,false',
      'reading,true,false,2,false,false',
      'reading,true,false,2,true,false',
      'formed,true,false,2,true,true',
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(seen[seen.length - 1]).toBeNull());
  });
});
