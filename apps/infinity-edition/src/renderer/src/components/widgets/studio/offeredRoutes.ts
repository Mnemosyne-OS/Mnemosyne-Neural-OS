// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * offeredRoutes — which drawing doors the studio's selector lists.
 *
 * Out of ImageStudioWidget.tsx so it can be tested: a .tsx that exports a
 * component AND a function is the shape React Fast Refresh cannot reload.
 *
 * @module studio/offeredRoutes
 */

/** The reasons that mean "you never set this up", not "this is broken". */
export const UNCONFIGURED = new Set(['NO_API_KEY', 'NO_SERVICE_ACCOUNT', 'WALLET_LOCKED']);

/**
 * Doors listed even before they are set up.
 *
 * OpenRouter is the one key that reaches every maker's image models, and the
 * only door that splits a design into layers. Hidden until configured, those
 * features were invisible to exactly the people who did not know they existed
 * (field report 2026-09-29: "c'est une fonctionnalité invisible"). Listed, it
 * says what it needs and offers the button that provides it.
 */
export const ALWAYS_OFFERED = new Set(['openrouter']);

/**
 * The doors worth listing.
 *
 * ⛔ A provider you never configured is not a broken door, it is a door you do
 * not have — except the ones in ALWAYS_OFFERED. A door that IS configured and
 * still cannot draw keeps its place and its reason.
 *
 * 🚨 When nothing at all is configured the WHOLE list comes back: an empty
 * selector would be a studio with no way to learn what exists.
 *
 * One function, used by the picker and by whatever chooses the route, or the
 * studio would point at a door its own selector does not show.
 */
export function offeredRoutes<R extends { route: string; available: boolean; reason?: string }>(rows: R[]): R[] {
  const shown = rows.filter(r =>
    r.available || ALWAYS_OFFERED.has(r.route) || !UNCONFIGURED.has(r.reason ?? ''));
  // "Nothing configured" is judged WITHOUT the always-offered doors: one
  // unconfigured door listed on principle must not hide every other one.
  return shown.some(r => !ALWAYS_OFFERED.has(r.route) || r.available) ? shown : rows;
}

/**
 * The door to point at on the way in: the first that can draw, else the first
 * listed. An always-offered door that cannot draw yet is never chosen for you
 * when another could: it is there to be found, not to open the studio broken.
 */
export function firstRoute<R extends { route: string; available: boolean }>(list: R[]): R | undefined {
  return list.find(r => r.available) ?? list.find(r => !ALWAYS_OFFERED.has(r.route)) ?? list[0];
}
