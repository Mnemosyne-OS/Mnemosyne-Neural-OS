// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * voiceMood.test — the orb's face reacts to the conversation. These are the
 * load-bearing cues: laughter → happy, a negation/negative line → concerned, a
 * plain or mixed line → neutral. Multilingual (FR / EN / ES).
 */
import { describe, it, expect } from 'vitest';
import { detectMood } from './voiceMood';

describe('detectMood', () => {
  it('is neutral for empty or plain text', () => {
    expect(detectMood('')).toBe('neutral');
    expect(detectMood(undefined)).toBe('neutral');
    expect(detectMood('ouvre les notes du projet')).toBe('neutral');
  });

  it('reads laughter as happy (all forms + emoji)', () => {
    expect(detectMood('hahaha trop drôle')).toBe('happy');
    expect(detectMood('mdr')).toBe('happy');
    expect(detectMood('héhé')).toBe('happy');
    expect(detectMood('lol that is great')).toBe('happy');
    expect(detectMood('😂😂')).toBe('happy');
  });

  it('reads positive cues as happy across locales', () => {
    expect(detectMood("génial, merci beaucoup")).toBe('happy');
    expect(detectMood('this is awesome, I love it')).toBe('happy');
    expect(detectMood('perfecto, gracias')).toBe('happy');
  });

  it('reads negations / negative cues as negative across locales', () => {
    expect(detectMood('non, ça ne marche jamais')).toBe('negative');
    expect(detectMood("c'est un problème, je déteste ça")).toBe('negative');
    expect(detectMood('no, that is terrible')).toBe('negative');
    expect(detectMood('nunca, es un error')).toBe('negative');
  });

  it('stays neutral when a line mixes positive and negative', () => {
    expect(detectMood("non mais c'est cool en fait")).toBe('neutral');
    expect(detectMood('not bad, I love the idea though')).toBe('neutral');
  });
});
