// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * repoMixNoticeModel — which mixed vaults the startup notice may raise (doc 204 §11).
 *
 * A vault the person told "never ask again" is remembered by its id. The
 * memory is a convenience (localStorage, guarded): lost, the notice asks once
 * more, nothing else happens. "Later" lasts the session only.
 *
 * @module components/vault/repoTriage/repoMixNoticeModel
 */

export const NOTICE_DISMISSED_KEY = 'mnemo:repoMixNotice:dismissed';
export const NOTICE_LATER_KEY = 'mnemo:repoMixNotice:later';

/** One mixed vault as main's census gives it. */
export interface NoticeVault {
  vault: { id: string; displayName: string; absolutePath: string };
  targetPath: string;
  targetExtensions: string[];
  analysis: RepoFolderAnalysis;
}

/** The vault ids the person said never to ask about again. */
export function readDismissed(): Set<string> {
  try {
    const raw = localStorage.getItem(NOTICE_DISMISSED_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []);
  } catch (err) {
    console.warn('[repo-mix-notice] dismissed list unreadable, asking again:', err);
    return new Set();
  }
}

/** Remember one vault as "never ask again". */
export function dismissForever(vaultId: string): void {
  try {
    const set = readDismissed();
    set.add(vaultId);
    localStorage.setItem(NOTICE_DISMISSED_KEY, JSON.stringify([...set]));
  } catch (err) {
    console.warn('[repo-mix-notice] could not remember the dismissal:', err);
  }
}

/** "Later": no notice again this session. */
export function laterThisSession(): void {
  try { sessionStorage.setItem(NOTICE_LATER_KEY, '1'); } catch (err) {
    console.warn('[repo-mix-notice] could not remember "later":', err);
  }
}

/** Was "later" chosen in this session? */
export function isLaterThisSession(): boolean {
  try { return sessionStorage.getItem(NOTICE_LATER_KEY) === '1'; } catch (err) {
    console.warn('[repo-mix-notice] session flag unreadable:', err);
    return false;
  }
}

/** The vaults worth raising: mixed, and not dismissed for good. */
export function vaultsToRaise(vaults: NoticeVault[], dismissed: Set<string>): NoticeVault[] {
  return vaults.filter(v => !dismissed.has(v.vault.id));
}
