// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * apiTypography.test.ts — Settings › Intelligence reads without a magnifier
 * (INT-17, 2026-11-14).
 *
 * States were written at 8 to 10px and labels forced into capitals, actions
 * included (« PERSO », « TARIF DU FOURNISSEUR », a lone 11px ⟳). The floor is
 * now 11px for a detail, 12px for an action, and the Settings rule forbids
 * forced capitals. A source guard on purpose: each defect is one style key that
 * reads as harmless in a diff, spread over a dozen files.
 */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const FILES = [
  ...readdirSync(__dirname)
    .filter(f => f.endsWith('.tsx') && !f.includes('.test.'))
    .map(f => resolve(__dirname, f)),
  resolve(__dirname, '../pages/ApiSettings.tsx'),
];

/** Every `fontSize` set as a number or a px string: `fontSize: 10`, `fontSize: '9.5px'`. */
const FONT_SIZE = /fontSize:\s*'?(\d+(?:\.\d+)?)(?:px)?'?\s*[,}\n]/g;

describe('Settings › Intelligence — type that reads', () => {
  it('finds the files it guards', () => {
    expect(FILES.length).toBeGreaterThan(10);
  });

  for (const file of FILES) {
    const name = file.split(/[\\/]/).pop() as string;
    const source = readFileSync(file, 'utf8');

    it(`${name}: no text under 11px`, () => {
      const small = [...source.matchAll(FONT_SIZE)].map(m => Number(m[1])).filter(px => px < 11);
      expect(small, `${name} sets a font under 11px`).toEqual([]);
    });

    it(`${name}: no forced capitals`, () => {
      expect(source).not.toMatch(/textTransform:\s*'uppercase'/);
    });
  }
});
