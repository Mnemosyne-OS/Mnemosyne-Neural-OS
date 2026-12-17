// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The once-per-language notice of the orb (doc 121 §10.7).
 *
 * The router learned German, Portuguese, Russian and Chinese on 2026-10-16,
 * from sentences written by hand: no one has said one of them to the orb yet.
 * The first time the orb opens in one of these languages, a small dialog says
 * so and offers the bug report. It is shown once per language, never again.
 *
 * Pure, no imports: the dialog reads it, the tests drive it with a fake store.
 *
 * @module components/shell/voice/orbLanguageNoticeModel
 */

/** The languages the router learned after fr/en/es (doc 121 §10). */
export const ORB_NOTICE_LANGS = ['de', 'pt', 'ru', 'zh'] as const;
export type OrbNoticeLang = typeof ORB_NOTICE_LANGS[number];

const KEY_PREFIX = 'mnemo:orb_lang_notice_seen:';

/** The part of `Storage` this module uses. */
export interface NoticeStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * Languages closed in this session. A write that fails would otherwise bring
 * the dialog back on every opening of the orb; with this, it comes back at the
 * next launch at most.
 */
const closedThisSession = new Set<OrbNoticeLang>();

function store(explicit?: NoticeStore | null): NoticeStore | null {
  if (explicit !== undefined) return explicit;
  return typeof localStorage === 'undefined' ? null : localStorage;
}

/** The notice language for an app language (« pt-BR » → « pt »), or null. */
export function noticeLang(lang: string | undefined): OrbNoticeLang | null {
  const base = (lang ?? '').toLowerCase().split(/[-_]/)[0] ?? '';
  return (ORB_NOTICE_LANGS as readonly string[]).includes(base) ? base as OrbNoticeLang : null;
}

export function orbNoticeKey(lang: OrbNoticeLang): string {
  return KEY_PREFIX + lang;
}

/**
 * The language whose notice is due, or null. A store that cannot be read
 * answers « due »: nothing says the person has seen it.
 */
export function noticeDue(lang: string | undefined, s?: NoticeStore | null): OrbNoticeLang | null {
  const l = noticeLang(lang);
  if (!l || closedThisSession.has(l)) return null;
  try {
    return store(s)?.getItem(orbNoticeKey(l)) === '1' ? null : l;
  } catch (err) {
    console.warn('[orb-lang-notice] could not read whether the notice was seen, showing it:', err);
    return l;
  }
}

/**
 * Records that the notice was closed. Returns false when nothing was written:
 * a language without a notice, or a store that refused. The session still
 * remembers the close.
 */
export function markNoticeSeen(lang: string | undefined, s?: NoticeStore | null): boolean {
  const l = noticeLang(lang);
  if (!l) return false;
  closedThisSession.add(l);
  try {
    const st = store(s);
    if (!st) return false;
    st.setItem(orbNoticeKey(l), '1');
    return true;
  } catch (err) {
    console.warn('[orb-lang-notice] could not record the notice as seen, it will come back at the next launch:', err);
    return false;
  }
}

/** Tests only: forget the closes of this session. */
export function forgetSessionDismissals(): void {
  closedThisSession.clear();
}
