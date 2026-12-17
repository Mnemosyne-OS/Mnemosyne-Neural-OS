// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * parseScenario, pinned before it is split (CONVENTIONS §4.3).
 *
 * A pure reader: each case is one scenario file and what it gives, the
 * scenario with its running clock and spans, or the first refusal with where
 * it sits. Parts, sequences, shots, lines and the to-do list are played good
 * and bad, plus files where two refusals compete. Run twice per case.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseScenario } from './scenario';

const shot = (n: unknown, more: Record<string, unknown> = {}) => ({ n, kinds: ['cam'], seconds: 5, ...more });
const seq = (title: string, shots: unknown[], more: Record<string, unknown> = {}) => ({ title, shots, ...more });
const part = (id: unknown, sequences: unknown, more: Record<string, unknown> = {}) => ({ id, title: 'Part', sequences, ...more });
const doc = (parts: unknown[], more: Record<string, unknown> = {}) => ({ title: 'Film', parts, ...more });

const CASES: Record<string, unknown> = {
  'null': null,
  'a list': [],
  'no parts': {},
  'parts empty': { parts: [] },
  'good, full': doc([
    part('a', [seq('Open', [shot(1, { kinds: 'screen', image: 'a.png', lines: [{ who: 'Tony', text: 'Bonjour' }], note: 'n' }), shot('2', { seconds: [3, 8] })], { music: 'm', note: 'sn' })], { note: 'pn' }),
    part(undefined, [seq('Unknown length', [shot(1, { seconds: undefined }), shot(2)])]),
  ], { todo: [{ text: 'cut', state: 'done' }, { text: 'mix', state: 'risk' }] }),
  'no title, no todo': { parts: [part('a', [seq('S', [shot(1)])])] },
  'part not an object': doc(['p']),
  'part without title': doc([{ id: 'x', sequences: [] }]),
  'part sequences not a list': doc([part('a', 'S')]),
  'part with no sequences': doc([part('a', [])]),
  'sequence without shots': doc([part('a', [{ title: 'S' }])]),
  'sequence without title': doc([part('a', [{ shots: [] }])]),
  'shot not an object': doc([part('a', [seq('S', [3])])]),
  'shot without number': doc([part('a', [seq('S', [shot(undefined)])])]),
  'shot without kind': doc([part('a', [seq('S', [shot(1, { kinds: [] })])])]),
  'shot bad kind': doc([part('a', [seq('S', [shot(1, { kinds: ['cam', 'drone'] })])])]),
  'shot lines not a list': doc([part('a', [seq('S', [shot(1, { lines: 'x' })])])]),
  'shot image not a string': doc([part('a', [seq('S', [shot(1, { image: 3 })])])]),
  'shot bad line': doc([part('a', [seq('S', [shot(1, { lines: [{ who: 'A', text: 'x' }, { who: 'B' }] })])])]),
  'shot bad seconds': doc([part('a', [seq('S', [shot(1, { seconds: [8, 3] })])])]),
  'shot negative seconds': doc([part('a', [seq('S', [shot(1, { seconds: -1 })])])]),
  'shot twice in a sequence': doc([part('a', [seq('S', [shot(1), shot('1')])])]),
  'same shot number in two sequences': doc([part('a', [seq('S', [shot(1)]), seq('T', [shot(1)])])]),
  'sequence twice in a part': doc([part('a', [seq('S', [shot(1)]), seq('S', [shot(2)])])]),
  'part twice': doc([part('a', [seq('S', [shot(1)])]), part('a', [seq('T', [shot(2)])])]),
  'default part ids collide': doc([part(undefined, [seq('S', [shot(1)])]), part('p1', [seq('T', [shot(2)])])]),
  'todo not a list': doc([part('a', [seq('S', [shot(1)])])], { todo: 'x' }),
  'todo bad state': doc([part('a', [seq('S', [shot(1)])])], { todo: [{ text: 't', state: 'todo' }, { text: 't', state: 'later' }] }),
  'todo blank text': doc([part('a', [seq('S', [shot(1)])])], { todo: [{ text: ' ', state: 'done' }] }),
  'clock stops at the first unknown length': doc([part('a', [seq('S', [shot(1), shot(2, { seconds: null }), shot(3)])])]),
  'bad shot before a duplicate part': doc([part('a', [seq('S', [shot(1, { kinds: [] })])]), part('a', [])]),
  'bad todo after a duplicate part': doc([part('a', [seq('S', [shot(1)])]), part('a', [seq('T', [shot(2)])])], { todo: 'x' }),
};

const play = (raw: unknown): unknown => JSON.parse(JSON.stringify(parseScenario(raw))) as unknown;
const GOLDEN = join(__dirname, 'scenario.parseScenario.golden.json');

describe('parseScenario, pinned (golden)', () => {
  it('every file gives what it gave before the split', () => {
    const record: Record<string, unknown> = {};
    for (const [name, raw] of Object.entries(CASES)) {
      const first = play(raw);
      expect(play(raw), `${name} is not deterministic`).toEqual(first);
      record[name] = first;
    }
    if (process.env['MNEMO_WRITE_GOLDEN'] === '1') {
      writeFileSync(GOLDEN, `${JSON.stringify(record, null, 1)}\n`);
      return;
    }
    expect(existsSync(GOLDEN), 'no reference: generate it with MNEMO_WRITE_GOLDEN=1 on the unsplit code').toBe(true);
    const golden = JSON.parse(readFileSync(GOLDEN, 'utf8')) as Record<string, unknown>;
    expect(Object.keys(record).sort()).toEqual(Object.keys(golden).sort());
    for (const name of Object.keys(CASES)) expect(record[name], name).toEqual(golden[name]);
  });
});
