// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useNotesOperations, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario mounts the hook with recording props (every setter applies its
 * updater to a fixed state and journals the result) on a scripted disk
 * (`window.mnemo.dialog`), answers the confirmation (the dialog, a bare
 * boolean, `window.confirm`), plays deletes, renames and imports, and records
 * after every step: the value returned, which returned functions changed
 * identity, and the ordered journal (bridge calls, setter results, refreshes,
 * localStorage writes, window events with their detail, notices, console
 * lines).
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { join } from 'node:path';
import { checkGolden, playTwice, plain } from '../../../testing/goldenKit';
import { useNotesOperations } from './useNotesOperations';
import type { NoteFile } from './NotesAppTypes';

type Answer = unknown | { throws: unknown };

const j: unknown[][] = [];
const rec = (...e: unknown[]) => { j.push(e); };
let answers: Record<string, unknown[]> = {};
let fs: Record<string, Array<[string, boolean]>> = {};
let files: Record<string, unknown> = {};

function answer(channel: string, fallback: () => unknown): Promise<unknown> {
  const list = answers[channel];
  const a = (!list || list.length === 0 ? fallback() : list.length > 1 ? list.shift() : list[0]) as Answer;
  if (a && typeof a === 'object' && 'throws' in a) return Promise.reject((a as { throws: unknown }).throws);
  return Promise.resolve(a);
}

function bridge(): Record<string, unknown> {
  const ok = () => ({ success: true });
  return {
    deleteFile: (p: string) => { rec('dialog.deleteFile', p); return answer('deleteFile', ok); },
    deleteDirectory: (p: string) => { rec('dialog.deleteDirectory', p); return answer('deleteDirectory', ok); },
    rename: (a: string, b: string) => { rec('dialog.rename', a, b); return answer('rename', ok); },
    writeFile: (p: string, c: string) => { rec('dialog.writeFile', p, c); return answer(`writeFile:${p}`, () => answer('writeFile', ok)); },
    mkdir: (p: string) => { rec('dialog.mkdir', p); return answer(`mkdir:${p}`, ok); },
    selectFolder: () => { rec('dialog.selectFolder'); return answer('selectFolder', () => 'D:\\src'); },
    readDir: (p: string) => {
      rec('dialog.readDir', p);
      return answer(`readDir:${p}`, () => (fs[p]
        ? { success: true, files: fs[p]!.map(([name, isDirectory]) => ({ name, path: `${p}/${name}`, isDirectory })) }
        : { success: false, error: 'ENOENT' }));
    },
    readFile: (p: string) => {
      rec('dialog.readFile', p);
      return answer(`readFile:${p}`, () => {
        const c = files[p];
        if (c === undefined) return { success: false, error: 'ENOENT' };
        if (c && typeof c === 'object') return c;
        return { success: true, content: c };
      });
    },
  };
}

// ── The script ────────────────────────────────────────────────────────────────
const N = 'C:/ws/notes';
const CONTENTS: Record<string, string> = {
  [`${N}/a.md`]: 'a', [`${N}/f/x.md`]: 'x', [`${N}/f/sub/y.md`]: 'y', [`${N}/fother/z.md`]: 'z', [`${N}/f`]: 'folder-key',
};
const EXPANDED = [`${N}/f`, `${N}/f/sub`, `${N}/g`];
const SUBS: Record<string, NoteFile[]> = { [`${N}/f`]: [], [`${N}/f/sub`]: [], [`${N}/g`]: [], [`${N}/fother`]: [] };

type Props = Parameters<typeof useNotesOperations>[0];
type ConfirmAnswer = { confirmed: boolean; deleteFromDisk: boolean } | boolean;

