// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { mockMnemo } from '../../../../test/setup';
import {
  courseRootFrom, dateFolderName, ensureCourseParent, ensureSubjectFolder, findCourseVaults, folderProblem, isInsidePath, joinPath,
  matchSubject, otherTargets, parentPath, rootProblem, samePath, subjectFolderName, subjectTag, courseTarget,
  type CourseSnapshot, type CourseTreeNode,
} from './courseVaults';
import { COURSE_EXTENSIONS } from './scenarioFiles';

const node = (id: string, name: string, path: string, targets: string[] = [], children: CourseTreeNode[] = []): CourseTreeNode => ({
  manifest: { id, displayName: name, absolutePath: path, docWatchTargets: targets.map(p => ({ path: p, enabled: true })) },
  children,
});

const tree: CourseTreeNode[] = [
  node('notes', 'NOTES', 'C:\\ws\\notes', ['C:\\Users\\a\\Documents\\Notes']),
  node('cours', 'Cours', 'C:\\ws\\cours', [], [
    node('stats', 'Stats', 'C:\\ws\\cours\\stats', ['D:\\Cours\\Stats']),
    node('droit', 'Introduction au droit', 'C:\\ws\\cours\\introduction-au-droit', ['D:\\Cours\\Introduction au droit']),
    node('bare', 'Histoire', 'C:\\ws\\cours\\histoire'),
  ]),
];

describe('paths', () => {
  it('compares as Windows does, and on a folder boundary', () => {
    expect(samePath('C:\\Cours\\', 'c:/cours')).toBe(true);
    expect(isInsidePath('C:\\Cours\\Stats', 'C:\\Cours')).toBe(true);
    expect(isInsidePath('C:\\Cours2', 'C:\\Cours')).toBe(false);
    expect(isInsidePath('C:\\Cours', 'C:\\Cours')).toBe(false);
  });

  it('joins and splits with the separator the path already uses', () => {
    expect(joinPath('D:\\Cours\\', 'Stats')).toBe('D:\\Cours\\Stats');
    expect(joinPath('/home/a/Cours', 'Stats')).toBe('/home/a/Cours/Stats');
    expect(parentPath('D:\\Cours\\Stats')).toBe('D:\\Cours');
  });

  it('a subject folder keeps her words and accents; only what Windows refuses goes', () => {
    expect(subjectFolderName('Mathématiques')).toBe('Mathématiques');
    expect(subjectFolderName('Droit: L1/S2?')).toBe('Droit L1 S2');
    expect(subjectFolderName('stats...')).toBe('stats');
    expect(subjectFolderName('con')).toBe('con_');
    expect(subjectFolderName(' ?* ')).toBeNull();
  });

  it('the evening folder is the local date', () => {
    expect(dateFolderName(new Date(2026, 9, 21, 23, 30))).toBe('2026-10-21');
  });
});

describe('the tree', () => {
  it('finds COURS by name, its sub-vaults by POSITION, each with its watched folder', () => {
    const course = findCourseVaults(tree);
    expect(course.parent).toEqual({ id: 'cours', absolutePath: 'C:\\ws\\cours' });
    expect(course.subjects.map(s => [s.name, s.folder])).toEqual([
      ['Stats', 'D:\\Cours\\Stats'],
      ['Introduction au droit', 'D:\\Cours\\Introduction au droit'],
      ['Histoire', null],
    ]);
    expect(findCourseVaults([tree[0]!])).toEqual({ parent: null, subjects: [] });
  });

  it('a subject she types matches its sub-vault, accents and case aside', () => {
    const { subjects } = findCourseVaults(tree);
    expect(matchSubject('STATS', subjects)?.id).toBe('stats');
    expect(matchSubject('históire', subjects)?.id).toBe('bare');
    expect(matchSubject('chimie', subjects)).toBeNull();
  });

  it('the course root is the folder the subject folders share', () => {
    expect(courseRootFrom(findCourseVaults(tree).subjects)).toBe('D:\\Cours');
    expect(courseRootFrom([])).toBeNull();
  });

  it('the other vaults\' folders leave out the course\'s own', () => {
    const others = otherTargets(tree, findCourseVaults(tree));
    expect(others).toEqual([{ vaultName: 'NOTES', path: 'C:\\Users\\a\\Documents\\Notes' }]);
  });
});

