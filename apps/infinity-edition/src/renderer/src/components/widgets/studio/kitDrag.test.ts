// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * kitDrag.test.ts — a kit picture dragged onto the board (doc 92 §28).
 */
import { describe, it, expect } from 'vitest';
import { KIT_DRAG_MIME, boardPointAt, isKitDrag, kitPathOf, startKitDrag } from './kitDrag';

function dataTransfer(): DataTransfer {
  const store = new Map<string, string>();
  return {
    effectAllowed: 'none',
    get types() { return Array.from(store.keys()); },
    setData: (k: string, v: string) => { store.set(k, v); },
    getData: (k: string) => store.get(k) ?? '',
  } as unknown as DataTransfer;
}

describe('the payload', () => {
  it('carries the path under our own type, nothing the capture flow would take', () => {
    const dt = dataTransfer();
    startKitDrag({ dataTransfer: dt }, 'C:/v/logo.png');
    expect(dt.types).toEqual([KIT_DRAG_MIME]);
    expect(dt.effectAllowed).toBe('copy');
    expect(kitPathOf(dt)).toBe('C:/v/logo.png');
  });

  it('a drag that is not ours is left alone', () => {
    const dt = dataTransfer();
    dt.setData('text/uri-list', 'https://example.com/a.png');
    expect(isKitDrag(dt)).toBe(false);
    expect(kitPathOf(dt)).toBeNull();
    expect(kitPathOf(null)).toBeNull();
  });
});

describe('boardPointAt', () => {
  it('undoes the board view', () => {
    const at = boardPointAt({ x: 150, y: 90 }, { left: 50, top: 40, width: 800 }, 800, { x: 20, y: 10, zoom: 2 });
    expect(at).toEqual({ x: 40, y: 20 });
  });

  it('undoes the plateau zoom first: the studio lives on a zoomed plane', () => {
    // Laid out 800 wide, shown 400 wide: the plateau is at 50 %.
    const at = boardPointAt({ x: 250, y: 140 }, { left: 50, top: 40, width: 400 }, 800, { x: 0, y: 0, zoom: 1 });
    expect(at).toEqual({ x: 400, y: 200 });
  });

  it('an unmeasured box counts as unzoomed, never a division by zero', () => {
    const at = boardPointAt({ x: 10, y: 10 }, { left: 0, top: 0, width: 0 }, 0, { x: 0, y: 0, zoom: 1 });
    expect(at).toEqual({ x: 10, y: 10 });
  });
});
