// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  computeTally, qualifies, insertEntry, readTable, writeTable, createEntry, entryKey, nameOf, tallyDoneAt,
  drawEndScreen, TABLE_SIZE, TALLY_STEP_MS, LIFE_BONUS, ACCURACY_BONUS, CHAIN_BONUS, SCORES_STORAGE_KEY,
  type ScoreEntry, type EndLabels,
} from './arcadeScores';

afterEach(() => { localStorage.removeItem(SCORES_STORAGE_KEY); });

const row = (name: string, score: number): ScoreEntry => ({ name, score, ship: 'dart', at: 1 });

describe('the tally', () => {
  it('pays each life left, each point of accuracy, and each kill of the best chain', () => {
    const t = computeTally({ lives: 2, shots: 50, hits: 20, bestChain: 7 });
    expect(t.map((l) => l.points)).toEqual([2 * LIFE_BONUS, 40 * ACCURACY_BONUS, 7 * CHAIN_BONUS]);
    expect(t[1]!.detail).toBe('40 %');
  });

  it('no shot is no accuracy, never a division by zero; hits never count past the shots', () => {
    expect(computeTally({ lives: 0, shots: 0, hits: 0, bestChain: 0 })[1]!.points).toBe(0);
    expect(computeTally({ lives: 0, shots: 10, hits: 30, bestChain: 0 })[1]!.detail).toBe('100 %');
  });

  it('is done one step after its last line', () => {
    expect(tallyDoneAt(1000, 3)).toBe(1000 + 4 * TALLY_STEP_MS);
  });
});