function makeProps(confirms: ConfirmAnswer[] | null): Props {
  return {
    notesDir: N,
    subFolderFiles: SUBS,
    setFileContents: (u) => { rec('setFileContents', plain(typeof u === 'function' ? u({ ...CONTENTS }) : u)); },
    setExpandedFolders: (u) => { rec('setExpandedFolders', plain(typeof u === 'function' ? u(new Set(EXPANDED)) : u)); },
    setSubFolderFiles: (u) => { rec('setSubFolderFiles', plain(typeof u === 'function' ? u({ ...SUBS }) : u)); },
    setLoading: (v) => { rec('setLoading', plain(v)); },
    refreshDir: async (path: string, sub?: boolean) => { rec('refreshDir', path, sub ?? null); },
    ...(confirms ? {
      showConfirm: async (title: string, description: string, isDelete?: boolean, name?: string) => {
        rec('showConfirm', title, description, isDelete ?? null, name ?? null);
        return (confirms.length > 1 ? confirms.shift() : confirms[0]) as ConfirmAnswer;
      },
    } : {}),
    t: (k: string, p?: Record<string, string | number>) => (p ? `${k}(${JSON.stringify(p)})` : `${k}:{error}`),
    notify: (kind: 'error' | 'info', msg: string) => { rec('notify', kind, msg); },
  };
}

type Api = ReturnType<typeof useNotesOperations>;
type Step = { label: string; run: (r: Api) => unknown } | { label: string; props: Partial<Props> };
interface Scenario { name: string; confirms?: ConfirmAnswer[] | null; set?: () => void; steps: Step[] }
const S = (label: string, run: (r: Api) => unknown): Step => ({ label, run });
const P = (label: string, props: Partial<Props>): Step => ({ label, props });
const note = (path: string): NoteFile => ({ name: path.split('/').pop() ?? '', path, isDirectory: false });
const dir = (path: string): NoteFile => ({ name: path.split('/').pop() ?? '', path, isDirectory: true });

const stored = () => {
  localStorage.setItem(`mnemo:notes_order:${N}`, JSON.stringify(['a.md', 'f', 'b.md']));
  localStorage.setItem(`mnemo:notes_order:${N}/f`, JSON.stringify(['x.md', 'sub']));
  localStorage.setItem('mnemo:notes_pinned_files', JSON.stringify([`${N}/a.md`, `${N}/b.md`]));
  localStorage.setItem('mnemo:notes_fav_files', JSON.stringify([`${N}/a.md`]));
  localStorage.setItem('mnemo:notes_pinned_folders', JSON.stringify([`${N}/f`, `${N}/f/sub`, `${N}/fother`]));
  localStorage.setItem('mnemo:notes_fav_folders', JSON.stringify([`${N}/f/sub`, `${N}/g`]));
  files[`${N}/.notes_vectors.json`] = JSON.stringify({ [`${N}/a.md`]: [1], [`${N}/f/x.md`]: [2], [`${N}/f`]: [3], [`${N}/fother/z.md`]: [4] });
};

