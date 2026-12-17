// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoPeople — what « the same person » means, for every file that names one.
 *
 * Two files name people: the Agenda (an appointment's participants, doc 154
 * lot 1) and the To-do (a promise made to or by somebody, doc 154 lot 2). The
 * meeting card, the person's sheet and the morning briefing all ask « is this
 * the same person? » across both, so the answer lives ONCE, here, with no
 * import of its own: `agendaShared` already imports `todoShared`, and a second
 * copy of the rule would be the two surfaces disagreeing about who somebody is.
 *
 * @module todo/todoPeople
 */

/** A person as a file names them: a name, an email, or both. */
export interface PersonRef {
  name?: string;
  email?: string;
}

const MAX_EMAIL = 320;
/** Deliberately loose: a shape check, never a deliverability claim. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A plausible email, lower-cased and trimmed, or null. */
export function cleanEmail(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const e = v.trim().toLowerCase();
  return e.length > 0 && e.length <= MAX_EMAIL && EMAIL.test(e) ? e : null;
}

/** Lower-case, accents folded, spaces collapsed. */
export function foldText(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** The identity of a person across files: their email, else their folded name. */
export function personKey(p: PersonRef): string | null {
  if (p.email) return `e:${p.email.toLowerCase()}`;
  const n = p.name ? foldText(p.name) : '';
  return n ? `n:${n}` : null;
}

/**
 * Whether two references name the same person: by email when BOTH carry one
 * (two Marie Dupont with two addresses are two people), else by folded name.
 */
export function samePerson(a: PersonRef, b: PersonRef): boolean {
  if (a.email && b.email) return a.email.toLowerCase() === b.email.toLowerCase();
  const na = a.name ? foldText(a.name) : '';
  const nb = b.name ? foldText(b.name) : '';
  return !!na && na === nb;
}
