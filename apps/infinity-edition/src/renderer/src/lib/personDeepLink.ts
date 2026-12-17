// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * personDeepLink — « show me what I know about this person », raised from a
 * meeting card or an Agenda row (doc 154 lot 1).
 *
 * One event, heard by the canvas (AgendaCanvasBridge), which mounts the
 * person's sheet out of the plane. A constant rather than a string typed
 * twice: a mistyped event name is a chip that silently does nothing.
 *
 * @module lib/personDeepLink
 */

export const OPEN_PERSON_EVENT = 'mnemo:open-person';

/** Who the sheet is about: a name, an email, or both. */
export interface PersonLink {
  name?: string;
  email?: string;
}

/** Ask the canvas to open the sheet of this person. Nobody named = nothing sent. */
export function openPersonSheet(person: PersonLink): void {
  const name = (person.name ?? '').trim();
  const email = (person.email ?? '').trim().toLowerCase();
  if (!name && !email) return;
  window.dispatchEvent(new CustomEvent(OPEN_PERSON_EVENT, {
    detail: { ...(name ? { name } : {}), ...(email ? { email } : {}) },
  }));
}

/** The person an OPEN_PERSON_EVENT carries, or null when it carries nobody. */
export function personFromEvent(e: Event): PersonLink | null {
  const d = (e as CustomEvent).detail as { name?: unknown; email?: unknown } | null | undefined;
  const name = typeof d?.name === 'string' ? d.name.trim() : '';
  const email = typeof d?.email === 'string' ? d.email.trim().toLowerCase() : '';
  if (!name && !email) return null;
  return { ...(name ? { name } : {}), ...(email ? { email } : {}) };
}
