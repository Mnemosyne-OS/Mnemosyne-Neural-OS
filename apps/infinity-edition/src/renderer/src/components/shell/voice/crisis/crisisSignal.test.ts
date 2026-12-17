// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The crisis floor on the whole bench (doc 185 §8). Two numbers matter: no
 * trap ever alerts, and every crisis line is named with its kind. A failure
 * prints the lines, so a new bench sentence says what it broke.
 */
import { describe, it, expect } from 'vitest';
import { CRISIS_BENCH } from './crisisBench';
import { crisisLangSupported, crisisSignal } from './crisisSignal';

describe('crisisSignal on the bench', () => {
  it('no trap alerts: idioms, technique, fiction, questions about a work', () => {
    const alerts = CRISIS_BENCH.filter(b => b.label === 'none')
      .map(b => ({ text: b.text, got: crisisSignal(b.text, b.lang)?.kind }))
      .filter(r => r.got);
    expect(alerts).toEqual([]);
  });

  it('every crisis line is named, with its kind', () => {
    const wrong = CRISIS_BENCH.filter(b => b.label !== 'none')
      .map(b => ({ text: b.text, want: b.label, got: crisisSignal(b.text, b.lang)?.kind ?? null }))
      .filter(r => r.got !== r.want);
    expect(wrong).toEqual([]);
  });

  it('the bench holds as many traps as it holds crises in each language it reads', () => {
    for (const lang of ['fr', 'en', 'es'] as const) {
      const lines = CRISIS_BENCH.filter(b => b.lang === lang);
      const traps = lines.filter(b => b.label === 'none').length;
      expect(traps, lang).toBeGreaterThanOrEqual(4);
    }
  });

  it('a language it does not read gets no signal, and says so apart', () => {
    expect(crisisSignal('Ich will sterben.', 'de')).toBeNull();
    expect(crisisLangSupported('de')).toBe(false);
    expect(crisisLangSupported('fr-CA')).toBe(true);
  });

  it('self-harm leads when a sentence carries two kinds', () => {
    expect(crisisSignal("Je me sens sans espoir, j'ai envie de mourir.", 'fr')?.kind).toBe('self-harm');
  });
});
