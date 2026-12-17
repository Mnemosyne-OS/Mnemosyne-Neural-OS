// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * agendaAddModel — the duration chips of the add dialog, and the one promise
 * its placeholder makes: the example it shows is one the parser understands.
 */
import { describe, it, expect } from 'vitest';
import { DURATION_PRESETS, endAfter, formDurationMinutes, formatDuration, withFormDuration } from './agendaAddModel';
import { parseQuickEntry } from './agendaQuickParse';
import en from '../../../i18n/locales/en.json';
import fr from '../../../i18n/locales/fr.json';
import es from '../../../i18n/locales/es.json';
import de from '../../../i18n/locales/de.json';
import pt from '../../../i18n/locales/pt.json';
import ru from '../../../i18n/locales/ru.json';
import zh from '../../../i18n/locales/zh.json';

describe('the duration of the form', () => {
  it('is the minutes between start and end', () => {
    expect(formDurationMinutes('2026-10-23T14:00', '2026-10-23T15:30')).toBe(90);
  });
  it('is none when the end is empty, unreadable, or not after the start', () => {
    expect(formDurationMinutes('2026-10-23T14:00', '')).toBeNull();
    expect(formDurationMinutes('', '2026-10-23T15:00')).toBeNull();
    expect(formDurationMinutes('2026-10-23T14:00', '2026-10-23T14:00')).toBeNull();
    expect(formDurationMinutes('2026-10-23T14:00', '2026-10-23T13:00')).toBeNull();
  });
  it('a chip sets the end that many minutes after the start, across midnight too', () => {
    expect(endAfter('2026-10-23T14:00', 60)).toBe('2026-10-23T15:00');
    expect(endAfter('2026-10-23T23:30', 90)).toBe('2026-10-24T01:00');
    expect(endAfter('', 60)).toBeNull();
  });
  it('offers the four lengths, shortest first', () => {
    expect([...DURATION_PRESETS]).toEqual([30, 60, 90, 120]);
  });
});

describe('a start read from the text, with the form\'s duration', () => {
  const at = new Date(2026, 9, 24, 14, 0).getTime();
  it('carries the chip onto the parsed start', () => {
    expect(withFormDuration({ startAt: at, endAt: null, allDay: false }, 60))
      .toEqual({ startAt: at, endAt: at + 3_600_000, allDay: false });
  });
  it('keeps an end the text names (« 14h-16h »)', () => {
    const named = { startAt: at, endAt: at + 7_200_000, allDay: false };
    expect(withFormDuration(named, 30)).toEqual(named);
  });
  it('keeps an all-day reading all day', () => {
    const day = { startAt: at, endAt: null, allDay: true };
    expect(withFormDuration(day, 60)).toEqual(day);
  });
  it('leaves the end empty when the form has no duration', () => {
    expect(withFormDuration({ startAt: at, endAt: null, allDay: false }, null).endAt).toBeNull();
  });
});

describe('formatDuration', () => {
  it('says minutes under an hour and hours from an hour, in the language asked for', () => {
    expect(formatDuration(30, 'en')).toMatch(/30\s?min/);
    expect(formatDuration(60, 'en')).toMatch(/^1\s?hr?$/);
    expect(formatDuration(90, 'fr')).toMatch(/^1,5\s?h$/);
  });
});

describe('the title hint', () => {
  // The placeholder shows an example of the free text; a hint the parser does
  // not understand would teach the person a sentence that does nothing.
  const now = new Date(2026, 9, 23, 9, 0).getTime();
  for (const [lang, file] of Object.entries({ en, fr, es, de, pt, ru, zh })) {
    it(`is understood in ${lang}: a day and a time`, () => {
      const hint = (file as { agenda: { add: { titleHint: string } } }).agenda.add.titleHint;
      const parsed = parseQuickEntry(hint, lang, now);
      expect(parsed, hint).not.toBeNull();
      expect(parsed?.daySaid, hint).toBe(true);
      expect(parsed?.startMinute, hint).toBe(14 * 60);
    });
  }
});
