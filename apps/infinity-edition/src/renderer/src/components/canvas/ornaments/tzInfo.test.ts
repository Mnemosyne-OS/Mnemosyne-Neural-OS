// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * tzInfo.test.ts — zone resolution and labelling for the timezone-clock
 * ornaments. The trap: loose input ("tokyo") must resolve against the zone
 * list, and anything the runtime cannot format must come back null — a clock
 * added with an unformattable zone would render local time under a foreign
 * label.
 */
import { describe, it, expect } from 'vitest';
import { listTimeZones, isValidTimeZone, resolveTimeZone, defaultTzLabel } from './tzInfo';

describe('listTimeZones', () => {
  it('returns a non-empty list containing well-known zones', () => {
    const zones = listTimeZones();
    expect(zones.length).toBeGreaterThan(10);
    expect(zones).toContain('Asia/Tokyo');
    expect(zones).toContain('Europe/Paris');
  });
});

describe('isValidTimeZone', () => {
  it('accepts real zones, refuses junk and blanks', () => {
    expect(isValidTimeZone('Asia/Tokyo')).toBe(true);
    expect(isValidTimeZone('UTC')).toBe(true);
    expect(isValidTimeZone('Not/AZone')).toBe(false);
    expect(isValidTimeZone('   ')).toBe(false);
  });
});

describe('resolveTimeZone', () => {
  const zones = listTimeZones();

  it('exact match, case-insensitive', () => {
    expect(resolveTimeZone('asia/tokyo', zones)).toBe('Asia/Tokyo');
  });

  it('resolves a bare city name, spaces mapped to underscores', () => {
    expect(resolveTimeZone('tokyo', zones)).toBe('Asia/Tokyo');
    expect(resolveTimeZone('mexico city', zones)).toBe('America/Mexico_City');
  });

  it('unresolvable input comes back null', () => {
    expect(resolveTimeZone('atlantis', zones)).toBeNull();
    expect(resolveTimeZone('', zones)).toBeNull();
  });
});

describe('defaultTzLabel', () => {
  it('keeps the city segment and restores spaces', () => {
    expect(defaultTzLabel('America/Mexico_City')).toBe('Mexico City');
    expect(defaultTzLabel('Asia/Tokyo')).toBe('Tokyo');
    expect(defaultTzLabel('UTC')).toBe('UTC');
  });
});
