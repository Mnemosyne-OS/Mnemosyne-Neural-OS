// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/repoTriage/repoTypes.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

/** One group of files: how many, how many DocWatch reads, which readable extensions. */
export interface RepoGroupCount {
  files: number;
  readableFiles: number;
  /** The readable extensions present in the repo, sorted: the split target's list. */
  extensions: string[];
}

/** One language of the code group. */
export interface RepoLanguageCount extends RepoGroupCount {
  language: string;
}

/** What `repo:analyzeFolder` answers. */
export interface RepoAnalysis {
  isRepo: boolean;
  /** The repo's top level as git gives it; null when it is not a repo. */
  repoRoot: string | null;
  /** The chosen folder IS the top level (not a folder inside a repo). */
  isRepoRoot: boolean;
  /** The folder's own name, the split's parent vault name. */
  name: string;
  docs: RepoGroupCount;
  /** One entry per language seen, most files first. */
  code: RepoLanguageCount[];
  config: RepoGroupCount;
  /** `git rev-list --count --all`; null when it could not be read (absent, never 0). */
  commits: number | null;
  /** Files counted in the three groups plus the rest. */
  totalFiles: number;
  /** The walk stopped at its file cap or its deadline: counts are "at least". */
  truncated: boolean;
}
