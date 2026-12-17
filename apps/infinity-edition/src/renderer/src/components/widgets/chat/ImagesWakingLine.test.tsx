// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ImagesWakingLine.test.tsx — the line under an answer whose image search
 * waited for the engine: spinning, then the thumbnails, or why not.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { ImagesWakingLine } from './ImagesWakingLine';
import type { WakeFillDeps } from './imagesWakeFill';

const waking = { reason: 'warming' as const, query: 'where is the emergency stop', workspaceIds: ['w-kx12'] };
const hit = { vault: 'DEMO_KX12', workspaceId: 'w-kx12', chronicleId: 5, fileName: 'image5.png', filePath: 'C:/x/image5.png', score: 0.15, width: 1, height: 1, thumbDataUrl: null };

const deps = (search: WakeFillDeps['search'], warm = true): WakeFillDeps => ({
  status: vi.fn(async () => ({ warm, indexRunning: false })),
  search: vi.fn(search),
  sleep: async () => {},
  now: (() => { let t = 0; return () => (t += 1_000); })(),
});

describe('ImagesWakingLine', () => {
  it('spins while the engine loads', () => {
    render(<ImagesWakingLine msg={{ role: 'mnemosyne', content: 'a', imagesWaking: waking }} deps={{ ...deps(async () => null), status: () => new Promise(() => {}) }} />);
    expect(screen.getByTestId('chat-images-waking').textContent).toMatch(/is loading/i);
  });

  it('shows the thumbnails in place once the search finds them', async () => {
    render(<ImagesWakingLine msg={{ role: 'mnemosyne', content: 'a', imagesWaking: waking }} deps={deps(async () => ({ state: 'searched', results: [hit], allPaths: ['C:/x/image5.png'] }))} />);
    await waitFor(() => expect(screen.queryByTestId('chat-images-waking')).not.toBeInTheDocument());
    expect(screen.getByText(/image5\.png/)).toBeInTheDocument();
  });

  it('says « no image matches » when the search finds nothing, « ask again » when the engine never came', async () => {
    const { unmount } = render(<ImagesWakingLine msg={{ role: 'mnemosyne', content: 'a', imagesWaking: waking }} deps={deps(async () => ({ state: 'searched', results: [], allPaths: [] }))} />);
    await waitFor(() => expect(screen.getByTestId('chat-images-waking').textContent).toMatch(/no image matches/i));
    unmount();
    render(<ImagesWakingLine msg={{ role: 'mnemosyne', content: 'a', imagesWaking: waking }} deps={deps(async () => null, false)} />);
    await waitFor(() => expect(screen.getByTestId('chat-images-waking').textContent).toMatch(/ask again/i));
  });
});
