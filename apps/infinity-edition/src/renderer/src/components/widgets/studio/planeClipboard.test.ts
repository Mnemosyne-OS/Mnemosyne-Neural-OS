// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, cleanup } from '@testing-library/react';
import { pastePlanes, readClip, writeClip, clipMarker, PASTE_OFFSET } from './planeClipboard';
import { useStudioClipboard, type StudioClipboardDeps } from './useStudioClipboard';
import { makeBoard, type Artboard } from './studioBoardStore';

const p = (id: string, over: Partial<Artboard> = {}): Artboard => ({
  ...makeBoard({ id, prompt: id, route: 'gemini', at: 1, x: 100, y: 100, w: 200 }),
  path: `C:/gen/${id}.png`, status: 'ready', ...over,
});

afterEach(() => { cleanup(); writeClip(null); });

describe('planeClipboard — what a paste puts on the board (doc 92 §17.5)', () => {
  it('on top of its originals: shifted, so the copy can be seen', () => {
    const made = pastePlanes({ planes: [p('a')], fromDoc: 'd1' }, [p('a')], 'd1', { x: 0, y: 0 }, 5);
    expect(made[0]).toMatchObject({ x: 100 + PASTE_OFFSET, y: 100 + PASTE_OFFSET, path: 'C:/gen/a.png' });
    expect(made[0]?.id).not.toBe('a');
  });

  it('in another plan (or once the originals are gone): the group keeps its layout, centred where the eye is', () => {
    const planes = [p('a', { x: 0, y: 0, w: 100 }), p('b', { x: 200, y: 0, w: 100 })];
    const made = pastePlanes({ planes, fromDoc: 'd1' }, [], 'd2', { x: 1000, y: 500 }, 5);
    // Span 0..300 wide, 0..100 tall: its centre (150, 50) lands on (1000, 500).
    expect(made.map(m => [m.x, m.y])).toEqual([[850, 450], [1050, 450]]);
    const cut = pastePlanes({ planes, fromDoc: 'd1' }, [], 'd1', { x: 1000, y: 500 }, 5);
    expect(cut[0]?.x).toBe(850);
  });

  it('out of any folder, visible, saved nowhere, and a parent only if it is here', () => {
    const src = p('a', { groupId: 'g9', hidden: true, savedTo: 'C:/vault/a.png', parentId: 'root' });
    const elsewhere = pastePlanes({ planes: [src], fromDoc: 'd1' }, [], 'd2', { x: 0, y: 0 }, 5)[0]!;
    expect(elsewhere.groupId).toBeUndefined();
    expect(elsewhere.hidden).toBeUndefined();
    expect(elsewhere.savedTo).toBeNull();
    expect(elsewhere.parentId).toBeNull();
    const here = pastePlanes({ planes: [src], fromDoc: 'd1' }, [p('root')], 'd1', { x: 0, y: 0 }, 5)[0]!;
    expect(here.parentId).toBe('root');
  });

  it('keeps who covers whom, and every copy gets its own id', () => {
    const made = pastePlanes({ planes: [p('back'), p('front')], fromDoc: 'd1' }, [], 'd2', { x: 0, y: 0 }, 5);
    expect(made.map(m => m.prompt)).toEqual(['back', 'front']);
    expect(new Set(made.map(m => m.id)).size).toBe(2);
  });

  it('an empty clip is no clip', () => {
    writeClip({ planes: [], fromDoc: 'd1' });
    expect(readClip()).toBeNull();
  });
});

