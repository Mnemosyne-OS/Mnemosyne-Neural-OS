// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * voiceWeather.ts — the orb's weather question and its card's words.
 *
 * Pure. The router asks `weatherRequest` whether a sentence asks for the
 * weather and of WHERE (a word list, fr/en/es, like every other route of the
 * orb — doc 121 §4, never a classifier). The card and the spoken sentence are
 * built from what MET Norway returned (main/weather/metWeather): a value the
 * service did not give is left out of the sentence, never said as zero.
 *
 * @module shell/voice/voiceWeather
 */

/** Accents off, lower case, apostrophes unified. */
function fold(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’`]/g, "'");
}

/** The words that make a sentence a weather question (folded). */
const WEATHER_RE = new RegExp(
  [
    String.raw`\bmeteo\b`, String.raw`\bquel temps\b`, String.raw`\btemps qu'il (?:fait|fera|va faire)\b`,
    String.raw`\btemps fait[- ]il\b`, String.raw`\bva[- ]t[- ]il pleuvoir\b`, String.raw`\bil va pleuvoir\b`,
    String.raw`\bweather\b`, String.raw`\bforecast\b`, String.raw`\bis it (?:going to )?rain`,
    String.raw`\bque tiempo\b`, String.raw`\bel tiempo\b`, String.raw`\bclima\b`, String.raw`\bpronostico\b`, String.raw`\bva a llover\b`,
  ].join('|'),
);

/** A preposition a place follows (folded): « à Lyon », "in Boston", « en Madrid ». */
// Not \b: « à » is not an ASCII word character, so \b never sits before it.
// No bare « a »: in English it is the article (« rain a lot » is no place).
const PLACE_PREP_RE = /(?:^|\s)(?:à|au|aux|sur|pour|vers|in|at|for|en|de|du|del)\s+/g;

