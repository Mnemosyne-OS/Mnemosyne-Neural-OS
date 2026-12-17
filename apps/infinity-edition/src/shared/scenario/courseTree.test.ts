// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * courseTree.test.ts — which vaults are the course's subjects (doc 164 §5.0):
 * the one rule main's fence and the panel share.
 */
import { describe, it, expect } from 'vitest';
import { courseSubjectFolders, findCourseNode, subjectFolderOf, type CourseTreeLike } from './courseTree';

const vault = (displayName: string, folders: Array<{ path: string; enabled?: boolean }> = [], children: CourseTreeLike[] = []): CourseTreeLike => ({
  manifest: { displayName, docWatchTargets: folders },
  children,
});

describe('findCourseNode', () => {
  it('finds COURS at the top of the tree, case and accents aside', () => {
    const cours = vault('Cours');
    expect(findCourseNode([vault('NOTES'), cours])).toBe(cours);
    expect(findCourseNode([vault('  cöurs ')])).not.toBeNull();
  });

  it('🚨 a COURS nested in another vault is not the course', () => {
    expect(findCourseNode([vault('NOTES', [], [vault('COURS')])])).toBeNull();
  });
});

describe('subjectFolderOf', () => {
  it('reads the first ENABLED folder only', () => {
    expect(subjectFolderOf(vault('Stats', [{ path: '/off', enabled: false }, { path: '/unsaid' }, { path: '/on', enabled: true }]))).toBe('/on');
    expect(subjectFolderOf(vault('Stats'))).toBeNull();
  });
});

describe('courseSubjectFolders', () => {
  it('🚨 the folders of COURS’s subjects, never another vault’s', () => {
    const tree = [
      vault('NOTES', [{ path: '/home/Documents/Notes', enabled: true }]),
      vault('COURS', [], [vault('Stats', [{ path: '/D/Cours/Stats', enabled: true }]), vault('Droit', [{ path: '/D/Cours/Droit', enabled: true }])]),
    ];
    expect(courseSubjectFolders(tree)).toEqual(['/D/Cours/Stats', '/D/Cours/Droit']);
  });

  it('no COURS, no course folder', () => {
    expect(courseSubjectFolders([vault('NOTES', [{ path: '/n', enabled: true }])])).toEqual([]);
  });
});
