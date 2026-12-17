// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The lines under an answer that say which vaults did NOT go into it.
 *
 * Protected vaults withheld from a cloud route, app sandboxes still walled off:
 * both are facts the reader has to be able to see, and both used to be rendered
 * as `names.join(' · ')` — the whole list, every time.
 *
 * 🚨 That is fine with four vaults and unreadable with forty. "With 1,200 of
 * them, imagine the mess" (field report) — a notice that grows with the pile stops being a notice
 * and becomes the pile. So the list is TRIAGED: a few names, then a count.
 *
 * The names kept are the first ones the main process reported, which is the
 * order the vaults were queried in — no ranking is invented here, because there
 * is nothing to rank on: every vault in this list was left out for the same
 * reason and none of them is more left out than the others.
 *
 * Pure on purpose — what a notice hides is exactly the kind of thing a test has
 * to be able to pin without mounting a chat.
 */

/** How many names a notice shows before it switches to counting. */
export const NOTICE_NAME_CAP = 3;

export interface VaultNotice {
  /** The names to print, already capped. */
  shown: string[];
  /** How many more there are. 0 = the list is complete and nothing is hidden. */
  extra: number;
}

/**
 * Caps a list of vault names.
 *
 * ⚠️ The cap is only spent when it actually saves something: with exactly one
 * name over the cap, showing "A · B · C +1 autre" costs the same room as
 * naming it, and a name says more than a number. So the fourth name is kept
 * and the counting starts at the fifth.
 */
export function summarizeVaultNames(names: string[], cap = NOTICE_NAME_CAP): VaultNotice {
  const clean = names.filter(n => typeof n === 'string' && n.trim().length > 0);
  if (clean.length <= cap + 1) return { shown: clean, extra: 0 };
  return { shown: clean.slice(0, cap), extra: clean.length - cap };
}

/**
 * The conversation lock's line (doc 77 §3 R6): the vaults it rests on, capped
 * like every other notice, and the day it was set.
 *
 * The day is the half R6 asked for and nothing showed: lifting a lock without
 * knowing when it was set is consenting blind. A date that cannot be read is
 * LEFT OUT, never replaced by today.
 *
 * @param lock - The conversation's lock as stored
 * @param t - The translator
 * @param lang - The display language, for the date
 * @returns The sentence to show
 */
export function convLockText(
  lock: { vaults: string[]; since?: string },
  t: (key: string, params?: Record<string, string | number>) => string,
  lang?: string,
): string {
  const { shown, extra } = summarizeVaultNames(lock.vaults);
  const named = shown.join(' · ') + (extra > 0 ? ` ${t('chat.andMoreVaults', { n: extra })}` : '');
  const line = t('chat.convLocked', { vaults: named });
  const ms = lock.since ? Date.parse(lock.since) : NaN;
  if (!Number.isFinite(ms)) return line;
  const date = new Date(ms).toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' });
  return `${line} ${t('chat.convLockedSince', { date })}`;
}
