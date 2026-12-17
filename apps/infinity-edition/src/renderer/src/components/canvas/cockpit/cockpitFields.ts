// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cockpitFields — which lines a cockpit card shows (doc 110 §11).
 *
 * Tony: « fais un système qui permet à l'user d'afficher ou pas ». One switch
 * per line, chosen once and applied to every card: the person is arranging
 * their own board, not configuring twelve tiles.
 *
 * 🚨 EVERY DEFAULT IS ON, including for an unreadable value and for a field
 * absent from the file. A fallback to OFF would silently remove a line nobody
 * turned off, and the person would read the missing duration as a bug in the
 * measurement rather than as a preference they never set (the notification
 * prefs' rule, same reason).
 *
 * ⚠️ NO IMPORTS on purpose, like `cockpitModel`: the store, the card, the menu
 * and their tests all read this, and a module that pulls a component in is the
 * Fast Refresh mixed-export trap.
 */

/** One switchable line of a card. Order is the order they are drawn in. */
export const COCKPIT_FIELDS = ['state', 'home', 'status', 'seen', 'detail', 'span', 'files', 'documents', 'subagents', 'mail', 'actions'] as const;
export type CockpitField = (typeof COCKPIT_FIELDS)[number];

export type CockpitFieldPrefs = Record<CockpitField, boolean>;

export const FIELD_DEFAULTS: CockpitFieldPrefs = {
  state: true,
  home: true,
  status: true,
  seen: true,
  detail: true,
  span: true,
  files: true,
  documents: true,
  subagents: true,
  mail: true,
  actions: true,
};

/**
 * Whether "close the finished ones" also closes the cards the person pinned BY
 * HAND (field, 2026-09-08). Its own key, and its own default.
 *
 * 🚨 Default OFF, unlike every field switch above — and for the opposite
 * reason. A hidden line is a preference; a closed card the person had
 * deliberately kept is work removed from their board. So the safe default
 * here is the one that touches only what an agent placed itself, and the
 * checkbox is how someone says "no, all of them".
 */
export const CLOSE_KEPT_KEY = 'mnemo_cockpit_close_kept_v1';

/** Reads it. Anything that is not an explicit `true` means no. */
export function parseCloseKept(raw: string | null): boolean {
  return raw === 'true';
}

export const FIELDS_KEY = 'mnemo_cockpit_fields_v1';
export const FIELDS_CHANGE_EVENT = 'mnemo:cockpit-fields-changed';

/**
 * Reads the stored prefs. An unreadable file, a missing key, a value that is
 * not a boolean: all fall back to ON, field by field. Nothing here can turn a
 * line off that the person did not turn off.
 */
export function parseFieldPrefs(raw: string | null): CockpitFieldPrefs {
  const out: CockpitFieldPrefs = { ...FIELD_DEFAULTS };
  if (!raw) return out;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return out;
  }
  if (!parsed || typeof parsed !== 'object') return out;
  const p = parsed as Record<string, unknown>;
  for (const f of COCKPIT_FIELDS) if (p[f] === false) out[f] = false;
  return out;
}

/** True when the person has hidden at least one line — the menu says so. */
export function hiddenCount(prefs: CockpitFieldPrefs): number {
  return COCKPIT_FIELDS.filter(f => !prefs[f]).length;
}
