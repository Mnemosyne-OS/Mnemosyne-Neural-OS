// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * journalDraft — the evening journal as the person left it in the editor, per
 * day (doc 154 lot 6). The summaryStore lesson (doc 112 §8): a text edited, or
 * paid for with « Rédiger avec le modèle », must not vanish when the editor is
 * closed. It is a DRAFT on this machine, never memory: only « Écrire » files
 * it into a vault, and a filed day's draft is cleared.
 *
 * @module widgets/agenda/journalDraft
 */

const PREFIX = 'mnemo:journal-draft:';

/** The day's draft, or null (none, unreadable, or storage that throws). */
export function readJournalDraft(day: string): string | null {
  try {
    const v = window.localStorage.getItem(`${PREFIX}${day}`);
    return typeof v === 'string' && v.trim() ? v : null;
  } catch (err) {
    console.warn('[JOURNAL] draft unreadable:', err);
    return null;
  }
}

/** Keeps the draft; false when storage refused it (the editor says so). */
export function saveJournalDraft(day: string, text: string): boolean {
  try {
    window.localStorage.setItem(`${PREFIX}${day}`, text);
    return true;
  } catch (err) {
    console.warn('[JOURNAL] draft not kept:', err);
    return false;
  }
}

/** Forgets the day's draft (once filed). */
export function clearJournalDraft(day: string): void {
  try {
    window.localStorage.removeItem(`${PREFIX}${day}`);
  } catch (err) {
    console.warn('[JOURNAL] draft not cleared:', err);
  }
}

/**
 * Forgets the drafts of every day before `today` (`YYYY-MM-DD`): a draft left
 * on an evening never filed must not pile up in storage, one key per day.
 */
export function purgeJournalDraftsBefore(today: string): void {
  try {
    const stale: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k?.startsWith(PREFIX) && k.slice(PREFIX.length) < today) stale.push(k);
    }
    for (const k of stale) window.localStorage.removeItem(k);
  } catch (err) {
    console.warn('[JOURNAL] old drafts not purged:', err);
  }
}