describe('useStudioClipboard — the keys and the paste', () => {
  function mount(over: Partial<StudioClipboardDeps> = {}) {
    const deps: StudioClipboardDeps = {
      boards: [p('a'), p('b')], picked: ['a'], docId: 'd1', viewCenter: () => ({ x: 0, y: 0 }),
      isActive: () => true, removePlanes: vi.fn(), addPlanes: vi.fn(), select: vi.fn(), pasteImage: vi.fn(),
      setNotice: vi.fn(), t: (k: string) => k, ...over,
    };
    renderHook(() => useStudioClipboard(deps));
    return deps;
  }
  const press = (key: string, target: EventTarget = window): KeyboardEvent => {
    const e = new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true });
    target.dispatchEvent(e);
    return e;
  };
  /** A paste event as Chromium sends it: text, and maybe an image file. */
  const paste = (text: string, image?: File): Event => {
    const e = new Event('paste', { bubbles: true, cancelable: true });
    const items = image ? [{ kind: 'file', type: image.type, getAsFile: () => image }] : [];
    Object.defineProperty(e, 'clipboardData', { value: { getData: () => text, items } });
    document.body.dispatchEvent(e);
    return e;
  };
  const png = () => new File([new Uint8Array([1])], 'shot.png', { type: 'image/png' });

  it('Ctrl+C then paste: a copy on the board, selected, and the canvas never sees the paste', () => {
    const d = mount();
    expect(press('c').defaultPrevented).toBe(true);
    expect(readClip()?.planes.map(x => x.id)).toEqual(['a']);
    const later = vi.fn();
    window.addEventListener('paste', later);
    const e = paste(clipMarker() ?? '');
    window.removeEventListener('paste', later);
    expect(e.defaultPrevented).toBe(true);
    expect(later).not.toHaveBeenCalled();
    expect(d.addPlanes).toHaveBeenCalledTimes(1);
    const made = (d.addPlanes as ReturnType<typeof vi.fn>).mock.calls[0]![0] as Artboard[];
    expect(d.select).toHaveBeenCalledWith(made.map(m => m.id));
  });

  it('an image copied SINCE wins: it becomes a plane, the planes stay in the clipboard', () => {
    const d = mount();
    press('c');
    const shot = png();
    paste('', shot);
    expect(d.pasteImage).toHaveBeenCalledWith(shot);
    expect(d.addPlanes).not.toHaveBeenCalled();
  });

  it('text copied since, with no image: left to the rest of the app when the marker reached the clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const d = mount();
    press('c');
    await new Promise(r => setTimeout(r, 0));
    expect(writeText).toHaveBeenCalledWith(clipMarker());
    const e = paste('some text from elsewhere');
    expect(e.defaultPrevented).toBe(false);
    expect(d.addPlanes).not.toHaveBeenCalled();
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
  });

  it('when the system clipboard refused the marker, a paste with no image is ours', () => {
    const d = mount();
    press('c');
    paste('whatever the clipboard had before');
    expect(d.addPlanes).toHaveBeenCalledTimes(1);
  });

  it('Ctrl+X removes the planes WITHOUT retiring their files: the clipboard carries them', () => {
    const d = mount({ picked: ['a', 'b'] });
    press('x');
    expect(d.removePlanes).toHaveBeenCalledWith(['a', 'b'], 'imageStudio.historyCut', { keepFiles: true });
    expect(readClip()?.planes).toHaveLength(2);
  });

  it('🚨 leaves the keys and the paste alone when the studio is not where the human is working', () => {
    const d = mount({ isActive: () => false });
    expect(press('c').defaultPrevented).toBe(false);
    expect(readClip()).toBeNull();
    writeClip({ planes: [p('a')], fromDoc: 'd1' });
    expect(paste(clipMarker() ?? '', png()).defaultPrevented).toBe(false);
    expect(d.addPlanes).not.toHaveBeenCalled();
    expect(d.pasteImage).not.toHaveBeenCalled();
  });

  it('leaves the keys to a text field, and Ctrl+C to selected text', () => {
    mount();
    const input = document.createElement('input');
    document.body.appendChild(input);
    expect(press('c', input).defaultPrevented).toBe(false);
    input.remove();
    const sel = vi.spyOn(window, 'getSelection').mockReturnValue({ toString: () => 'some words' } as Selection);
    expect(press('c').defaultPrevented).toBe(false);
    sel.mockRestore();
  });

  it('with nothing copied and no image, a paste stays the app\'s own; with nothing picked, Ctrl+C does nothing', () => {
    const d = mount({ picked: [] });
    expect(paste('text').defaultPrevented).toBe(false);
    expect(press('c').defaultPrevented).toBe(false);
    expect(d.setNotice).not.toHaveBeenCalled();
  });
});
