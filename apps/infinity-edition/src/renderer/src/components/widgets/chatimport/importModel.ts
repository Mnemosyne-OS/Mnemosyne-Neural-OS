// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chatimport/importModel — the arithmetic and the wording rules of the import
 * window, kept out of the component. Doc 118 §11.
 *
 * Pure, so the three things that are easy to get quietly wrong can be tested
 * without a screen: which sentence a refusal maps to, whether the accounting
 * adds up, and how a conversation is cut into days for reading.
 *
 * ⚡ It is also a Fast Refresh rule: a `.tsx` that exports both a component and
 * functions is the pair React refuses, and the whole widget then reloads on
 * every save above it (paid for twice already in this repo).
 *
 * @module widgets/chatimport/importModel
 */

/** Every refusal main can answer with, mapped to its own sentence. */
export const IMPORT_ERROR_KEYS: Record<string, string> = {
  BAD_PATH: 'chatImport.error.badPath',
  NOT_FOUND: 'chatImport.error.notFound',
  NOT_A_FILE: 'chatImport.error.notAFile',
  TOO_LARGE: 'chatImport.error.tooLarge',
  UNKNOWN_FORMAT: 'chatImport.error.unknownFormat',
  NO_VAULT: 'chatImport.error.noVault',
  NO_TARGET: 'chatImport.error.noTarget',
  NO_MD_TARGET: 'chatImport.error.noMdTarget',
  TARGET_TOO_SHALLOW: 'chatImport.error.targetTooShallow',
  NO_SUCH_CONVERSATION: 'chatImport.error.noSuchConversation',
  EMPTY_ZIP: 'chatImport.error.emptyZip',
  ZIP_TOO_LARGE: 'chatImport.error.zipTooLarge',
  BAD_ZIP: 'chatImport.error.badZip',
  TIMEOUT: 'chatImport.error.timeout',
  NO_PATH: 'chatImport.error.noPath',
  BUSY: 'chatImport.error.busy',
  NO_VAULT_NAME: 'chatImport.error.noVaultName',
  VAULT_NOT_READY: 'chatImport.error.vaultNotReady',
  NO_WORKSPACE_ROOT: 'chatImport.error.noWorkspaceRoot',
  TARGET_OVERLAP: 'chatImport.error.targetOverlap',
};

/**
 * The sentence for a refusal.
 *
 * 🎭 A code nobody wrote a sentence for falls back to a generic line AND the
 * app shows the raw code beside it: a refusal with no explanation is still
 * better than one that claims to be something it is not, and the code is what
 * makes a report actionable (doc 92 §14).
 */
export function importErrorKey(code: string | undefined): string {
  return (code && IMPORT_ERROR_KEYS[code]) || 'chatImport.error.unknown';
}

export const UNKNOWN_ERROR_KEY = 'chatImport.error.unknown';

/** Whether a raw code deserves to be printed next to the sentence. */
export const showsRawCode = (code: string | undefined): boolean =>
  typeof code === 'string' && code.length > 0 && !(code in IMPORT_ERROR_KEYS);

export type AccountingVerdict = 'balanced' | 'short' | 'unmeasured';

/**
 * Does the reader account for everything it was handed?
 *
 * 🎭 Three answers, not two. `unmeasured` is a real state — a provider archive
 * accounts per file and a screen that turned that into "0 of 0" would be
 * inventing a clean bill of health.
 */
export function accountingVerdict(
  seen: number | null, accountedFor: number | null,
): AccountingVerdict {
  if (seen === null || accountedFor === null) return 'unmeasured';
  return accountedFor >= seen ? 'balanced' : 'short';
}

export interface DaySection<B> { day: string | null; bursts: B[] }

/**
 * Bursts grouped by the day they are filed under, for reading.
 *
 * Order is preserved and nothing is sorted: the file's order is the
 * conversation's order, and a day heading appearing twice means the export is
 * out of order — which is a thing to SEE, not to tidy away.
 */
export function byDay<B extends { day: string | null }>(bursts: readonly B[]): DaySection<B>[] {
  const out: DaySection<B>[] = [];
  for (const burst of bursts) {
    const last = out[out.length - 1];
    if (last && last.day === burst.day) last.bursts.push(burst);
    else out.push({ day: burst.day, bursts: [burst] });
  }
  return out;
}

/** `2026-08-15T16:55:48` → `16:55`, or null rather than a time nobody wrote. */
export const clockOf = (at: string | null): string | null =>
  (at && at.length >= 16 ? at.slice(11, 16) : null);

/** A size in bytes, rounded for a human (the shared rule, lib/humanBytes). */
export { humanBytes } from '../../../lib/humanBytes';

/**
 * The day range of a conversation, as the two ISO days or null.
 *
 * Null when nothing in it carries a readable stamp, so the screen says "no
 * dates" instead of drawing an empty range that reads like a bug.
 */
export function daySpan(startedAt: string | null, endedAt: string | null): [string, string] | null {
  if (!startedAt || !endedAt) return null;
  return [startedAt.slice(0, 10), endedAt.slice(0, 10)];
}

/**
 * Which conversations the Import button will actually send.
 *
 * An empty selection means EVERYTHING in main's contract, which is the wrong
 * default for a button a person presses by accident: the widget sends the
 * explicit list, and refuses to press at all when the list is empty.
 */
export const canImport = (selected: readonly string[], busy: boolean, vault: string | null): boolean =>
  !busy && selected.length > 0 && Boolean(vault);
