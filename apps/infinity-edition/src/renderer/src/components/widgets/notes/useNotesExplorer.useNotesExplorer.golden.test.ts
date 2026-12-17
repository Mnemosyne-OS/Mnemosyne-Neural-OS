// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useNotesExplorer, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario mounts the hook on a scripted disk (`window.mnemo.dialog`,
 * `vault.getConfig`, `docwatch.onEvent`), plays its steps (presses, DocWatch
 * waves, meta-change events, timer ticks, held answers released late, an
 * unmount) and records, after every step: the state the hook exposes, which
 * returned functions changed identity, and the journal of every side effect in
 * order (each bridge call with its arguments, localStorage writes, console
 * lines, listener churn, what is handed to useNotesOperations).
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { join } from 'node:path';
import { checkGolden, playTwice, plain } from '../../../testing/goldenKit';

type Answer = unknown | { throws: unknown } | 'hold';

const h = vi.hoisted(() => ({
  j: [] as unknown[][],
  /** Scripted answers per channel; the last one repeats. Absent = the disk answers. */
  answers: {} as Record<string, unknown[]>,
  /** Answers held back until a step releases them, per channel. */
  held: {} as Record<string, Array<() => void>>,
  /** dir → its entries: [name, isDirectory]. */
  fs: {} as Record<string, Array<[string, boolean, string?]>>,
  /** file → content; a missing file is refused, `{ throws }` throws, `{ noContent }` answers without content. */
  files: {} as Record<string, unknown>,
  lastOps: null as Record<string, unknown> | null,
  ops: {
    deleteNote: () => Promise.resolve(false),
    handleRenameConfirm: () => Promise.resolve(null),
    handleDeleteFolder: () => Promise.resolve(false),
    handleImportFolder: () => Promise.resolve(),
  },
  t: (k: string, p?: Record<string, string | number>) => (p ? `${k}(${JSON.stringify(p)})` : k),
}));
const rec = (...e: unknown[]) => { h.j.push(e); };

vi.mock('../../../i18n/useI18n', () => ({ useI18n: () => ({ t: h.t }) }));
vi.mock('./useNotesOperations', () => ({
  useNotesOperations: (p: Record<string, unknown>) => {
    const prev = h.lastOps;
    const changed = Object.keys(p).filter(k => !prev || prev[k] !== p[k]);
    if (changed.length > 0) {
      h.j.push(['useNotesOperations', changed, { notesDir: p['notesDir'], subFolders: Object.keys(p['subFolderFiles'] as object) }]);
    }
    h.lastOps = { ...p };
    return h.ops;
  },
}));

/** Answers one call: the script first (a value, a throw, or held), else the fallback. */
function answer(channel: string, fallback: () => unknown): Promise<unknown> {
  const list = h.answers[channel];
  const a = (!list || list.length === 0 ? fallback() : list.length > 1 ? list.shift() : list[0]) as Answer;
  if (a === 'hold') {
    return new Promise((resolve, reject) => {
      (h.held[channel] ??= []).push(() => {
        const r = h.answers[`${channel}:released`]?.shift();
        const next = (r === undefined ? fallback() : r) as Answer;
        if (next && typeof next === 'object' && 'throws' in next) reject((next as { throws: unknown }).throws);
        else resolve(next);
      });
    });
  }
  if (a && typeof a === 'object' && 'throws' in a) return Promise.reject((a as { throws: unknown }).throws);
  return Promise.resolve(a);
}

function listing(path: string): unknown {
  const entries = h.fs[path];
  if (!entries) return { success: false, error: 'ENOENT' };
  return { success: true, files: entries.map(([name, isDirectory, abs]) => ({ name, path: abs ?? `${path}/${name}`, isDirectory })) };
}

function content(path: string): unknown {
  const c = h.files[path];
  if (c === undefined) return { success: false, error: 'ENOENT' };
  if (c && typeof c === 'object' && 'throws' in c) return c;
  if (c && typeof c === 'object' && 'noContent' in c) return { success: true };
  return { success: true, content: c };
}

