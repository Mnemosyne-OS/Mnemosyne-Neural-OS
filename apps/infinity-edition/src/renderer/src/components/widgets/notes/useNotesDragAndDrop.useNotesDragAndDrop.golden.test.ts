// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useNotesDragAndDrop, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario mounts the hook with recording props, scripts DragEvents with
 * a fake `dataTransfer` (types, payloads, a bounding box, a pointer height) and
 * a scripted `dialog.rename`, and records after every step: the state the hook
 * exposes, which returned functions changed identity, and the ordered journal
 * (preventDefault / stopPropagation, every dataTransfer read and write,
 * dropEffect and effectAllowed, bridge calls, setter calls with the state
 * they produce, localStorage writes, console lines, refreshes, detached-note
 * announcements, document listener churn).
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { join } from 'node:path';
import { checkGolden, playTwice, plain } from '../../../testing/goldenKit';
import type { NoteFile, NoteTab } from './NotesAppTypes';

type Answer = unknown | { throws: unknown };

const h = vi.hoisted(() => ({
  j: [] as unknown[][],
  answers: {} as Record<string, unknown[]>,
}));
const rec = (...e: unknown[]) => { h.j.push(e); };

vi.mock('./detachedNotes', () => ({
  announceNoteRenamed: (from: string, to: string) => { h.j.push(['announceNoteRenamed', from, to]); },
}));

import { useNotesDragAndDrop, NOTES_DRAG_MIME } from './useNotesDragAndDrop';

function answer(channel: string): Promise<unknown> {
  const list = h.answers[channel] ?? [{ success: true }];
  const a = (list.length > 1 ? list.shift() : list[0]) as Answer;
  if (a && typeof a === 'object' && 'throws' in a) return Promise.reject((a as { throws: unknown }).throws);
  return Promise.resolve(a);
}

// ── The script ────────────────────────────────────────────────────────────────
const N = 'C:/ws/notes';
const folder = (path: string): NoteFile => ({ name: path.split('/').pop() ?? '', path, isDirectory: true });
const note = (path: string): NoteFile => ({ name: path.split('/').pop() ?? '', path, isDirectory: false });

const TABS: NoteTab[] = [
  { id: `${N}/a/x.md`, path: `${N}/a/x.md`, title: 'x', type: 'note' } as NoteTab,
  { id: `${N}/a`, title: 'a', type: 'note' } as NoteTab,
  { id: `${N}/other.md`, path: `${N}/other.md`, title: 'o', type: 'note' } as NoteTab,
  { id: `${N}/a/q.md`, path: 'C:/elsewhere/q.md', title: 'q', type: 'note' } as NoteTab,
];

type Props = Parameters<typeof useNotesDragAndDrop>[0];

function makeProps(): Props {
  return {
    notesDir: N,
    t: (k: string, p?: Record<string, string | number>) => (p ? `${k}(${JSON.stringify(p)})` : k),
    notify: (kind: 'error' | 'info', msg: string) => rec('notify', kind, msg),
    files: [folder(`${N}/a`), folder(`${N}/b`), note(`${N}/one.md`), note(`${N}/two.md`)],
    subFolderFiles: { [`${N}/b`]: [note(`${N}/b/y.md`), note(`${N}/b/z.md`)] },
    refreshDir: async (path: string, sub?: boolean) => { rec('refreshDir', path, sub ?? null); },
    setTabs: (u) => { rec('setTabs', plain(typeof u === 'function' ? u(TABS) : u)); },
    activeLeftTabId: null,
    setActiveLeftTabId: (v) => { rec('setActiveLeftTabId', plain(v)); },
    activeRightTabId: null,
    setActiveRightTabId: (v) => { rec('setActiveRightTabId', plain(v)); },
    multiSelectedPaths: new Set<string>(),
    setMultiSelectedPaths: (v) => { rec('setMultiSelectedPaths', plain(typeof v === 'function' ? v(new Set()) : v)); },
  };
}

