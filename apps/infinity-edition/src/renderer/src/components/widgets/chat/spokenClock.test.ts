// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect } from 'vitest';
import { spokenClock } from './spokenClock';

/** 2026-12-11, local time: the year the demo agenda lives in. */
const NOW = new Date(2026, 11, 11, 14, 0).getTime();

describe('spokenClock: times and dates as a person says them (field 2026-12-11)', () => {
  it('🚨 French: no « zéro zéro » after the hour', () => {
    expect(spokenClock('Lundi à 10:00, point équipe.', 'fr', NOW)).toBe('Lundi à 10 heures, point équipe.');
    expect(spokenClock('Dentiste à 08:45', 'fr', NOW)).toBe('Dentiste à 8 heures 45');
    expect(spokenClock('à 14h00 puis 16 h 30', 'fr', NOW)).toBe('à 14 heures puis 16 heures 30');
    expect(spokenClock('de 01:00 à 12:00, puis 00:00', 'fr-FR', NOW)).toBe('de 1 heure à midi, puis minuit');
  });

  it('Spanish, Portuguese, German, English', () => {
    expect(spokenClock('a las 10:00 y a las 09:15', 'es', NOW)).toBe('a las 10 y a las 9:15');
    expect(spokenClock('às 18:00', 'pt', NOW)).toBe('às 18');
    expect(spokenClock('um 10:00 Uhr und 14:30', 'de', NOW)).toBe('um 10 Uhr und 14 Uhr 30');
    expect(spokenClock('at 10:00, then 14:30 and 9:00 am', 'en', NOW)).toBe("at 10 o'clock, then 2:30 pm and 9 am");
  });

  it('🚨 an ISO date is said as a date, the year only when it is not this one', () => {
    expect(spokenClock('2026-12-14 09:30', 'fr', NOW)).toBe('14 décembre 9 heures 30');
    expect(spokenClock('el 2026-12-14', 'es', NOW)).toBe('el 14 de diciembre');
    expect(spokenClock('le 2027-01-05', 'fr', NOW)).toBe('le 5 janvier 2027');
  });

  it('leaves alone what is not a clock: durations, versions, scores, an unknown language', () => {
    expect(spokenClock('1:30:00 de vidéo', 'fr', NOW)).toBe('1:30:00 de vidéo');
    expect(spokenClock('version 2.10, score 3:2', 'fr', NOW)).toBe('version 2.10, score 3:2');
    expect(spokenClock('в 10:00', 'ru', NOW)).toBe('в 10:00');
    expect(spokenClock('à 10:00', undefined, NOW)).toBe('à 10:00');
  });
});
