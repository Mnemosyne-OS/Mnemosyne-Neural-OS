// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The orb's consent (doc 184).
 *
 * The written chat answers from memory and cites its sources. The orb is a
 * conversation: it answers fast, aloud, with no sources shown, and it can be
 * wrong like someone talking from memory. Before the first conversation the
 * person reads that once and accepts it; the orb sends nothing to a model
 * until then.
 *
 * What is kept: the version of the text accepted, the moment, the language it
 * was read in. A text whose version is raised asks again. A store that cannot
 * be read answers « due »: nothing says the person accepted.
 *
 * Shared by every window through localStorage: the pinned orb (doc 156) reads
 * the same key, and learns of an acceptance made on the board by the
 * `storage` event (useOrbConsent).
 *
 * Pure, no imports: the dialog and the orb read it, the tests drive it with a
 * fake store.
 *
 * @module components/shell/voice/orbConsentModel
 */

/**
 * Raise it by one whenever the meaning of the consent text changes, in any
 * language: every install asks again. A wording fix that changes nothing a
 * person agrees to keeps the number.
 */
export const ORB_CONSENT_VERSION = 1;

export const ORB_CONSENT_KEY = 'mnemo:orb_consent';
/** Fired on this window after an acceptance, so the orb and Settings follow it. */
export const ORB_CONSENT_EVENT = 'mnemo:orbConsentChanged';

/** What an acceptance records. */
export interface OrbConsent {
  version: number;
  /** ISO 8601, the moment « I accept » was pressed. */
  acceptedAt: string;
  /** The language the text was shown in. */
  lang: string;
}

/** The part of `Storage` this module uses. */
export interface ConsentStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * The acceptance of this session. A write that fails would otherwise bring the
 * dialog back on every opening of the orb, after the person said yes; with
 * this, it comes back at the next launch at most. A « later » is never held
 * here: it asks again at the next opening.
 */
let acceptedThisSession: OrbConsent | null = null;

function store(explicit?: ConsentStore | null): ConsentStore | null {
  if (explicit !== undefined) return explicit;
  return typeof localStorage === 'undefined' ? null : localStorage;
}

function isConsent(v: unknown): v is OrbConsent {
  const c = v as Partial<OrbConsent> | null;
  return !!c && typeof c.version === 'number' && Number.isFinite(c.version)
    && typeof c.acceptedAt === 'string' && !Number.isNaN(Date.parse(c.acceptedAt))
    && typeof c.lang === 'string';
}

/**
 * The acceptance on record, or null. Null covers « never accepted » and « the
 * record cannot be read »: both mean the person must read the text.
 */
export function readOrbConsent(s?: ConsentStore | null): OrbConsent | null {
  if (acceptedThisSession) return acceptedThisSession;
  try {
    const raw = store(s)?.getItem(ORB_CONSENT_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (isConsent(parsed)) return parsed;
    console.warn('[orb-consent] the record is not an acceptance, asking again');
    return null;
  } catch (err) {
    console.warn('[orb-consent] could not read the acceptance, asking again:', err);
    return null;
  }
}

/** True while the orb must show the text before it listens or answers. */
export function orbConsentDue(s?: ConsentStore | null): boolean {
  const c = readOrbConsent(s);
  return !c || c.version < ORB_CONSENT_VERSION;
}

/**
 * Records « I accept ». Returns the acceptance and whether it reached the
 * store: `saved: false` means a refused write, and the dialog comes back at
 * the next launch. The session holds the acceptance either way.
 */
export function recordOrbConsent(lang: string, now: Date = new Date(), s?: ConsentStore | null): { consent: OrbConsent; saved: boolean } {
  const consent: OrbConsent = { version: ORB_CONSENT_VERSION, acceptedAt: now.toISOString(), lang };
  acceptedThisSession = consent;
  let saved = false;
  try {
    const st = store(s);
    if (st) { st.setItem(ORB_CONSENT_KEY, JSON.stringify(consent)); saved = true; }
  } catch (err) {
    console.warn('[orb-consent] could not record the acceptance, it will be asked again at the next launch:', err);
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(ORB_CONSENT_EVENT));
  return { consent, saved };
}

/** The moment of an acceptance, in the person's language. */
export function formatConsentDate(iso: string, lang: string): string {
  try {
    return new Intl.DateTimeFormat(lang, { dateStyle: 'long', timeStyle: 'short' }).format(new Date(iso));
  } catch (err) {
    console.warn('[orb-consent] the date could not be formatted in this language, ISO shown:', err);
    return iso;
  }
}

/**
 * Tests only: the suite's default, set by test/setup.ts before each test, so
 * the orb's other tests run as an install that accepted. A test of the consent
 * itself starts with forgetSessionConsent().
 */
export function acceptForTests(): void {
  acceptedThisSession = { version: ORB_CONSENT_VERSION, acceptedAt: '2026-10-27T00:00:00.000Z', lang: 'en' };
}

/** Tests only: forget the acceptance of this session. */
export function forgetSessionConsent(): void {
  acceptedThisSession = null;
}
