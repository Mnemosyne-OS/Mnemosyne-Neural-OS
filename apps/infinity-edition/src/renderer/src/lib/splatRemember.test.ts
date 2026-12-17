// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { rememberSplat } from './splatRemember';
import { CAPTURE_ITEMS_EVENT, type CaptureDoorDetail } from '../components/canvas/captureDoorEvent';

const id = '20261021-103903-Bottines-salon';
const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const manifest = JSON.stringify({ video: 'C:\\Users\\t\\Videos\\Bottines salon.mp4', quality: 'preview', createdAt: '2026-10-21T10:39:03.000Z', frames: { total: 847, kept: 85 }, posesPlaced: 85, coverageDeg: 350, trainSteps: 10000 });

function splatDoor(over: Partial<Window['mnemo']['splat']> = {}) {
  return {
    ...window.mnemo.splat,
    list: vi.fn().mockResolvedValue({ success: true, data: { root: 'C:\\g\\splats', objects: [
      { id, createdAt: null, quality: 'preview', framesKept: 85, posesPlaced: 85, coverageDeg: 350, sceneBytes: 9, thumb: 'frames/f00003.jpg' },
    ] } }),
    read: vi.fn(async (_id: string, file: string) => (file === 'manifest.json'
      ? { success: true, data: { base64: b64(manifest), offset: 0, length: manifest.length, total: manifest.length } }
      : { success: true, data: { base64: 'AQID', offset: 0, length: 3, total: 3 } })),
    ...over,
  } as Window['mnemo']['splat'];
}

/** Stands in for the board's capture flow: takes the batch, as CanvasCapture does. */
function board(): { got: CaptureDoorDetail[]; off: () => void } {
  const got: CaptureDoorDetail[] = [];
  const on = (e: Event) => { const d = (e as CustomEvent<CaptureDoorDetail>).detail; d.claimed = true; got.push(d); };
  window.addEventListener(CAPTURE_ITEMS_EVENT, on);
  return { got, off: () => window.removeEventListener(CAPTURE_ITEMS_EVENT, on) };
}

let stop: (() => void) | null = null;
afterEach(() => { stop?.(); stop = null; });

describe('keeping a 3D object in memory', () => {
  it('hands a note and the thumbnail to the capture flow by the splat door; the scene is named, not sent', async () => {
    const b = board(); stop = b.off;
    expect(await rememberSplat(id, splatDoor())).toEqual({ handed: true, withThumbnail: true });
    expect(b.got).toHaveLength(1);
    const [note, thumb] = b.got[0]!.items;
    expect(b.got[0]!.door).toBe('splat');
    expect(note!.suggestedName).toBe(`3d-object-${id}.md`);
    const text = new TextDecoder().decode(Uint8Array.from(atob(note!.bytesBase64!), (c) => c.charCodeAt(0)));
    expect(text).toContain(`mnemo-splat:${id}`);
    expect(text).toContain('Bottines salon.mp4');
    expect(text).not.toContain('Videos'); // the video's folder is the person's
    expect(text).toContain(`C:\\g\\splats\\${id}`);
    expect(thumb).toMatchObject({ suggestedName: `3d-object-${id}.jpg`, bytesBase64: 'AQID', hint: 'image' });
    expect(b.got[0]!.items).toHaveLength(2); // no scene.ply among them
  });

  it('a window without the board says so instead of reporting a hand-over', async () => {
    await expect(rememberSplat(id, splatDoor())).rejects.toThrow('NO_BOARD');
  });

  it('an id the library does not list is refused; an unreadable thumbnail leaves the note alone', async () => {
    const b = board(); stop = b.off;
    await expect(rememberSplat('nope', splatDoor())).rejects.toThrow('NO_SUCH_OBJECT');
    const read = vi.fn(async (_i: string, file: string) => (file === 'manifest.json'
      ? { success: false, error: 'NOT_FOUND' }
      : { success: false, error: 'NOT_FOUND' }));
    expect(await rememberSplat(id, splatDoor({ read } as Partial<Window['mnemo']['splat']>))).toEqual({ handed: true, withThumbnail: false });
    expect(b.got.at(-1)!.items).toHaveLength(1);
    // The library's own numbers stand in for an unreadable manifest.
    const text = new TextDecoder().decode(Uint8Array.from(atob(b.got.at(-1)!.items[0]!.bytesBase64!), (c) => c.charCodeAt(0)));
    expect(text).toContain('350');
  });
});