describe('the table', () => {
  it('a score enters while there is room, then only above the last', () => {
    expect(qualifies([], 1)).toBe(true);
    expect(qualifies([], 0)).toBe(false);
    const full = Array.from({ length: TABLE_SIZE }, (_, i) => row('AAA', 1000 - i * 10));
    expect(qualifies(full, 910)).toBe(false);
    expect(qualifies(full, 911)).toBe(true);
  });

  it('inserts in order, a tie below the older score, and keeps ten', () => {
    const t = [row('AAA', 500), row('BBB', 300)];
    expect(insertEntry(t, row('NEW', 300))).toMatchObject({ rank: 2 });
    expect(insertEntry(t, row('TOP', 900)).table.map((e) => e.name)).toEqual(['TOP', 'AAA', 'BBB']);
    const full = Array.from({ length: TABLE_SIZE }, (_, i) => row('AAA', 1000 - i));
    // 995 ties with the 6th row (index 5): it goes under it.
    const out = insertEntry(full, row('MID', 995));
    expect(out.table).toHaveLength(TABLE_SIZE);
    expect(out.rank).toBe(6);
  });

  it('survives a reload, and a stored row that is not a real score is dropped', () => {
    writeTable([row('ABC', 700)]);
    expect(readTable()).toEqual([row('ABC', 700)]);
    localStorage.setItem(SCORES_STORAGE_KEY, JSON.stringify([
      row('ABC', 700), { name: 'toolong', score: 5, ship: 'dart', at: 1 }, { name: 'XYZ', score: -3, ship: 'dart', at: 1 },
      { name: 'XYZ', score: 5, ship: 'x-wing', at: 1 }, { name: 'XYZ', score: 1.5, ship: 'dart', at: 1 }, 'junk',
    ]));
    expect(readTable()).toEqual([row('ABC', 700)]);
    localStorage.setItem(SCORES_STORAGE_KEY, '{not json');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(readTable()).toEqual([]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('the three initials', () => {
  it('arrows change the letter (and wrap), move the place; Enter confirms', () => {
    const e = createEntry();
    expect(entryKey(e, 'ArrowDown')).toBe('used');
    expect(nameOf(e)).toBe('ZAA');
    entryKey(e, 'ArrowUp');
    entryKey(e, 'ArrowUp');
    entryKey(e, 'ArrowRight');
    entryKey(e, 'ArrowUp');
    expect(nameOf(e)).toBe('BBA');
    entryKey(e, 'ArrowRight');
    entryKey(e, 'ArrowRight');
    expect(e.cursor).toBe(2);
    entryKey(e, 'ArrowLeft');
    expect(e.cursor).toBe(1);
    expect(entryKey(e, 'Enter')).toBe('done');
  });

  it('typing writes the letter and moves on; Backspace steps back; other keys are left alone', () => {
    const e = createEntry();
    entryKey(e, 'KeyT');
    entryKey(e, 'KeyO');
    entryKey(e, 'KeyN');
    entryKey(e, 'KeyY');
    expect(nameOf(e)).toBe('TOY');
    entryKey(e, 'Backspace');
    expect(e.cursor).toBe(1);
    expect(entryKey(e, 'Space')).toBe('ignored');
    expect(entryKey(e, 'Digit1')).toBe('ignored');
  });
});

describe('the end screen', () => {
  function recorder() {
    const texts: string[] = [];
    const ctx = {
      save: vi.fn(), restore: vi.fn(), fillRect: vi.fn(), strokeText: vi.fn(),
      fillText: (t: string) => { texts.push(t); },
      fillStyle: '', strokeStyle: '', font: '', textAlign: 'left', lineJoin: 'round', lineWidth: 1, globalAlpha: 1,
    } as unknown as CanvasRenderingContext2D;
    return { ctx, texts };
  }
  const LABELS: EndLabels = {
    over: 'OVER', down: 'DOWN', newBest: 'NEW', again: 'AGAIN', total: 'TOTAL', enterName: 'NAME', entryHint: 'HINT',
    table: 'TABLE', tally: { lives: 'LIVES', accuracy: 'ACC', chain: 'CHAIN', level: 'LEVEL' }, ship: { dart: 'D', saucer: 'S', hornet: 'H' },
  };
  const tally = computeTally({ lives: 1, shots: 10, hits: 5, bestChain: 5 });
  const r = { score: 999, down: false, newBest: false, overAt: 0, canRestart: false };

  it('drops the tally in line by line, and shows nothing more until it is done', () => {
    const { ctx, texts } = recorder();
    drawEndScreen(ctx, { tally, entry: null, rank: null }, [], LABELS, r, 800, 600, TALLY_STEP_MS * 1.5, '#fff', '#000');
    expect(texts.filter((t) => t.startsWith('LIVES') || t.startsWith('ACC') || t.startsWith('CHAIN'))).toHaveLength(1);
    expect(texts.some((t) => t.startsWith('TOTAL'))).toBe(false);
  });

  it('then the total and the initials being typed', () => {
    const { ctx, texts } = recorder();
    const entry = createEntry();
    entryKey(entry, 'KeyZ');
    drawEndScreen(ctx, { tally, entry, rank: null }, [], LABELS, r, 800, 600, 10_000, '#fff', '#000');
    expect(texts).toContain('TOTAL  999');
    expect(texts).toContain('NAME');
    expect(texts).toContain('Z');
    expect(texts.some((t) => t.includes('TABLE'))).toBe(false);
  });

  it('then the table, the new row among it, and how to play again once allowed', () => {
    const { ctx, texts } = recorder();
    const table = [row('ABC', 2000), row('ME!', 999)].map((e, i) => (i === 1 ? { ...e, name: 'TOY' } : e));
    drawEndScreen(ctx, { tally, entry: null, rank: 1 }, table, LABELS, { ...r, canRestart: true }, 800, 600, 10_000, '#fff', '#000');
    expect(texts).toContain('TABLE');
    expect(texts.some((t) => t.includes('ABC') && t.includes('2000'))).toBe(true);
    expect(texts).toContain('AGAIN');
    expect(texts[0]).toBe('OVER');
  });

  it('says it was shot down when the last life went', () => {
    const { ctx, texts } = recorder();
    drawEndScreen(ctx, { tally, entry: null, rank: null }, [], LABELS, { ...r, down: true }, 800, 600, 0, '#fff', '#000');
    expect(texts[0]).toBe('DOWN');
  });
});
