// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useNotesGraphData, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario mounts the hook on a scripted main (`neural.getTopologyMap`,
 * `neural.onLinksProgress`, `system.idleSeconds`, `dialog.readFile`), plays
 * loads, retries, idle polls, pushed link chunks, backlink scans, root changes,
 * held answers and an unmount, and records after every step: the state the hook
 * exposes, which returned functions changed identity, and the ordered journal
 * (bridge calls with their arguments, console lines).
 *
 * The requester name carries a module counter (`notes#N`); the journal names it
 * by order of appearance so a replay is comparable.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { join } from 'node:path';
import { checkGolden, playTwice, plain } from '../../../testing/goldenKit';
import { useNotesGraphData } from './useNotesGraphData';
import type { NoteFile } from './NotesAppTypes';

type Answer = unknown | { throws: unknown } | 'hold';

const j: unknown[][] = [];
const rec = (...e: unknown[]) => { j.push(e); };
let answers: Record<string, unknown[]> = {};
let held: Record<string, Array<() => void>> = {};
let requesters: string[] = [];
let linksListener: ((e: { links?: unknown[] }) => void) | null = null;

function answer(channel: string, fallback?: () => unknown): Promise<unknown> {
  const list = answers[channel];
  const a = (!list || list.length === 0 ? fallback?.() : list.length > 1 ? list.shift() : list[0]) as Answer;
  if (a === 'hold') {
    return new Promise((resolve, reject) => {
      (held[channel] ??= []).push(() => {
        const next = (answers[`${channel}:released`] ?? [{ success: false }]).shift() as Answer;
        if (next && typeof next === 'object' && 'throws' in next) reject((next as { throws: unknown }).throws);
        else resolve(next);
      });
    });
  }
  if (a && typeof a === 'object' && 'throws' in a) return Promise.reject((a as { throws: unknown }).throws);
  return Promise.resolve(a);
}

function bridge(): Record<string, unknown> {
  return {
    neural: {
      getTopologyMap: (q: Record<string, unknown>) => {
        const r = String(q['requester']);
        if (!requesters.includes(r)) requesters.push(r);
        rec('neural.getTopologyMap', { ...q, requester: `R${requesters.indexOf(r) + 1}` });
        return answer('topo');
      },
      onLinksProgress: (fn: (e: { links?: unknown[] }) => void) => {
        rec('neural.onLinksProgress.subscribe');
        linksListener = fn;
        return () => { rec('neural.onLinksProgress.unsubscribe'); linksListener = null; };
      },
    },
    system: { idleSeconds: () => { rec('system.idleSeconds'); return answer('idle'); } },
    dialog: {
      readFile: (p: string) => { rec('dialog.readFile', p); return answer(`readFile:${p}`, () => answer('readFile')); },
    },
  };
}

// ── The script ────────────────────────────────────────────────────────────────
const N = 'C:/ws/notes';
const TOPO = { success: true, nodes: [{ id: 'n1' }, { id: 'n2' }], links: [{ source: 'n1', target: 'n2' }] };
const note = (name: string): NoteFile => ({ name, path: `${N}/${name}`, isDirectory: false });
const dir = (name: string): NoteFile => ({ name, path: `${N}/${name}`, isDirectory: true });

type Api = ReturnType<typeof useNotesGraphData>;
interface Props { notesDir: string | null | undefined; linked: string[] | undefined }
type Step =
  | { label: string; run: (r: Api) => unknown }
  | { label: string; props: Partial<Props> }
  | { label: string; unmount: true };
interface Scenario { name: string; props?: Partial<Props>; set?: () => void; steps: Step[] }
const S = (label: string, run: (r: Api) => unknown): Step => ({ label, run });
const P = (label: string, props: Partial<Props>): Step => ({ label, props });
const release = (channel: string): Step => S(`release ${channel}`, () => { held[channel]?.shift()?.(); });
const tick = (ms: number): Step => S(`tick ${ms}`, () => { vi.advanceTimersByTime(ms); });
const UNMOUNT: Step = { label: 'unmount', unmount: true };
const load = S('load', r => r.loadSemanticTopology());
const links = (l: unknown[] | undefined): Step => S('links pushed', () => { linksListener?.(l === undefined ? {} : { links: l }); });