interface DragOpts { types?: string[]; data?: Record<string, string>; top?: number; height?: number; y?: number }

/** A DragEvent with exactly the surface the hook reads, every touch journaled. */
function drag(o: DragOpts = {}): React.DragEvent {
  const data = { ...(o.data ?? {}) };
  const dt = {
    get types() { return o.types ?? Object.keys(data); },
    getData: (type: string) => { rec('dt.getData', type); return data[type] ?? ''; },
    setData: (type: string, value: string) => { rec('dt.setData', type, value); data[type] = value; },
    set effectAllowed(v: string) { rec('dt.effectAllowed', v); },
    set dropEffect(v: string) { rec('dt.dropEffect', v); },
  };
  return {
    preventDefault: () => rec('preventDefault'),
    stopPropagation: () => rec('stopPropagation'),
    dataTransfer: dt,
    currentTarget: { getBoundingClientRect: () => { rec('getBoundingClientRect'); return { top: o.top ?? 100, height: o.height ?? 20 }; } },
    clientY: o.y ?? 110,
  } as unknown as React.DragEvent;
}
const payload = (paths: unknown) => ({ data: { [NOTES_DRAG_MIME]: JSON.stringify(paths) } });

type Api = ReturnType<typeof useNotesDragAndDrop>;
type Step =
  | { label: string; run: (r: Api, p: Props) => unknown }
  | { label: string; props: Partial<Props> };
interface Scenario {
  name: string;
  set?: (p: Props) => void;
  steps: Step[];
}
const S = (label: string, run: (r: Api, p: Props) => unknown): Step => ({ label, run });
const P = (label: string, props: Partial<Props>): Step => ({ label, props });
const dragEnd: Step = S('dragend', () => { document.dispatchEvent(new Event('dragend')); });

