// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * neuralAtlas — the layout the atlas promises: one plot per vault, a fixed place
 * per memory, nothing that depends on luck or on arrival order.
 *
 * The properties below ARE the promise, so they are tested as properties and not
 * as snapshots of coordinates:
 *   - the same population lays out identically, in any input order (nodes stream
 *     in batches of ten — an order-sensitive layout would shuffle the board while
 *     it filled and nothing could ever be learned by heart);
 *   - every dot is inside its own vault's plot, and plots never overlap (a dot in
 *     the wrong rectangle is a memory attributed to the wrong vault, on a screen
 *     whose whole job is saying where things come from);
 *   - a vault nothing named is its own plot, never merged into a named one.
 */
import { describe, it, expect } from 'vitest';
import {
  layoutAtlas, fitRect, plotAt, plotRect, degreesOf, filterBySize, filterHiddenVaults,
  filterMutedVaults,
  type AtlasNodeInput,
} from './neuralAtlas';

function nodes(spec: Array<[string, number]>, spine = 'concept'): AtlasNodeInput[] {
  const out: AtlasNodeInput[] = [];
  let id = 1;
  for (const [vaultId, count] of spec) {
    for (let i = 0; i < count; i++) {
      out.push({ id: id++, vaultId, vaultName: `Vault ${vaultId}`, spineType: spine });
    }
  }
  return out;
}

function rectsOverlap(a: { x: number; y: number; w: number; h: number }, b: typeof a): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

describe('layoutAtlas — the promise of a fixed place', () => {
  it('is identical whatever order the nodes arrived in', () => {
    const population = nodes([['code', 40], ['notes', 12], ['journal', 7]]);
    const straight = layoutAtlas(population);
    const shuffled = layoutAtlas([...population].reverse());

    expect(shuffled.plots).toEqual(straight.plots);
    for (const n of population) {
      expect(shuffled.positions.get(n.id)).toEqual(straight.positions.get(n.id));
    }
  });

  it('puts every dot inside its own vault plot', () => {
    const population = nodes([['code', 55], ['notes', 9], ['a', 1]]);
    const { plots, positions, plotIndex } = layoutAtlas(population);

    for (const n of population) {
      const idx = plotIndex.get(n.id);
      expect(idx).toBeDefined();
      const plot = plots[idx!]!;
      expect(plot.vaultId).toBe(n.vaultId);
      const p = positions.get(n.id)!;
      expect(p.x).toBeGreaterThan(plot.x);
      expect(p.x).toBeLessThan(plot.x + plot.w);
      // Below the title strip: the label's rows are never painted over by dots.
      expect(p.y).toBeGreaterThan(plot.y + plot.headerH);
      expect(p.y).toBeLessThan(plot.y + plot.h);
    }
  });

  it('never overlaps two plots', () => {
    const { plots } = layoutAtlas(nodes([
      ['a', 300], ['b', 120], ['c', 90], ['d', 60], ['e', 40], ['f', 22], ['g', 8], ['h', 3], ['i', 1],
    ]));
    expect(plots.length).toBe(9);
    for (let i = 0; i < plots.length; i++) {
      for (let j = i + 1; j < plots.length; j++) {
        expect(rectsOverlap(plots[i]!, plots[j]!)).toBe(false);
      }
    }
  });

  it('orders plots by how much they hold, then by id — never by chance', () => {
    const { plots } = layoutAtlas(nodes([['zz', 5], ['aa', 5], ['big', 30]]));
    expect(plots.map(p => p.vaultId)).toEqual(['big', 'aa', 'zz']);
    expect(plots.map(p => p.count)).toEqual([30, 5, 5]);
  });

  it('keeps the same KIND of memory together inside a plot', () => {
    const mixed: AtlasNodeInput[] = [
      { id: 1, vaultId: 'v', vaultName: 'V', spineType: 'concept' },
      { id: 2, vaultId: 'v', vaultName: 'V', spineType: 'decision' },
      { id: 3, vaultId: 'v', vaultName: 'V', spineType: 'concept' },
      { id: 4, vaultId: 'v', vaultName: 'V', spineType: 'decision' },
    ];
    const { positions } = layoutAtlas(mixed, { cell: 10 });
    // Reading order is row-major, so the two concepts come first and the two
    // decisions after — not interleaved the way the input was.
    const order = [...positions.entries()]
      .sort((a, b) => a[1].y - b[1].y || a[1].x - b[1].x)
      .map(([id]) => id);
    expect(order).toEqual([1, 3, 2, 4]);
  });

  it('gives a vault nothing named its own plot, called — and not merged', () => {
    const population: AtlasNodeInput[] = [
      { id: 1, vaultId: '', vaultName: '', spineType: 'concept' },
      { id: 2, vaultId: '', vaultName: '', spineType: 'concept' },
      { id: 3, vaultId: 'named', vaultName: 'Named', spineType: 'concept' },
    ];
    const { plots, plotIndex } = layoutAtlas(population);
    expect(plots.length).toBe(2);
    const unnamed = plots.find(p => p.vaultId === '')!;
    expect(unnamed.label).toBe('—');
    expect(unnamed.count).toBe(2);
    expect(plots[plotIndex.get(3)!]!.vaultId).toBe('named');
  });

  it('answers an empty population with an empty board, not with NaN', () => {
    const layout = layoutAtlas([]);
    expect(layout.plots).toEqual([]);
    expect(layout.positions.size).toBe(0);
    expect(layout.board).toEqual({ x: 0, y: 0, w: 0, h: 0 });
    expect(Number.isFinite(layout.cell)).toBe(true);
  });

  it('grows a plot with what it holds', () => {
    const small = layoutAtlas(nodes([['v', 4]])).plots[0]!;
    const large = layoutAtlas(nodes([['v', 400]])).plots[0]!;
    expect(large.w).toBeGreaterThan(small.w);
    expect(large.h).toBeGreaterThan(small.h);
  });

  it('keeps the board wider than tall, so it reads on a screen', () => {
    const { board } = layoutAtlas(nodes([
      ['a', 200], ['b', 200], ['c', 200], ['d', 200], ['e', 200], ['f', 200],
    ]));
    expect(board.w).toBeGreaterThan(board.h);
  });
});

