// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { weatherRequest, weatherSky, spokenWeather } from './voiceWeather';

const t = (k: string, v?: Record<string, string | number>) => `${k}${v ? JSON.stringify(v) : ''}`;

describe('weatherRequest', () => {
  it('reads the place after its preposition, in fr/en/es', () => {
    expect(weatherRequest('Quelle est la météo à Lyon ?')).toEqual({ place: 'Lyon' });
    expect(weatherRequest('quel temps fait-il à Saint-Étienne demain')).toEqual({ place: 'Saint-Étienne' });
    expect(weatherRequest("What's the weather in New York today?")).toEqual({ place: 'New York' });
    expect(weatherRequest('¿Qué tiempo hace en Madrid?')).toEqual({ place: 'Madrid' });
    expect(weatherRequest('la météo de Paris')).toEqual({ place: 'Paris' });
  });

  it('the last place phrase wins over a time phrase', () => {
    expect(weatherRequest('la météo de demain à Marseille')).toEqual({ place: 'Marseille' });
    expect(weatherRequest('la météo pour la semaine à Nice')).toEqual({ place: 'Nice' });
  });

  it('the first place said wins inside one sentence', () => {
    expect(weatherRequest("Irina, tu peux regarder la météo pour cette semaine à Caracas et dis-moi s'il est possible que je puisse partir faire du camping."))
      .toEqual({ place: 'Caracas' });
    expect(weatherRequest('la météo à Lyon, et à Paris aussi')).toEqual({ place: 'Lyon' });
  });

  it('reads the place only in the sentence that asks for the weather', () => {
    expect(weatherRequest('Quel temps va-t-il faire à Caracas cette semaine ? Est-ce que je peux aller faire du camping ?'))
      .toEqual({ place: 'Caracas' });
    expect(weatherRequest('Je pars en vacances. Quelle est la météo à Nice ?')).toEqual({ place: 'Nice' });
  });

  it('a weather question with no place says so, it never guesses a city', () => {
    expect(weatherRequest('quel temps fait-il ?')).toEqual({ place: null });
    expect(weatherRequest('la météo pour demain')).toEqual({ place: null });
    expect(weatherRequest('quelle est la météo en ce moment')).toEqual({ place: null });
  });

  it('is not a weather question without a weather word', () => {
    expect(weatherRequest('je vais à Lyon demain')).toBeNull();
    expect(weatherRequest("qu'est-ce qu'on a sorti dans la 1.7")).toBeNull();
    expect(weatherRequest('is it going to take a lot of time')).toBeNull();
  });
});

describe('weatherSky', () => {
  it('maps MET symbol families, day or night', () => {
    expect(weatherSky('clearsky_night')).toEqual({ sky: 'clear', night: true });
    expect(weatherSky('partlycloudy_day')).toEqual({ sky: 'partly', night: false });
    expect(weatherSky('lightrainshowers_day')).toEqual({ sky: 'drizzle', night: false });
    expect(weatherSky('heavyrain')).toEqual({ sky: 'heavyrain', night: false });
    expect(weatherSky('rainandthunder')).toEqual({ sky: 'thunder', night: false });
    expect(weatherSky('lightsnow')).toEqual({ sky: 'snow', night: false });
    expect(weatherSky('cloudy')).toEqual({ sky: 'cloudy', night: false });
  });
  it('an unknown or missing code has no sky (never a default one)', () => {
    expect(weatherSky('tornado')).toBeNull();
    expect(weatherSky(null)).toBeNull();
  });
});

describe('spokenWeather', () => {
  const base = {
    place: { name: 'Lyon' },
    now: { temperature: 13.6, symbol: 'cloudy', precipitation: 0 },
    hours: [
      { time: '2026-10-04T14:00:00Z', precipitation: 0, symbol: 'cloudy' },
      { time: '2026-10-04T15:00:00Z', precipitation: 1.2, symbol: 'rain' },
    ],
  };

  it('says place, rounded temperature, sky, and when the rain starts', () => {
    const s = spokenWeather(base, t, 'fr');
    expect(s).toContain('voiceAgent.weather.spokenFull{"place":"Lyon","temp":14,"sky":"voiceAgent.weather.sky.cloudy"}');
    expect(s).toContain('voiceAgent.weather.rainAt');
  });

  it('a missing temperature is left out, never said as zero', () => {
    const s = spokenWeather({ ...base, now: { ...base.now, temperature: null } }, t, 'fr');
    expect(s.startsWith('voiceAgent.weather.spokenSky')).toBe(true);
    expect(s).not.toContain('"temp"');
  });

  it('no rain line when it already rains, nor when no hour is wet', () => {
    expect(spokenWeather({ ...base, now: { ...base.now, symbol: 'rain' } }, t, 'fr')).not.toContain('rainAt');
    expect(spokenWeather({ ...base, hours: [base.hours[0]!] }, t, 'fr')).not.toContain('rainAt');
  });
});