const SCENARIOS: Scenario[] = [
  {
    name: 'drag start: one note, a selection, then dragend clears it',
    steps: [
      S('start x', r => r.handleDragStart(drag(), `${N}/a/x.md`)),
      P('select two', { multiSelectedPaths: new Set([`${N}/a/x.md`, `${N}/b/y.md`]) }),
      S('start x, selected', r => r.handleDragStart(drag(), `${N}/a/x.md`)),
      S('start z, not selected', r => r.handleDragStart(drag(), `${N}/b/z.md`)),
      dragEnd,
      S('over after dragend', r => r.handleDragOver(drag(), folder(`${N}/b`))),
      S('drop after dragend, nothing carried', r => r.handleDrop(drag({ types: ['text/plain'], data: { 'text/plain': 'x' } }), folder(`${N}/b`))),
    ],
  },
  {
    name: 'drag over: every refusal and every position',
    steps: [
      S('over, no drag', r => r.handleDragOver(drag(), folder(`${N}/b`))),
      S('start x', r => r.handleDragStart(drag(), `${N}/a/x.md`)),
      S('over itself', r => r.handleDragOver(drag(), note(`${N}/a/x.md`))),
      S('folder top quarter', r => r.handleDragOver(drag({ y: 102 }), folder(`${N}/b`))),
      S('same again', r => r.handleDragOver(drag({ y: 102 }), folder(`${N}/b`))),
      S('folder bottom quarter', r => r.handleDragOver(drag({ y: 118 }), folder(`${N}/b`))),
      S('folder middle', r => r.handleDragOver(drag({ y: 110 }), folder(`${N}/b`))),
      S('folder edge 25 %', r => r.handleDragOver(drag({ y: 105 }), folder(`${N}/b`))),
      S('folder edge 75 %', r => r.handleDragOver(drag({ y: 115 }), folder(`${N}/b`))),
      S('note top half', r => r.handleDragOver(drag({ y: 109 }), note(`${N}/b/y.md`))),
      S('note bottom half', r => r.handleDragOver(drag({ y: 110 }), note(`${N}/b/y.md`))),
      S('override inside', r => r.handleDragOver(drag(), note(`${N}/b/y.md`), 'inside')),
      S('override before, another row', r => r.handleDragOver(drag(), note(`${N}/b/z.md`), 'before')),
      S('start folder a', r => r.handleDragStart(drag(), `${N}/a`)),
      S('over a folder inside a', r => r.handleDragOver(drag(), folder(`${N}/a/sub`))),
      S('over a note inside a', r => r.handleDragOver(drag(), note(`${N}/a/n.md`))),
      P('select a and b', { multiSelectedPaths: new Set([`${N}/a`, `${N}/b`]) }),
      S('over b, both selected', r => r.handleDragOver(drag(), folder(`${N}/b`))),
      S('over one.md, only a selected', r => r.handleDragOver(drag(), note(`${N}/one.md`))),
      S('reset the reorder', (r) => { r.setDragOverReorder(null); }),
    ],
  },
  {
    name: 'drop: a folder with open notes inside, into another folder',
    set: (p) => {
      p.activeLeftTabId = `${N}/a/x.md`;
      p.activeRightTabId = `${N}/other.md`;
      localStorage.setItem(`mnemo:notes_order:${N}`, JSON.stringify(['b', 'a', 'one.md']));
    },
    steps: [
      S('start a', r => r.handleDragStart(drag(), `${N}/a`)),
      S('drop inside b', r => r.handleDrop(drag(payload([`${N}/a`])), folder(`${N}/b`), 'inside')),
      P('a moved, right tab inside it', { activeLeftTabId: null, activeRightTabId: `${N}/a` }),
      S('drop a again into b, via the drag in flight', r => r.handleDrop(drag({ types: [NOTES_DRAG_MIME], data: { [NOTES_DRAG_MIME]: '' } }), folder(`${N}/b`), 'inside')),
      S('start a, then drop into b', async (r) => { r.handleDragStart(drag(), `${N}/a`); }),
      S('drop on b itself as a note row', r => r.handleDrop(drag(payload([`${N}/a`])), note(`${N}/b`), 'inside')),
      S('move a into c, the right tab follows', r => r.moveInto(`${N}/a`, `${N}/c`)),
    ],
  },
  {
    name: 'drop: reorders before and after, with saved, corrupt and missing orders',
    set: () => {
      localStorage.setItem(`mnemo:notes_order:${N}/b`, JSON.stringify(['z.md', 'y.md']));
      localStorage.setItem(`mnemo:notes_order:${N}/a`, '{not json');
    },
    steps: [
      S('start x', r => r.handleDragStart(drag(), `${N}/a/x.md`)),
      S('over y, top half', r => r.handleDragOver(drag({ y: 101 }), note(`${N}/b/y.md`))),
      S('drop on y, position from the hover', r => r.handleDrop(drag(payload([`${N}/a/x.md`])), note(`${N}/b/y.md`))),
      S('drop after z', r => r.handleDrop(drag(payload([`${N}/a/w.md`])), note(`${N}/b/z.md`), 'after')),
      S('drop after a name not in the order', r => r.handleDrop(drag(payload([`${N}/a/v.md`])), note(`${N}/b/ghost.md`), 'after')),
      S('corrupt the order of b', () => { localStorage.setItem(`mnemo:notes_order:${N}/b`, '[broken'); }),
      S('drop before y, order rebuilt from the listing', r => r.handleDrop(drag(payload([`${N}/a/u.md`])), note(`${N}/b/y.md`), 'before')),
      S('drop at the root, order rebuilt from the files', r => r.handleDrop(drag(payload([`${N}/b/y.md`])), note(`${N}/one.md`), 'after')),
      S('drop into an unlisted folder', r => r.handleDrop(drag(payload([`${N}/b/z.md`])), note(`${N}/c/k.md`), 'before')),
      S('drop a note where it already is', r => r.handleDrop(drag(payload([`${N}/b/y.md`, `${N}/a/t.md`])), note(`${N}/b/z.md`), 'before')),
      S('drop with no position and no hover', r => r.handleDrop(drag(payload([`${N}/a/s.md`])), folder(`${N}/b`))),
    ],
  },
  {
    name: 'drop: OS files, foreign text, unreadable payloads, refused moves, a folder into itself',
    set: () => { h.answers['rename'] = [{ success: false, error: 'EEXIST' }, { success: false }, { success: true }]; },
    steps: [
      S('OS files', r => r.handleDrop(drag({ types: ['Files', NOTES_DRAG_MIME], data: { [NOTES_DRAG_MIME]: '["x"]' } }), folder(`${N}/b`), 'inside')),
      S('foreign text, no drag', r => r.handleDrop(drag({ types: ['text/plain'], data: { 'text/plain': '["C:/x.md"]' } }), folder(`${N}/b`), 'inside')),
      S('start x', r => r.handleDragStart(drag(), `${N}/a/x.md`)),
      S('garbage payload', r => r.handleDrop(drag({ data: { [NOTES_DRAG_MIME]: '{oops' } }), folder(`${N}/b`), 'inside')),
      S('start x again', r => r.handleDragStart(drag(), `${N}/a/x.md`)),
      S('payload not a list of paths', r => r.handleDrop(drag(payload(['ok', 3])), folder(`${N}/b`), 'inside')),
      S('empty path in the payload, nothing in flight', r => r.handleDrop(drag(payload(['', 'x'])), folder(`${N}/b`), 'inside')),
      S('a folder into its own child', r => r.handleDrop(drag(payload([`${N}/a`, `${N}/a/sub`])), folder(`${N}/a/sub`), 'inside')),
      P('no notes folder', { notesDir: null }),
      S('dropped, no refresh', r => r.handleDrop(drag(payload([`${N}/a/x.md`])), folder(`${N}/b`), 'inside')),
    ],
  },
  {
    name: 'root: drag over and drop',
    set: () => { h.answers['rename'] = [{ success: true }, { success: false, error: 'LOCKED' }, { success: true }]; },
    steps: [
      S('over root, no drag', r => r.handleDragOverRoot(drag())),
      S('start a root note', r => r.handleDragStart(drag(), `${N}/one.md`)),
      S('over root, already there', r => r.handleDragOverRoot(drag())),
      S('start x', r => r.handleDragStart(drag(), `${N}/a/x.md`)),
      S('over root', r => r.handleDragOverRoot(drag())),
      S('leave root', (r) => { r.setDragOverRoot(false); }),
      S('drop on root', r => r.handleDropRoot(drag(payload([`${N}/a/x.md`, `${N}/one.md`, `${N}/b/y.md`, `${N}/a/w.md`])))),
      S('drop nothing on root', r => r.handleDropRoot(drag({ types: ['Files'] }))),
      P('no notes folder', { notesDir: null }),
      S('drop on root, no folder', r => r.handleDropRoot(drag(payload([`${N}/a/x.md`])))),
    ],
  },
  {
    name: 'moveInto: normalised, same folder, refused, moved, from a bare name',
    set: () => { h.answers['rename'] = [{ success: false, error: 'BUSY' }, { success: true }]; },
    steps: [
      S('same folder, other case', r => r.moveInto('C:\\ws\\notes\\a\\x.md', 'c:/WS/notes/a/')),
      S('refused', r => r.moveInto(`${N}/a/x.md`, `${N}/b`)),
      S('moved, backslashes and slashes', r => r.moveInto('C:\\ws\\notes\\a\\x.md', 'C:\\ws\\notes\\b\\\\')),
      S('moved to the root', r => r.moveInto(`${N}/a/x.md`, N)),
      S('a bare name', r => r.moveInto('loose.md', `${N}/b`)),
    ],
  },
  {
    name: 'identities follow their inputs',
    steps: [
      P('new refreshDir', { refreshDir: async (path: string, sub?: boolean) => { rec('refreshDir#2', path, sub ?? null); } }),
      P('new files', { files: [note(`${N}/one.md`)] }),
      P('new tabs setter', { setTabs: (u) => { rec('setTabs#2', plain(typeof u === 'function' ? u(TABS) : u)); } }),
      P('new t', { t: (k: string) => `T:${k}` }),
      P('new left id', { activeLeftTabId: 'L' }),
      S('hover', r => r.handleDragOver(drag(), folder(`${N}/b`), 'inside')),
    ],
  },
];

