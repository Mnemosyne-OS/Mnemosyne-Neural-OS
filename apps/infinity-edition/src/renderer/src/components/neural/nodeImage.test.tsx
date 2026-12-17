// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * nodeImage — an image memory opened on the map shows its picture, not only
 * its name (field report 2026-09-30).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, render, renderHook, screen, fireEvent, waitFor } from '@testing-library/react';
import { isImageMemory, loadNodeImage } from './nodeImage';
import { useNeuralPanels } from './useNeuralPanels';
import NeuralNodePanels, { type NodePanelData } from './NeuralNodePanels';

type Fn = ReturnType<typeof vi.fn>;
const thumbs = () => window.mnemo.theia.thumbs as unknown as Fn;
const readFile = () => window.mnemo.dialog.readFile as unknown as Fn;
const THUMB = 'data:image/webp;base64,AAAA';
const FULL = 'data:image/jpeg;base64,BBBB';

afterEach(() => {
  thumbs().mockResolvedValue({ success: true, data: { thumbs: {} } });
  readFile().mockResolvedValue({ success: true, content: '' });
});

describe('isImageMemory', () => {
  it('by the file\u2019s extension, or by the text DocWatch writes; nothing else', () => {
    expect(isImageMemory('C:/photos/cup.JPG', 'whatever')).toBe(true);
    expect(isImageMemory(undefined, '[Image] cup.png\nsome OCR')).toBe(true);
    expect(isImageMemory('notes/a.md', 'An [Image] in the middle')).toBe(false);
    expect(isImageMemory(undefined, undefined)).toBe(false);
  });
});

describe('loadNodeImage', () => {
  const ref = { vaultId: 'ws-a', id: 7 };

  it('the stored thumbnail first, without reading the file', async () => {
    thumbs().mockResolvedValueOnce({ success: true, data: { thumbs: { 'ws-a:7': THUMB } } });
    readFile().mockClear();
    expect(await loadNodeImage(ref, 'C:/p/cup.jpg')).toBe(THUMB);
    expect(thumbs()).toHaveBeenCalledWith({ items: [{ workspaceId: 'ws-a', chronicleId: 7 }] });
    expect(readFile()).not.toHaveBeenCalled();
  });

  it('no thumbnail: the file itself', async () => {
    readFile().mockResolvedValueOnce({ success: true, content: FULL });
    expect(await loadNodeImage(ref, 'C:/p/cup.jpg')).toBe(FULL);
  });

  it('neither: null, never an empty picture (and text content is not a picture)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    readFile().mockResolvedValueOnce({ success: true, content: 'not a picture' });
    expect(await loadNodeImage(ref, 'C:/p/cup.jpg')).toBeNull();
    expect(await loadNodeImage(ref)).toBeNull();
    readFile().mockResolvedValueOnce({ success: false, error: 'PATH_NOT_ALLOWED' });
    expect(await loadNodeImage(ref, 'D:/p/cup.jpg')).toBeNull();
  });
});

describe('the node panel', () => {
  const open = (content: string, filePath: string) => {
    const get = window.mnemo.neural.getNodeContent as unknown as Fn;
    get.mockResolvedValueOnce({ success: true, data: { content, filePath } });
    const hook = renderHook(() => useNeuralPanels());
    act(() => {
      window.dispatchEvent(new CustomEvent('mnemo:neural-open-node', {
        detail: { node: { id: 90, chronicleId: 7, vaultId: 'ws-a', vaultName: 'A', label: 'cup.jpg', spineType: 'MEDIA' } },
      }));
    });
    return hook;
  };

  it('an image memory gets its picture', async () => {
    thumbs().mockResolvedValueOnce({ success: true, data: { thumbs: { 'ws-a:7': THUMB } } });
    const { result } = open('[Image] cup.jpg', 'C:/p/cup.jpg');
    await waitFor(() => expect(result.current.panels[0]?.image).toBe(THUMB));
  });

  it('a note gets no picture, and asks for none', async () => {
    thumbs().mockClear();
    const { result } = open('hello', 'notes/a.md');
    await waitFor(() => expect(result.current.panels[0]?.content).toBe('hello'));
    expect(result.current.panels[0]?.image).toBeUndefined();
    expect(thumbs()).not.toHaveBeenCalled();
  });

  it('an image with no preview says so', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { result } = open('[Image] cup.jpg', 'D:/p/cup.jpg');
    await waitFor(() => expect(result.current.panels[0]?.image).toBe('none'));
  });

  it('draws the picture, and a click opens it full size', () => {
    const base: NodePanelData = {
      key: 'k', nodeId: 1, vaultId: 'ws-a', title: 'cup.jpg', spineType: 'MEDIA', vaultName: 'A',
      x: 0, y: 0, z: 1, loading: false, content: '[Image] cup.jpg', filePath: 'C:/p/cup.jpg', image: THUMB,
    };
    const labels = { loading: 'L', error: 'E', empty: 'Em', close: 'C', imageLoading: 'IL', imageNone: 'NONE', imageOpen: 'O' };
    const seen: unknown[] = [];
    const listen = (e: Event) => seen.push((e as CustomEvent).detail);
    window.addEventListener('mnemo:open-images', listen);
    const { rerender } = render(<NeuralNodePanels panels={[base]} onClose={vi.fn()} onFocus={vi.fn()} labels={labels} />);
    fireEvent.click(screen.getByTestId('node-image'));
    expect(seen).toEqual([{ paths: ['C:/p/cup.jpg'], startIndex: 0 }]);
    window.removeEventListener('mnemo:open-images', listen);
    rerender(<NeuralNodePanels panels={[{ ...base, image: 'none' }]} onClose={vi.fn()} onFocus={vi.fn()} labels={labels} />);
    expect(screen.queryByTestId('node-image')).toBeNull();
    expect(screen.getByTestId('node-image-note').textContent).toBe('NONE');
  });
});
