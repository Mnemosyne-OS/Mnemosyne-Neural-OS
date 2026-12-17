// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * tzSearch — the picker's brain: turning what a human types into a time zone.
 *
 * "Africa/Abidjan" is not how anyone thinks about time zones, and an
 * alphabetical IANA list opens on exactly that. Three languages are accepted
 * instead:
 *  - a CITY ("tokyo", "sao paulo") — matched on the zone's own last segment;
 *  - a COUNTRY ("japon", "brazil") — a small EN+FR alias table pointing at the
 *    zone people mean by that country;
 *  - a UTC OFFSET ("UTC+2", "gmt-5", "+9") — mapped onto the Etc/GMT family,
 *    🪤 whose sign is INVERTED (Etc/GMT+5 is UTC−5). Get that backwards and the
 *    clock is confidently, silently ten hours off.
 *
 * Validation still belongs to tzInfo: a suggestion is only ever a zone the
 * runtime can actually format.
 */
import { isValidTimeZone, defaultTzLabel, resolveTimeZone } from './tzInfo';

/** Lower-cased, accent-stripped, separator-free — "São_Paulo" → "sao paulo". */
export function normalizeQuery(input: string): string {
  return input
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim().toLowerCase();
}

/**
 * Country (and a few region) names → the zone people mean by them. EN and FR
 * spellings both land: a picker that only answers "japan" fails in French.
 */
export const COUNTRY_ALIASES: Record<string, string> = {
  france: 'Europe/Paris', belgique: 'Europe/Brussels', belgium: 'Europe/Brussels',
  suisse: 'Europe/Zurich', switzerland: 'Europe/Zurich',
  espagne: 'Europe/Madrid', spain: 'Europe/Madrid',
  portugal: 'Europe/Lisbon', italie: 'Europe/Rome', italy: 'Europe/Rome',
  allemagne: 'Europe/Berlin', germany: 'Europe/Berlin',
  'royaume uni': 'Europe/London', 'united kingdom': 'Europe/London',
  angleterre: 'Europe/London', england: 'Europe/London',
  irlande: 'Europe/Dublin', ireland: 'Europe/Dublin',
  'pays bas': 'Europe/Amsterdam', netherlands: 'Europe/Amsterdam', hollande: 'Europe/Amsterdam',
  pologne: 'Europe/Warsaw', poland: 'Europe/Warsaw',
  grece: 'Europe/Athens', greece: 'Europe/Athens',
  turquie: 'Europe/Istanbul', turkey: 'Europe/Istanbul',
  russie: 'Europe/Moscow', russia: 'Europe/Moscow', ukraine: 'Europe/Kyiv',
  suede: 'Europe/Stockholm', sweden: 'Europe/Stockholm',
  norvege: 'Europe/Oslo', norway: 'Europe/Oslo',
  danemark: 'Europe/Copenhagen', denmark: 'Europe/Copenhagen',
  finlande: 'Europe/Helsinki', finland: 'Europe/Helsinki',
  'etats unis': 'America/New_York', usa: 'America/New_York', 'united states': 'America/New_York',
  canada: 'America/Toronto',
  mexique: 'America/Mexico_City', mexico: 'America/Mexico_City',
  bresil: 'America/Sao_Paulo', brazil: 'America/Sao_Paulo', brasil: 'America/Sao_Paulo',
  argentine: 'America/Argentina/Buenos_Aires', argentina: 'America/Argentina/Buenos_Aires',
  chili: 'America/Santiago', chile: 'America/Santiago',
  perou: 'America/Lima', peru: 'America/Lima',
  colombie: 'America/Bogota', colombia: 'America/Bogota',
  venezuela: 'America/Caracas', cuba: 'America/Havana',
  maroc: 'Africa/Casablanca', morocco: 'Africa/Casablanca',
  algerie: 'Africa/Algiers', algeria: 'Africa/Algiers',
  tunisie: 'Africa/Tunis', tunisia: 'Africa/Tunis',
  egypte: 'Africa/Cairo', egypt: 'Africa/Cairo',
  senegal: 'Africa/Dakar', 'cote divoire': 'Africa/Abidjan', 'ivory coast': 'Africa/Abidjan',
  nigeria: 'Africa/Lagos', kenya: 'Africa/Nairobi',
  'afrique du sud': 'Africa/Johannesburg', 'south africa': 'Africa/Johannesburg',
  chine: 'Asia/Shanghai', china: 'Asia/Shanghai',
  japon: 'Asia/Tokyo', japan: 'Asia/Tokyo',
  coree: 'Asia/Seoul', korea: 'Asia/Seoul',
  inde: 'Asia/Kolkata', india: 'Asia/Kolkata',
  pakistan: 'Asia/Karachi',
  thailande: 'Asia/Bangkok', thailand: 'Asia/Bangkok',
  vietnam: 'Asia/Ho_Chi_Minh',
  indonesie: 'Asia/Jakarta', indonesia: 'Asia/Jakarta',
  philippines: 'Asia/Manila',
  malaisie: 'Asia/Kuala_Lumpur', malaysia: 'Asia/Kuala_Lumpur',
  singapour: 'Asia/Singapore', singapore: 'Asia/Singapore',
  emirats: 'Asia/Dubai', uae: 'Asia/Dubai',
  israel: 'Asia/Jerusalem', arabie: 'Asia/Riyadh', 'saudi arabia': 'Asia/Riyadh',
  iran: 'Asia/Tehran',
  australie: 'Australia/Sydney', australia: 'Australia/Sydney',
  'nouvelle zelande': 'Pacific/Auckland', 'new zealand': 'Pacific/Auckland',
};

