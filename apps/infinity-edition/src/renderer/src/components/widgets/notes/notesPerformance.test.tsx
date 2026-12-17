// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * notesPerformance.test — the work a keystroke, and a DocWatch wave, are allowed
 * to cost.
 *
 * None of this is about micro-optimising: each case pins a behaviour that made
 * the app visibly slow, and that reads as correct while doing far too much.
 *
 *   - a keystroke re-serialised the whole note and rewrote the notes app's own
 *     state, so every character re-rendered the file tree;
 *   - a thousand notes were read one IPC round trip at a time, in a row;
 *   - a DocWatch wave of N files re-listed a directory N times.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, cleanup } from '@testing-library/react';
import NotesAppContent from '../NotesAppContent';
import { useNotesExplorer } from './useNotesExplorer';
import { useWysiwygEditorState } from './useWysiwygEditorState';

const NOTES_DIR = 'C:/ws/notes';

/** Fake tree: path → entries. */
type FakeTree = Record<string, { name: string; isDirectory: boolean }[]>;

function mountFakeFs(tree: FakeTree) {
  const state = { inFlight: 0, maxInFlight: 0, reads: 0 };
  window.mnemo.dialog.readDir = vi.fn(async (path: string) => {
    const entries = tree[path];
    if (!entries) return { success: false, error: `ENOENT: ${path}` };
    return {
      success: true,
      files: entries.map(e => ({ name: e.name, path: `${path}/${e.name}`, isDirectory: e.isDirectory })),
    };
  }) as typeof window.mnemo.dialog.readDir;
  window.mnemo.dialog.readFile = vi.fn(async (path: string) => {
    state.reads++;
    state.inFlight++;
    state.maxInFlight = Math.max(state.maxInFlight, state.inFlight);
    await Promise.resolve();
    state.inFlight--;
    return { success: true, content: `# ${path}` };
  }) as typeof window.mnemo.dialog.readFile;
  window.mnemo.dialog.mkdir = vi.fn(async () => ({ success: true })) as typeof window.mnemo.dialog.mkdir;
  return state;
}

const md = (name: string) => ({ name, isDirectory: false });

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  window.mnemo.vault.getConfig = vi.fn().mockResolvedValue({ rootPath: 'C:/ws' });
  window.mnemo.docwatch.onEvent = vi.fn().mockReturnValue(() => {});
});

describe('reading a folder of notes', () => {
  it('overlaps the reads instead of waiting for each one in turn', async () => {
    const files = Array.from({ length: 40 }, (_, i) => md(`n${i}.md`));
    const io = mountFakeFs({ [NOTES_DIR]: [], 'D:/many': files });
    const { result } = renderHook(() => useNotesExplorer(vi.fn(), vi.fn()));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => { await result.current.crawlFolderDeep('D:/many'); });

    expect(io.reads).toBe(40);
    // One at a time was the old shape — and 40 serialised IPC hops before the
    // tree could be searched.
    expect(io.maxInFlight).toBeGreaterThan(1);
  });

  it('walks the whole tree before it reads a single note', () => {
    // The listing is what the user navigates; the contents only feed the search
    // and the colour filter. Reading files between two listings delayed the
    // tree behind work nobody was waiting for.
    const timeline: string[] = [];
    window.mnemo.dialog.readDir = vi.fn(async (path: string) => {
      timeline.push(`dir:${path}`);
      const entries: Record<string, { name: string; isDirectory: boolean }[]> = {
        [NOTES_DIR]: [],
        'D:/many': [{ name: 'sub', isDirectory: true }, md('a.md')],
        'D:/many/sub': [md('b.md')],
      };
      const found = entries[path];
      if (!found) return { success: false, error: `ENOENT: ${path}` };
      return {
        success: true,
        files: found.map(e => ({ name: e.name, path: `${path}/${e.name}`, isDirectory: e.isDirectory })),
      };
    }) as typeof window.mnemo.dialog.readDir;
    window.mnemo.dialog.readFile = vi.fn(async (path: string) => {
      timeline.push(`file:${path}`);
      return { success: true, content: '# x' };
    }) as typeof window.mnemo.dialog.readFile;
    window.mnemo.dialog.mkdir = vi.fn(async () => ({ success: true })) as typeof window.mnemo.dialog.mkdir;

    return (async () => {
      const { result } = renderHook(() => useNotesExplorer(vi.fn(), vi.fn()));
      await waitFor(() => expect(result.current.loading).toBe(false));
      timeline.length = 0;

      await act(async () => { await result.current.crawlFolderDeep('D:/many'); });

      const lastDir = timeline.map(e => e.startsWith('dir:')).lastIndexOf(true);
      const firstFile = timeline.findIndex(e => e.startsWith('file:'));
      expect(firstFile).toBeGreaterThan(-1);
      expect(lastDir).toBeLessThan(firstFile);
    })();
  });
});

