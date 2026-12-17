// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * notesDeepCrawl.test — one declared folder, every markdown file under it.
 *
 * A linked folder used to be listed one level at a time, on expand: its
 * sub-folders' notes were invisible until you clicked down to them, and the
 * content search never saw them at all. The workaround people found was to link
 * each sub-folder as well — which declares the same files two or three times
 * over, in overlapping DocWatch targets.
 *
 * So the crawl that the notes dir already had now runs on linked folders too,
 * with a budget (a linked folder is any directory on disk, up to and including a
 * monorepo) that ADMITS when it stops.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useNotesExplorer } from './useNotesExplorer';
import { pickLinkedRoots } from './NotesAppUtils';

/** A fake tree: path → entries. Anything not listed here is an empty folder. */
type FakeTree = Record<string, { name: string; isDirectory: boolean }[]>;

function mountFakeFs(tree: FakeTree) {
  window.mnemo.dialog.readDir = vi.fn(async (path: string) => {
    const entries = tree[path];
    if (!entries) return { success: false, error: `ENOENT: ${path}` };
    return {
      success: true,
      files: entries.map(e => ({ name: e.name, path: `${path}/${e.name}`, isDirectory: e.isDirectory })),
    };
  }) as typeof window.mnemo.dialog.readDir;
  window.mnemo.dialog.readFile = vi.fn(async (path: string) => ({
    success: true, content: `# ${path}`,
  })) as typeof window.mnemo.dialog.readFile;
  window.mnemo.dialog.mkdir = vi.fn(async () => ({ success: true })) as typeof window.mnemo.dialog.mkdir;
}

const dir = (name: string) => ({ name, isDirectory: true });
const md = (name: string) => ({ name, isDirectory: false });

/** The notes dir the hook boots on; kept empty so a test only sees its own tree. */
const NOTES_DIR = 'C:/ws/notes';

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  window.mnemo.vault.getConfig = vi.fn().mockResolvedValue({ rootPath: 'C:/ws' });
});

