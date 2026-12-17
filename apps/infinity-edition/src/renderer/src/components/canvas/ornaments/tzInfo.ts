// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * tzInfo.ts — IANA time-zone helpers for the timezone-clock ornaments.
 *
 * The zone list comes from Intl.supportedValuesOf('timeZone') when the runtime
 * has it (Electron does); the short fallback list only exists so the picker is
 * never an empty datalist on an exotic runtime. Validation is always done by
 * actually constructing a formatter — the one source of truth the display code
 * will use anyway.
 */

const FALLBACK_ZONES = [
  'Africa/Cairo', 'Africa/Johannesburg', 'Africa/Lagos', 'Africa/Nairobi',
  'America/Argentina/Buenos_Aires', 'America/Bogota', 'America/Caracas',
  'America/Chicago', 'America/Denver', 'America/Lima', 'America/Los_Angeles',
  'America/Mexico_City', 'America/New_York', 'America/Sao_Paulo', 'America/Toronto',
  'Asia/Bangkok', 'Asia/Dubai', 'Asia/Hong_Kong', 'Asia/Jakarta', 'Asia/Kolkata',
  'Asia/Seoul', 'Asia/Shanghai', 'Asia/Singapore', 'Asia/Tokyo',
  'Australia/Sydney', 'Europe/Berlin', 'Europe/Istanbul', 'Europe/London',
  'Europe/Madrid', 'Europe/Moscow', 'Europe/Paris', 'Pacific/Auckland', 'UTC',
];

/** Every zone the runtime can format, alphabetical; a static list as last resort. */
export function listTimeZones(): string[] {
  try {
    const supported = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf;
    if (typeof supported === 'function') {
      const zones = supported.call(Intl, 'timeZone');
      if (Array.isArray(zones) && zones.length > 0) return zones;
    }
  } catch (err) {
    console.warn('[TZ] Intl.supportedValuesOf unavailable, using fallback list:', err);
  }
  return FALLBACK_ZONES;
}

/** True when the runtime can actually format in this zone. */
export function isValidTimeZone(tz: string): boolean {
  if (!tz.trim()) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz.trim() });
    return true;
  } catch {
    // The formatter throwing IS the answer: this zone cannot be displayed.
    return false;
  }
}

/**
 * Resolve free-typed input to a usable IANA zone: exact match first, then a
 * city-segment match against the known list ("tokyo" → "Asia/Tokyo"), then the
 * raw input if the runtime accepts it. Null = nothing displayable.
 */
export function resolveTimeZone(input: string, zones: string[]): string | null {
  const q = input.trim();
  if (!q) return null;
  const qLow = q.toLowerCase();
  const exact = zones.find(z => z.toLowerCase() === qLow);
  if (exact) return exact;
  const qCity = qLow.replace(/\s+/g, '_');
  const byCity = zones.find(z => z.toLowerCase().split('/').pop() === qCity);
  if (byCity) return byCity;
  const contains = zones.find(z => z.toLowerCase().includes(qCity));
  if (contains) return contains;
  return isValidTimeZone(q) ? q : null;
}

/** Human label derived from the zone id: "America/Mexico_City" → "Mexico City". */
export function defaultTzLabel(tz: string): string {
  const city = tz.split('/').pop() ?? tz;
  return city.replace(/_/g, ' ');
}