/** What an empty query offers: a spread of the world, not the alphabet's head. */
export const DEFAULT_SUGGESTIONS = [
  'Europe/Paris', 'Europe/London', 'America/New_York', 'America/Los_Angeles',
  'America/Sao_Paulo', 'Asia/Dubai', 'Asia/Tokyo', 'Australia/Sydney',
];

/**
 * "UTC+2", "gmt-5", "+9", "utc" → an Etc zone that formats correctly.
 * 🪤 POSIX inverts the sign: UTC+2 is `Etc/GMT-2`. Only whole hours live in
 * that family — a half-hour offset returns null rather than a clock that is
 * thirty minutes wrong, and the caller can invite the user to name a city.
 */
export function parseUtcOffset(input: string): { tz: string; label: string } | null {
  // NOT normalizeQuery: it turns "-" into a space (it is a word separator in a
  // zone id), which would eat the very sign this function is about.
  const q = input.normalize('NFKC').replace(/\s+/g, '').replace(/[−–—]/g, '-').toLowerCase();
  if (q === 'utc' || q === 'gmt' || q === 'utc0' || q === 'gmt0') return { tz: 'UTC', label: 'UTC' };
  const m = /^(?:utc|gmt)?([+-]\d{1,2})(?::?(\d{2}))?$/.exec(q);
  if (!m) return null;
  const hours = Number(m[1]);
  const minutes = m[2] ? Number(m[2]) : 0;
  if (!Number.isFinite(hours) || Math.abs(hours) > 14 || minutes !== 0) return null;
  if (hours === 0) return { tz: 'UTC', label: 'UTC' };
  const tz = `Etc/GMT${hours > 0 ? '-' : '+'}${Math.abs(hours)}`;
  return isValidTimeZone(tz) ? { tz, label: `UTC${hours > 0 ? '+' : '−'}${Math.abs(hours)}` } : null;
}

export interface TzSuggestion {
  tz: string;
  /** What the row shows first: the city, or the offset for an Etc zone. */
  city: string;
  /** Continent/area — "Europe", "America/Argentina", "UTC". */
  region: string;
}

export function toSuggestion(tz: string): TzSuggestion {
  const parts = tz.split('/');
  if (parts.length === 1) return { tz, city: tz, region: 'UTC' };
  if (parts[0] === 'Etc') {
    const off = /GMT([+-])(\d{1,2})/.exec(tz);
    // Shown the way humans read it, sign un-inverted.
    const city = off ? `UTC${off[1] === '-' ? '+' : '−'}${Number(off[2])}` : tz;
    return { tz, city, region: 'UTC' };
  }
  return { tz, city: defaultTzLabel(tz), region: parts.slice(0, -1).join('/') };
}

/**
 * Ranked suggestions for what the user typed: exact city, city prefix, city
 * substring, then anywhere in the zone id — with the offset and the country
 * alias, when they match, promoted to the top.
 */
export function searchTimeZones(query: string, zones: string[], limit = 8): TzSuggestion[] {
  const q = normalizeQuery(query);
  const out: TzSuggestion[] = [];
  const seen = new Set<string>();
  const push = (tz: string) => {
    if (seen.has(tz) || out.length >= limit) return;
    seen.add(tz);
    out.push(toSuggestion(tz));
  };

  if (!q) {
    DEFAULT_SUGGESTIONS.forEach(push);
    return out;
  }

  const offset = parseUtcOffset(query);
  if (offset) push(offset.tz);

  const alias = COUNTRY_ALIASES[q];
  if (alias) push(alias);

  const scored: Array<{ tz: string; rank: number }> = [];
  for (const tz of zones) {
    const city = normalizeQuery(defaultTzLabel(tz));
    const full = normalizeQuery(tz);
    if (city === q) scored.push({ tz, rank: 0 });
    else if (city.startsWith(q)) scored.push({ tz, rank: 1 });
    else if (city.includes(q)) scored.push({ tz, rank: 2 });
    else if (full.includes(q)) scored.push({ tz, rank: 3 });
  }
  scored.sort((a, b) => a.rank - b.rank || a.tz.localeCompare(b.tz));
  for (const s of scored) push(s.tz);

  // Half-typed country names ("japo", "bresi") still deserve an answer.
  if (out.length < limit) {
    for (const [name, tz] of Object.entries(COUNTRY_ALIASES)) {
      if (name.startsWith(q)) push(tz);
    }
  }
  return out;
}

/** The current time in that zone, for a picker row. '' when it cannot format. */
export function timeInZone(tz: string, lang: string): string {
  try {
    return new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit', timeZone: tz }).format(new Date());
  } catch {
    // Not displayable — the row shows nothing rather than the LOCAL time under
    // a foreign name.
    return '';
  }
}

/**
 * What the picker commits: an offset, a country, a city, or a raw IANA id —
 * resolved here so tzInfo stays the validator and never learns about aliases.
 * Null means nothing displayable, and the caller says so out loud.
 */
export function resolveTypedZone(input: string, zones: string[]): string | null {
  const offset = parseUtcOffset(input);
  if (offset) return offset.tz;
  const alias = COUNTRY_ALIASES[normalizeQuery(input)];
  if (alias && isValidTimeZone(alias)) return alias;
  return resolveTimeZone(input, zones);
}
