// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * readDeckSettings, pinned before it is split (CONVENTIONS §4.3).
 *
 * A pure reader: each case is one settings object and one machine (the
 * cartridges installed, the local models, the characters Mascot Studio
 * draws), and what it gives: the settings, or every problem found, in the
 * order they were found. The journal records each character asked of the
 * machine. Run twice per case.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { DECK_MODULE_CARTRIDGE, readDeckSettings, type SettingsContext } from './creationDeckSettings';

const ALL = new Set(Object.values(DECK_MODULE_CARTRIDGE));
interface Machine { installed?: Set<string>; models?: string[] }

const CASES: Record<string, [unknown, Machine?]> = {
  'null: every default': [null],
  'a string: every default': ['x'],
  'every field good': [{ level: 'summary', summaryModel: 'lfm', split: 'month', motion: 'calm', look: { palette: 'plan', allure: 'neon' }, modules: ['pixelfx', 'mascots', 'pixelfx'], mascot: 'chubi' }],
  'bad level, split, motion, look all at once': [{ level: 'x', split: 'y', motion: 'z', look: { palette: 'p', allure: 'a' } }],
  'look not an object': [{ look: 'soft' }],
  'modules not a list': [{ modules: 'mascots' }],
  'unknown module': [{ modules: ['confetti', 'pixelfx'] }],
  'module not installed': [{ modules: ['mascots'] }, { installed: new Set() }],
  'summary without model': [{ level: 'summary' }],
  'summary with an empty model': [{ level: 'summary', summaryModel: '' }],
  'summary with an unknown model': [{ level: 'summary', summaryModel: 'gpt' }],
  'summaryModel ignored below summary': [{ level: 'passages', summaryModel: 'gpt' }],
  'mascot default': [{ modules: ['mascots'] }],
  'mascot unknown': [{ modules: ['mascots'], mascot: 'dragon' }],
  'mascot not a string': [{ modules: ['mascots'], mascot: 3 }],
  'mascot ignored without the module': [{ mascot: 'dragon' }],
  'first-pass problems stop before the mascot': [{ split: 'x', modules: ['mascots'], mascot: 'dragon' }],
  'null fields fall to defaults': [{ level: null, split: null, motion: null, look: { palette: null, allure: null }, modules: null }],
};

function play(raw: unknown, m: Machine = {}): unknown {
  const asked: unknown[] = [];
  const ctx: SettingsContext = {
    installed: m.installed ?? ALL,
    localModels: new Set(m.models ?? ['lfm']),
    isMascot: (id: string) => { asked.push(id); return id === 'mnemo' || id === 'chubi'; },
  } as SettingsContext;
  return JSON.parse(JSON.stringify({ result: readDeckSettings(raw, ctx), asked })) as unknown;
}

const GOLDEN = join(__dirname, 'creationDeckSettings.readDeckSettings.golden.json');

describe('readDeckSettings, pinned (golden)', () => {
  it('every settings object gives what it gave before the split', () => {
    const record: Record<string, unknown> = {};
    for (const [name, [raw, m]] of Object.entries(CASES)) {
      const first = play(raw, m);
      expect(play(raw, m), `${name} is not deterministic`).toEqual(first);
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
