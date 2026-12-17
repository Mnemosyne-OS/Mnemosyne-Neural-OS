// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TheiaImagesPanel.test.tsx — the "view all" affordance (doc 86, 2026-08-24).
 *
 * The panel shows the top-K thumbnails; when the turn carried MORE above-floor
 * matches, a dashed tile opens the in-app viewer with the FULL filmstrip. These
 * pin the two honesty rules: the tile renders ONLY when there is more to see
 * (a control promising nothing extra is a fabricated feature), and every open
 * — tile or thumbnail — hands the viewer the full set when one exists.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { TheiaImagesPanel } from './TheiaImagesPanel';
import type { ChatImageResult } from './chat/chatTypes';

const img = (id: number, filePath: string | null): ChatImageResult => ({
  vault: 'CERAMIK', workspaceId: 'w', chronicleId: id,
  fileName: filePath ? filePath.split('/').pop() ?? `#${id}` : `#${id}`,
  filePath, score: 0.12, width: 10, height: 10, thumbDataUrl: null,
});

let dispatched: Array<{ paths: string[]; startIndex: number }>;
const onOpen = (e: Event): void => {
  dispatched.push((e as CustomEvent<{ paths: string[]; startIndex: number }>).detail);
};

beforeEach(() => {
  dispatched = [];
  window.addEventListener('mnemo:open-images', onOpen);
  vi.mocked(window.mnemo.theia.thumbs).mockClear();
});
afterEach(() => {
  window.removeEventListener('mnemo:open-images', onOpen);
  cleanup();
});

describe('TheiaImagesPanel — post-reload thumb rehydration', () => {
  it('re-fetches STORED thumbs for metadata-only entries; the unknown one keeps its chip', async () => {
    vi.mocked(window.mnemo.theia.thumbs).mockResolvedValue({
      success: true,
      data: { thumbs: { 'w:1': 'data:image/webp;base64,AA==' } }, // #2 no longer in the vault
    });
    render(<TheiaImagesPanel images={[img(1, 'C:/p/a.jpg'), img(2, 'C:/p/b.jpg')]} />);
    expect(await screen.findByAltText('a.jpg')).toBeTruthy();
    expect(window.mnemo.theia.thumbs).toHaveBeenCalledWith({
      items: [
        { workspaceId: 'w', chronicleId: 1 },
        { workspaceId: 'w', chronicleId: 2 },
      ],
    });
    expect(screen.queryByAltText('b.jpg')).toBeNull(); // honest chip, never a fabricated preview
    expect(screen.getByText('b.jpg')).toBeTruthy();
  });

  it('entries that already carry pixels ask the IPC for nothing', () => {
    render(<TheiaImagesPanel
      images={[{ ...img(1, 'C:/p/a.jpg'), thumbDataUrl: 'data:image/webp;base64,BB==' }]}
    />);
    expect(window.mnemo.theia.thumbs).not.toHaveBeenCalled();
    expect(screen.getByAltText('a.jpg')).toBeTruthy();
  });
});

describe('TheiaImagesPanel — view all', () => {
  it('renders NO view-all tile when every match is already shown', () => {
    render(<TheiaImagesPanel
      images={[img(1, 'C:/p/a.jpg'), img(2, 'C:/p/b.jpg')]}
      allPaths={['C:/p/a.jpg', 'C:/p/b.jpg']}
    />);
    expect(screen.queryByText(/\(2\)/)).toBeNull();
  });

  it('renders the tile with the TOTAL count and opens the full filmstrip', () => {
    render(<TheiaImagesPanel
      images={[img(1, 'C:/p/a.jpg')]}
      allPaths={['C:/p/a.jpg', 'C:/p/b.jpg', 'C:/p/c.jpg']}
    />);
    const tile = screen.getByText(/\(3\)/);
    fireEvent.click(tile);
    expect(dispatched).toEqual([{ paths: ['C:/p/a.jpg', 'C:/p/b.jpg', 'C:/p/c.jpg'], startIndex: 0 }]);
  });

  it('a thumbnail click ALSO rides the full filmstrip, starting at itself', () => {
    render(<TheiaImagesPanel
      images={[img(1, 'C:/p/a.jpg'), img(2, 'C:/p/b.jpg')]}
      allPaths={['C:/p/a.jpg', 'C:/p/b.jpg', 'C:/p/c.jpg']}
    />);
    fireEvent.click(screen.getByText('b.jpg'));
    expect(dispatched).toEqual([{ paths: ['C:/p/a.jpg', 'C:/p/b.jpg', 'C:/p/c.jpg'], startIndex: 1 }]);
  });

  it('without allPaths (a pre-feature conversation) the thumbs alone open, unchanged', () => {
    render(<TheiaImagesPanel images={[img(1, 'C:/p/a.jpg'), img(2, 'C:/p/b.jpg')]} />);
    fireEvent.click(screen.getByText('a.jpg'));
    expect(dispatched).toEqual([{ paths: ['C:/p/a.jpg', 'C:/p/b.jpg'], startIndex: 0 }]);
  });
});