let docwatchListener: ((e: { filePath?: string }) => void) | null = null;

function bridge(): Record<string, unknown> {
  return {
    dialog: {
      readDir: (path: string) => { rec('dialog.readDir', path); return answer(`readDir:${path}`, () => listing(path)); },
      readFile: (path: string) => { rec('dialog.readFile', path); return answer(`readFile:${path}`, () => content(path)); },
      mkdir: (path: string) => { rec('dialog.mkdir', path); return answer('mkdir', () => ({ success: true })); },
      writeFile: (path: string, body: string) => { rec('dialog.writeFile', path, body); return answer('writeFile', () => ({ success: true })); },
    },
    vault: {
      getConfig: () => { rec('vault.getConfig'); return answer('getConfig', () => ({ rootPath: 'C:\\vault' })); },
    },
    docwatch: {
      onEvent: (fn: (e: { filePath?: string }) => void) => {
        rec('docwatch.subscribe');
        if (h.answers['docwatch:throws']) throw new Error('docwatch gone');
        docwatchListener = fn;
        if (h.answers['docwatch:noStop']) return undefined;
        return () => { rec('docwatch.unsubscribe'); docwatchListener = null; };
      },
    },
  };
}

// ── The script ────────────────────────────────────────────────────────────────
const N = 'C:/vault/notes';

function smallTree(): void {
  h.fs = {
    [N]: [['b', true], ['a', true], ['two.md', false], ['one.md', false], ['data.json', false], ['node_modules', true], ['hidden.md', false], ['readme.txt', false]],
    // `N/a` lists `N/b` again, as a folder: the crawl must visit it once.
    [`${N}/a`]: [['a1.md', false], ['deep', true], ['b', true, `${N}/b`]],
    [`${N}/a/deep`]: [['d.md', false]],
    [`${N}/b`]: [['b1.md', false], ['broken', true], ['skip.json', false]],
  };
  h.files = {
    [`${N}/one.md`]: '# one',
    [`${N}/two.md`]: { noContent: true },
    [`${N}/hidden.md`]: '# hidden',
    [`${N}/a/a1.md`]: '# a1',
    [`${N}/a/deep/d.md`]: { throws: new Error('locked') },
    [`${N}/b/b1.md`]: '# b1',
  };
}

type Step =
  | { label: string; run: (r: Api) => unknown }
  | { label: string; unmount: true };
interface Scenario {
  name: string;
  set?: () => void;
  steps: Step[];
}
type Api = ReturnType<typeof useNotesExplorer>;
const S = (label: string, run: (r: Api) => unknown): Step => ({ label, run });
const release = (channel: string): Step => S(`release ${channel}`, () => { h.held[channel]?.shift()?.(); });
const tick = (ms: number): Step => S(`tick ${ms}`, () => { vi.advanceTimersByTime(ms); });
const UNMOUNT: Step = { label: 'unmount', unmount: true };
const watch = (filePath?: string): Step => S(`docwatch ${filePath ?? '(no path)'}`, () => { docwatchListener?.(filePath === undefined ? {} : { filePath }); });
const metaChange: Step = S('meta change', () => { window.dispatchEvent(new Event('mnemo-notes-meta-change')); });

