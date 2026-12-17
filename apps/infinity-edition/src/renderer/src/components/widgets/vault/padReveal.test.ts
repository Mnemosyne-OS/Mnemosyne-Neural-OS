// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { planReveal } from './padReveal';

/** A 500px-tall pad holding 2000px of tiles, scrolled to the top. */
const pad = { body: { top: 100, height: 500 }, scrollTop: 0, clientHeight: 500, scrollHeight: 2000 };

describe('planReveal', () => {
  it('centers a tile that is far down the list', () => {
    // Tile 1200px into the content: 1200 - (500 - 100)/2 = 1000.
    const plan = planReveal({ ...pad, tile: { top: 1300, height: 100 } });
    expect(plan).toEqual({ kind: 'scroll', top: 1000 });
  });

  it('blinks instead when the tile is already where the pad would put it', () => {
    // Dead centre of the viewport: scrolling would move nothing, so the pad
    // would sit still and the eye would get no cue at all.
    const plan = planReveal({ ...pad, tile: { top: 300, height: 100 } });
    expect(plan).toEqual({ kind: 'flash' });
  });

  it('blinks when the whole list fits — there is nowhere to scroll', () => {
    const plan = planReveal({
      tile: { top: 150, height: 100 }, body: { top: 100, height: 500 },
      scrollTop: 0, clientHeight: 500, scrollHeight: 500,
    });
    expect(plan).toEqual({ kind: 'flash' });
  });

  it('never scrolls past the end for the last tile', () => {
    // Centering would ask for 1750; the maximum is 2000 - 500 = 1500.
    const plan = planReveal({ ...pad, tile: { top: 1900, height: 100 }, scrollTop: 100 });
    expect(plan).toEqual({ kind: 'scroll', top: 1500 });
  });

  it('scrolls UP for a tile above the viewport', () => {
    const plan = planReveal({ ...pad, tile: { top: -300, height: 100 }, scrollTop: 800 });
    expect(plan).toEqual({ kind: 'scroll', top: 200 });
  });
});
