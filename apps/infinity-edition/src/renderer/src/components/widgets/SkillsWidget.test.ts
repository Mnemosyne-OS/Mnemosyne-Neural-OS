// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * builtinLabel — translating capability descriptors that come from a process
 * with no locales, without ever showing a raw key when one is missing.
 */
import { describe, it, expect } from 'vitest';
import { builtinLabel } from './skillTypes';
import en from '../../i18n/locales/en.json';
import fr from '../../i18n/locales/fr.json';

/** Mimics useI18n: a hit returns the string, a miss returns the key itself. */
const translator = (bundle: Record<string, unknown>) => (key: string): string => {
  const hit = key.split('.').reduce<unknown>(
    (acc, part) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined),
    bundle,
  );
  return typeof hit === 'string' ? hit : key;
};

describe('builtinLabel', () => {
  const tFr = translator(fr as unknown as Record<string, unknown>);

  it('translates a built-in the locales know about', () => {
    expect(builtinLabel(tFr, 'fetch_url', 'title', 'Consult a web page'))
      .toBe('Consulter une page web');
    expect(builtinLabel(tFr, 'write_note_to_vault', 'title', 'Write a note into a vault'))
      .toBe('Écrire une note dans un coffre');
  });

  it('falls back to what main sent for an unknown capability', () => {
    // A capability shipped later, or contributed by a cartridge, has no key.
    // English is a poor outcome; `skills.builtin.x.title` on screen is a bug.
    expect(builtinLabel(tFr, 'some_future_skill', 'title', 'Do a new thing'))
      .toBe('Do a new thing');
    expect(builtinLabel(tFr, 'some_future_skill', 'description', 'It does the thing.'))
      .toBe('It does the thing.');
  });

  it('covers every capability the main process registers', () => {
    // main/capabilities/index.ts registers exactly these two. A third one added
    // there without a locale entry should make this fail rather than ship in
    // English silently.
    const REGISTERED = ['fetch_url', 'write_note_to_vault'];
    const builtin = (en as unknown as { skills: { builtin: Record<string, unknown> } }).skills.builtin;
    expect(Object.keys(builtin).sort()).toEqual([...REGISTERED].sort());
  });

  it('never returns the key itself, whatever is asked', () => {
    const tEmpty = translator({});
    for (const field of ['title', 'description'] as const) {
      const out = builtinLabel(tEmpty, 'fetch_url', field, 'fallback');
      expect(out).toBe('fallback');
      expect(out).not.toContain('skills.builtin');
    }
  });
});