/** Time words a place must not keep (« Lyon demain » → « Lyon »), folded. */
const TRAILING_TIME_RE = /\s+(?:demain|aujourd'hui|ce soir|cet apres[- ]midi|ce matin|maintenant|cette semaine|ce week[- ]end|today|tomorrow|tonight|this (?:morning|afternoon|evening|week|weekend)|now|hoy|manana|esta (?:noche|tarde|semana)|ahora)\b.*$/;

/** Where a place name stops: a comma, or a word that carries the sentence on (fr/en/es). */
const CLAUSE_BREAK_RE = /\s*[,;:]\s*|\s+(?:et|ou|mais|car|si|parce|and|or|but|if|because|y|pero|porque)\s+/i;

/** Words that start a phrase which is NOT a place (« pour la semaine », « de demain »). */
const NOT_A_PLACE_RE = /^(?:la |le |les |l'|the |el |los |las |ce |cette |this )?(?:semaine|journee|jour|demain|matin|soir|aujourd'hui|week|day|today|tomorrow|morning|evening|night|semana|dia|manana|noche|moment|instant|meteo|weather|tiempo)\b/;

/**
 * Whether the sentence asks for the weather, and of which place. `null` = not
 * a weather question. `{ place: null }` = a weather question with no place
 * said (the orb asks for one; it never guesses a city).
 */
export function weatherRequest(utterance: string): { place: string | null } | null {
  if (!WEATHER_RE.test(fold(utterance))) return null;
  // The place is read only in the SENTENCE that asks for the weather: « Quel
  // temps à Caracas cette semaine ? Est-ce que je peux faire du camping ? »
  // took « camping » (« du » is a preposition) and found a town in Spain
  // (field 2026-10-04 22:59).
  const sentences = utterance.split(/(?<=[?!.¿¡])\s+/);
  const said = sentences.find(s => WEATHER_RE.test(fold(s))) ?? utterance;
  // The place is read on the ORIGINAL words (its capitals and accents are what
  // the geocoder wants), so prepositions are found on a lower-cased copy that
  // keeps one character per character.
  const sameLength = said.toLowerCase().replace(/[’`]/g, "'");
  let place: string | null = null;
  for (const m of sameLength.matchAll(PLACE_PREP_RE)) {
    const start = (m.index ?? 0) + m[0].length;
    const rest = said.slice(start).replace(/[?!.¿¡]+/g, ' ').trim();
    const restFolded = fold(rest);
    if (!rest || NOT_A_PLACE_RE.test(restFolded)) continue;
    const cut = restFolded.replace(TRAILING_TIME_RE, '');
    // A place ends where the sentence goes on: « Caracas et dis-moi… ».
    const kept = rest.slice(0, cut.length).split(CLAUSE_BREAK_RE)[0]?.trim() ?? '';
    // The FIRST place phrase wins (time phrases are already skipped above):
    // « la météo à Caracas et dis-moi si je peux faire du camping » took
    // « camping » while the last one won (field 2026-10-05 00:02).
    if (kept) { place = kept; break; }
  }
  return { place };
}

/** What a MET symbol code says, by family. Null when the code is unknown. */
export type WeatherSky =
  | 'clear' | 'fair' | 'partly' | 'cloudy' | 'fog'
  | 'drizzle' | 'rain' | 'heavyrain' | 'sleet' | 'snow' | 'thunder';

/** MET's symbol code (`lightrainshowers_day`) → its family + night flag. */
export function weatherSky(symbol: string | null | undefined): { sky: WeatherSky; night: boolean } | null {
  if (!symbol) return null;
  const night = /_night$/.test(symbol);
  const base = symbol.replace(/_(?:day|night|polartwilight)$/, '');
  const sky: WeatherSky | null =
    base.includes('thunder') ? 'thunder'
      : base.includes('snow') ? 'snow'
      : base.includes('sleet') ? 'sleet'
      : base.startsWith('heavyrain') ? 'heavyrain'
      : base.startsWith('lightrain') ? 'drizzle'
      : base.startsWith('rain') ? 'rain'
      : base === 'fog' ? 'fog'
      : base === 'cloudy' ? 'cloudy'
      : base === 'partlycloudy' ? 'partly'
      : base === 'fair' ? 'fair'
      : base === 'clearsky' ? 'clear'
      : null;
  return sky ? { sky, night } : null;
}

const WET: ReadonlySet<WeatherSky> = new Set(['drizzle', 'rain', 'heavyrain', 'sleet', 'snow', 'thunder']);
/** Below this (mm in an hour) an hour is dry for the spoken sentence. */
export const RAIN_MM = 0.2;

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** « 14 h » / "2 PM", in the machine's time zone and the person's language. */
export function formatHour(iso: string, locale: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat(locale, { hour: 'numeric' }).format(d);
}

export interface SpokenWeatherInput {
  place: { name: string };
  now: { temperature: number | null; symbol: string | null; precipitation: number | null };
  hours: Array<{ time: string; precipitation: number | null; symbol: string | null }>;
}

/**
 * The sentence the orb says over the card: place, temperature, sky, and when
 * the rain starts if it is dry now. Each part is said only when it was read.
 */
export function spokenWeather(fc: SpokenWeatherInput, t: Translate, locale: string): string {
  const sky = weatherSky(fc.now.symbol);
  const skyWord = sky ? t(`voiceAgent.weather.sky.${sky.sky}`) : null;
  const temp = fc.now.temperature !== null ? Math.round(fc.now.temperature) : null;
  let line = temp !== null && skyWord ? t('voiceAgent.weather.spokenFull', { place: fc.place.name, temp, sky: skyWord })
    : temp !== null ? t('voiceAgent.weather.spokenTemp', { place: fc.place.name, temp })
    : skyWord ? t('voiceAgent.weather.spokenSky', { place: fc.place.name, sky: skyWord })
    : t('voiceAgent.weather.spokenBare', { place: fc.place.name });
  const wetNow = (fc.now.precipitation ?? 0) >= RAIN_MM || (sky !== null && WET.has(sky.sky));
  if (!wetNow) {
    const onset = fc.hours.find(h => h.precipitation !== null && h.precipitation >= RAIN_MM);
    const when = onset ? formatHour(onset.time, locale) : '';
    if (when) line += ` ${t('voiceAgent.weather.rainAt', { time: when })}`;
  }
  return line;
}

/** The error codes main returns, each with its own sentence. */
const ERROR_KEYS: Record<string, string> = {
  PLACE_NOT_FOUND: 'voiceAgent.weather.notFound',
  GEOCODER_UNREACHABLE: 'voiceAgent.weather.unreachable',
  FORECAST_UNREACHABLE: 'voiceAgent.weather.unreachable',
  FORECAST_UNREADABLE: 'voiceAgent.weather.unreadable',
};

export function weatherErrorLine(error: string, place: string, t: Translate): string {
  return t(ERROR_KEYS[error] ?? 'voiceAgent.weather.failed', { place, error });
}
