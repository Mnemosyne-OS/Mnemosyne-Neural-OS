// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  buildRepoSplitPlan, defaultRepoSplitChoice, repoSplitProblem, codeExtensions,
  isMixedRepoTarget, buildReclassifyPlan, reclassifyProblem,
  GIT_ONLY_SENTINEL_EXT, type RepoSplitChoice,
} from './repoSplitPlan';

/** The Orchard shape: French docs, an unread Kotlin app, Python scripts, config. */
const orchard = (over: Partial<RepoFolderAnalysis> = {}): RepoFolderAnalysis => ({
  isRepo: true, repoRoot: 'C:/dev/Orchard', isRepoRoot: true, name: 'Orchard',
  docs: { files: 3, readableFiles: 3, extensions: ['.md', '.pdf'] },
  code: [
    { language: 'kotlin', files: 40, readableFiles: 0, extensions: [] },
    { language: 'python', files: 6, readableFiles: 6, extensions: ['.py'] },
  ],
  config: { files: 4, readableFiles: 2, extensions: ['.json', '.yaml'] },
  commits: 87, totalFiles: 60, truncated: false,
  ...over,
});
const names = { docs: 'Docs', code: 'Code', git: 'Git history' };
const FOLDER = 'C:\\dev\\Orchard';

describe('defaultRepoSplitChoice', () => {
  it('keeps every child with something readable, and never an unread language', () => {
    const c = defaultRepoSplitChoice(orchard(), names);
    expect(c.parentName).toBe('Orchard');
    expect(c.docs.on).toBe(true);
    expect(c.code).toEqual({ on: true, name: 'Code', languages: ['python'], config: true });
    expect(c.git.on).toBe(true);
  });

  it('offers no history from a folder inside a repo, nor for a repo with no commit', () => {
    expect(defaultRepoSplitChoice(orchard({ isRepoRoot: false }), names).git.on).toBe(false);
    expect(defaultRepoSplitChoice(orchard({ commits: 0 }), names).git.on).toBe(false);
    // Unknown is not zero: still offered.
    expect(defaultRepoSplitChoice(orchard({ commits: null }), names).git.on).toBe(true);
  });
});

describe('buildRepoSplitPlan', () => {
  const plan = buildRepoSplitPlan(FOLDER, orchard(), defaultRepoSplitChoice(orchard(), names));

  it('gives git-watcher to the Git child alone', () => {
    const motors = Object.fromEntries(plan.children.map(c => [c.key, c.spineMotors]));
    expect(motors.git).toEqual(['git-watcher']);
    expect(motors.docs).not.toContain('git-watcher');
    expect(motors.code).not.toContain('git-watcher');
    expect(plan.parent.spineMotors).not.toContain('git-watcher');
  });

  it('builds Docs and Code targets that cannot overlap, Code ignoring the docs too', () => {
    const docs = plan.children.find(c => c.key === 'docs')!.target;
    const code = plan.children.find(c => c.key === 'code')!.target;
    expect(docs.extensions).toEqual(['.md', '.pdf']);
    expect(code.extensions).toEqual(['.json', '.py', '.yaml']);
    expect(docs.extensions.filter(e => code.extensions.includes(e))).toEqual([]);
    expect(code.ignore).toEqual(['**/*.md', '**/*.pdf']);
  });

  it('the Code child is born words-only, the others keep their vectors', () => {
    const lexical = Object.fromEntries(plan.children.map(c => [c.key, c.lexicalOnly === true]));
    expect(lexical).toEqual({ docs: false, code: true, git: false });
  });

  it('never gives a target an empty extension list (empty = every extension)', () => {
    for (const c of plan.children) expect(c.target.extensions.length, c.key).toBeGreaterThan(0);
  });

  it('the Git target is git-only, with the sentinel for an older core', () => {
    const git = plan.children.find(c => c.key === 'git')!.target;
    expect(git).toMatchObject({ path: FOLDER, gitOnly: true, extensions: [GIT_ONLY_SENTINEL_EXT] });
  });

  it('only builds the children the person kept, with their names', () => {
    const choice: RepoSplitChoice = { ...defaultRepoSplitChoice(orchard(), names), code: { on: false, name: 'Code', languages: [], config: false } };
    choice.docs.name = '  Orchard docs ';
    const p = buildRepoSplitPlan(FOLDER, orchard(), choice);
    expect(p.children.map(c => c.key)).toEqual(['docs', 'git']);
    expect(p.children[0]!.name).toBe('Orchard docs');
  });
});

