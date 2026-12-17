// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { WeatherCard, type HourlyForecast } from './WeatherCard';

const t = (k: string, v?: Record<string, string | number>) => `${k}${v ? JSON.stringify(v) : ''}`;

const DATA: HourlyForecast = {
  place: { query: 'Lyon', name: 'Lyon', label: 'Lyon, Métropole de Lyon, Rhône, France', lat: 45.75, lon: 4.83 },
  now: { time: '2026-10-04T13:00:00Z', temperature: 13.6, symbol: 'cloudy', precipitation: 0, windSpeed: null },
  hours: [
    { time: '2026-10-04T14:00:00Z', temperature: 15.2, symbol: 'rain', precipitation: 1.4 },
    { time: '2026-10-04T15:00:00Z', temperature: null, symbol: null, precipitation: null },
  ],
  next24: { min: 9.4, max: 15.2 },
  updatedAt: '2026-10-04T12:00:00Z',
  fetchedAt: '2026-10-04T13:05:00Z',
  source: 'MET Norway',
  placeSource: 'OpenStreetMap',
};

describe('WeatherCard', () => {
  it('shows the place taken, the rounded temperature, the sky and its sources', () => {
    render(<WeatherCard state={{ status: 'ready', data: DATA }} t={t} locale="fr" />);
    expect(screen.getByTitle('Lyon, Métropole de Lyon, Rhône, France')).toBeTruthy();
    expect(screen.getByText('14°')).toBeTruthy();
    expect(screen.getByText('voiceAgent.weather.sky.cloudy')).toBeTruthy();
    expect(screen.getByText(/voiceAgent\.weather\.sources\{"weather":"MET Norway","place":"OpenStreetMap"\}/)).toBeTruthy();
  });

  it('a value the service did not give is a dash, never 0; no wind line without wind', () => {
    render(<WeatherCard state={{ status: 'ready', data: DATA }} t={t} locale="fr" />);
    expect(screen.getByText('—')).toBeTruthy();
    expect(screen.queryByText('0°')).toBeNull();
    expect(screen.queryByText(/voiceAgent\.weather\.wind/)).toBeNull();
  });

  it('says why when there is no forecast', () => {
    render(<WeatherCard state={{ status: 'error', place: 'Nulpart', error: 'PLACE_NOT_FOUND' }} t={t} locale="fr" />);
    expect(screen.getByText(/voiceAgent\.weather\.notFound/)).toBeTruthy();
  });
});
