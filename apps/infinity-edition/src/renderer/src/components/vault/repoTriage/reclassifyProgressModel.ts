// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * reclassifyProgressModel — what the background sort card shows (doc 204 §12).
 *
 * Main pushes one status per change; the card keeps the latest per vault,
 * hides what the person closed, and lets a finished sort go by itself.
 *
 * @module components/vault/repoTriage/reclassifyProgressModel
 */

/** A finished sort stays on screen this long, then leaves by itself. */
export const DONE_LINGER_MS = 8_000;

/** The latest status per vault, a new one replacing the old. */
export function mergeStatus(list: ReclassifyJobStatus[], status: ReclassifyJobStatus): ReclassifyJobStatus[] {
  const i = list.findIndex(s => s.vaultId === status.vaultId);
  if (i < 0) return [...list, status];
  const next = list.slice();
  next[i] = status;
  return next;
}

/** The sorts worth a card: not closed by the person. */
export function visibleJobs(list: ReclassifyJobStatus[], closed: ReadonlySet<string>): ReclassifyJobStatus[] {
  return list.filter(s => !closed.has(s.vaultId));
}

/**
 * How far the sort is, 0-100, and never backwards: with commits to purge, they
 * are the first half and the files the second; without, the files are all of it.
 * A total not known yet counts as 0.
 */
export function percent(s: ReclassifyJobStatus): number {
  if (s.state === 'done') return 100;
  const files = s.filesTotal > 0 ? s.filesDone / s.filesTotal : 0;
  const git = s.gitTotal > 0 ? s.gitDone / s.gitTotal : null;
  const share = git === null ? files : s.phase === 'git' ? git / 2 : 0.5 + files / 2;
  return Math.max(0, Math.min(100, Math.round(share * 100)));
}