describe('reclassifying a vault that ingested the whole repo (doc 204 §8)', () => {
  it('a target reading every extension, or docs and code, is mixed; a split child never is', () => {
    expect(isMixedRepoTarget(orchard(), { extensions: [] })).toBe(true);
    expect(isMixedRepoTarget(orchard(), { extensions: ['md', '.py'] })).toBe(true);
    expect(isMixedRepoTarget(orchard(), { extensions: ['.md', '.pdf'] })).toBe(false);
    expect(isMixedRepoTarget(orchard(), { extensions: ['.py', '.json'] })).toBe(false);
    expect(isMixedRepoTarget(orchard(), { extensions: [], gitOnly: true })).toBe(false);
    expect(isMixedRepoTarget(orchard({ isRepoRoot: false }), { extensions: [] })).toBe(false);
  });

  it('the old vault keeps its docs, its code and git leave; the children are Code (words-only) and Git', () => {
    const p = buildReclassifyPlan(FOLDER, orchard(), defaultRepoSplitChoice(orchard(), names), []);
    expect(p.keepExtensions).toEqual(['.md', '.pdf']);
    expect(p.forgetExtensions).toEqual(['.json', '.py', '.yaml']);
    expect(p.removeGit).toBe(true);
    expect(p.children.map(c => [c.key, c.lexicalOnly === true])).toEqual([['code', true], ['git', false]]);
  });

  it('a declared list keeps what is not leaving, and never ends empty', () => {
    const c = defaultRepoSplitChoice(orchard(), names);
    expect(buildReclassifyPlan(FOLDER, orchard(), c, ['.md', '.py', '.docx']).keepExtensions).toEqual(['.md', '.docx']);
    expect(buildReclassifyPlan(FOLDER, orchard(), c, ['.py']).keepExtensions).toEqual(['.md', '.pdf']);
  });

  it('Code unticked: nothing of the code leaves; git only', () => {
    const c = defaultRepoSplitChoice(orchard(), names);
    const p = buildReclassifyPlan(FOLDER, orchard(), { ...c, code: { ...c.code, on: false } }, []);
    expect(p.forgetExtensions).toEqual([]);
    expect(p.children.map(x => x.key)).toEqual(['git']);
  });

  it('refuses nothing to move and twin names; the docs tile is not a choice', () => {
    const c = defaultRepoSplitChoice(orchard(), names);
    expect(reclassifyProblem(orchard(), { ...c, docs: { ...c.docs, on: false } })).toBeNull();
    expect(reclassifyProblem(orchard(), { ...c, code: { ...c.code, on: false }, git: { ...c.git, on: false } })).toBe('NO_CHILD');
    expect(reclassifyProblem(orchard(), { ...c, git: { ...c.git, name: 'code' } })).toBe('NAME_DUPLICATE');
    expect(reclassifyProblem(orchard(), { ...c, parentName: '' })).toBeNull();
  });
});

describe('codeExtensions / repoSplitProblem', () => {
  it('config rides with code only when kept', () => {
    const c = defaultRepoSplitChoice(orchard(), names);
    expect(codeExtensions(orchard(), { ...c, code: { ...c.code, config: false } })).toEqual(['.py']);
  });

  it('refuses nothing kept, an empty name, two children with one name, and an empty Code', () => {
    const c = defaultRepoSplitChoice(orchard(), names);
    expect(repoSplitProblem(orchard(), c)).toBeNull();
    expect(repoSplitProblem(orchard(), { ...c, docs: { ...c.docs, on: false }, code: { ...c.code, on: false }, git: { ...c.git, on: false } })).toBe('NO_CHILD');
    expect(repoSplitProblem(orchard(), { ...c, parentName: '  ' })).toBe('NAME_EMPTY');
    expect(repoSplitProblem(orchard(), { ...c, code: { ...c.code, name: 'docs' } })).toBe('NAME_DUPLICATE');
    expect(repoSplitProblem(orchard(), { ...c, code: { ...c.code, languages: [], config: false } })).toBe('NO_CHILD');
  });
});