const SCENARIOS: Scenario[] = [
  {
    name: 'mount: a tree, the crawl, folders opened and revealed',
    set: smallTree,
    steps: [
      tick(250),
      S('open a', r => r.toggleFolder(`${N}/a`)),
      S('close a', r => r.toggleFolder(`${N}/a`)),
      S('refresh a missing sub-folder', r => r.refreshDir(`${N}/missing`, true)),
      S('refresh a sub-folder', r => r.refreshDir(`${N}/a`, true)),
      S('reveal a deep note', r => r.revealPath(`${N}/a/deep/d.md`)),
      S('reveal it again', r => r.revealPath(`${N}/a/deep/d.md`)),
      S('reveal nothing', r => r.revealPath('')),
      S('reveal a root note', r => r.revealPath(`${N}/one.md`)),
      S('reveal outside, backslashes', r => r.revealPath('C:\\other\\x\\y.md')),
      S('reveal fifteen levels down', r => r.revealPath(`${N}/${Array.from({ length: 15 }, (_, i) => `l${i}`).join('/')}/z.md`)),
      metaChange,
      S('crawl a, no seed', r => r.crawlFolderDeep(`${N}/a`)),
      S('crawl a missing folder', r => r.crawlFolderDeep(`${N}/missing`)),
    ],
  },
  {
    name: 'mount: no vault configured',
    set: () => { smallTree(); h.answers['getConfig'] = [{}]; },
    steps: [
      S('new note, no folder', r => r.createNewNote()),
      S('new folder, no folder', r => r.createNewFolder()),
      S('restore, no folder', (r) => { r.restoreDeindexed(); }),
      metaChange,
      S('reveal with no notes folder', r => r.revealPath(`${N}/a/x.md`)),
      S('new note in a', r => r.createNewNote(`${N}/a`)),
    ],
  },
  { name: 'mount: no config at all', set: () => { smallTree(); h.answers['getConfig'] = [null]; }, steps: [S('look', () => {})] },
  { name: 'mount: the config throws', set: () => { smallTree(); h.answers['getConfig'] = [{ throws: new Error('vault gone') }]; }, steps: [S('look', () => {})] },
  {
    name: 'mount: the notes listing refused, empty, thrown, thrown raw, then read',
    set: () => {
      smallTree();
      h.answers[`readDir:${N}`] = [{ success: false, error: 'EACCES' }, { success: true }, { throws: new Error('bridge') }, { throws: 'raw' }, listing(N)];
    },
    steps: [
      S('refresh', r => r.refreshDir(N)), S('refresh', r => r.refreshDir(N)), S('refresh', r => r.refreshDir(N)),
      S('refresh', r => r.refreshDir(N)),
      S('sub-folder throws', (r) => { h.answers[`readDir:${N}/a`] = [{ throws: new Error('sub') }]; return r.refreshDir(`${N}/a`, true); }),
    ],
  },
  {
    name: 'deindexed entries hidden, then restored',
    set: () => { smallTree(); localStorage.setItem('mnemo:notes_deindexed_files', JSON.stringify([`${N}/hidden.md`, `${N}/a`])); },
    steps: [tick(250), S('restore', (r) => { r.restoreDeindexed(); }), tick(250)],
  },
  {
    name: 'docwatch: a wave coalesced, then one more, then closed with a wave pending',
    set: smallTree,
    steps: [
      watch(), watch('D:/elsewhere/x.md'), watch('C:\\vault\\notes\\a\\x.md'), watch(`${N}/one.md`), watch(`${N}/a/y.md`),
      tick(400),
      watch(`${N}/b/z.md`), tick(400),
      watch(`${N}/a/w.md`), UNMOUNT, tick(400),
    ],
  },
  { name: 'docwatch: the subscription throws', set: () => { smallTree(); h.answers['docwatch:throws'] = [true]; }, steps: [S('look', () => {})] },
  { name: 'docwatch: no stop handed back', set: () => { smallTree(); h.answers['docwatch:noStop'] = [true]; }, steps: [watch(`${N}/one.md`), tick(400)] },
  {
    name: 'create notes and folders: answered, refused, thrown',
    set: () => {
      smallTree();
      h.answers['writeFile'] = [{ success: true }, { success: true }, { success: true }, { success: false, error: 'EEXIST' }, { throws: new Error('disk') }];
      h.answers['mkdir'] = [{ success: true }, { success: true }, { success: true }, { success: true }, { success: false }, { throws: new Error('disk') }];
      localStorage.setItem(`mnemo:notes_order:${N}/a`, JSON.stringify(['a1.md']));
    },
    steps: [
      S('new note', r => r.createNewNote()),
      tick(1000),
      S('new note in a, template 1', r => r.createNewNote(`${N}/a`, 1)),
      S('new note, unknown template, same second', r => r.createNewNote(`${N}/a`, 99)),
      S('new note refused', r => r.createNewNote()),
      S('new note thrown', r => r.createNewNote()),
      S('new folder', r => r.createNewFolder()),
      S('new folder in a', r => r.createNewFolder(`${N}/a`)),
      S('new folder in a, same second', r => r.createNewFolder(`${N}/a`)),
      S('new folder refused', r => r.createNewFolder()),
      S('new folder thrown', r => r.createNewFolder()),
    ],
  },
  {
    name: 'unmounted while the crawl lists a folder',
    set: () => { smallTree(); h.answers[`readDir:${N}/a`] = ['hold']; },
    steps: [tick(250), UNMOUNT, release(`readDir:${N}/a`)],
  },
  {
    name: 'unmounted while the last folder of the walk is listed',
    set: () => { smallTree(); h.answers[`readDir:${N}/b/broken`] = ['hold']; },
    steps: [tick(250), UNMOUNT, release(`readDir:${N}/b/broken`)],
  },
  {
    name: 'unmounted while the first contents are read',
    set: () => { smallTree(); h.answers[`readFile:${N}/one.md`] = ['hold']; },
    steps: [UNMOUNT, release(`readFile:${N}/one.md`)],
  },
  {
    name: 'unmounted while the crawl reads its contents',
    set: () => { smallTree(); h.answers[`readFile:${N}/a/a1.md`] = ['hold']; },
    steps: [tick(250), UNMOUNT, release(`readFile:${N}/a/a1.md`)],
  },
  {
    name: 'the crawl budget: too many folders, then a crawl that fits',
    set: () => {
      smallTree();
      h.fs[N] = [['big', true], ['one.md', false]];
      h.fs[`${N}/big`] = Array.from({ length: 605 }, (_, i) => [`d${String(i).padStart(3, '0')}`, true] as [string, boolean]);
      for (let i = 0; i < 605; i++) h.fs[`${N}/big/d${String(i).padStart(3, '0')}`] = [];
    },
    steps: [tick(250), S('shrink the tree', () => { h.fs[N] = [['one.md', false]]; }), S('crawl again', r => r.crawlFolderDeep(N))],
  },
  {
    name: 'the content budget: too many notes, seeded and not',
    set: () => {
      smallTree();
      const many: Array<[string, boolean]> = Array.from({ length: 1502 }, (_, i) => [`n${String(i).padStart(4, '0')}.md`, false]);
      h.fs[N] = [['many', true], ['one.md', false]];
      h.fs[`${N}/many`] = many;
      h.fs[`${N}/top`] = many;
      for (const [name] of many) { h.files[`${N}/many/${name}`] = name; h.files[`${N}/top/${name}`] = name; }
    },
    steps: [tick(250), S('crawl a full folder, no seed', r => r.crawlFolderDeep(`${N}/top`))],
  },
];

