// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * energyModel — the pure part of the Energy window (doc 219): how a reading
 * is written on screen and which sentence an error code becomes.
 *
 * @module widgets/energy/energyModel
 */

/** The dash a missing value shows. Never "0": an offline battery is not an empty one. */
export const NO_VALUE = '—';

export function formatPercent(v: number | null): string {
  return v === null ? NO_VALUE : `${Math.round(v)} %`;
}

export function formatWatts(v: number | null): string {
  return v === null ? NO_VALUE : `${Math.round(v)} W`;
}

/**
 * The API gives minutes, >0 until full and <0 until empty. Returns the
 * duration text and which way it runs, or null when absent or zero (zero
 * means "idle", and "0 min" would read as a deadline).
 */
export function formatRemain(min: number | null): { text: string; toward: 'full' | 'empty' } | null {
  if (min === null || min === 0 || !Number.isFinite(min)) return null;
  const abs = Math.abs(Math.round(min));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return { text: h > 0 ? `${h} h ${String(m).padStart(2, '0')}` : `${m} min`, toward: min > 0 ? 'full' : 'empty' };
}

const KNOWN_ERRORS = new Set([
  'NO_KEYS', 'TIMEOUT', 'NETWORK_ERROR', 'BAD_JSON', 'REDIRECT_REFUSED', 'UNKNOWN_DEVICE',
  'UNKNOWN_MODEL', 'UNSUPPORTED_COMMAND', 'BAD_VALUE', 'BAD_SN', 'STATE_UNKNOWN',
  'EMPTY', 'HAS_WHITESPACE', 'TOO_LONG', 'BAD_REGION', 'SEAL_REFUSED',
]);

/** The i18n key and params for an error code from main. */
export function errorKey(code: string | null | undefined): { key: string; params?: Record<string, string> } {
  const c = code ?? '';
  if (KNOWN_ERRORS.has(c)) return { key: `energy.err.${c}` };
  if (c.startsWith('API_')) return { key: 'energy.err.API', params: { code: c.slice(4) } };
  if (c.startsWith('HTTP_')) return { key: 'energy.err.HTTP', params: { code: c.slice(5) } };
  return { key: 'energy.err.unknown', params: { code: c || '?' } };
}

/** Stringifies a raw quota for the list without ever turning an object into "[object Object]". */
export function rawValue(v: unknown): string {
  if (v === null || v === undefined || v === '') return NO_VALUE;
  if (typeof v === 'object') {
    try { return JSON.stringify(v); } catch (err) { console.warn('[energy] raw value not serialisable:', err); return NO_VALUE; }
  }
  return String(v);
}
