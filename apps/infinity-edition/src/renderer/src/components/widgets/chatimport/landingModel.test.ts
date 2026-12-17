// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The landing view's data (doc 118 §23): cells in time order, lit by the beam
 * column by column, brighter for longer conversations; the months covered.
 */
import { describe, it, expect } from 'vitest';
import { landingCells, landingSpan, MAX_CELLS, SWEEP_MS } from './landingModel';

const conv = (id: string, turns: number, startedAt: string | null, endedAt: string | null = startedAt) => ({ id, turns, startedAt, endedAt });

describe('landingCells', () => {
  it('lays the conversations oldest first, and the beam reaches the last column at the end of the sweep', () => {
    const list = [conv('c', 2, '2026-03-01'), conv('a', 2, '2025-01-01'), conv('b', 2, '2025-06-01')];
    const { cells, rows } = landingCells(list);
    expect(cells.map(c => c.id)).toEqual(['a', 'b', 'c']);
    expect(rows).toBe(1);
    expect(cells[0]!.delayMs).toBe(0);
    expect(cells[2]!.delayMs).toBe(SWEEP_MS);
  });

  it('a long conversation glows brighter than a short one', () => {
    const list = [conv('s', 2, '2025-01-01'), conv('m', 10, '2025-01-02'), conv('l', 400, '2025-01-03')];
    const w = Object.fromEntries(landingCells(list).cells.map(c => [c.id, c.weight]));
    expect(w.s).toBe(1);
    expect(w.l).toBe(3);
  });

  it('cells in one column light together: the delay follows the column, not the index', () => {
    const list = Array.from({ length: 40 }, (_, i) => conv(`c${i}`, 2, `2025-01-${String((i % 28) + 1).padStart(2, '0')}T${String(i % 24).padStart(2, '0')}:00:00`));
    const { cells, rows } = landingCells(list);
    expect(rows).toBeGreaterThan(1);
    expect(cells[0]!.delayMs).toBe(cells[rows - 1]!.delayMs);
    expect(cells[rows]!.delayMs).toBeGreaterThan(cells[0]!.delayMs);
  });

  it('a very large import stays a readable field: one cell stands for several', () => {
    const list = Array.from({ length: MAX_CELLS * 3 }, (_, i) => conv(`c${i}`, 1, null));
    expect(landingCells(list).cells.length).toBeLessThanOrEqual(MAX_CELLS);
  });
});

describe('landingSpan', () => {
  it('names the first and last months', () => {
    const span = landingSpan([conv('a', 1, '2025-09-07T12:00:00'), conv('b', 1, '2026-11-18T10:00:00')], 'en');
    expect(span).toEqual({ from: 'Sep 2025', to: 'Nov 2026' });
  });

  it('says nothing when nothing is dated', () => {
    expect(landingSpan([conv('a', 1, null)], 'fr')).toBeNull();
  });
});
