// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * voiceprintTone.test — the « Ma voix » panel speaks like the rest of Settings.
 *
 * Since 2026-10-23 the panel lives in Settings › Voice, and Settings address
 * nobody (doc 169 §2.6: no tu, no vous — infinitives and facts). The panel was
 * written for the recorder and said « ta voix », « Saisis ton code »… This pins
 * the 7 locales of its block: no second person, in any language.
 *
 * ⚖️ First person stays (« Ma voix », « C'était moi »): that is the person
 * naming their own voice or answering a question, not the app addressing them.
 */
import { describe, it, expect } from 'vitest';
import en from '../../../i18n/locales/en.json';
import fr from '../../../i18n/locales/fr.json';
import es from '../../../i18n/locales/es.json';
import de from '../../../i18n/locales/de.json';
import pt from '../../../i18n/locales/pt.json';
import ru from '../../../i18n/locales/ru.json';
import zh from '../../../i18n/locales/zh.json';

/** A whole word, for scripts JS's ASCII-only `\b` cannot see (accents, Cyrillic). */
const words = (list: string) => new RegExp(`(?<![\\p{L}])(?:${list})(?![\\p{L}])`, 'iu');

const SECOND_PERSON: Record<string, { strings: Record<string, string>; pattern: RegExp }> = {
  en: { strings: en.voiceprint, pattern: words('you|your|yours|yourself') },
  // « t' » is followed by a letter (« t'affiche »), so it gets its own lookbehind-only alternative.
  fr: { strings: fr.voiceprint, pattern: new RegExp(`${words('tu|ta|ton|tes|te|toi|vous|votre|vos').source}|(?<![\\p{L}])t'`, 'iu') },
  es: { strings: es.voiceprint, pattern: words('tú|tu|tus|te|ti|contigo|usted|ustedes|su voz') },
  // Formal « Sie » is left out on purpose: at the start of a sentence it is « she / it ».
  de: { strings: de.voiceprint, pattern: words('du|dein|deine|deiner|deinen|deinem|dir|dich') },
  pt: { strings: pt.voiceprint, pattern: words('você|tu|teu|tua|teus|tuas|seu|sua|seus|suas|lhe') },
  ru: { strings: ru.voiceprint, pattern: words('вы|ваш|ваша|ваше|ваши|вашего|вашим|вас|вам|ты|твой|твоя|твоё|твои|тебя|тебе') },
  zh: { strings: zh.voiceprint, pattern: /[你您]/u },
};

describe('the « Ma voix » panel addresses nobody', () => {
  it.each(Object.keys(SECOND_PERSON))('%s: no second person in any voiceprint string', (lang) => {
    const { strings, pattern } = SECOND_PERSON[lang]!;
    const offenders = Object.entries(strings)
      .filter(([, text]) => typeof text === 'string' && pattern.test(text))
      .map(([key, text]) => `${key}: ${text}`);
    expect(offenders).toEqual([]);
  });

  it('the guard bites: a sentence that says « ta voix » is caught', () => {
    expect(SECOND_PERSON.fr!.pattern.test('Mesure de ta voix…')).toBe(true);
    expect(SECOND_PERSON.fr!.pattern.test("L'app t'affiche le code.")).toBe(true);
    expect(SECOND_PERSON.ru!.pattern.test('Измеряем ваш голос…')).toBe(true);
    expect(SECOND_PERSON.en!.pattern.test('Measuring your voice…')).toBe(true);
  });

  it('and only on whole words: « Arrêter », « Lecture », « Удалить » are not « te » or « ты »', () => {
    expect(SECOND_PERSON.fr!.pattern.test('Arrêter')).toBe(false);
    expect(SECOND_PERSON.fr!.pattern.test('Lecture en cours…')).toBe(false);
    expect(SECOND_PERSON.es!.pattern.test('Detener')).toBe(false);
    expect(SECOND_PERSON.ru!.pattern.test('Удалить')).toBe(false);
  });
});