describe('what a root or a subject folder may be', () => {
  const others = [{ vaultName: 'NOTES', path: 'C:\\Users\\a\\Documents\\Notes' }];

  it('🚨 refuses a root inside the workspace, or inside a folder another vault reads', () => {
    expect(rootProblem('C:\\ws\\cours', 'C:\\ws', others)).toEqual({ code: 'inside-workspace' });
    expect(rootProblem('C:\\ws', 'C:\\ws', others)).toEqual({ code: 'inside-workspace' });
    expect(rootProblem('C:\\Users\\a\\Documents\\Notes\\Cours', 'C:\\ws', others)).toEqual({ code: 'read-by-another', vaultName: 'NOTES' });
    expect(rootProblem('C:\\Users\\a\\Documents\\Cours', 'C:\\ws', others)).toBeNull();
  });

  it('🚨 a subject folder that holds, sits in or is another vault\'s folder is refused, named', () => {
    expect(folderProblem('C:\\Users\\a\\Documents\\Notes', others)).toEqual({ vaultName: 'NOTES' });
    expect(folderProblem('C:\\Users\\a\\Documents', others)).toEqual({ vaultName: 'NOTES' });
    expect(folderProblem('C:\\Users\\a\\Documents\\Cours\\Stats', others)).toBeNull();
  });

  it('a subject folder reads every family a drop takes, never audio', () => {
    const t = courseTarget('D:\\Cours\\Stats');
    expect(t.extensions).toEqual([...COURSE_EXTENSIONS]);
    expect(t.extensions).toContain('.pdf');
    expect(t.extensions).not.toContain('.m4a');
    expect(t.enabled).toBe(true);
  });
});


describe('ensureSubjectFolder', () => {
  const original = {
    filing: mockMnemo.scenario.filing, create: mockMnemo.vault.create,
    setDocWatch: mockMnemo.vault.setDocWatch, updateManifest: mockMnemo.vault.updateManifest, mkdir: mockMnemo.dialog.mkdir,
  };
  afterEach(() => {
    mockMnemo.scenario.filing = original.filing;
    mockMnemo.vault.create = original.create;
    mockMnemo.vault.setDocWatch = original.setDocWatch;
    mockMnemo.vault.updateManifest = original.updateManifest;
    mockMnemo.dialog.mkdir = original.mkdir;
  });
  const snapshot = (): CourseSnapshot => {
    const course = findCourseVaults(tree);
    return { workspaceRoot: 'C:\\ws', course, others: otherTargets(tree, course) };
  };
  const parent = { id: 'cours', absolutePath: 'C:\\ws\\cours' };
  /** Main makes the folder: `<root>\<name>`. */
  const filingMakes = () => {
    const filing = vi.fn(async (req: { op: string; root?: string; name?: string }) => (
      req.op === 'makeFolder' ? { success: true, data: { path: `${req.root}\\${req.name}` } } : { success: false, error: 'BAD_OP' }
    ));
    mockMnemo.scenario.filing = filing;
    return filing;
  };
  /** `vault:create` as main answers it: a vault per slug, the slug being [a-z0-9] only. */
  const createBySlug = (existing: Record<string, { id: string; displayName: string }> = {}) => vi.fn(async (o: { parentDir: string; displayName: string }) => {
    const slug = o.displayName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    if (!slug) return { success: false, error: 'EMPTY_SLUG' };
    const found = existing[slug];
    const manifest = found ?? { id: `id-${slug}`, displayName: o.displayName };
    return { success: true, manifest: { ...manifest, absolutePath: `${o.parentDir}\\${slug}`, type: 'RESEARCH' } };
  });

  it('an existing subject keeps its own folder, nothing created', async () => {
    const filing = filingMakes();
    expect(await ensureSubjectFolder('stats', 'E:\\Elsewhere', parent, snapshot())).toEqual({ folder: 'D:\\Cours\\Stats', created: false });
    expect(filing).not.toHaveBeenCalled();
  });

  it('🚨 a new subject: its folder made by MAIN (any drive), then a SUB-vault of COURS that watches it', async () => {
    const filing = filingMakes();
    const mkdir = vi.fn();
    mockMnemo.dialog.mkdir = mkdir;
    const create = createBySlug();
    const setDocWatch = vi.fn().mockResolvedValue({ success: true });
    mockMnemo.vault.create = create;
    mockMnemo.vault.setDocWatch = setDocWatch;
    expect(await ensureSubjectFolder('Chimie', 'D:\\Cours', parent, snapshot())).toEqual({ folder: 'D:\\Cours\\Chimie', created: true });
    expect(filing).toHaveBeenCalledWith({ op: 'makeFolder', root: 'D:\\Cours', name: 'Chimie' });
    // Never the home-fenced dialog:mkdir: a course folder on D: would refuse every new subject.
    expect(mkdir).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ parentDir: 'C:\\ws\\cours', parentId: 'cours', displayName: 'Chimie' }));
    expect(setDocWatch).toHaveBeenCalledWith('C:\\ws\\cours\\chimie', expect.objectContaining({ path: 'D:\\Cours\\Chimie', enabled: true }));
  });

  it('🚨 a subject in Cyrillic or Chinese gets an ASCII vault folder and keeps its name; COURS is never answered', async () => {
    filingMakes();
    const create = createBySlug();
    const setDocWatch = vi.fn().mockResolvedValue({ success: true });
    const updateManifest = vi.fn().mockResolvedValue({ success: true });
    mockMnemo.vault.create = create;
    mockMnemo.vault.setDocWatch = setDocWatch;
    mockMnemo.vault.updateManifest = updateManifest;
    expect(await ensureSubjectFolder('Статистика', 'D:\\Cours', parent, snapshot())).toEqual({ folder: 'D:\\Cours\\Статистика', created: true });
    const tag = subjectTag('Статистика');
    expect(create).toHaveBeenLastCalledWith(expect.objectContaining({ displayName: tag, parentId: 'cours' }));
    // Her folder keeps her word; the vault gets it back as its name.
    expect(setDocWatch).toHaveBeenCalledWith(`C:\\ws\\cours\\${tag}`, expect.objectContaining({ path: 'D:\\Cours\\Статистика' }));
    expect(setDocWatch).not.toHaveBeenCalledWith('C:\\ws\\cours', expect.anything());
    expect(updateManifest).toHaveBeenCalledWith(`C:\\ws\\cours\\${tag}`, { displayName: 'Статистика' });
  });

  it('🚨 a name whose folder already holds ANOTHER subject is never attached to it', async () => {
    filingMakes();
    // « Droit (L1) » exists; « Droit L1 » has the same slug.
    const create = createBySlug({ 'droit-l1': { id: 'id-droit-l1', displayName: 'Droit (L1)' } });
    const setDocWatch = vi.fn().mockResolvedValue({ success: true });
    mockMnemo.vault.create = create;
    mockMnemo.vault.setDocWatch = setDocWatch;
    mockMnemo.vault.updateManifest = vi.fn().mockResolvedValue({ success: true });
    await ensureSubjectFolder('Droit L1', 'D:\\Cours', parent, snapshot());
    expect(setDocWatch).not.toHaveBeenCalledWith('C:\\ws\\cours\\droit-l1', expect.anything());
    expect(setDocWatch).toHaveBeenCalledWith(`C:\\ws\\cours\\${subjectTag('Droit L1')}`, expect.objectContaining({ path: 'D:\\Cours\\Droit L1' }));
  });

  it('a sub-vault made by hand with no folder gets one, no second vault', async () => {
    filingMakes();
    const create = vi.fn();
    const setDocWatch = vi.fn().mockResolvedValue({ success: true });
    mockMnemo.vault.create = create;
    mockMnemo.vault.setDocWatch = setDocWatch;
    expect(await ensureSubjectFolder('Histoire', 'D:\\Cours', parent, snapshot())).toEqual({ folder: 'D:\\Cours\\Histoire', created: false });
    expect(create).not.toHaveBeenCalled();
    expect(setDocWatch).toHaveBeenCalledWith('C:\\ws\\cours\\histoire', expect.objectContaining({ path: 'D:\\Cours\\Histoire' }));
  });

  it('🚨 refuses before making anything when another vault reads the folder', async () => {
    const filing = filingMakes();
    await expect(ensureSubjectFolder('Notes', 'C:\\Users\\a\\Documents', parent, snapshot())).rejects.toThrow('READ_BY_ANOTHER:NOTES');
    expect(filing).not.toHaveBeenCalled();
  });

  it('a folder main refuses to make is said, nothing created', async () => {
    mockMnemo.scenario.filing = vi.fn().mockResolvedValue({ success: false, error: 'NOT_A_COURSE_ROOT' });
    const create = vi.fn();
    mockMnemo.vault.create = create;
    await expect(ensureSubjectFolder('Chimie', 'D:\\Cours', parent, snapshot())).rejects.toThrow('NOT_A_COURSE_ROOT');
    expect(create).not.toHaveBeenCalled();
  });
});

