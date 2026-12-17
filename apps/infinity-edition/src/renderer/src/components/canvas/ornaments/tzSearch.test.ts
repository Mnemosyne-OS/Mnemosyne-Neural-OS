// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * tzSearch.test.ts — what a human types → a time zone.
 *
 * The trap that matters: POSIX INVERTS the sign of the Etc/GMT zones, so
 * "UTC+2" is `Etc/GMT-2`. Getting it backwards produces a clock that is
 * confidently, silently four hours off — nothing on screen would say so. The
 * offset test below checks the real formatted time, not the string we built.
 */
import { describe, it, expect } from 'vitest';
import {
  normalizeQuery, parseUtcOffset, searchTimeZones, toSuggestion, resolveTypedZone,
  DEFAULT_SUGGESTIONS,
} from './tzSearch';
import { listTimeZones } from './tzInfo';

const ZONES = listTimeZones();

/** Hour shown in a zone for a fixed instant — the honest check of an offset. */
function hourAt(tz: string, iso: string): number {
  const s = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: tz })
    .format(new Date(iso));
  return Number(s);
}

describe('normalizeQuery', () => {
  it('strips accents, separators and case', () => {
    expect(normalizeQuery('São_Paulo')).toBe('sao paulo');
    expect(normalizeQuery('  Côte-dIvoire ')).toBe('cote divoire');
  });
});

describe('parseUtcOffset', () => {
  it('maps an offset onto a zone that really shows that offset', () => {
    const plus2 = parseUtcOffset('UTC+2');
    expect(plus2).not.toBeNull();
    // 12:00 UTC is 14:00 at UTC+2 — the inversion is invisible to the user and
    // must be invisible in the result too.
    expect(hourAt(plus2!.tz, '2026-01-15T12:00:00Z')).toBe(14);
    expect(plus2!.label).toBe('UTC+2');

    const minus5 = parseUtcOffset('gmt-5');
    expect(hourAt(minus5!.tz, '2026-01-15T12:00:00Z')).toBe(7);
  });

  it('accepts the loose spellings a human types', () => {
    expect(parseUtcOffset('+9')?.tz).toBe(parseUtcOffset('UTC+9')?.tz);
    expect(parseUtcOffset('utc')?.tz).toBe('UTC');
    expect(parseUtcOffset('UTC+0')?.tz).toBe('UTC');
  });

  it('refuses what it cannot represent instead of rounding it', () => {
    // Etc/GMT has whole hours only: a half-hour offset would be 30 minutes
    // wrong, which is worse than "pick a city".
    expect(parseUtcOffset('UTC+5:30')).toBeNull();
    expect(parseUtcOffset('UTC+30')).toBeNull();
    expect(parseUtcOffset('tokyo')).toBeNull();
    expect(parseUtcOffset('')).toBeNull();
  });
});

describe('searchTimeZones', () => {
  it('opens on a spread of the world, not on the alphabet', () => {
    const first = searchTimeZones('', ZONES);
    expect(first.map(s => s.tz)).toEqual(DEFAULT_SUGGESTIONS);
    expect(first[0]!.tz.startsWith('Africa/A')).toBe(false);
  });

  it('finds a city, accents and spaces included', () => {
    expect(searchTimeZones('tokyo', ZONES)[0]!.tz).toBe('Asia/Tokyo');
    expect(searchTimeZones('sao paulo', ZONES)[0]!.tz).toBe('America/Sao_Paulo');
    expect(searchTimeZones('new york', ZONES)[0]!.tz).toBe('America/New_York');
  });

  it('finds a country, in English and in French', () => {
    expect(searchTimeZones('japon', ZONES)[0]!.tz).toBe('Asia/Tokyo');
    expect(searchTimeZones('brazil', ZONES)[0]!.tz).toBe('America/Sao_Paulo');
    expect(searchTimeZones('suisse', ZONES)[0]!.tz).toBe('Europe/Zurich');
  });

  it('puts the offset first when one is typed', () => {
    const hits = searchTimeZones('UTC+2', ZONES);
    expect(hourAt(hits[0]!.tz, '2026-01-15T12:00:00Z')).toBe(14);
  });

  it('answers nothing rather than anything on a nonsense query', () => {
    expect(searchTimeZones('zzzzqqq', ZONES)).toEqual([]);
  });

  it('never repeats a zone across its ranking passes', () => {
    const hits = searchTimeZones('paris', ZONES);
    expect(new Set(hits.map(h => h.tz)).size).toBe(hits.length);
  });
});

describe('toSuggestion', () => {
  it('shows an Etc zone the way humans read it, sign un-inverted', () => {
    expect(toSuggestion('Etc/GMT-2').city).toBe('UTC+2');
    expect(toSuggestion('Etc/GMT+5').city).toBe('UTC−5');
  });

  it('splits a city from its region', () => {
    expect(toSuggestion('America/Argentina/Buenos_Aires')).toEqual({
      tz: 'America/Argentina/Buenos_Aires',
      city: 'Buenos Aires',
      region: 'America/Argentina',
    });
  });
});

describe('resolveTypedZone', () => {
  it('commits an offset, a country, a city or a raw id', () => {
    expect(hourAt(resolveTypedZone('utc+2', ZONES)!, '2026-01-15T12:00:00Z')).toBe(14);
    expect(resolveTypedZone('japon', ZONES)).toBe('Asia/Tokyo');
    expect(resolveTypedZone('tokyo', ZONES)).toBe('Asia/Tokyo');
    expect(resolveTypedZone('Europe/Paris', ZONES)).toBe('Europe/Paris');
  });

  it('returns null on something undisplayable, never a silent local clock', () => {
    expect(resolveTypedZone('zzzzqqq', ZONES)).toBeNull();
    expect(resolveTypedZone('   ', ZONES)).toBeNull();
  });
});
