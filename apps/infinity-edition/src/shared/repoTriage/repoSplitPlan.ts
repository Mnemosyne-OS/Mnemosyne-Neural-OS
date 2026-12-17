// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * repoSplitPlan — what the repo triage modal's answer creates (doc 204 §3.3).
 *
 * Pure: an analysis plus the person's choices in, a parent vault and up to
 * three child vaults out, each with the watch target and the motors it runs.
 * The extension lists come from the analysis untouched; the modal never builds
 * one. Each extension belongs to one category there, so the Docs and Code
 * targets cannot overlap, and only the Git child carries `git-watcher`.
 *
 * Shared by the renderer (the modal) and main (the agent door, doc 204 §10):
 * one plan, so the two can never build different vaults from one answer.
 *
 * @module shared/repoTriage/repoSplitPlan
 */
import type { RepoAnalysis } from '../types/repoTriage/repoTypes';

/** The three children a repo can be split into. */
export type RepoChildKey = 'docs' | 'code' | 'git';

/** What the person chose in the modal. */
export interface RepoSplitChoice {
  parentName: string;
  docs: { on: boolean; name: string };
  /** `languages` = the code languages kept; config rides with code. */
  code: { on: boolean; name: string; languages: string[]; config: boolean };
  git: { on: boolean; name: string };
}

/** A watch target in `vault.setDocWatch`'s shape, plus the split's fields. */
export interface RepoSplitTarget {
  path: string;
  extensions: string[];
  ignore?: string[];
  depth: number;
  enabled: boolean;
  lastSyncAt: null;
  gitOnly?: boolean;
}

export interface RepoSplitChild {
  key: RepoChildKey;
  name: string;
  icon: string;
  spineMotors: string[];
  /** Words only, no vectors: code serves through the lexical channel (doc 84 §17). */
  lexicalOnly?: boolean;
  target: RepoSplitTarget;
}

export interface RepoSplitPlan {
  parent: { name: string; icon: string; spineMotors: string[] };
  children: RepoSplitChild[];
}

/** The depth the onboarding already gives a project folder. */
export const REPO_WATCH_DEPTH = 8;

/**
 * The extension a git-only target declares. No file carries it, so a core
 * built before `gitOnly` (doc 204 §3.4) watches the folder and ingests nothing
 * instead of reading an empty list as "every extension".
 */
export const GIT_ONLY_SENTINEL_EXT = '.mnemosyne-git-only';

/** A language the person can keep: DocWatch reads at least one of its files. */
export function isReadableLanguage(lang: { readableFiles: number }): boolean {
  return lang.readableFiles > 0;
}

/** The modal's starting point: every child that has something readable, kept. */
export function defaultRepoSplitChoice(
  a: RepoAnalysis,
  names: { docs: string; code: string; git: string },
): RepoSplitChoice {
  const languages = a.code.filter(isReadableLanguage).map(l => l.language);
  return {
    parentName: a.name,
    docs: { on: a.docs.readableFiles > 0, name: names.docs },
    code: {
      on: languages.length > 0 || a.config.readableFiles > 0,
      name: names.code,
      languages,
      config: a.config.readableFiles > 0,
    },
    git: { on: canOfferGit(a), name: names.git },
  };
}

/**
 * History is offered for the repo's own root only. From a folder inside a repo
 * the engine would read the WHOLE repo's log, which the person did not choose.
 * A count of 0 means a repo with no commit; unknown (null) is still offered.
 */
export function canOfferGit(a: RepoAnalysis): boolean {
  return a.isRepo && a.isRepoRoot && a.commits !== 0;
}

/** The extensions the Code target reads under a choice. */
export function codeExtensions(a: RepoAnalysis, choice: RepoSplitChoice): string[] {
  const kept = new Set(choice.code.languages);
  const exts = a.code.filter(l => kept.has(l.language)).flatMap(l => l.extensions);
  if (choice.code.config) exts.push(...a.config.extensions);
  return [...new Set(exts)].sort();
}

/** Why a choice cannot be applied, or null when it can. */
export function repoSplitProblem(a: RepoAnalysis, choice: RepoSplitChoice): 'NO_CHILD' | 'NAME_EMPTY' | 'NAME_DUPLICATE' | null {
  const on = (['docs', 'code', 'git'] as const).filter(k => choice[k].on);
  if (on.length === 0) return 'NO_CHILD';
  const names = [choice.parentName, ...on.map(k => choice[k].name)].map(n => n.trim());
  if (names.some(n => !n)) return 'NAME_EMPTY';
  const lower = on.map(k => choice[k].name.trim().toLowerCase());
  if (new Set(lower).size !== lower.length) return 'NAME_DUPLICATE';
  if (choice.code.on && codeExtensions(a, choice).length === 0) return 'NO_CHILD';
  if (choice.docs.on && a.docs.extensions.length === 0) return 'NO_CHILD';
  if (choice.git.on && !canOfferGit(a)) return 'NO_CHILD';
  return null;
}

// ── Reclassifying a vault that already ingested a whole repo (doc 204 §8) ────

/** The code and config extensions present and readable in the repo. */
function allCodeExtensions(a: RepoAnalysis): string[] {
  return [...new Set([...a.code.flatMap(l => l.extensions), ...a.config.extensions])].sort();
}

/**
 * Does this target read the repo's docs AND its code? Empty list = every
 * extension. That is the soup a reclassification undoes; a split child (docs
 * only, code only, git only) is never mixed.
 */