describe('a DocWatch wave', () => {
  it('re-lists a directory once, not once per file', async () => {
    vi.useFakeTimers();
    try {
      mountFakeFs({ [NOTES_DIR]: [] });
      let emit: ((evt: { filePath?: string }) => void) | null = null;
      window.mnemo.docwatch.onEvent = vi.fn((cb: (evt: { filePath?: string }) => void) => {
        emit = cb;
        return () => {};
      }) as typeof window.mnemo.docwatch.onEvent;

      renderHook(() => useNotesExplorer(vi.fn(), vi.fn()));
      await vi.waitFor(() => expect(emit).not.toBeNull());
      const listingsBefore = vi.mocked(window.mnemo.dialog.readDir).mock.calls.length;

      // 200 files land in the same folder, as an ingest wave does.
      const fire = emit as unknown as (evt: { filePath?: string }) => void;
      for (let i = 0; i < 200; i++) {
        fire({ filePath: `${NOTES_DIR}/sub/file${i}.md` });
      }
      await vi.advanceTimersByTimeAsync(600);

      const listings = vi.mocked(window.mnemo.dialog.readDir).mock.calls.length - listingsBefore;
      expect(listings).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('typing', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('serialises the note once per burst, not once per character', () => {
    vi.useFakeTimers();
    const setMarkdown = vi.fn();
    const { result } = renderHook(() => useWysiwygEditorState({
      markdown: '', setMarkdown, onSave: vi.fn(), onLinkClick: vi.fn(), title: 'n', t: (k: string) => k,
    }));
    const host = document.createElement('div');
    host.innerHTML = '<p>hello</p>';
    (result.current.editorRef as { current: HTMLDivElement | null }).current = host;

    act(() => {
      for (let i = 0; i < 20; i++) result.current.handleWysiwygInput();
      vi.advanceTimersByTime(300);
    });

    expect(setMarkdown).toHaveBeenCalledTimes(1);
  });

  it('flushes what is pending rather than losing it', () => {
    vi.useFakeTimers();
    const setMarkdown = vi.fn();
    const { result } = renderHook(() => useWysiwygEditorState({
      markdown: '', setMarkdown, onSave: vi.fn(), onLinkClick: vi.fn(), title: 'n', t: (k: string) => k,
    }));
    const host = document.createElement('div');
    host.innerHTML = '<p>hello</p>';
    (result.current.editorRef as { current: HTMLDivElement | null }).current = host;

    act(() => {
      result.current.handleWysiwygInput();
      result.current.flushWysiwygInput();
    });

    expect(setMarkdown).toHaveBeenCalledTimes(1);
    expect(setMarkdown).toHaveBeenCalledWith('hello');
  });

  it('stays inside the editor — the notes app state is not rewritten per keystroke', () => {
    // Read as text: proving this in a render test means standing up the whole
    // notes app, and the defect is one prop. The parent is updated by the
    // debounce right below it, which is what the save has always waited for.
    const src = readFileSync(resolve(__dirname, 'NoteEditor.tsx'), 'utf8');
    expect(src).toContain('setMarkdown={setLocalMarkdown}');
    expect(src).toMatch(/setTimeout\(\(\) => {[\s]*setMarkdown\(localMarkdown\)/);
  });
});

describe('mounting the notes app', () => {
  afterEach(() => { cleanup(); });

  it('reads each note ONCE, not once per pass over the tree', async () => {
    // Two passes used to walk the same tree at every mount: the explorer crawl
    // (titles) and the backlinks scan, one IPC round trip each, so 237 notes on
    // the author's machine meant 474 reads — and another 237 for every folder
    // expanded. The second pass now consumes what the first read.
    const files = Array.from({ length: 6 }, (_, i) => md(`n${i}.md`));
    const io = mountFakeFs({ [NOTES_DIR]: files });
    const readFile = window.mnemo.dialog.readFile as unknown as { mock: { calls: string[][] } };

    render(<NotesAppContent widgetId="notes" />);
    await waitFor(() => expect(io.reads).toBeGreaterThanOrEqual(files.length));
    // Let anything a landed crawl triggers run before counting.
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });

    const perPath = new Map<string, number>();
    for (const call of readFile.mock.calls) {
      const path = call[0];
      if (path === undefined) continue;
      perPath.set(path, (perPath.get(path) ?? 0) + 1);
    }
    expect([...perPath.keys()]).toHaveLength(files.length);
    expect([...perPath.values()].filter(n => n > 1)).toEqual([]);
  });
});
