// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * translatorTypes.test.ts — the language catalog `useTranslator` and the
 * widget both read from.
 *
 * Pins the two properties the rest of the widget silently depends on: every
 * entry has a real code and name (a blank one would render as an empty
 * dropdown row), and codes are unique (a duplicate would make
 * `LANGUAGES.find(l => l.code === x)` non-deterministic).
 */
import { describe, it, expect } from 'vitest';
import { LANGUAGES } from './translatorTypes';

describe('LANGUAGES', () => {
  it('gives every language a non-empty code and name', () => {
    for (const lang of LANGUAGES) {
      expect(lang.code).toBeTruthy();
      expect(lang.name).toBeTruthy();
    }
  });

  it('has no duplicate language codes', () => {
    const codes = LANGUAGES.map(l => l.code);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('includes the three languages the app ships (en/fr/es)', () => {
    const codes = LANGUAGES.map(l => l.code);
    expect(codes).toEqual(expect.arrayContaining(['en', 'fr', 'es']));
  });
});
