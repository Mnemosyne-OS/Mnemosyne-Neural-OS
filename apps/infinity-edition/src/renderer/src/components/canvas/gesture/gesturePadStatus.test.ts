// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * gesturePadStatus.test.ts — the pad's state, its comfort zone and its tiles.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  setGesturePadOpen, isGesturePadOpen, GESTURE_PAD_EVENT, padPointFromHand, hitTestPadItem, padItems, PAD_ZONE,
  padGrid, PAD_GAP, PAD_CHROME_H, PAD_MARGIN, PAD_TILE_MIN, PAD_TILE_MAX,
} from './gesturePadStatus';
import type { DockConfig, DockItem } from '../../../lib/dockConfig';

afterEach(() => {
  setGesturePadOpen(false);
  delete (document as unknown as { elementFromPoint?: unknown }).elementFromPoint;
});

describe('open or closed', () => {
  it('announces only an actual change', () => {
    const seen: boolean[] = [];
    const on = (e: Event) => seen.push((e as CustomEvent<boolean>).detail);
    window.addEventListener(GESTURE_PAD_EVENT, on);
    setGesturePadOpen(true);
    setGesturePadOpen(true);
    setGesturePadOpen(false);
    window.removeEventListener(GESTURE_PAD_EVENT, on);
    expect(seen).toEqual([true, false]);
    expect(isGesturePadOpen()).toBe(false);
  });
});

describe('the comfort zone', () => {
  it('spans the whole screen with the middle of the frame', () => {
    expect(padPointFromHand(PAD_ZONE.x0, PAD_ZONE.y0, 1000, 800)).toEqual({ x: 0, y: 0 });
    expect(padPointFromHand(PAD_ZONE.x1, PAD_ZONE.y1, 1000, 800)).toEqual({ x: 1000, y: 800 });
    const mid = padPointFromHand(0.5, 0.5, 1000, 800);
    expect(mid.x).toBeCloseTo(500);
    expect(mid.y).toBeCloseTo(400);
  });

  it('a hand drifting out keeps pointing at the edge, never at nothing', () => {
    expect(padPointFromHand(0, 1, 1000, 800)).toEqual({ x: 0, y: 800 });
  });
});

describe('the tile under the hand', () => {
  it('is read off its own attribute, from inside the tile too', () => {
    const tile = document.createElement('button');
    tile.setAttribute('data-gesture-pad-item', 'notes');
    const label = document.createElement('span');
    tile.appendChild(label);
    document.elementFromPoint = vi.fn().mockReturnValue(label);
    expect(hitTestPadItem(1, 1)).toBe('notes');
  });

  it('is nothing over the backdrop', () => {
    document.elementFromPoint = vi.fn().mockReturnValue(document.createElement('div'));
    expect(hitTestPadItem(1, 1)).toBeNull();
  });
});

describe('the tiles', () => {
  const item = (id: string): DockItem => ({ id, icon: '•', label: id, type: 'builtin' });
  it('are every dock item, folders opened flat, in order, once each', () => {
    const config = {
      version: 1,
      entries: [
        { kind: 'item', item: item('notes') },
        { kind: 'folder', folder: { id: 'dev', name: 'Dev', items: [item('chat'), item('notes')] } },
        { kind: 'item', item: item('neural') },
      ],
    } as unknown as DockConfig;
    expect(padItems(config).map(i => i.id)).toEqual(['notes', 'chat', 'neural']);
  });
});

describe('the grid fits the window', () => {
  const height = (n: number, cols: number, tile: number) => Math.ceil(n / cols) * tile + (Math.ceil(n / cols) - 1) * PAD_GAP;

  it('a dock of 24 apps fits a 1366 × 768 window, every tile whole', () => {
    const { cols, tile } = padGrid(25, 1366, 768);
    expect(height(25, cols, tile)).toBeLessThanOrEqual(768 - PAD_CHROME_H - 2 * PAD_MARGIN);
    expect(cols * tile + (cols - 1) * PAD_GAP).toBeLessThanOrEqual(1366 - 2 * PAD_MARGIN);
    expect(tile).toBeGreaterThanOrEqual(PAD_TILE_MIN);
  });

  it('a short dock on a big screen keeps the full tile size', () => {
    expect(padGrid(6, 2560, 1440).tile).toBe(PAD_TILE_MAX);
  });

  it('never goes under the minimum tile, even on a tiny window', () => {
    expect(padGrid(40, 400, 300).tile).toBe(PAD_TILE_MIN);
  });
});
