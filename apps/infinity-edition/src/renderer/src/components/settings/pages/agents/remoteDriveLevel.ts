// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * How far a remote agent may drive Mnemosyne OS (doc 167 §11), as the one
 * choice the Settings page offers. Each level is cumulative and is stored as
 * the door's groups (packages/os-actions/src/door/policy.ts), so the door, the
 * consent dialog and the per-agent re-asking need nothing new.
 *
 * Pure, no React: the section and its test share it.
 */

export const DRIVE_LEVELS = ['none', 'see', 'propose', 'drive'] as const;
export type DriveLevel = typeof DRIVE_LEVELS[number];

const LEVEL_GROUPS: Readonly<Record<DriveLevel, readonly string[]>> = {
  none: [],
  see: ['osSee'],
  propose: ['osSee', 'osPropose'],
  drive: ['osSee', 'osPropose', 'osDrive'],
};
const DRIVE_GROUPS: readonly string[] = LEVEL_GROUPS.drive;

/** The level the groups say: the highest one whose groups are all on. */
export function driveLevelOf(groups: readonly string[]): DriveLevel {
  const all = (level: DriveLevel): boolean => LEVEL_GROUPS[level].every((g) => groups.includes(g));
  if (all('drive')) return 'drive';
  if (all('propose')) return 'propose';
  if (all('see')) return 'see';
  return 'none';
}

/** The groups with the driving ones replaced by those of `level`; every other group is kept as it is. */
export function withDriveLevel(groups: readonly string[], level: DriveLevel): string[] {
  return [...groups.filter((g) => !DRIVE_GROUPS.includes(g)), ...LEVEL_GROUPS[level]];
}

/** "Full control" in one gesture: every memory group, driving at the top level, and making media. */
export function fullControl(groups: readonly string[]): string[] {
  const out = withDriveLevel(groups, 'drive');
  for (const g of ['read', 'write', 'create', 'review', 'deposit']) if (!out.includes(g)) out.push(g);
  return out;
}