describe('crawlFolderDeep', () => {
  it('lists every sub-folder, at any depth, from one call', async () => {
    mountFakeFs({
      [NOTES_DIR]: [],
      'D:/docs': [dir('a'), md('top.md')],
      'D:/docs/a': [dir('b'), md('one.md')],
      'D:/docs/a/b': [md('deep.md')],
    });
    const { result } = renderHook(() => useNotesExplorer(vi.fn(), vi.fn()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => { await result.current.crawlFolderDeep('D:/docs'); });

    // The three levels are in the tree, without anyone expanding anything.
    expect(Object.keys(result.current.subFolderFiles).sort())
      .toEqual(['D:/docs', 'D:/docs/a', 'D:/docs/a/b']);
    expect(result.current.subFolderFiles['D:/docs/a/b']?.map(f => f.name)).toEqual(['deep.md']);
  });

  it('preloads the nested markdown contents, so search can see them', async () => {
    mountFakeFs({
      [NOTES_DIR]: [],
      'D:/docs': [dir('a')],
      'D:/docs/a': [md('nested.md')],
    });
    const { result } = renderHook(() => useNotesExplorer(vi.fn(), vi.fn()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => { await result.current.crawlFolderDeep('D:/docs'); });

    expect(result.current.fileContents['D:/docs/a/nested.md']).toContain('nested.md');
  });

  it('skips the folders no notes tree should walk into', async () => {
    mountFakeFs({
      [NOTES_DIR]: [],
      'D:/repo': [dir('node_modules'), dir('.git'), dir('src')],
      'D:/repo/src': [md('readme.md')],
      'D:/repo/node_modules': [md('junk.md')],
      'D:/repo/.git': [md('junk.md')],
    });
    const { result } = renderHook(() => useNotesExplorer(vi.fn(), vi.fn()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => { await result.current.crawlFolderDeep('D:/repo'); });

    expect(Object.keys(result.current.subFolderFiles)).not.toContain('D:/repo/node_modules');
    expect(Object.keys(result.current.subFolderFiles)).not.toContain('D:/repo/.git');
    expect(result.current.subFolderFiles['D:/repo/src']?.map(f => f.name)).toEqual(['readme.md']);
  });

  it('stops at its budget and SAYS which folder is incomplete', async () => {
    // A folder that is 1000 levels deep: past the budget the tree is partial,
    // and a partial tree that says nothing is worse than the old behaviour.
    const tree: FakeTree = { [NOTES_DIR]: [] };
    let path = 'D:/huge';
    for (let i = 0; i < 800; i++) {
      tree[path] = [dir(`d${i}`)];
      path = `${path}/d${i}`;
    }
    tree[path] = [md('bottom.md')];
    mountFakeFs(tree);
    const { result } = renderHook(() => useNotesExplorer(vi.fn(), vi.fn()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => { await result.current.crawlFolderDeep('D:/huge'); });

    expect(result.current.crawlTruncated).toEqual(['D:/huge']);
  });

  it('reports nothing when the whole folder fitted', async () => {
    mountFakeFs({ [NOTES_DIR]: [], 'D:/small': [md('a.md')] });
    const { result } = renderHook(() => useNotesExplorer(vi.fn(), vi.fn()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => { await result.current.crawlFolderDeep('D:/small'); });

    expect(result.current.crawlTruncated).toEqual([]);
  });

  it('stops walking once the widget is gone', async () => {
    // The unmount check used to come AFTER the walk: closing the Notes window
    // during a crawl let it run on to its budget — hundreds of readDir round
    // trips for a tree nobody would see.
    const tree: FakeTree = { [NOTES_DIR]: [] };
    let path = 'D:/deep';
    for (let i = 0; i < 50; i++) {
      tree[path] = [dir(`d${i}`)];
      path = `${path}/d${i}`;
    }
    tree[path] = [md('bottom.md')];
    mountFakeFs(tree);
    const { result, unmount } = renderHook(() => useNotesExplorer(vi.fn(), vi.fn()));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const before = vi.mocked(window.mnemo.dialog.readDir).mock.calls.length;

    let walk!: Promise<void>;
    act(() => { walk = result.current.crawlFolderDeep('D:/deep'); });
    unmount();
    await walk;

    expect(vi.mocked(window.mnemo.dialog.readDir).mock.calls.length - before).toBeLessThanOrEqual(2);
  });

  it('leaves the tree alone when the folder cannot be read', async () => {
    mountFakeFs({ [NOTES_DIR]: [] });
    const { result } = renderHook(() => useNotesExplorer(vi.fn(), vi.fn()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => { await result.current.crawlFolderDeep('D:/gone'); });

    expect(result.current.subFolderFiles['D:/gone']).toBeUndefined();
    expect(result.current.crawlTruncated).toEqual([]);
  });
});

describe('pickLinkedRoots', () => {
  const bind = (watchPath: string, vaultName = 'Notes') =>
    ({ notesLink: true, watchPath, vaultName });

  it('keeps one root per linked folder', () => {
    const roots = pickLinkedRoots([bind('D:/docs'), bind('E:/journal')], NOTES_DIR);
    expect(roots.map(r => r.file.path)).toEqual(['D:/docs', 'E:/journal']);
  });

  it('drops a folder linked INSIDE another linked folder', () => {
    // The duplication itself: the sub-folder is already in D:/docs' tree, and
    // its row there carries the same link badge and unbind action.
    const roots = pickLinkedRoots([bind('D:/docs'), bind('D:/docs/a/b')], NOTES_DIR);
    expect(roots.map(r => r.file.path)).toEqual(['D:/docs']);
  });

  it('is not fooled by a sibling whose name starts the same', () => {
    const roots = pickLinkedRoots([bind('D:/docs'), bind('D:/docs-archive')], NOTES_DIR);
    expect(roots.map(r => r.file.path)).toEqual(['D:/docs', 'D:/docs-archive']);
  });

  it('drops anything already inside the notes dir, and non-notes bindings', () => {
    const roots = pickLinkedRoots(
      [bind(`${NOTES_DIR}/sub`), { notesLink: false, watchPath: 'D:/repo', vaultName: 'Code' }],
      NOTES_DIR,
    );
    expect(roots).toEqual([]);
  });

  it('compares Windows and POSIX spellings of the same path', () => {
    const roots = pickLinkedRoots([bind('D:\\docs'), bind('D:/docs/')], NOTES_DIR);
    expect(roots.map(r => r.file.path)).toEqual(['D:/docs']);
  });
});

describe('the explorer actually runs the crawl on linked folders', () => {
  // Read as text: rendering the sidebar means standing up the whole notes app
  // (binding context, ribbon, tab machinery) for one effect, and the effect is
  // the entire point of the change — a linked folder that is never crawled is
  // the defect itself.
  const src = readFileSync(resolve(__dirname, 'NotesAppSidebar.tsx'), 'utf8');

  it('crawls every linked root it displays', () => {
    expect(src).toContain('await crawlFolderDeep(root.file.path);');
    expect(src).toMatch(/\[linkedRoots, crawlFolderDeep\]/);
  });

  it('cancels the walk when the roots change or the sidebar unmounts', () => {
    // Without this, unlinking mid-crawl keeps reading a folder nobody displays.
    expect(src).toContain('return () => { cancelled = true; };');
  });

  it('surfaces a partial crawl rather than showing a silently short tree', () => {
    expect(src).toContain("t('notes.crawlPartial'");
  });
});
