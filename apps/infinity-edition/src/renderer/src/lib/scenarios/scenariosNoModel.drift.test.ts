// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * ⛔ No model composes or runs a scenario (doc 164 §3-4): the written face must
 * run on a PC with no model at all, and the filing rule is the lexical one lot
 * 0 measured. Read as TEXT, like routinesNoModel.drift.test.ts — a guard on the
 * modules themselves, not a proof about what they import. It walks the two
 * scenario folders, so a file added there is covered without being listed.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const RENDERER = join(__dirname, '..', '..');
const FOLDERS = ['lib/scenarios', 'components/canvas/scenario'];
const MODEL = /\.infer\(|\.chat\(|orb\.drive|runStart|\bfetch\(|hostFetch|webSearch/;

function sources(): string[] {
  return FOLDERS.flatMap(folder => readdirSync(join(RENDERER, folder))
    .filter(f => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
    .map(f => join(RENDERER, folder, f)));
}

describe('scenarios', () => {
  it('no scenario module calls a model or the web', () => {
    const files = sources();
    // A floor, so an emptied or moved folder cannot pass by reading nothing.
    expect(files.length).toBeGreaterThanOrEqual(8);
    for (const f of files) expect(MODEL.test(readFileSync(f, 'utf8')), f).toBe(false);
  });

  it('the guard bites', () => {
    expect(MODEL.test('window.mnemo.model.infer({})')).toBe(true);
    expect(MODEL.test('await fetch(u)')).toBe(true);
  });
});
