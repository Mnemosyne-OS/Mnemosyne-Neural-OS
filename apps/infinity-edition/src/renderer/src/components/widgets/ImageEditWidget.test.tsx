// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ImageEditWidget.test.tsx — the edit room (doc 86 §13).
 * What it owes: the filmstrip on a multi-selection, a scope switch that
 * decides « tout d'un coup ou une à une », and writes through imageMetaSet
 * broadcast as mnemo:images-meta-changed (spine changes say so).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';

vi.mock('./WidgetShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import ImageEditWidget from './ImageEditWidget';

const imageMeta = vi.mocked(window.mnemo.theia.imageMeta);
const imageMetaSet = vi.mocked(window.mnemo.theia.imageMetaSet);

const ITEMS = [
  { chronicleId: 1, fileName: 'a.jpg', filePath: 'C:/p/a.jpg' },
  { chronicleId: 2, fileName: 'b.jpg', filePath: 'C:/p/b.jpg' },
];
const shell = {
  x: 0, y: 0, w: 620, h: 560, zIndex: 1,
  onClose: vi.fn(), onFocus: vi.fn(), onMove: vi.fn(), onResize: vi.fn(),
} as unknown as Omit<Parameters<typeof ImageEditWidget>[0], 'workspaceId' | 'items'>;

let changed: unknown[];
const onChanged = (e: Event): void => { changed.push((e as CustomEvent).detail); };

beforeEach(() => {
  changed = [];
  window.addEventListener('mnemo:images-meta-changed', onChanged);
  imageMeta.mockResolvedValue({
    success: true,
    data: {
      chronicleId: 1, spine: 'DYNAMIC_IMG_LOGO', spineAsserted: false,
      description: null, rating: null, pinned: false,
      createdAt: '2026-08-24 10:00:00', filePath: 'C:/p/a.jpg',
      width: 512, height: 512, sizeBytes: 2048,
    },
  });
  imageMetaSet.mockResolvedValue({ success: true, data: { updated: 1, spineMoves: 1, spineId: 'DYNAMIC_IMG_PINTEREST' } });
});
afterEach(() => {
  window.removeEventListener('mnemo:images-meta-changed', onChanged);
  cleanup();
  vi.clearAllMocks();
});

describe('ImageEditWidget', () => {
  it('shows the facts, the filmstrip, and the current category', async () => {
    render(<ImageEditWidget {...shell} workspaceId="ceramik" items={ITEMS} />);
    await waitFor(() => expect(screen.getByText('logo')).toBeTruthy());
    expect(screen.getByText('512 × 512')).toBeTruthy();
    expect(screen.getByText('2.0 KB')).toBeTruthy();
    expect(screen.getByTitle('b.jpg')).toBeTruthy(); // the strip carries the selection
  });

  it('scope « the whole selection » widens every write to all ids', async () => {
    render(<ImageEditWidget {...shell} workspaceId="ceramik" items={ITEMS} />);
    await waitFor(() => expect(screen.getByText('logo')).toBeTruthy());
    fireEvent.click(screen.getByText(/the whole selection/i));
    fireEvent.click(screen.getByTitle('4'));
    await waitFor(() => expect(imageMetaSet).toHaveBeenCalledWith({
      workspaceId: 'ceramik', chronicleIds: [1, 2], patch: { rating: 4 },
    }));
    expect(changed).toEqual([expect.objectContaining({ ids: [1, 2], spineChanged: false })]);
  });

  it('a spine write BROADCASTS spineChanged — the gallery re-reads its pills', async () => {
    render(<ImageEditWidget {...shell} workspaceId="ceramik" items={ITEMS} />);
    await waitFor(() => expect(screen.getByText('logo')).toBeTruthy());
    fireEvent.change(screen.getByPlaceholderText(/spine name/i), { target: { value: 'pinterest' } });
    fireEvent.click(screen.getByText('Apply', { exact: true }));
    await waitFor(() => expect(imageMetaSet).toHaveBeenCalledWith({
      workspaceId: 'ceramik', chronicleIds: [1], patch: { spineLabel: 'pinterest' },
    }));
    await waitFor(() => expect(changed).toEqual([
      expect.objectContaining({ workspaceId: 'ceramik', spineChanged: true }),
    ]));
  });

  it('the description saves on the current image and one-by-one stays one-by-one', async () => {
    render(<ImageEditWidget {...shell} workspaceId="ceramik" items={ITEMS} />);
    await waitFor(() => expect(screen.getByPlaceholderText(/what this image is/i)).toBeTruthy());
    fireEvent.change(screen.getByPlaceholderText(/what this image is/i), { target: { value: 'Le logo' } });
    fireEvent.click(screen.getByText('Save', { exact: true }));
    await waitFor(() => expect(imageMetaSet).toHaveBeenCalledWith({
      workspaceId: 'ceramik', chronicleIds: [1], patch: { description: 'Le logo' },
    }));
  });
});
