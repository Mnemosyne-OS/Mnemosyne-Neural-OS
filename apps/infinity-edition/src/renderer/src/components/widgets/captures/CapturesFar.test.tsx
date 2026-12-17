// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CapturesFar — the burst seen from afar (doc 220 §8): the newest captures
 * first, at most BURST_MAX, the new ones outlined, the count of new ones, and
 * a press anywhere brings the camera. Nothing drawn up close.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const hoisted = vi.hoisted(() => ({ far: true, focus: vi.fn() }));
vi.mock('../../../hooks/useFarView', () => ({ useFarView: () => hoisted.far }));
vi.mock('../../canvas/canvasPan', () => ({ requestWidgetFocus: (id: string) => hoisted.focus(id) }));

import CapturesFar from './CapturesFar';
import { BURST_MAX, type CaptureItem } from './capturesModel';

function item(i: number, status: CaptureItem['status']): CaptureItem {
  return {
    id: `20261110-1000${String(i).padStart(2, '0')}`, folder: 'ui', createdAt: 1000 + i, updatedAt: 1000 + i, title: '', note: '', width: 10, height: 10,
    region: { x: 0, y: 0, w: 10, h: 10, displayId: '1', scaleFactor: 1 }, marks: [], forAgent: null,
    status, seenBy: [], done: null, hasMarked: false, dir: 'C:/h/.mnemosyne/captures/ui',
  };
}

beforeEach(() => { hoisted.far = true; hoisted.focus.mockClear(); });

describe('CapturesFar', () => {
  it('shows the newest captures as a sheet, the new ones outlined, and their count', () => {
    const items = Array.from({ length: BURST_MAX + 3 }, (_, i) => item(i, i % 2 ? 'seen' : 'new'));
    const { container } = render(<CapturesFar id="captures" items={items} mkey="k" />);
    const tiles = container.querySelectorAll('.cap-far-tile');
    expect(tiles).toHaveLength(BURST_MAX);
    // Newest first: index 14 (new) leads, then 13 (seen).
    expect(tiles[0]?.className).toContain('is-new');
    expect(tiles[1]?.className).not.toContain('is-new');
    expect(container.querySelector('.cap-far-count strong')?.textContent).toBe(String(items.filter((c) => c.status === 'new').length));
    expect(screen.getByText(`${items.length} in all`)).toBeTruthy();
    expect(container.querySelector('img')?.getAttribute('src')).toMatch(/^mnemo-media:\/\/t\//);
  });

  it('a press anywhere brings the camera to the window', () => {
    render(<CapturesFar id="captures" items={[item(1, 'new')]} mkey="k" />);
    fireEvent.click(screen.getByTestId('captures-far').querySelector('button')!);
    expect(hoisted.focus).toHaveBeenCalledWith('captures');
  });

  it('says there is nothing yet, and draws nothing up close', () => {
    const { rerender } = render(<CapturesFar id="captures" items={[]} mkey="k" />);
    expect(screen.getByText('No capture yet')).toBeTruthy();
    hoisted.far = false;
    rerender(<CapturesFar id="captures" items={[item(1, 'new')]} mkey="k" />);
    expect(screen.queryByTestId('captures-far')).toBeNull();
  });
});
