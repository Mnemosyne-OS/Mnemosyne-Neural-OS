// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The wake word's switch and spelling (doc 165 §6). Only a real boolean turns a
 * microphone on, and the phrases handed to the engine are the name as written
 * plus the spelling, never a sentence.
 */
import { describe, it, expect } from 'vitest';
import { normaliseWakeSettings, normaliseSpokenAs, wakePhrases, effectiveSpelling, DEFAULT_WAKE_SETTINGS, NAME_PREFIXES } from './wakeSettingsModel';

describe('normaliseWakeSettings', () => {
  it('off by default, for anything that is not an object', () => {
    for (const raw of [null, undefined, 'on', 1, []]) expect(normaliseWakeSettings(raw).enabled).toBe(false);
    expect(DEFAULT_WAKE_SETTINGS).toEqual({ enabled: false, spokenAs: '' });
  });

  it('🚨 a truthy non-boolean never opens the microphone', () => {
    for (const enabled of ['true', 'no', 1, {}]) expect(normaliseWakeSettings({ enabled }).enabled).toBe(false);
    expect(normaliseWakeSettings({ enabled: true }).enabled).toBe(true);
  });
});

describe('normaliseSpokenAs', () => {
  it('folds to lower case and single spaces', () => {
    expect(normaliseSpokenAs('  Némo   Zine ')).toBe('némo zine');
  });

  it('refuses what is not a spelling (digits, punctuation, too long)', () => {
    expect(normaliseSpokenAs('némo 2')).toBe('');
    expect(normaliseSpokenAs('némo; zine')).toBe('');
    expect(normaliseSpokenAs('a'.repeat(61))).toBe('');
    expect(normaliseSpokenAs(42)).toBe('');
  });
});

describe('wakePhrases', () => {
  it('the name as written, split in words', () => {
    expect(wakePhrases('Irina', '')).toEqual([['irina']]);
    expect(wakePhrases('Marie Claire', '')).toEqual([['marie', 'claire']]);
  });

  it('the spelling is offered next to the name, never instead of it', () => {
    expect(wakePhrases('Mnemosyne', 'némo zine')).toEqual([['mnemosyne'], ['némo', 'zine']]);
  });

  it('🚨 the product’s default name gets the app’s spelling: its French model lacks the word', () => {
    expect(wakePhrases('Mnemosyne', '')).toEqual([['mnemosyne'], ['némo', 'zine']]);
    expect(wakePhrases('Mnémosyne', '')).toEqual([['mnémosyne'], ['némo', 'zine']]);
    // The person's own spelling wins.
    expect(wakePhrases('Mnemosyne', 'mémo zine')).toEqual([['mnemosyne'], ['mémo', 'zine']]);
    expect(effectiveSpelling('Irina', '')).toBe('');
  });

  it('a spelling equal to the name is not offered twice', () => {
    expect(wakePhrases('Irina', 'irina')).toEqual([['irina']]);
  });

  it('a name that is not a name gives the engine nothing to listen for', () => {
    expect(wakePhrases('', '')).toEqual([]);
    expect(wakePhrases('R2D2', '')).toEqual([]);
  });
});

describe('NAME_PREFIXES', () => {
  it('holds the router’s words before the name, both spellings of « hé »', () => {
    for (const p of ['hé', 'he', 'eh', 'hey', 'ok', 'okay', 'oye', 'dis', 'alors']) expect(NAME_PREFIXES).toContain(p);
  });

  it('holds no regex metacharacter (the router joins them as they are)', () => {
    for (const p of NAME_PREFIXES) expect(p).toMatch(/^[\p{L}]+$/u);
  });
});