const SCENARIOS: Scenario[] = [
  {
    name: 'delete a note: the dialog answers every way',
    confirms: [{ confirmed: true, deleteFromDisk: true }, { confirmed: false, deleteFromDisk: true }, true, false, { confirmed: true, deleteFromDisk: false }],
    set: stored,
    steps: [
      S('from disk', r => r.deleteNote(`${N}/a.md`)),
      S('cancelled', r => r.deleteNote(`${N}/a.md`)),
      S('a bare yes', r => r.deleteNote(`${N}/f/x.md`)),
      S('a bare no', r => r.deleteNote(`${N}/f/x.md`)),
      S('forget only', r => r.deleteNote(`${N}/a.md`)),
      S('forget again (already listed)', r => r.deleteNote(`${N}/a.md`)),
      S('forget one not in the cache', r => r.deleteNote(`${N}/none.md`)),
    ],
  },
  {
    name: 'delete a note: refused, refused silently, thrown, cache unreadable, no notes folder',
    confirms: [true, true, true, { confirmed: true, deleteFromDisk: false }, { confirmed: true, deleteFromDisk: false }, true, { confirmed: true, deleteFromDisk: false }],
    set: () => {
      stored();
      answers['deleteFile'] = [{ success: false, error: 'EBUSY' }, { success: false }, { throws: new Error('bridge') }, { success: true }];
      localStorage.setItem(`mnemo:notes_order:${N}`, '{broken');
    },
    steps: [
      S('refused', r => r.deleteNote(`${N}/a.md`)),
      S('refused silently', r => r.deleteNote(`${N}/a.md`)),
      S('thrown', r => r.deleteNote(`${N}/a.md`)),
      S('cache not JSON', (r) => { files[`${N}/.notes_vectors.json`] = '{oops'; return r.deleteNote(`${N}/a.md`); }),
      S('cache missing', (r) => { delete files[`${N}/.notes_vectors.json`]; return r.deleteNote(`${N}/b.md`); }),
      P('no notes folder', { notesDir: null }),
      S('from disk, no folder', r => r.deleteNote('loose.md')),
      S('forget, no folder', r => r.deleteNote('loose.md')),
    ],
  },
  {
    name: 'delete a note: no dialog, window.confirm',
    confirms: null,
    set: () => { answers['confirm'] = [true, false]; },
    steps: [S('yes', r => r.deleteNote(`${N}/a.md`)), S('no', r => r.deleteNote(`${N}/a.md`))],
  },
  {
    name: 'rename: notes, extensions, orders, folders',
    set: stored,
    steps: [
      S('blank', r => r.handleRenameConfirm(note(`${N}/a.md`), '   ')),
      S('same name', r => r.handleRenameConfirm(note(`${N}/a.md`), ' a ')),
      S('a note', r => r.handleRenameConfirm(note(`${N}/a.md`), 'c')),
      S('a note not in the order', r => r.handleRenameConfirm(note(`${N}/q.md`), 'r')),
      S('a note with no order', r => r.handleRenameConfirm(note(`${N}/g/k.md`), 'k2')),
      S('a txt file', r => r.handleRenameConfirm(note(`${N}/readme.txt`), 'readme2.txt')),
      S('an upper-case extension', r => r.handleRenameConfirm(note(`${N}/A.MD.bak.MD`), 'B')),
      S('a folder', r => r.handleRenameConfirm(dir(`${N}/f`), 'f2')),
      S('a folder named like a note', r => r.handleRenameConfirm(dir(`${N}/g.md`), 'h')),
      S('corrupt order', (r) => { localStorage.setItem(`mnemo:notes_order:${N}`, 'nope'); return r.handleRenameConfirm(note(`${N}/b.md`), 'bb'); }),
    ],
  },
  {
    name: 'rename: refused, refused silently, thrown, no notes folder',
    set: () => { answers['rename'] = [{ success: false, error: 'EEXIST' }, { success: false }, { throws: new Error('bridge') }, { success: true }]; },
    steps: [
      S('refused', r => r.handleRenameConfirm(note(`${N}/a.md`), 'b')),
      S('refused silently', r => r.handleRenameConfirm(note(`${N}/a.md`), 'b')),
      S('thrown', r => r.handleRenameConfirm(note(`${N}/a.md`), 'b')),
      P('no notes folder', { notesDir: null }),
      S('renamed, no refresh', r => r.handleRenameConfirm(note(`${N}/a.md`), 'b')),
    ],
  },
  {
    name: 'delete a folder: the dialog answers every way',
    confirms: [{ confirmed: true, deleteFromDisk: true }, { confirmed: false, deleteFromDisk: false }, true, false, { confirmed: true, deleteFromDisk: false }],
    set: stored,
    steps: [
      S('from disk', r => r.handleDeleteFolder(`${N}/f`)),
      S('cancelled', r => r.handleDeleteFolder(`${N}/f`)),
      S('a bare yes', r => r.handleDeleteFolder(`${N}/g`)),
      S('a bare no', r => r.handleDeleteFolder(`${N}/g`)),
      S('forget only', r => r.handleDeleteFolder(`${N}/f`)),
      S('forget again, nothing left in the cache', r => r.handleDeleteFolder(`${N}/f`)),
    ],
  },
  {
    name: 'delete a folder: refused, refused silently, thrown, cache unreadable, no notes folder, window.confirm',
    confirms: null,
    set: () => {
      stored();
      answers['confirm'] = [true, true, true, true, false, true];
      answers['deleteDirectory'] = [{ success: false, error: 'EPERM' }, { success: false }, { throws: new Error('bridge') }, { success: true }];
      localStorage.setItem(`mnemo:notes_order:${N}`, '[bad');
    },
    steps: [
      S('refused', r => r.handleDeleteFolder(`${N}/f`)),
      S('refused silently', r => r.handleDeleteFolder(`${N}/f`)),
      S('thrown', r => r.handleDeleteFolder(`${N}/f`)),
      S('deleted, corrupt order', r => r.handleDeleteFolder(`${N}/g`)),
      S('declined', r => r.handleDeleteFolder(`${N}/g`)),
      P('no notes folder', { notesDir: null }),
      S('deleted, no folder', r => r.handleDeleteFolder('loose')),
    ],
  },
  {
    name: 'delete a folder: forget only with an unreadable cache, and with no notes folder',
    confirms: [{ confirmed: true, deleteFromDisk: false }],
    set: () => { files[`${N}/.notes_vectors.json`] = '{x'; },
    steps: [
      S('cache not JSON', r => r.handleDeleteFolder(`${N}/f`)),
      S('cache refused', (r) => { files[`${N}/.notes_vectors.json`] = { success: false }; return r.handleDeleteFolder(`${N}/f`); }),
      P('no notes folder', { notesDir: null }),
      S('forget, no folder', r => r.handleDeleteFolder('loose')),
    ],
  },
  {
    name: 'import: a folder with notes, wrapped files, skipped ones, failures',
    set: () => {
      fs = {
        'D:/src': [['note.md', false], ['data.json', false], ['pic.png', false], ['Node_Modules', true], ['sub', true], ['bad.md', false], ['noext', false], ['list.csv', false], ['gone', true]],
        'D:/src/sub': [['deep.txt', false], ['clip.png', false], ['broken', true], ['x.yaml', false]],
        'D:/src/sub/broken': [['ok.md', false]],
      };
      files = {
        'D:/src/note.md': '# note', 'D:/src/data.json': '{"a":1}', 'D:/src/list.csv': 'a,b',
        'D:/src/sub/deep.txt': 'deep', 'D:/src/sub/x.yaml': 'k: ```v```',
        'D:/src/bad.md': { success: false, error: 'EACCES' }, 'D:/src/sub/broken/ok.md': { success: true },
      };
      answers[`mkdir:${N}/sub/broken`] = [{ success: false }];
      answers[`writeFile:${N}/sub/deep.txt`] = [{ success: false }];
      answers['readDir:D:/src/gone'] = [{ success: true }];
    },
    steps: [S('import', r => r.handleImportFolder())],
  },
  {
    name: 'import: cancelled, nothing skipped, thrown, no notes folder',
    set: () => {
      answers['selectFolder'] = ['', 'E:/clean', { throws: new Error('dialog') }];
      fs = { 'E:/clean': [['one.md', false]] };
      files = { 'E:/clean/one.md': 'one' };
    },
    steps: [
      S('cancelled', r => r.handleImportFolder()),
      S('imported', r => r.handleImportFolder()),
      S('thrown', r => r.handleImportFolder()),
      P('no notes folder', { notesDir: null }),
      S('no folder', r => r.handleImportFolder()),
    ],
  },
  {
    name: 'identities follow their inputs',
    steps: [
      P('new subFolderFiles', { subFolderFiles: { [`${N}/z`]: [] } }),
      P('new refreshDir', { refreshDir: async (path: string, sub?: boolean) => { rec('refreshDir#2', path, sub ?? null); } }),
      P('new t', { t: (k: string) => `T:${k}` }),
      P('new notify', { notify: (kind: 'error' | 'info', msg: string) => { rec('notify#2', kind, msg); } }),
      P('new setLoading', { setLoading: (v) => { rec('setLoading#2', plain(v)); } }),
      P('new showConfirm', { showConfirm: async () => true }),
      P('new setExpandedFolders', { setExpandedFolders: () => { rec('setExpandedFolders#2'); } }),
      P('new setSubFolderFiles', { setSubFolderFiles: () => { rec('setSubFolderFiles#2'); } }),
      P('new setFileContents', { setFileContents: () => { rec('setFileContents#2'); } }),
    ],
  },
];

