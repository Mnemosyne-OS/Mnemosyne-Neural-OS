// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * faceMaps.test.ts — a map's bytes are decoded once per map (doc 181 §11.7):
 * the catalogue and the face picker draw the same faces, and decoding them at
 * each thumbnail froze the board when the studio opened.
 */
import { describe, expect, it } from 'vitest';
import { mapBytes, type FaceMap } from './faceMaps';

const b64 = (bytes: number[]) => btoa(String.fromCharCode(...bytes));

describe('mapBytes', () => {
  it('decodes the cells and the colours as the map carries them', () => {
    const map: FaceMap = { b64: b64([0, 1, 127, 128, 255]), rgb: b64([10, 20, 30]), w: 5, h: 1 };
    const { cells, rgb } = mapBytes(map);
    expect([...cells]).toEqual([0, 1, 127, 128, 255]);
    expect([...(rgb ?? [])]).toEqual([10, 20, 30]);
  });

  it('has no colours for a map without them', () => {
    expect(mapBytes({ b64: b64([3]), w: 1, h: 1 }).rgb).toBeNull();
  });

  it('decodes a map once: the second thumbnail of the same face reuses the bytes', () => {
    const map: FaceMap = { b64: b64([4, 5, 6]), w: 3, h: 1 };
    expect(mapBytes(map)).toBe(mapBytes(map));
  });

  it('decodes two maps apart, even when their text is the same', () => {
    const text = b64([7, 8]);
    expect(mapBytes({ b64: text, w: 2, h: 1 })).not.toBe(mapBytes({ b64: text, w: 2, h: 1 }));
  });
});
