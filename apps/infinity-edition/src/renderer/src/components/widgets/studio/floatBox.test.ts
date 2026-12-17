// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { clampBox, parseFloatBox, FLOAT_DEFAULT, FLOAT_MIN_W, FLOAT_MIN_H, KIT_FLOAT_DEFAULT } from './floatBox';

describe('clampBox', () => {
  it('keeps a box that fits exactly where it is', () => {
    expect(clampBox({ x: 10, y: 20, w: 300, h: 400 }, 1000, 800)).toEqual({ x: 10, y: 20, w: 300, h: 400 });
  });

  it('brings a box dragged off an edge back inside, title bar reachable', () => {
    expect(clampBox({ x: 900, y: -50, w: 300, h: 400 }, 1000, 800)).toEqual({ x: 700, y: 0, w: 300, h: 400 });
  });

  it('never shrinks below readable, never grows past the room', () => {
    expect(clampBox({ x: 0, y: 0, w: 10, h: 10 }, 1000, 800)).toMatchObject({ w: FLOAT_MIN_W, h: FLOAT_MIN_H });
    expect(clampBox({ x: 0, y: 0, w: 5000, h: 5000 }, 1000, 800)).toMatchObject({ w: 1000, h: 800 });
  });

  it('leaves the place alone in a room not laid out yet', () => {
    expect(clampBox({ x: 500, y: 500, w: 300, h: 400 }, 0, 0)).toEqual({ x: 500, y: 500, w: 300, h: 400 });
  });
});

describe('parseFloatBox', () => {
  it('reads a stored box, and falls back on anything else', () => {
    expect(parseFloatBox(JSON.stringify({ x: 1, y: 2, w: 300, h: 400 }))).toEqual({ x: 1, y: 2, w: 300, h: 400 });
    expect(parseFloatBox(null)).toBe(FLOAT_DEFAULT);
    expect(parseFloatBox('{bad')).toBe(FLOAT_DEFAULT);
    expect(parseFloatBox(JSON.stringify({ x: 'a', y: 2, w: 3, h: 4 }))).toBe(FLOAT_DEFAULT);
  });
});

describe('the brand kit window (doc 92 §30)', () => {
  it('a first detach lands beside the layers, never on top of them', () => {
    expect(parseFloatBox(null, KIT_FLOAT_DEFAULT)).toEqual(KIT_FLOAT_DEFAULT);
    expect(parseFloatBox('not json', KIT_FLOAT_DEFAULT)).toEqual(KIT_FLOAT_DEFAULT);
    expect(KIT_FLOAT_DEFAULT.x).toBeGreaterThanOrEqual(FLOAT_DEFAULT.x + FLOAT_DEFAULT.w);
  });
});