describe('fitRect — the camera that frames a rectangle', () => {
  it('centres the rectangle in the canvas', () => {
    const cam = fitRect({ x: 0, y: 0, w: 1000, h: 500 }, 800, 600);
    const cx = cam.x + cam.scale * 500;
    const cy = cam.y + cam.scale * 250;
    expect(cx).toBeCloseTo(400, 6);
    expect(cy).toBeCloseTo(300, 6);
  });

  it('never blows a scale out of a rectangle nobody could measure', () => {
    expect(fitRect({ x: 0, y: 0, w: 0, h: 0 }, 800, 600).scale).toBe(1);
    expect(fitRect({ x: 0, y: 0, w: -5, h: 10 }, 800, 600).scale).toBe(1);
  });

  it('does not magnify a tiny board past the cap', () => {
    expect(fitRect({ x: 0, y: 0, w: 10, h: 10 }, 800, 600, { maxScale: 2 }).scale).toBe(2);
  });
});

describe('plotAt — what a click landed on', () => {
  const plots = layoutAtlas(nodes([['v', 30], ['w', 10]])).plots;

  it('tells the title strip from the body', () => {
    const p = plots[0]!;
    expect(plotAt(plots, p.x + 5, p.y + 2)?.onHeader).toBe(true);
    expect(plotAt(plots, p.x + 5, p.y + p.headerH + 10)?.onHeader).toBe(false);
  });

  it('is null between the plots — the background belongs to no vault', () => {
    expect(plotAt(plots, -500, -500)).toBeNull();
  });

  it('hands back the rectangle to frame', () => {
    const p = plots[1]!;
    expect(plotRect(p)).toEqual({ x: p.x, y: p.y, w: p.w, h: p.h });
  });
});

describe('degreesOf — measured on the links we have', () => {
  it('counts both ends', () => {
    const deg = degreesOf([{ source: 1, target: 2 }, { source: 2, target: 3 }]);
    expect(deg.get(1)).toBe(1);
    expect(deg.get(2)).toBe(2);
    expect(deg.get(3)).toBe(1);
  });

  it('leaves an unlinked node ABSENT, so the caller can tell it from a zero it measured', () => {
    const deg = degreesOf([]);
    expect(deg.has(9)).toBe(false);
  });
});

describe('layoutAtlas — discs', () => {
  it('keeps every dot inside its disc, not merely inside its box', () => {
    const population = nodes([['v', 220]]);
    const { plots, positions } = layoutAtlas(population, { shape: 'disc' });
    const plot = plots[0]!;
    expect(plot.shape).toBe('disc');

    const radius = (plot.h - plot.headerH) / 2;
    const cx = plot.x + plot.w / 2;
    const cy = plot.y + plot.headerH + radius;
    for (const n of population) {
      const p = positions.get(n.id)!;
      const d = Math.hypot(p.x - cx, p.y - cy);
      expect(d).toBeLessThanOrEqual(radius);
    }
  });

  it('holds the same vault at the same density as a grid', () => {
    // The sunflower's spacing is derived from the cell so that switching shape
    // does not silently make a vault look twice as big.
    const population = nodes([['v', 400]]);
    const grid = layoutAtlas(population).plots[0]!;
    const disc = layoutAtlas(population, { shape: 'disc' }).plots[0]!;
    const gridArea = grid.w * (grid.h - grid.headerH);
    const discArea = Math.PI * ((disc.h - disc.headerH) / 2) ** 2;
    expect(discArea / gridArea).toBeGreaterThan(0.6);
    expect(discArea / gridArea).toBeLessThan(1.6);
  });

  it('grows the disc with the square root of what it holds', () => {
    const small = layoutAtlas(nodes([['v', 100]]), { shape: 'disc' }).plots[0]!;
    const large = layoutAtlas(nodes([['v', 400]]), { shape: 'disc' }).plots[0]!;
    const rSmall = (small.h - small.headerH) / 2;
    const rLarge = (large.h - large.headerH) / 2;
    // Four times the memories, about twice the radius — area is what counts.
    expect(rLarge / rSmall).toBeGreaterThan(1.6);
    expect(rLarge / rSmall).toBeLessThan(2.4);
  });

  it('is as deterministic as the grid, and still never overlaps', () => {
    const population = nodes([['a', 90], ['b', 40], ['c', 12]]);
    const one = layoutAtlas(population, { shape: 'disc' });
    const two = layoutAtlas([...population].reverse(), { shape: 'disc' });
    expect(two.plots).toEqual(one.plots);
    for (const n of population) {
      expect(two.positions.get(n.id)).toEqual(one.positions.get(n.id));
    }
    for (let i = 0; i < one.plots.length; i++) {
      for (let j = i + 1; j < one.plots.length; j++) {
        expect(rectsOverlap(one.plots[i]!, one.plots[j]!)).toBe(false);
      }
    }
  });

  it('records the shape on the plot, so the frame does not have to be told twice', () => {
    expect(layoutAtlas(nodes([['v', 3]])).plots[0]!.shape).toBe('rect');
  });
});

