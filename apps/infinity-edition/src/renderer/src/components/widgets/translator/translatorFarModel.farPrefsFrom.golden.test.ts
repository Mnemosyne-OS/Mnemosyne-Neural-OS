// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * farPrefsFrom, pinned before it is split (CONVENTIONS §4.3).
 *
 * A pure reader of the cartridge's state blob: each scenario is one blob and
 * one interface language, with every field right, wrong-typed, unknown,
 * duplicated or absent. The record is the prefs it returns and their key order.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it } from 'vitest';
import { join } from 'node:path';
import { farPrefsFrom } from './translatorFarModel';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

interface Scenario { name: string; state: unknown; ui: string }

const blob = (prefs: unknown) => ({ prefs });

const SCENARIOS: Scenario[] = [
  { name: 'no state, English UI', state: null, ui: 'en' },
  { name: 'no state, French UI', state: undefined, ui: 'fr' },
  { name: 'no state, unknown UI', state: 'text', ui: 'xx' },
  { name: 'a number state', state: 42, ui: 'de' },
  { name: 'no prefs', state: {}, ui: 'fr' },
  { name: 'prefs null', state: blob(null), ui: 'fr' },
  { name: 'prefs a string', state: blob('auto'), ui: 'es' },
  { name: 'profile null', state: blob({ profile: null }), ui: 'fr' },
  { name: 'profile a string', state: blob({ profile: 'fr,en' }), ui: 'fr' },
  { name: 'mine not a list', state: blob({ profile: { mine: 'fr' } }), ui: 'fr' },
  { name: 'mine with junk, repeats and unknowns', state: blob({ profile: { mine: ['de', 7, 'xx', 'de', 'ja', null, 'it'] } }), ui: 'fr' },
  { name: 'mine of one, the UI completes it', state: blob({ profile: { mine: ['ja'] } }), ui: 'fr' },
  { name: 'mine of one equal to the UI', state: blob({ profile: { mine: ['fr'] } }), ui: 'fr' },
  { name: 'mine of one, English UI', state: blob({ profile: { mine: ['en'] } }), ui: 'en' },
  { name: 'mine of one, not English, English UI', state: blob({ profile: { mine: ['es'] } }), ui: 'en' },
  { name: 'mine empty, unknown UI', state: blob({ profile: { mine: [] } }), ui: 'zz' },
  { name: 'a valid pair', state: blob({ profile: { mine: ['fr', 'en', 'de'], pair: ['de', 'fr'] } }), ui: 'fr' },
  { name: 'a pair of one', state: blob({ profile: { mine: ['fr', 'en', 'de'], pair: ['de'] } }), ui: 'fr' },
  { name: 'a pair of three', state: blob({ profile: { mine: ['fr', 'en', 'de'], pair: ['de', 'fr', 'en'] } }), ui: 'fr' },
  { name: 'a pair of the same code', state: blob({ profile: { mine: ['fr', 'en', 'de'], pair: ['de', 'de'] } }), ui: 'fr' },
  { name: 'a pair outside mine', state: blob({ profile: { mine: ['fr', 'en'], pair: ['fr', 'ja'] } }), ui: 'fr' },
  { name: 'a pair whose first is outside mine', state: blob({ profile: { mine: ['fr', 'en'], pair: ['ja', 'fr'] } }), ui: 'fr' },
  { name: 'a pair of numbers', state: blob({ profile: { mine: ['fr', 'en'], pair: [1, 2] } }), ui: 'fr' },
  { name: 'a pair whose second is a number', state: blob({ profile: { mine: ['fr', 'en'], pair: ['fr', 2] } }), ui: 'fr' },
  { name: 'a pair that is a string', state: blob({ profile: { mine: ['fr', 'en'], pair: 'en,fr' } }), ui: 'fr' },
  { name: 'engine local with a model', state: blob({ engine: 'local:lfm-8b' }), ui: 'en' },
  { name: 'engine "local:" with no model', state: blob({ engine: 'local:' }), ui: 'en' },
  { name: 'engine local', state: blob({ engine: 'local' }), ui: 'en' },
  { name: 'engine cloud', state: blob({ engine: 'cloud' }), ui: 'en' },
  { name: 'engine auto', state: blob({ engine: 'auto' }), ui: 'en' },
  { name: 'engine unknown', state: blob({ engine: 'gpu' }), ui: 'en' },
  { name: 'engine a number', state: blob({ engine: 3 }), ui: 'en' },
  { name: 'an engine label', state: blob({ engineLabel: 'LFM 2.5 8B (local)' }), ui: 'en' },
  { name: 'an engine label past its cap', state: blob({ engineLabel: 'x'.repeat(150) }), ui: 'en' },
  { name: 'an engine label of the wrong type', state: blob({ engineLabel: { name: 'x' } }), ui: 'en' },
  {
    name: 'everything at once',
    state: blob({ profile: { mine: ['ja', 'ko', 'zh'], pair: ['ko', 'ja'] }, engine: 'local:qwen', engineLabel: 'Qwen' }),
    ui: 'ru',
  },
];

function play(s: Scenario): unknown {
  const prefs = farPrefsFrom(s.state, s.ui);
  return { prefs, keys: Object.keys(prefs), engineKeys: Object.keys(prefs.engine) };
}

const GOLDEN = join(__dirname, 'translatorFarModel.farPrefsFrom.golden.json');

describe('farPrefsFrom, pinned (golden)', () => {
  it('every blob reads exactly as it did before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