const SCENARIOS: Scenario[] = [
  {
    name: 'no roots yet: nothing asked, then the folder arrives',
    props: { notesDir: undefined, linked: undefined },
    steps: [load, P('null folder', { notesDir: null }), load, P('the folder', { notesDir: N }), load],
  },
  {
    name: 'loaded with linked roots, resynced, links streamed',
    props: { notesDir: N, linked: ['D:/linked', 'E:/more'] },
    steps: [load, S('resync', (r) => { r.resyncTopology(); }), links([{ source: 'n2', target: 'n1' }]), links(undefined), S('load fresh', r => r.loadSemanticTopology({ fresh: true }))],
  },
  {
    name: 'not ready yet: refused, empty, thrown, retried until it gives up',
    set: () => { answers['topo'] = [{ success: false, error: 'VAULT_MOUNTING' }, { success: true, nodes: [] }, { success: true }, null, { throws: new Error('main busy') }, { success: false }]; },
    steps: [load, ...Array.from({ length: 11 }, () => tick(8_000)), load],
  },
  {
    name: 'a retry pending is replaced by a newer one, then the map arrives and the count resets',
    set: () => { answers['topo'] = [{ success: false }, { success: false }, TOPO, { success: false }]; },
    steps: [load, load, tick(8_000), load, tick(8_000)],
  },
  {
    name: 'an answer for the roots of a moment ago is dropped',
    set: () => { answers['topo'] = ['hold', TOPO]; answers['topo:released'] = [{ success: false }]; },
    steps: [S('load, held', (r) => { void r.loadSemanticTopology(); }), P('another root', { linked: ['D:/x'] }), load, release('topo'), tick(8_000)],
  },
  {
    name: 'a resync answered with a failure keeps the map and stops spinning',
    set: () => { answers['topo'] = [TOPO, 'hold']; answers['topo:released'] = [{ throws: new Error('late') }]; },
    steps: [load, S('resync, held', (r) => { r.resyncTopology(); }), release('topo')],
  },
  {
    name: 'unmounted while the map is asked, and with a retry pending',
    set: () => { answers['topo'] = [{ success: false }, 'hold']; answers['topo:released'] = [{ success: false }]; },
    steps: [load, S('load, held', (r) => { void r.loadSemanticTopology(); }), UNMOUNT, release('topo'), tick(8_000)],
  },
  {
    name: 'idle polls: busy, away once, away still, back, away again, probes that fail',
    set: () => {
      answers['idle'] = [
        { success: true, seconds: 30 }, { success: true, seconds: 200 }, { success: true, seconds: 400 }, { success: true, seconds: 5 },
        { success: true, seconds: 120 }, { success: false }, { success: true, seconds: Number.NaN }, { success: true, seconds: '300' }, null,
        { throws: new Error('probe') }, { success: true, seconds: 119 }, { success: true, seconds: 121 },
      ];
      answers['topo'] = [TOPO];
    },
    steps: [...Array.from({ length: 12 }, () => tick(60_000)), UNMOUNT, tick(60_000)],
  },
  {
    name: 'backlinks: known contents, reads in batches, unreadable notes, duplicates',
    set: () => {
      answers['readFile'] = [{ success: true, content: 'see [[Alpha]] and [[ beta ]]' }];
      answers[`readFile:${N}/r2.md`] = [{ success: true }];
      answers[`readFile:${N}/r3.md`] = [{ success: false }];
      answers[`readFile:${N}/r4.md`] = [{ throws: new Error('locked') }];
    },
    steps: [
      S('scan', r => r.scanAllBacklinks(
        [note('k1.md'), note('k2.md'), dir('folder'), note('skip.txt'), ...Array.from({ length: 10 }, (_, i) => note(`r${i}.md`))],
        { [`${N}/k1.md`]: '[[alpha]] [[Alpha]] [[Gamma]]', [`${N}/k2.md`]: '[[gamma]]', [`${N}/r0.md`]: '' },
      )),
      S('scan with nothing known', r => r.scanAllBacklinks([note('r1.md')])),
    ],
  },
  {
    name: 'backlinks: a newer scan supersedes one in flight, and an unmount stops the rest',
    set: () => {
      answers['readFile'] = [{ success: true, content: '[[old]]' }];
      answers[`readFile:${N}/r0.md`] = ['hold', { success: true, content: '[[x]]' }];
      answers['readFile:C:/ws/notes/r0.md:released'] = [{ success: true, content: '[[late]]' }];
      answers[`readFile:${N}/u0.md`] = ['hold'];
      answers['readFile:C:/ws/notes/u0.md:released'] = [{ success: true, content: '[[gone]]' }];
    },
    steps: [
      S('scan, held', (r) => { void r.scanAllBacklinks(Array.from({ length: 12 }, (_, i) => note(`r${i}.md`))); }),
      S('a newer scan', r => r.scanAllBacklinks([note('n.md')], { [`${N}/n.md`]: '[[new]]' })),
      release(`readFile:${N}/r0.md`),
      S('scan, held at its last batch', (r) => { void r.scanAllBacklinks([note('u0.md')]); }),
      S('a newer scan, nothing to read', r => r.scanAllBacklinks([], {})),
      release(`readFile:${N}/u0.md`),
      S('scan, held again', (r) => { answers[`readFile:${N}/u0.md`] = ['hold']; answers['readFile:C:/ws/notes/u0.md:released'] = [{ success: true, content: '[[gone]]' }]; void r.scanAllBacklinks(Array.from({ length: 9 }, (_, i) => note(i === 0 ? 'u0.md' : `v${i}.md`))); }),
      UNMOUNT, release(`readFile:${N}/u0.md`),
    ],
  },
];

