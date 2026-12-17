// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * nameRhythm: the name now and then, never twice running, one opening in two
 * greets by name, and the same answer for the same history and seed (the
 * prefetch and the turn agree).
 */
import { describe, it, expect } from 'vitest';
import { mayUseName, nameTurnLine, NAME_ONE_TURN_IN } from './nameRhythm';

type Line = { role: string; content: string };

/** A conversation of `turns` exchanges where she never said the name. */
function talk(turns: number): Line[] {
  const out: Line[] = [];
  for (let i = 0; i < turns; i++) {
    out.push({ role: 'user', content: `question ${i}` });
    out.push({ role: 'assistant', content: `réponse ${i}` });
  }
  return out;
}

const SEEDS = Array.from({ length: 200 }, (_, i) => i * 7919 + 13);

describe('mayUseName', () => {
  it('no name known: never', () => {
    expect(mayUseName([], '', 1)).toBe(false);
    expect(nameTurnLine(talk(3), '  ', 1)).toBe('');
  });

  it('about one opening in two greets by name, not every one', () => {
    const yes = SEEDS.filter(s => mayUseName([], 'Tony', s)).length;
    expect(yes).toBeGreaterThan(SEEDS.length * 0.3);
    expect(yes).toBeLessThan(SEEDS.length * 0.7);
  });

  it('never right after an answer that said it, whatever the draw', () => {
    for (const seed of SEEDS.slice(0, 20)) {
      for (let n = 1; n < 20; n++) {
        const h = talk(n);
        h[h.length - 1] = { role: 'assistant', content: 'Bien sûr, tony, voilà.' };
        expect(mayUseName(h, 'Tony', seed)).toBe(false);
      }
    }
  });

  it('same history and seed, same answer: the prefetch and the turn build the same prompt', () => {
    const h = talk(5);
    for (const seed of SEEDS.slice(0, 20)) expect(mayUseName(h, 'Tony', seed)).toBe(mayUseName([...h], 'Tony', seed));
  });

  it('now and then over a long conversation, not every turn and not never', () => {
    let yes = 0;
    const turns = 200;
    for (let n = 1; n <= turns; n++) if (mayUseName(talk(n), 'Tony', 42)) yes++;
    expect(yes).toBeGreaterThan(turns / NAME_ONE_TURN_IN / 2);
    expect(yes).toBeLessThan((turns / NAME_ONE_TURN_IN) * 2);
  });

  it('the beat is not fixed: the gaps between name turns differ', () => {
    const hits: number[] = [];
    for (let n = 1; n <= 80; n++) if (mayUseName(talk(n), 'Tony', 42)) hits.push(n);
    const gaps = new Set(hits.slice(1).map((v, i) => v - hits[i]!));
    expect(gaps.size).toBeGreaterThan(1);
  });
});

describe('nameTurnLine', () => {
  it('a turn without the name says so, since her past answers hold it', () => {
    const h = talk(2);
    h[h.length - 1] = { role: 'assistant', content: 'Oui Tony.' };
    expect(nameTurnLine(h, 'Tony', 1)).toBe("Do not say Tony's name in this reply.\n");
  });

  it('a turn with the name allows it once', () => {
    const seed = SEEDS.find(s => mayUseName([], 'Tony', s))!;
    expect(nameTurnLine([], 'Tony', seed)).toBe('You may call Tony by name once in this reply, if it comes naturally.\n');
  });
});