describe('ensureCourseParent', () => {
  const original = { create: mockMnemo.vault.create, setDocWatch: mockMnemo.vault.setDocWatch };
  afterEach(() => {
    mockMnemo.vault.create = original.create;
    mockMnemo.vault.setDocWatch = original.setDocWatch;
  });

  it('an existing COURS is reused, nothing created', async () => {
    const create = vi.fn();
    mockMnemo.vault.create = create;
    const course = findCourseVaults(tree);
    expect(await ensureCourseParent({ workspaceRoot: 'C:\\ws', course, others: [] })).toEqual({ id: 'cours', absolutePath: 'C:\\ws\\cours' });
    expect(create).not.toHaveBeenCalled();
  });

  it('🚨 a new COURS is a root vault that watches NOTHING (else every file would be read twice)', async () => {
    const create = vi.fn().mockResolvedValue({ success: true, manifest: { id: 'new-cours', displayName: 'COURS', absolutePath: 'C:\\ws\\cours', type: 'RESEARCH' } });
    const setDocWatch = vi.fn();
    mockMnemo.vault.create = create;
    mockMnemo.vault.setDocWatch = setDocWatch;
    expect(await ensureCourseParent({ workspaceRoot: 'C:\\ws', course: { parent: null, subjects: [] }, others: [] })).toEqual({ id: 'new-cours', absolutePath: 'C:\\ws\\cours' });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ parentDir: 'C:\\ws', parentId: null, displayName: 'COURS' }));
    expect(setDocWatch).not.toHaveBeenCalled();
  });
});

describe('subjectTag', () => {
  it('is stable, ASCII, and differs between two subjects', () => {
    expect(subjectTag('Статистика')).toBe(subjectTag('Статистика'));
    expect(subjectTag('Статистика')).toMatch(/^matiere-[0-9a-f]{8}$/);
    expect(subjectTag('Статистика')).not.toBe(subjectTag('数学'));
  });
});