describe('filterBySize — the size floor', () => {
  const sized = (chars: number | undefined, id: number): AtlasNodeInput =>
    ({ id, vaultId: 'v', vaultName: 'V', spineType: 'concept', chars });

  it('hides what is measured short and keeps what is measured long enough', () => {
    const { kept, hidden } = filterBySize([sized(10, 1), sized(500, 2)], 200);
    expect(kept.map(n => n.id)).toEqual([2]);
    expect(hidden).toBe(1);
  });

  it('keeps exactly the floor — the slider says "at least"', () => {
    expect(filterBySize([sized(200, 1)], 200).kept.length).toBe(1);
  });

  it('🎭 KEEPS a memory whose length nobody could read', () => {
    // `chars` absent is not a short memory, it is an unmeasured one. Hiding it
    // would delete a real memory from a board whose whole job is saying what is
    // in there — while a measured zero is a genuine empty chronicle and goes.
    const { kept, hidden } = filterBySize([sized(undefined, 1), sized(0, 2)], 50);
    expect(kept.map(n => n.id)).toEqual([1]);
    expect(hidden).toBe(1);
  });

  it('does nothing at zero, or at a number nobody measured', () => {
    const three = [sized(1, 1), sized(2, 2), sized(3, 3)];
    expect(filterBySize(three, 0).kept.length).toBe(3);
    expect(filterBySize(three, -10).hidden).toBe(0);
    expect(filterBySize(three, Number.NaN).kept.length).toBe(3);
  });
});

describe('filterHiddenVaults — a vault turned off gives its space back', () => {
  it('drops every memory of a hidden vault, and nothing else', () => {
    const population = nodes([['a', 3], ['b', 2]]);
    const kept = filterHiddenVaults(population, new Set(['a']));
    expect(kept.map(n => n.vaultId)).toEqual(['b', 'b']);
  });

  it('shrinks the board it is laid out on — the plot does not stay reserved', () => {
    const population = nodes([['a', 300], ['b', 10]]);
    const whole = layoutAtlas(population);
    const without = layoutAtlas(filterHiddenVaults(population, new Set(['a'])));

    expect(without.plots.map(p => p.vaultId)).toEqual(['b']);
    // 🚨 The one that matters: the space comes BACK. Painting around the hidden
    // plot (what the frame alone does) leaves this number unchanged.
    expect(without.board.w * without.board.h).toBeLessThan(whole.board.w * whole.board.h * 0.5);
  });

  it('hands back the whole population when nothing is hidden', () => {
    const population = nodes([['a', 2]]);
    expect(filterHiddenVaults(population, new Set()).length).toBe(2);
  });
});

describe('filterMutedVaults — a vault the attention muted gives its space back too', () => {
  it('drops the memories of a vault at weight 0, keyed on its NAME', () => {
    const population = nodes([['a', 3], ['b', 2]]);
    const kept = filterMutedVaults(population, { 'Vault a': 0, 'Vault b': 100 });
    expect(kept.map(n => n.vaultId)).toEqual(['b', 'b']);
  });

  it('keeps a vault the weights do not name (absent answers at 100)', () => {
    const population = nodes([['a', 2], ['b', 1]]);
    expect(filterMutedVaults(population, { 'Vault a': 0 }).map(n => n.vaultId)).toEqual(['b']);
    expect(filterMutedVaults(population, {}).length).toBe(3);
  });

  it('keeps a vault that is only turned DOWN, not off', () => {
    const population = nodes([['a', 2]]);
    expect(filterMutedVaults(population, { 'Vault a': 1 }).length).toBe(2);
  });
});
