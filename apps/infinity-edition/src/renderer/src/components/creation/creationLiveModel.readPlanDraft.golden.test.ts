// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * readPlanDraft, pinned before it is split (CONVENTIONS §4.3).
 *
 * The plan is read while the model writes it: each scenario is one answer,
 * read whole or cut at many lengths (every cut is what the screen sees at
 * one moment of the stream). Recorded: the draft at every cut where it
 * changed. Inputs where two readers compete: a table's or a state's `name`
 * next to a section's, keys written in an unusual order, a name that is not
 * a string, a name nested too deep, two fences, a section named twice.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it } from 'vitest';
import { join } from 'node:path';
import { readPlanDraft } from './creationLiveModel';
import { checkGolden, playTwice } from '../../testing/goldenKit';

const PLAN = JSON.stringify({
  name: 'Carnet de lecture',
  tables: [
    { name: 'livres', columns: [{ name: 'titre' }, { name: 'auteur' }, { label: 'no name' }, { name: 'note' }], rows: [['Dune', 'Herbert', '', 5], ['Ubik', 'Dick', '', 4]] },
    { columns: [{ name: 'orphan' }], rows: [[1]] },
    { name: 'empty', columns: [], rows: [] },
  ],
  state: [
    { name: 'filtre', type: 'string', persist: true, fields: [{ name: 'auteur' }, { kind: 'x' }, { name: 'annee' }] },
    { type: 'object', persist: 'yes', fields: [] },
    { name: 'panier', persist: false, type: 42, fields: [{ name: 'livre', deep: { name: 'too deep' } }] },
  ],
  sections: [
    { name: 'liste', label: 'La liste', role: 'list' },
    { label: 'Sans nom' },
    { name: 'fiche', label: 7 },
    { name: 'liste', label: 'Encore la liste' },
    { name: 'stats' },
  ],
}, null, 1);

/** Keys in the order a model may write them: sections first, the name last, a table's name after its rows. */
const REORDERED = `{
 "sections": [{"label": "Accueil", "name": "home"}, {"name": "about", "extra": {"name": "not a section"}}],
 "state": [{"fields": [{"name": "x"}, {"name": "y"}], "persist": false, "type": "number", "name": "compteur"}],
 "tables": [{"rows": [[1], [2], [3]], "columns": [{"name": "valeur"}], "name": "mesures"}],
 "name": "Compteur"
}`;

interface Scenario { name: string; answer: string; step?: number }

const SCENARIOS: Scenario[] = [
  { name: 'empty answer', answer: '' },
  { name: 'prose, no brace', answer: 'Voici le plan que je propose : une liste et une fiche.' },
  { name: 'a bare plan, cut every 3 characters', answer: PLAN, step: 3 },
  { name: 'keys in another order, cut every 2 characters', answer: REORDERED, step: 2 },
  {
    name: 'prose then a json fence',
    answer: `Here is the plan.\n\n\`\`\`json\n${REORDERED}\n\`\`\`\nThat is all.`,
  },
  {
    name: 'two json fences: the last one is read',
    answer: 'First try:\n```json\n{"name": "Old", "sections": [{"name": "old"}]}\n```\nBetter:\n```json\n{"name": "New", "sections": [{"name": "new"}]}\n```',
  },
  {
    name: 'a brace before the fence and none after it',
    answer: 'Note {not json}\n```json\nstill writing',
  },
  {
    name: 'top-level name that is not a string, then a string one',
    answer: '{"name": 12, "sections": [{"name": "a"}], "name": "Second"}',
  },
  {
    name: 'name nested under another key',
    answer: '{"meta": {"name": "inner"}, "sections": {"name": "object, not array"}, "tables": {"0": {"name": "t"}}}',
  },
  {
    name: 'rows counted from the highest row index, columns with holes',
    answer: '{"tables": [{"name": "t", "rows": [[0], [0], [0], [0]], "columns": [{"name": ""}, {"name": "b"}, {"x": 1}, {"name": "d"}]}]}',
  },
  {
    name: 'rows that are scalars and a column that is a bare string',
    answer: '{"tables": [{"name": "t", "rows": [1, 2], "columns": ["bare", {"name": "kept"}]}]}',
  },
  {
    name: 'state written twice under the same index, later keys win',
    answer: '{"state": [{"name": "a", "type": "string", "type": "number", "persist": true, "persist": false, "name": "b"}]}',
  },
  {
    name: 'a section label before its name, and a number as a name',
    answer: '{"sections": [{"label": "L1", "name": "n1"}, {"name": 5, "label": "L2"}, {"name": "n3"}]}',
  },
  {
    name: 'a string with escapes',
    answer: '{"name": "Caf\\u00e9 \\"du\\" coin\\nline", "sections": [{"name": "a\\/b", "label": "tab\\there"}]}',
  },
  {
    name: 'reading stops where the first object closes',
    answer: '{"name": "first"} {"name": "second", "sections": [{"name": "late"}]}',
  },
];

function cuts(answer: string, step: number): number[] {
  const out: number[] = [];
  for (let k = 0; k < answer.length; k += step) out.push(k);
  out.push(answer.length);
  return out;
}

function play(s: Scenario): unknown {
  if (!s.step) return readPlanDraft(s.answer);
  // Every cut where the draft changed, with the length that changed it.
  const seen: Array<[number, unknown]> = [];
  let last = '';
  for (const k of cuts(s.answer, s.step)) {
    const draft = readPlanDraft(s.answer.slice(0, k));
    const key = JSON.stringify(draft);
    if (key !== last) seen.push([k, draft]);
    last = key;
  }
  return seen;
}

const GOLDEN = join(__dirname, 'creationLiveModel.readPlanDraft.golden.json');

describe('readPlanDraft, pinned (golden)', () => {
  it('every scripted answer reads exactly as before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