// ── Playing ───────────────────────────────────────────────────────────────────
async function flush(): Promise<void> {
  for (let i = 0; i < 40; i++) await Promise.resolve();
}

function snapshot(r: Api, prev: Record<string, unknown> | null): { state: unknown; changed: string[]; fns: Record<string, unknown> } {
  const fns: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) if (typeof v === 'function') fns[k] = v;
  const changed = prev ? Object.keys(fns).filter(k => fns[k] !== prev[k]) : [];
  return { state: plain(r), changed, fns };
}

async function play(s: Scenario): Promise<unknown> {
  h.j.length = 0;
  h.answers = {};
  localStorage.clear();
  (window.mnemo as unknown as Record<string, unknown>)['dialog'] = {
    rename: (from: string, to: string) => { rec('dialog.rename', from, to); return answer('rename'); },
  };
  const props = makeProps();
  s.set?.(props);

  const out: unknown[] = [];
  let prev: Record<string, unknown> | null = null;
  const hook = renderHook(() => useNotesDragAndDrop({ ...props }));
  await act(async () => { await flush(); });
  const take = (label: string) => {
    const snap = snapshot(hook.result.current, prev);
    prev = snap.fns;
    out.push({ step: label, state: snap.state, changed: snap.changed, journal: h.j.splice(0) });
  };
  take('mount');
  for (const step of s.steps) {
    if ('props' in step) {
      Object.assign(props, step.props);
      hook.rerender();
    } else {
      const current = hook.result.current;
      await act(async () => {
        const value = await step.run(current, props);
        if (value !== undefined) out.push({ step: `${step.label} → returned`, value: plain(value) });
        await flush();
      });
    }
    take(step.label);
  }
  hook.unmount();
  await act(async () => { await flush(); });
  out.push({ step: 'teardown', journal: h.j.splice(0) });
  vi.restoreAllMocks();
  return out;
}

