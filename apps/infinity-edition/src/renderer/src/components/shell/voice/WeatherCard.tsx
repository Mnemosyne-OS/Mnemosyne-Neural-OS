// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WeatherCard — the card the orb shows next to its spoken weather answer.
 *
 * Drawn only from what MET Norway returned (main/weather/metWeather): the
 * place the geocoder TOOK (its full line on hover, so the person sees which
 * Lyon), the sources and the update time in the footer, and a missing value
 * left blank — never a 0 that nobody measured. Three states: looking,
 * failed (with the reason), and the forecast.
 */
import {
  Cloud, CloudDrizzle, CloudFog, CloudHail, CloudLightning, CloudMoon, CloudRain, CloudSnow, CloudSun, Moon, Sun,
  type LucideIcon,
} from 'lucide-react';
import { formatHour, weatherErrorLine, weatherSky, type WeatherSky } from './voiceWeather';

export type HourlyForecast = NonNullable<Awaited<ReturnType<Window['mnemo']['weather']['hourly']>>['data']>;

export type WeatherCardState =
  | { status: 'loading'; place: string }
  | { status: 'error'; place: string; error: string }
  | { status: 'ready'; data: HourlyForecast };

type Translate = (key: string, vars?: Record<string, string | number>) => string;
type Icon = LucideIcon;

function iconFor(symbol: string | null): Icon | null {
  const s = weatherSky(symbol);
  if (!s) return null;
  const bySky: Record<WeatherSky, Icon> = {
    clear: s.night ? Moon : Sun,
    fair: s.night ? CloudMoon : CloudSun,
    partly: s.night ? CloudMoon : CloudSun,
    cloudy: Cloud,
    fog: CloudFog,
    drizzle: CloudDrizzle,
    rain: CloudRain,
    heavyrain: CloudRain,
    sleet: CloudHail,
    snow: CloudSnow,
    thunder: CloudLightning,
  };
  return bySky[s.sky];
}

const temp = (v: number | null): string => (v === null ? '—' : `${Math.round(v)}°`);

export function WeatherCard({ state, t, locale }: { state: WeatherCardState; t: Translate; locale: string }) {
  const box: React.CSSProperties = {
    width: 'min(380px, 100%)', boxSizing: 'border-box', padding: '14px 16px', borderRadius: 14,
    background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
    display: 'flex', flexDirection: 'column', gap: 10, pointerEvents: 'auto',
  };
  const muted: React.CSSProperties = { fontSize: 11.5, color: 'var(--text-muted)' };

  if (state.status === 'loading') {
    return <div style={box} role="status"><div style={muted}>{t('voiceAgent.weather.looking', { place: state.place })}</div></div>;
  }
  if (state.status === 'error') {
    return <div style={box} role="status"><div style={{ ...muted, color: 'var(--accent-danger-text)' }}>{weatherErrorLine(state.error, state.place, t)}</div></div>;
  }

  const { data } = state;
  const NowIcon = iconFor(data.now.symbol);
  const sky = weatherSky(data.now.symbol);
  const updated = data.updatedAt ? formatHour(data.updatedAt, locale) : '';
  return (
    <div style={box} data-testid="weather-card">
      <div title={data.place.label} style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {data.place.name}
        <span style={{ ...muted, fontWeight: 400, marginLeft: 6 }}>{data.place.label.split(',').slice(1, 3).join(',').trim()}</span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        {NowIcon && <NowIcon size={44} strokeWidth={1.5} color="var(--accent)" />}
        <div style={{ fontSize: 38, fontWeight: 300, lineHeight: 1 }}>{temp(data.now.temperature)}</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          {sky && <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{t(`voiceAgent.weather.sky.${sky.sky}`)}</div>}
          {data.next24 && (
            <div style={muted}>{t('voiceAgent.weather.minMax', { min: Math.round(data.next24.min), max: Math.round(data.next24.max) })}</div>
          )}
          {data.now.windSpeed !== null && (
            <div style={muted}>{t('voiceAgent.weather.wind', { speed: Math.round(data.now.windSpeed * 3.6) })}</div>
          )}
        </div>
      </div>

      {data.hours.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${data.hours.length}, 1fr)`, gap: 4, textAlign: 'center' }}>
          {data.hours.map(h => {
            const HourIcon = iconFor(h.symbol);
            return (
              <div key={h.time} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 }}>
                <div style={muted}>{formatHour(h.time, locale)}</div>
                {HourIcon ? <HourIcon size={18} strokeWidth={1.6} color="var(--text-secondary)" /> : <div style={{ height: 18 }} />}
                <div style={{ fontSize: 12.5 }}>{temp(h.temperature)}</div>
              </div>
            );
          })}
        </div>
      )}

      <div style={{ ...muted, fontSize: 10.5 }}>
        {t('voiceAgent.weather.sources', { weather: data.source, place: data.placeSource })}
        {updated && ` · ${t('voiceAgent.weather.updated', { time: updated })}`}
      </div>
    </div>
  );
}