// ── Playing ───────────────────────────────────────────────────────────────────
async function flush(): Promise<void> {
  for (let i = 0; i < 80; i++) await Promise.resolve();
}

function snapshot(r: Api, prev: Record<string, unknown> | null): { state: unknown; changed: string[]; fns: Record<string, unknown> } {
  const fns: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) if (typeof v === 'function') fns[k] = v;
  const changed = prev ? Object.keys(fns).filter(k => fns[k] !== prev[k]) : [];
  return { state: plain(r), changed, fns };
}

const saved: Record<string, unknown> = {};

async function play(s: Scenario): Promise<unknown> {
  vi.setSystemTime(new Date('2026-12-11T09:00:00Z'));
  j.length = 0;
  answers = { topo: [TOPO], idle: [{ success: true, seconds: 0 }], readFile: [{ success: false }] };
  held = {};
  requesters = [];
  linksListener = null;
  Object.assign(window.mnemo as unknown as Record<string, unknown>, bridge());
  s.set?.();
  const props: Props = { notesDir: N, linked: undefined, ...s.props };

  const out: unknown[] = [];
  let prev: Record<string, unknown> | null = null;
  const hook = renderHook(() => (props.linked === undefined
    ? useNotesGraphData(props.notesDir)
    : useNotesGraphData(props.notesDir, props.linked)));
  await act(async () => { await flush(); });
  let mounted = true;
  const take = (label: string) => {
    const snap = snapshot(hook.result.current, prev);
    prev = snap.fns;
    out.push({ step: label, state: snap.state, changed: snap.changed, journal: j.splice(0) });
  };
  take('mount');
  for (const step of s.steps) {
    if ('unmount' in step) {
      hook.unmount();
      mounted = false;
      await act(async () => { await flush(); });
    } else if ('props' in step) {
      Object.assign(props, step.props);
      hook.rerender();
      await act(async () => { await flush(); });
    } else {
      const current = hook.result.current;
      await act(async () => {
        await step.run(current);
        await flush();
      });
    }
    if (mounted) take(step.label);
    else out.push({ step: step.label, journal: j.splice(0) });
  }
  if (mounted) hook.unmount();
  await act(async () => { await flush(); });
  out.push({ step: 'teardown', journal: j.splice(0) });
  vi.restoreAllMocks();
  return out;
}

const GOLDEN = join(__dirname, 'useNotesGraphData.useNotesGraphData.golden.json');

describe('useNotesGraphData, pinned (golden)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'], now: new Date('2026-12-11T09:00:00Z') });
    const m = window.mnemo as unknown as Record<string, unknown>;
    for (const k of ['neural', 'system', 'dialog']) saved[k] = m[k];
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    Object.assign(window.mnemo as unknown as Record<string, unknown>, saved);
  });

  it('every scripted session exposes and does exactly what it did before the split', async () => {
    const record = await playTwice(SCENARIOS, async (s) => {
      vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { rec('console.warn', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { rec('console.error', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      return play(s);
    });
    checkGolden(GOLDEN, record);
  }, 120_000);
});