export function isMixedRepoTarget(a: RepoAnalysis, target: { extensions?: string[]; gitOnly?: boolean }): boolean {
  if (!a.isRepo || !a.isRepoRoot || target.gitOnly) return false;
  const declared = (target.extensions ?? []).map(e => (e.startsWith('.') ? e : `.${e}`).toLowerCase());
  const reads = (ext: string) => declared.length === 0 || declared.includes(ext);
  return a.docs.extensions.some(reads) && allCodeExtensions(a).some(reads);
}

/** What a reclassification does to the old vault, and the children it makes. */
export interface ReclassifyPlan {
  children: RepoSplitChild[];
  /** The old vault's target keeps these (its docs). Never empty. */
  keepExtensions: string[];
  /** Sources of these leave the old vault (all its code, when Code is kept). */
  forgetExtensions: string[];
  /** The old vault loses git-watcher, which purges its commits. */
  removeGit: boolean;
}

/** Why a reclassification cannot be applied, or null. */
export function reclassifyProblem(a: RepoAnalysis, choice: RepoSplitChoice): 'NO_CHILD' | 'NAME_EMPTY' | 'NAME_DUPLICATE' | null {
  const on = (['code', 'git'] as const).filter(k => choice[k].on);
  if (on.length === 0) return 'NO_CHILD';
  if (on.some(k => !choice[k].name.trim())) return 'NAME_EMPTY';
  if (on.length === 2 && choice.code.name.trim().toLowerCase() === choice.git.name.trim().toLowerCase()) return 'NAME_DUPLICATE';
  if (choice.code.on && codeExtensions(a, choice).length === 0) return 'NO_CHILD';
  if (choice.git.on && !canOfferGit(a)) return 'NO_CHILD';
  if (a.docs.extensions.length === 0) return 'NO_CHILD';
  return null;
}

/**
 * Builds a reclassification. The old vault stays the Docs vault: its doc
 * vectors are kept, nothing of it is embedded again. The Code and Git children
 * hang under it. Call only when `reclassifyProblem` is null.
 */
export function buildReclassifyPlan(
  folder: string,
  a: RepoAnalysis,
  choice: RepoSplitChoice,
  targetExtensions: string[],
): ReclassifyPlan {
  const split = buildRepoSplitPlan(folder, a, { ...choice, docs: { ...choice.docs, on: false } });
  const code = new Set(allCodeExtensions(a));
  const forget = choice.code.on ? [...code] : [];
  const declared = targetExtensions.map(e => (e.startsWith('.') ? e : `.${e}`).toLowerCase());
  // A declared list keeps whatever it read that is not leaving; "every
  // extension" becomes the repo's docs, never an empty list again.
  const kept = declared.length ? declared.filter(e => !forget.includes(e)) : [...a.docs.extensions];
  return {
    children: split.children,
    keepExtensions: kept.length ? kept : [...a.docs.extensions],
    forgetExtensions: forget,
    removeGit: choice.git.on,
  };
}

/**
 * `vault:reclassifyRepo` refusals that come BEFORE any write: only these allow
 * undoing the new vaults. Anything else may follow a changed old vault, and
 * undoing then would lose the code (doc 204 §8.3). Shared by the modal and the
 * agent door so the two never disagree.
 */
export const RECLASSIFY_REFUSED_BEFORE_WRITE: ReadonlySet<string> = new Set([
  'ARGS_REQUIRED', 'KEEP_EXTENSIONS_REQUIRED', 'NO_MANIFEST', 'TARGET_NOT_FOUND', 'ENGINE_NOT_STARTED', 'CORE_OUTDATED',
]);

/** Builds the plan for `folder`. Call only when `repoSplitProblem` is null. */
export function buildRepoSplitPlan(folder: string, a: RepoAnalysis, choice: RepoSplitChoice): RepoSplitPlan {
  const base = { path: folder, depth: REPO_WATCH_DEPTH, enabled: true, lastSyncAt: null } as const;
  const children: RepoSplitChild[] = [];
  if (choice.docs.on) {
    children.push({
      key: 'docs', name: choice.docs.name.trim(), icon: '📄',
      spineMotors: ['markdown-injector'],
      target: { ...base, extensions: [...a.docs.extensions] },
    });
  }
  if (choice.code.on) {
    children.push({
      key: 'code', name: choice.code.name.trim(), icon: '💻',
      spineMotors: ['markdown-injector', 'dependency-spine'],
      // e5 vectors of code crowd the chat's top-k without answering; « where is
      // X implemented » is found by words (memory code-vault-vectors-are-chat-noise).
      lexicalOnly: true,
      // Belt: the overlap guard is per vault, so the docs are also ignored here.
      target: { ...base, extensions: codeExtensions(a, choice), ignore: a.docs.extensions.map(e => `**/*${e}`) },
    });
  }
  if (choice.git.on) {
    children.push({
      key: 'git', name: choice.git.name.trim(), icon: '🌿',
      spineMotors: ['git-watcher'],
      target: { ...base, depth: 0, extensions: [GIT_ONLY_SENTINEL_EXT], gitOnly: true },
    });
  }
  return {
    // The parent holds no folder: a group the children hang under.
    parent: { name: choice.parentName.trim(), icon: '📦', spineMotors: ['markdown-injector'] },
    children,
  };
}
