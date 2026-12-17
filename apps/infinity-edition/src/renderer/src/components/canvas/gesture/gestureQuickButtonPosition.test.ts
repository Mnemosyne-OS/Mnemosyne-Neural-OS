// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  clampQuickButtonPos,
  defaultQuickButtonPos,
  isDrag,
  parseQuickButtonPos,
  QUICK_BUTTON_MARGIN,
  QUICK_BUTTON_SIZE,
} from './gestureQuickButtonPosition';

describe('clampQuickButtonPos', () => {
  it('keeps the whole button inside the window', () => {
    expect(clampQuickButtonPos({ x: 5000, y: 5000 }, 1000, 800)).toEqual({
      x: 1000 - QUICK_BUTTON_SIZE - QUICK_BUTTON_MARGIN,
      y: 800 - QUICK_BUTTON_SIZE - QUICK_BUTTON_MARGIN,
    });
    expect(clampQuickButtonPos({ x: -50, y: -50 }, 1000, 800)).toEqual({ x: QUICK_BUTTON_MARGIN, y: QUICK_BUTTON_MARGIN });
  });

  it('leaves a position already inside untouched', () => {
    expect(clampQuickButtonPos({ x: 300, y: 200 }, 1000, 800)).toEqual({ x: 300, y: 200 });
  });

  it('the default sits on the right edge, mid-height', () => {
    expect(defaultQuickButtonPos(1000, 800)).toEqual({ x: 1000 - QUICK_BUTTON_SIZE - 20, y: (800 - QUICK_BUTTON_SIZE) / 2 });
  });
});

describe('parseQuickButtonPos', () => {
  it('reads a stored position', () => {
    expect(parseQuickButtonPos('{"x":12,"y":34}')).toEqual({ x: 12, y: 34 });
  });

  it('is null when absent or unreadable, never a made-up corner', () => {
    expect(parseQuickButtonPos(null)).toBeNull();
    expect(parseQuickButtonPos('not json')).toBeNull();
    expect(parseQuickButtonPos('{"x":"1","y":2}')).toBeNull();
    expect(parseQuickButtonPos('{"x":null,"y":2}')).toBeNull();
    expect(parseQuickButtonPos('null')).toBeNull();
  });
});

describe('isDrag', () => {
  it('a small wobble is still a click, a real move is a drag', () => {
    expect(isDrag(2, 2)).toBe(false);
    expect(isDrag(5, 0)).toBe(true);
    expect(isDrag(0, -8)).toBe(true);
  });
});

describe('defaultQuickButtonPos and the rail', () => {
  it('steps left by the rail when it is docked on the right', () => {
    expect(defaultQuickButtonPos(1000, 800, 52).x).toBe(1000 - QUICK_BUTTON_SIZE - 20 - 52);
  });
});