// ── Playing ───────────────────────────────────────────────────────────────────
async function flush(): Promise<void> {
  for (let i = 0; i < 80; i++) await Promise.resolve();
}

function changedFns(r: Api, prev: Record<string, unknown> | null): { changed: string[]; fns: Record<string, unknown> } {
  const fns: Record<string, unknown> = { ...r };
  return { changed: prev ? Object.keys(fns).filter(k => fns[k] !== prev[k]) : [], fns };
}

async function play(s: Scenario): Promise<unknown> {
  j.length = 0;
  answers = {};
  fs = {};
  files = {};
  localStorage.clear();
  (window.mnemo as unknown as Record<string, unknown>)['dialog'] = bridge();
  s.set?.();
  const props = makeProps(s.confirms === undefined ? [true] : s.confirms === null ? null : [...s.confirms]);
  vi.spyOn(window, 'confirm').mockImplementation((msg?: string) => {
    rec('window.confirm', msg);
    const list = answers['confirm'] ?? [true];
    return (list.length > 1 ? list.shift() : list[0]) as boolean;
  });

  const out: unknown[] = [];
  let prev: Record<string, unknown> | null = null;
  const hook = renderHook(() => useNotesOperations({ ...props }));
  const take = (label: string, value?: unknown) => {
    const snap = changedFns(hook.result.current, prev);
    prev = snap.fns;
    out.push({ step: label, ...(value === undefined ? {} : { value: plain(value) }), changed: snap.changed, journal: j.splice(0) });
  };
  take('mount');
  for (const step of s.steps) {
    let value: unknown;
    if ('props' in step) {
      Object.assign(props, step.props);
      hook.rerender();
    } else {
      const current = hook.result.current;
      await act(async () => {
        value = await step.run(current);
        await flush();
      });
    }
    take(step.label, value);
  }
  hook.unmount();
  out.push({ step: 'teardown', journal: j.splice(0) });
  vi.restoreAllMocks();
  return out;
}

const GOLDEN = join(__dirname, 'useNotesOperations.useNotesOperations.golden.json');
let savedDialog: unknown;

describe('useNotesOperations, pinned (golden)', () => {
  beforeEach(() => { savedDialog = (window.mnemo as unknown as Record<string, unknown>)['dialog']; });
  afterEach(() => {
    vi.restoreAllMocks();
    (window.mnemo as unknown as Record<string, unknown>)['dialog'] = savedDialog;
  });

  it('every scripted operation does exactly what it did before the split', async () => {
    const record = await playTwice(SCENARIOS, async (s) => {
      vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { rec('console.error', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { rec('console.warn', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : String(x)))); });
      const store = window.localStorage;
      const setItem = store.setItem.bind(store);
      vi.spyOn(store, 'setItem').mockImplementation((k: string, v: string) => { rec('localStorage.setItem', k, v); setItem(k, v); });
      const dispatch = window.dispatchEvent.bind(window);
      vi.spyOn(window, 'dispatchEvent').mockImplementation((e: Event) => {
        rec('window.dispatchEvent', e.type, plain((e as CustomEvent).detail ?? null));
        return dispatch(e);
      });
      return play(s);
    });
    checkGolden(GOLDEN, record);
  }, 120_000);
});
