// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useNavSide.test.ts — where the global menu rail lives.
 *
 * The traps: a stored value from a future build (or a corrupted one) must not
 * dock the rail nowhere, and the two orientations must drive the SHELL as well
 * as the rail — a rail docked right inside a plain `row` shell would sit on the
 * left with its border on the wrong side.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readNavSide, isVerticalNav, shellDirection, cornerRailInsets, railFoldsUnderFullscreen } from './useNavSide';

const LS_KEY = 'mnemo_nav_side';

beforeEach(() => { localStorage.clear(); });

describe('readNavSide', () => {
  it('defaults to the left rail', () => {
    expect(readNavSide()).toBe('left');
  });

  it('reads the four real sides back', () => {
    for (const side of ['left', 'right', 'top', 'bottom'] as const) {
      localStorage.setItem(LS_KEY, side);
      expect(readNavSide()).toBe(side);
    }
  });

  it('falls back rather than docking the rail nowhere', () => {
    localStorage.setItem(LS_KEY, 'diagonal');
    expect(readNavSide()).toBe('left');
    localStorage.setItem(LS_KEY, '');
    expect(readNavSide()).toBe('left');
  });
});

describe('orientation', () => {
  it('knows which sides are a column of icons', () => {
    expect(isVerticalNav('left')).toBe(true);
    expect(isVerticalNav('right')).toBe(true);
    expect(isVerticalNav('top')).toBe(false);
    expect(isVerticalNav('bottom')).toBe(false);
  });

  it('stacks the shell so the rail lands on the chosen edge', () => {
    // The rail is always rendered FIRST; the direction is what puts it last.
    expect(shellDirection('left')).toBe('row');
    expect(shellDirection('right')).toBe('row-reverse');
    expect(shellDirection('top')).toBe('column');
    expect(shellDirection('bottom')).toBe('column-reverse');
  });
});

describe('cornerRailInsets', () => {
  it('steps a bottom-corner card over the rail on the edge it is docked to', () => {
    expect(cornerRailInsets('bottom')).toEqual({ bottom: 76, left: 24, right: 24 });
    expect(cornerRailInsets('left')).toEqual({ bottom: 24, left: 76, right: 24 });
    expect(cornerRailInsets('right')).toEqual({ bottom: 24, left: 24, right: 76 });
  });

  it('leaves the bottom corners alone when the rail is on top', () => {
    expect(cornerRailInsets('top')).toEqual({ bottom: 24, left: 24, right: 24 });
  });
});

describe('railFoldsUnderFullscreen', () => {
  const isChat = (id: string) => id === 'chat' || id.startsWith('chat-');

  it('keeps a top rail docked over a fullscreen window: folded, it slid over its title bar', () => {
    expect(railFoldsUnderFullscreen('top', 'plugin-@x/mascot-studio-main', isChat)).toBe(false);
    expect(railFoldsUnderFullscreen('bottom', 'plugin-@x/mascot-studio-main', isChat)).toBe(false);
  });

  it('still folds a column rail for a fullscreen window, but never for a chat', () => {
    expect(railFoldsUnderFullscreen('left', 'notes', isChat)).toBe(true);
    expect(railFoldsUnderFullscreen('right', 'notes', isChat)).toBe(true);
    expect(railFoldsUnderFullscreen('left', 'chat-17', isChat)).toBe(false);
  });

  it('does nothing when no window is fullscreen', () => {
    expect(railFoldsUnderFullscreen('left', null, isChat)).toBe(false);
  });
});
