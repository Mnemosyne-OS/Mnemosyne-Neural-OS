// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The DocWatch preview's « why this spine » line, in the app's language.
 *
 *   - Each English phrase the engine writes maps to a key present in all 7
 *     locales; the description phrase carries its word along.
 *   - A phrase this table does not know comes back raw, never empty.
 *   - The four phrases still exist in the engine source: if the core rewords
 *     one, this test says so instead of the screen quietly going English.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ENGINE_REASON_PHRASES, previewReasonText } from './docwatchPreviewReason';
import en from '../../../i18n/locales/en.json';
import fr from '../../../i18n/locales/fr.json';
import es from '../../../i18n/locales/es.json';
import de from '../../../i18n/locales/de.json';
import pt from '../../../i18n/locales/pt.json';
import ru from '../../../i18n/locales/ru.json';
import zh from '../../../i18n/locales/zh.json';

const LOCALES = { en, fr, es, de, pt, ru, zh } as Record<string, unknown>;
const ENGINE = join(__dirname, '..', '..', '..', '..', '..', '..', '..', '..', 'packages', 'core-engine', 'src', 'vault', 'docwatch-engine.ts');

function lookup(locale: unknown, key: string): unknown {
  return key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], locale);
}

describe('previewReasonText', () => {
  it('maps every fixed engine phrase to a key that all 7 locales carry', () => {
    for (const phrase of Object.values(ENGINE_REASON_PHRASES)) {
      const text = previewReasonText(phrase);
      expect('key' in text).toBe(true);
      if (!('key' in text)) continue;
      for (const [lang, locale] of Object.entries(LOCALES)) {
        expect(typeof lookup(locale, text.key), `${lang}: ${text.key}`).toBe('string');
      }
    }
  });

  it('carries the word of a description keyword', () => {
    const text = previewReasonText('description keyword: "research"');
    expect(text).toEqual({ key: 'vaultManager.docwatchModal.reason.description', params: { word: 'research' } });
    for (const [lang, locale] of Object.entries(LOCALES)) {
      expect(String(lookup(locale, 'vaultManager.docwatchModal.reason.description')), lang).toContain('{{word}}');
    }
  });

  it('shows an unknown phrase as the engine wrote it, never an empty line', () => {
    expect(previewReasonText('a reason added later')).toEqual({ raw: 'a reason added later' });
  });
});

describe('the engine still writes these phrases', () => {
  const source = readFileSync(ENGINE, 'utf8');

  it('each fixed phrase is a literal of docwatch-engine.ts', () => {
    for (const phrase of Object.values(ENGINE_REASON_PHRASES)) {
      expect(source, phrase).toContain(`'${phrase}'`);
    }
  });

  it('the description phrase keeps its shape', () => {
    expect(source).toContain('`description keyword: "${');
  });
});