import { useNotesExplorer } from './useNotesExplorer';

// ── Playing ───────────────────────────────────────────────────────────────────
/** Lets every chained answer land: stops once the journal stays still. */
async function settle(): Promise<void> {
  let last = -1;
  let still = 0;
  for (let i = 0; i < 60_000 && still < 60; i++) {
    await Promise.resolve();
    if (h.j.length === last) still++;
    else { still = 0; last = h.j.length; }
  }
}

function fnv(s: string): string {
  let x = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 0x01000193) >>> 0; }
  return x.toString(16);
}

/** A value too big to read in a diff is kept as its digest. */
function digest(v: unknown): unknown {
  const p = plain(v);
  const s = JSON.stringify(p);
  return s.length > 6000 ? { digest: fnv(s), length: s.length, head: s.slice(0, 600) } : p;
}

function snapshot(r: Api, prev: Record<string, unknown> | null): { state: unknown; changed: string[]; fns: Record<string, unknown> } {
  const fns: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) if (typeof v === 'function') fns[k] = v;
  const changed = prev ? Object.keys(fns).filter(k => fns[k] !== prev[k]) : [];
  return { state: digest(r), changed, fns };
}

const saved: Record<string, unknown> = {};

async function play(s: Scenario): Promise<unknown> {
  vi.setSystemTime(new Date('2026-12-11T09:00:00Z'));
  h.j.length = 0;
  h.answers = {};
  h.held = {};
  h.fs = {};
  h.files = {};
  h.lastOps = null;
  docwatchListener = null;
  localStorage.clear();
  Object.assign(window.mnemo as unknown as Record<string, unknown>, bridge());
  s.set?.();

  const openNote = (p: string) => rec('openNote', p);
  const notify = (kind: string, msg: string) => rec('notify', kind, msg);
  const out: unknown[] = [];
  let prev: Record<string, unknown> | null = null;
  const hook = renderHook(() => useNotesExplorer(openNote, notify));
  await act(async () => { await settle(); });
  let mounted = true;
  const take = (label: string) => {
    const snap = snapshot(hook.result.current, prev);
    prev = snap.fns;
    out.push({ step: label, state: snap.state, changed: snap.changed, journal: digest(h.j.splice(0)) });
  };
  take('mount');
  for (const step of s.steps) {
    if ('unmount' in step) {
      hook.unmount();
      mounted = false;
      await act(async () => { await settle(); });
    } else {
      const current = hook.result.current;
      await act(async () => {
        const value = await step.run(current);
        if (value !== undefined) out.push({ step: `${step.label} → returned`, value: digest(value) });
        await settle();
      });
    }
    if (mounted) take(step.label);
    else out.push({ step: step.label, journal: digest(h.j.splice(0)) });
  }
  if (mounted) hook.unmount();
  await act(async () => { await settle(); });
  out.push({ step: 'teardown', journal: digest(h.j.splice(0)) });
  vi.restoreAllMocks();
  return out;
}

