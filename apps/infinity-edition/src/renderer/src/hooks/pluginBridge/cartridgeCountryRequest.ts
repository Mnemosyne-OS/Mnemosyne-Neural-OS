// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cartridgeCountryRequest — "add my country", filed by a cartridge (doc 134 lot 5).
 *
 * A cartridge NEVER supplies the words that leave the machine. It hands one
 * ISO 3166-1 alpha-2 code; the host checks it is a real region and composes
 * the message itself. Free text here would let any cartridge make the person's
 * wallet sign anything (doc 101: the caller brings the surface and the words,
 * and here even the words are the host's).
 *
 * The request rides the feedback rail as its own kind, `request`: one row per
 * wallet and country on the gate, never the author's avis (a `praise` row is
 * one per wallet and would have been overwritten), and no machine context.
 */

/** Region codes that are real ISO 3166-1 codes but not countries a person lives in. */
const NOT_A_COUNTRY = new Set(['ZZ', 'EU', 'EZ', 'UN', 'XA', 'XB', 'QO', 'AA']);

/**
 * The English name of a country code, or null when the code is not a real
 * country. `Intl.DisplayNames` answers an unknown code by echoing it back,
 * which is how an invented code is told apart from a real one.
 */
export function countryName(code: string): string | null {
  if (!/^[A-Z]{2}$/.test(code) || NOT_A_COUNTRY.has(code)) return null;
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'region' }).of(code);
    return name && name !== code ? name : null;
  } catch (err) {
    console.warn('[country-request] region names unavailable:', err);
    return null;
  }
}

/** What the host sends for one request. Pure, so the exact words are testable. */
export function composeCountryRequest(pluginId: string, rawCode: unknown):
  { subject: string; message: string; surface: string } | null {
  const code = typeof rawCode === 'string' ? rawCode.trim().toUpperCase() : '';
  const name = countryName(code);
  if (!name) return null;
  const app = pluginId.replace(/^@[^/]+\//, '').slice(0, 60);
  return {
    subject: code,
    message: `[${app}] country request: ${code} (${name})`,
    surface: `cartridge:${app}`,
  };
}