const GOLDEN = join(__dirname, 'useNotesDragAndDrop.useNotesDragAndDrop.golden.json');
let savedDialog: unknown;

describe('useNotesDragAndDrop, pinned (golden)', () => {
  beforeEach(() => { savedDialog = (window.mnemo as unknown as Record<string, unknown>)['dialog']; });
  afterEach(() => {
    vi.restoreAllMocks();
    (window.mnemo as unknown as Record<string, unknown>)['dialog'] = savedDialog;
  });

  it('every scripted gesture does exactly what it did before the split', async () => {
    const record = await playTwice(SCENARIOS, async (s) => {
      vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { rec('console.error', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { rec('console.warn', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      const store = window.localStorage;
      const setItem = store.setItem.bind(store);
      vi.spyOn(store, 'setItem').mockImplementation((k: string, v: string) => { rec('localStorage.setItem', k, v); setItem(k, v); });
      const add = document.addEventListener.bind(document);
      const remove = document.removeEventListener.bind(document);
      vi.spyOn(document, 'addEventListener').mockImplementation(((type: string, fn: EventListener, o?: unknown) => {
        if (type === 'dragend') rec('document.addEventListener', type);
        add(type, fn, o as AddEventListenerOptions);
      }) as typeof document.addEventListener);
      vi.spyOn(document, 'removeEventListener').mockImplementation(((type: string, fn: EventListener, o?: unknown) => {
        if (type === 'dragend') rec('document.removeEventListener', type);
        remove(type, fn, o as EventListenerOptions);
      }) as typeof document.removeEventListener);
      return play(s);
    });
    checkGolden(GOLDEN, record);
  }, 120_000);
});