const GOLDEN = join(__dirname, 'useNotesExplorer.useNotesExplorer.golden.json');

describe('useNotesExplorer, pinned (golden)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'], now: new Date('2026-12-11T09:00:00Z') });
    const m = window.mnemo as unknown as Record<string, unknown>;
    for (const k of ['dialog', 'vault', 'docwatch']) saved[k] = m[k];
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    Object.assign(window.mnemo as unknown as Record<string, unknown>, saved);
  });

  it('every scripted session exposes and does exactly what it did before the split', async () => {
    const record = await playTwice(SCENARIOS, async (s) => {
      vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { rec('console.error', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { rec('console.warn', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      const store = window.localStorage;
      const setItem = store.setItem.bind(store);
      const removeItem = store.removeItem.bind(store);
      vi.spyOn(store, 'setItem').mockImplementation((k: string, v: string) => { rec('localStorage.setItem', k, v); setItem(k, v); });
      vi.spyOn(store, 'removeItem').mockImplementation((k: string) => { rec('localStorage.removeItem', k); removeItem(k); });
      const add = window.addEventListener.bind(window);
      const remove = window.removeEventListener.bind(window);
      vi.spyOn(window, 'addEventListener').mockImplementation(((type: string, fn: EventListener, o?: unknown) => {
        if (type === 'mnemo-notes-meta-change') rec('window.addEventListener', type);
        add(type, fn, o as AddEventListenerOptions);
      }) as typeof window.addEventListener);
      vi.spyOn(window, 'removeEventListener').mockImplementation(((type: string, fn: EventListener, o?: unknown) => {
        if (type === 'mnemo-notes-meta-change') rec('window.removeEventListener', type);
        remove(type, fn, o as EventListenerOptions);
      }) as typeof window.removeEventListener);
      return play(s);
    });
    checkGolden(GOLDEN, record);
  }, 300_000);
});
