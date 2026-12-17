// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * fastRefreshSafety.test.ts — a component file exports components, and nothing else.
 *
 * 🚨 The whole canvas died on this (field 2026-08-28). `StudioPalette.tsx`
 * exported its component AND a `PALETTE_W` constant; React Fast Refresh cannot
 * reload such a module, so it re-executed it inconsistently and the importer
 * was told:
 *
 *   The requested module '…/StudioPalette.tsx?t=1787890111282'
 *   does not provide an export named 'PALETTE_W'
 *
 * …for a constant sitting right there in a file that compiled. tsc was green,
 * every test was green, the packaged build would have been fine, and the app
 * was unusable. Nothing warned: `eslint-plugin-react-refresh` is not wired into
 * this project, and adding it needs an install the app cannot be holding.
 *
 * Two files carried the same latent fault at the time — `CropOverlay.tsx` and
 * `StudioBoard.tsx` — and had simply not been edited in a session where their
 * consumers re-imported. So this is a class, not an accident, and the folder
 * holds itself to the rule.
 *
 * TYPES are fine: `export type` and `export interface` are erased before the
 * browser ever sees the module.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const HERE = __dirname;

/** `export const`, `export function`, `export let`, `export var`, `export {}`. */
const VALUE_EXPORT = /^export\s+(?!default\b)(?!type\b)(?!interface\b)(const|let|var|function|async|\{)/;

describe('every component module in the studio', () => {
  const files = readdirSync(HERE)
    .filter(f => f.endsWith('.tsx') && !f.endsWith('.test.tsx'));

  it('has some files to check, or the guard is measuring nothing', () => {
    expect(files.length).toBeGreaterThan(5);
  });

  for (const file of files) {
    it(`${file} exports its component and no values beside it`, () => {
      const offenders = readFileSync(join(HERE, file), 'utf8')
        .split('\n')
        .map((line, i) => ({ line: line.trimEnd(), n: i + 1 }))
        .filter(({ line }) => VALUE_EXPORT.test(line));
      expect(
        offenders.map(o => `${file}:${o.n} ${o.line}`),
        'move it to a sibling .ts module — Fast Refresh cannot reload a component file that also exports values',
      ).toEqual([]);
    });
  }
});
