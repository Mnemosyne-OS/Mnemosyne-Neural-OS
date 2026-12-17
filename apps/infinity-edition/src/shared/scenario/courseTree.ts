// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * courseTree — which vaults are the course's subjects, read from the vault
 * tree (doc 164 §5.0). One rule for the panel and for main: COURS is the
 * TOP-LEVEL vault named « COURS » (case and accents aside), and its subjects
 * are its children in the tree, by POSITION, never by a manifest's `parentId`.
 *
 * Main reads it to fence `makeFolder` and `openRoot` to the course (lot 2
 * check): before, the parent of ANY watched folder counted as a course root,
 * so `~/Documents` was one as soon as NOTES watched a folder in it.
 *
 * Pure, no imports: the renderer bundles it.
 *
 * @module scenario/courseTree
 */

/** The name of the course vault. */
export const COURSE_VAULT_NAME = 'COURS';

/** A vault name as the course rules compare it: case, accents and spacing aside. */
export function foldVaultName(name: string): string {
  return name.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim();
}

/** The part of a scanned vault node these rules read. */
export interface CourseTreeLike {
  manifest: { displayName?: unknown; docWatchTargets?: Array<{ path?: unknown; enabled?: boolean }> };
  children?: CourseTreeLike[];
}

/** The top-level COURS vault of a tree, or null. A COURS nested in another vault is not it. */
export function findCourseNode<T extends CourseTreeLike>(nodes: readonly T[]): T | null {
  const key = foldVaultName(COURSE_VAULT_NAME);
  return nodes.find(n => typeof n.manifest.displayName === 'string' && foldVaultName(n.manifest.displayName) === key) ?? null;
}

/** The folder a subject vault reads: its first ENABLED watched folder, or null. */
export function subjectFolderOf(node: CourseTreeLike): string | null {
  const target = node.manifest.docWatchTargets?.find(t => t.enabled === true && typeof t.path === 'string');
  return typeof target?.path === 'string' ? target.path : null;
}

/** The folders COURS's subjects read; empty when there is no COURS. */
export function courseSubjectFolders(nodes: readonly CourseTreeLike[]): string[] {
  const course = findCourseNode(nodes);
  const out: string[] = [];
  for (const child of course?.children ?? []) {
    const folder = subjectFolderOf(child);
    if (folder) out.push(folder);
  }
  return out;
}
