// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * scenario.test.ts — a film's shooting script read from scenario.json (doc 200 §14).
 */
import { describe, expect, it } from 'vitest';
import { parseScenario, shotsOfKind, type Scenario } from './scenario';

const shot = (n: string, kinds: unknown, seconds?: unknown, extra: Record<string, unknown> = {}) => ({ n, kinds, ...(seconds === undefined ? {} : { seconds }), image: `image ${n}`, ...extra });
const doc = (shots: unknown[], more: Record<string, unknown> = {}) => ({
  title: 'Épisode 1',
  parts: [
    { id: 'p1', title: 'Qui est Bilawal', sequences: [{ title: "L'accroche", music: 'aucune', shots }] },
    { id: 'p2', title: 'Le globe', sequences: [{ title: 'La question', shots: [shot('1', 'screen', 4)] }] },
  ],
  ...more,
});
const ok = (raw: unknown): Scenario => {
  const r = parseScenario(raw);
  if (!r.ok) throw new Error(`refused: ${r.error} ${r.where ?? ''}`);
  return r.scenario;
};

describe('parseScenario', () => {
  it('reads parts, sequences, shots and lines, and sums what is known', () => {
    const s = ok(doc([
      shot('0a', ['extract'], [6, 8]),
      shot('1', ['cam'], 2, { lines: [{ who: 'Tony', text: 'Bon. À moi.' }] }),
      shot('2', ['screen', 'mg'], 3, { lines: [{ who: 'Irina', text: 'Bonsoir Tony.' }], note: 'raccourci de l’orbe' }),
    ]));
    expect(s.title).toBe('Épisode 1');
    const p1 = s.parts[0]!;
    expect(p1).toMatchObject({ id: 'p1', min: 11, max: 13, unknown: 0, shots: 3 });
    expect(p1.sequences[0]!.music).toBe('aucune');
    expect(p1.sequences[0]!.list[2]).toMatchObject({ n: '2', kinds: ['screen', 'mg'], min: 3, max: 3, lines: [{ who: 'Irina', text: 'Bonsoir Tony.' }], note: 'raccourci de l’orbe' });
    expect(s).toMatchObject({ min: 15, max: 17, shots: 4, unknown: 0 });
  });

  it('places each shot on the timeline at the shortest cut, across parts', () => {
    const s = ok(doc([shot('a', 'cam', [6, 8]), shot('b', 'cam', 2)]));
    expect(s.parts[0]!.sequences[0]!.list.map((x) => x.start)).toEqual([0, 6]);
    expect(s.parts[1]!.sequences[0]!.list[0]!.start).toBe(8);
  });

  it('a shot without a length is unknown, never 0: left out of the sums and the clock stops', () => {
    const s = ok(doc([shot('a', 'cam', 3), shot('b', 'cam'), shot('c', 'cam', 2)]));
    const seq = s.parts[0]!.sequences[0]!;
    expect(seq).toMatchObject({ min: 5, max: 5, unknown: 1, shots: 3 });
    expect(seq.list.map((x) => x.start)).toEqual([0, 3, null]);
    expect(s.parts[1]!.sequences[0]!.list[0]!.start).toBeNull();
    // A sequence with no known length has no total at all.
    const none = ok(doc([shot('a', 'cam')])).parts[0]!;
    expect(none).toMatchObject({ min: null, max: null, unknown: 1 });
  });

  it('refuses the whole file on a broken shot, and says where', () => {
    expect(parseScenario(doc([shot('4', ['camera'], 2)]))).toEqual({ ok: false, error: 'BAD_KIND', where: 'p1/1#4' });
    expect(parseScenario(doc([shot('4', [], 2)]))).toEqual({ ok: false, error: 'SHOT_WITHOUT_KIND', where: 'p1/1#4' });
    expect(parseScenario(doc([shot('4', 'cam', [8, 6])]))).toEqual({ ok: false, error: 'BAD_SECONDS', where: 'p1/1#4' });
    expect(parseScenario(doc([shot('4', 'cam', -1)]))).toEqual({ ok: false, error: 'BAD_SECONDS', where: 'p1/1#4' });
    expect(parseScenario(doc([shot('4', 'cam', 2, { lines: [{ who: 'Tony' }] })]))).toEqual({ ok: false, error: 'BAD_LINE', where: 'p1/1#4/1' });
    expect(parseScenario(doc([{ kinds: 'cam' }]))).toEqual({ ok: false, error: 'SHOT_WITHOUT_NUMBER', where: 'p1/1' });
  });

  it('refuses a file with no parts, a part without a title, two parts with one id, a bad to-do', () => {
    expect(parseScenario([])).toMatchObject({ ok: false, error: 'NOT_AN_OBJECT' });
    expect(parseScenario({ parts: [] })).toMatchObject({ ok: false, error: 'NO_PARTS' });
    expect(parseScenario({ parts: [{ id: 'p1', sequences: [] }] })).toEqual({ ok: false, error: 'BAD_PART', where: 'p1' });
    expect(parseScenario({ parts: [{ id: 'x', title: 'A', sequences: [] }, { id: 'x', title: 'B', sequences: [] }] })).toEqual({ ok: false, error: 'DUPLICATE_PART', where: 'x' });
    expect(parseScenario(doc([shot('1', 'cam', 1)], { todo: [{ text: 'Épingler une vue', state: 'maybe' }] }))).toEqual({ ok: false, error: 'BAD_TODO', where: '1' });
  });

  it('refuses a present field of the wrong type, never shows it empty', () => {
    expect(parseScenario(doc([shot('4', 'cam', 2, { lines: 'Irina : bonsoir' })]))).toEqual({ ok: false, error: 'BAD_LINE', where: 'p1/1#4' });
    expect(parseScenario(doc([shot('4', 'cam', 2, { image: 12 })]))).toEqual({ ok: false, error: 'BAD_SHOT', where: 'p1/1#4' });
    expect(parseScenario(doc([shot('1', 'cam', 1)], { todo: 'à faire' }))).toMatchObject({ ok: false, error: 'BAD_TODO' });
    expect(parseScenario(doc(['plan 4']))).toEqual({ ok: false, error: 'BAD_SHOT', where: 'p1/1' });
  });

  it('refuses a sequence without a title and two shots or two sequences with one name', () => {
    const seq = (title: unknown) => ({ title, shots: [shot('1', 'cam', 1)] });
    expect(parseScenario({ parts: [{ id: 'p1', title: 'A', sequences: [seq(undefined)] }] })).toEqual({ ok: false, error: 'BAD_SEQUENCE', where: 'p1/1' });
    expect(parseScenario(doc([shot('4', 'cam', 1), shot('4', 'mg', 1)]))).toEqual({ ok: false, error: 'DUPLICATE_SHOT', where: 'p1/1#4' });
    expect(parseScenario({ parts: [{ id: 'p1', title: 'A', sequences: [seq('Accroche'), seq('Accroche')] }] })).toEqual({ ok: false, error: 'DUPLICATE_SEQUENCE', where: 'p1/Accroche' });
  });

  it('keeps the to-do list with its three states', () => {
    const s = ok(doc([shot('1', 'cam', 1)], { todo: [{ text: 'Phrases à la voix', state: 'done' }, { text: 'Épingler une vue', state: 'risk' }, { text: 'Minutages', state: 'todo' }] }));
    expect(s.todo.map((t) => t.state)).toEqual(['done', 'risk', 'todo']);
  });
});

describe('shotsOfKind', () => {
  it('is the shooting list: the camera shots in order, with their part and sequence', () => {
    const s = ok(doc([shot('1', 'cam', 2), shot('2', ['screen', 'mg'], 3), shot('3', ['cam', 'mg'], 1)]));
    expect(shotsOfKind(s, ['cam']).map((x) => `${x.part}/${x.sequence}/${x.shot.n}`)).toEqual(['Qui est Bilawal/L\'accroche/1', 'Qui est Bilawal/L\'accroche/3']);
    expect(shotsOfKind(s, ['extract'])).toEqual([]);
  });
});
