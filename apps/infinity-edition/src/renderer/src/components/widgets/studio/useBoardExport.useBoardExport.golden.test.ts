// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useBoardExport, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario mounts the hook on hand-built planes and a scripted window
 * (pictures that decode or not, canvases that give a context or none, encode
 * to a blob, to a data URL or refuse, the save dialog answered or backed out
 * of, the host's PDF and image answers), runs one or more exports and records,
 * after every step: the report the hook exposes, which returned functions
 * changed identity, and the journal of every side effect in order (pictures
 * read, the layout helpers called with what they got, canvas calls, each
 * bridge call with its request, console lines).
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { join } from 'node:path';
import { checkGolden, playTwice, plain, recordingContext } from '../../../testing/goldenKit';
import type { Artboard } from './studioBoardStore';
import type { BoardFormat } from './boardFormats';

type Answer = unknown | { throws: unknown } | 'hold';

const h = vi.hoisted(() => ({
  j: [] as unknown[][],
  answers: {} as Record<string, unknown[]>,
  images: {} as Record<string, [number, number]>,
}));
const rec = (...e: unknown[]) => { h.j.push(e); };

function answer(channel: string): Promise<unknown> {
  const list = h.answers[channel] ?? [];
  const a = (list.length > 1 ? list.shift() : list[0]) as Answer;
  if (a && typeof a === 'object' && 'throws' in a) return Promise.reject((a as { throws: unknown }).throws);
  return Promise.resolve(a);
}
function next(channel: string): unknown {
  const list = h.answers[channel] ?? [];
  return list.length > 1 ? list.shift() : list[0];
}

const placedOf = (placed: Array<{ board: { id: string }; url?: string; w: number; h: number; naturalW?: number }>) =>
  placed.map(p => ({ id: p.board.id, url: p.url ?? null, w: p.w, h: p.h, naturalW: p.naturalW ?? null }));

vi.mock('./boardExport', () => ({
  boardBounds: (placed: never[]) => { rec('boardBounds', placedOf(placed)); return { x: 10, y: 20, w: 400, h: 300 }; },
  boardHtml: (placed: never[], bounds: unknown, page: unknown) => { rec('boardHtml', placedOf(placed), bounds, page); return '<html/>'; },
  drawBoard: (_ctx: unknown, placed: never[], bounds: unknown, images: Map<string, unknown>, opts: unknown) => {
    rec('drawBoard', placedOf(placed), bounds, [...images.keys()], opts);
  },
  nativeScale: (placed: never[], bounds: unknown, cap: number) => { rec('nativeScale', placedOf(placed).length, bounds, cap); return 2; },
  pdfPage: (bounds: unknown, cm: unknown) => { rec('pdfPage', bounds, cm ?? null); return { wMm: 210, hMm: 297 }; },
  textPlaneHeight: (text: unknown, w: number, measure?: (s: string) => number) => {
    rec('textPlaneHeight', text, w, measure ? measure('abcd') : 'no gauge');
    return 55;
  },
}));
vi.mock('./boardFormats', () => ({
  exportScale: (f: { id: string }) => { rec('exportScale', f.id); return 3; },
  exportPixels: (f: { id: string }, bounds: unknown, scale: number, framed: boolean) => {
    rec('exportPixels', f.id, bounds, scale, framed);
    return { w: 1200, h: 900 };
  },
}));
vi.mock('./planeText', () => ({
  fontCss: (t: unknown) => { rec('fontCss', t); return '20px serif'; },
}));
vi.mock('./callCeiling', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./callCeiling')>()),
  withCeiling: (p: Promise<unknown>, ms: number, code: string) => { rec('withCeiling', ms, code); return p; },
}));

import { useBoardExport, type BoardExportDeps, type ExportRequest } from './useBoardExport';

type Hook = ReturnType<typeof useBoardExport>;

// ── The board ─────────────────────────────────────────────────────────────────
const plane = (id: string, extra: Partial<Artboard> = {}): Artboard => ({
  id, x: 0, y: 0, w: 300, prompt: `prompt ${id}`, path: `/p/${id}.png`, model: '', device: '', costUsd: null,
  route: 'gemini', aspect: '1:1', kit: '', sentPrompt: '', parentId: null, ...extra,
} as unknown as Artboard);
const P1 = plane('p1');
const P2 = plane('p2');
const T1 = plane('t1', { path: null, text: { body: 'Title', size: 20 } } as unknown as Partial<Artboard>);
const NOPATH = plane('np', { path: null });
const NOURL = plane('nu', { path: '/p/missing.png' });
const BROKEN = plane('br');
const URLS: Record<string, string> = { '/p/p1.png': 'blob:p1', '/p/p2.png': 'blob:p2', '/p/br.png': 'blob:br' };
const A4 = { id: 'a4', cm: { w: 21, h: 29.7 } } as unknown as BoardFormat;
const FRAME = { x: 0, y: 0, w: 210, h: 297 };

interface Scenario {
  name: string;
  deps?: Partial<BoardExportDeps>;
  set?: () => void;
  steps: Array<{ label: string; run: (r: Hook) => unknown } | { label: string; rerender: Partial<BoardExportDeps> }>;
}
const S = (label: string, run: (r: Hook) => unknown) => ({ label, run });
const exp = (label: string, req: ExportRequest) => S(label, r => r.runExport(req));
const PNG_ALL: ExportRequest = { format: 'png', scope: 'board', quality: 90 };
const PDF_ALL: ExportRequest = { format: 'pdf', scope: 'board', quality: 90 };

const SCENARIOS: Scenario[] = [
  { name: 'mount', steps: [S('look', () => {})] },
  {
    name: 'nothing drawn: no path, no url, a picture that does not decode',
    deps: { shown: [NOPATH, NOURL, BROKEN] },
    steps: [exp('png', PNG_ALL)],
  },
  {
    name: 'nothing drawn: an empty selection, a plane under the pointer that is not shown',
    deps: { selectedId: null },
    steps: [exp('selected, none', { format: 'png', scope: 'selected', quality: 90 }), exp('pointer on nothing', { format: 'jpeg', scope: 'selected', quality: 90, planeId: 'zz' })],
  },
  {
    name: 'png: free board, a text plane measured, a picture, one skipped, a blob written',
    deps: { shown: [T1, P1, NOURL] },
    set: () => { h.answers['exportImage'] = [{ success: true, data: { path: '/out/board.png', bytes: 1234 } }]; },
    steps: [exp('png', PNG_ALL)],
  },
  {
    name: 'png: no gauge context, so the text plane is not measured',
    deps: { shown: [T1, P1] },
    set: () => { h.answers['getContext'] = [null, 'ctx']; },
    steps: [exp('png', PNG_ALL)],
  },
  {
    name: 'jpeg: framed, quality clamped low, a white ground, the blob empty so a data url is sent',
    deps: { shown: [P1, P2], frame: FRAME },
    set: () => { h.answers['blob'] = [null]; h.answers['exportImage'] = [{ success: true, data: {} }]; },
    steps: [exp('jpeg', { format: 'jpeg', scope: 'board', quality: 10 })],
  },
  {
    name: 'png: framed board but one plane under the pointer: not framed, quality clamped high',
    deps: { shown: [P1, P2], frame: FRAME, selectedId: 'p1' },
    steps: [exp('pointer on p2', { format: 'png', scope: 'selected', quality: 250, planeId: 'p2' }), exp('selection p1', { format: 'png', scope: 'selected', quality: 50 })],
  },
  {
    name: 'png: no toBlob, a data url; then a canvas too large to serialize',
    deps: { shown: [P1] },
    set: () => { h.answers['hasToBlob'] = [false]; h.answers['dataUrl'] = ['data:image/png;base64,AAA', 'data:,']; },
    steps: [exp('png', PNG_ALL), exp('png refused', PNG_ALL)],
  },
  {
    name: 'png: no drawing context',
    deps: { shown: [P1] },
    set: () => { h.answers['getContext'] = ['ctx', null]; },
    steps: [exp('png', PNG_ALL)],
  },
  {
    name: 'png: the save dialog backed out of',
    deps: { shown: [P1] },
    set: () => { h.answers['save'] = [null]; },
    steps: [exp('png', PNG_ALL)],
  },
  {
    name: 'png: the host refuses with and without a reason, and answers nothing',
    deps: { shown: [P1] },
    set: () => { h.answers['exportImage'] = [{ success: false, error: 'TOO_LARGE' }, { success: false }, null]; },
    steps: [exp('refused', PNG_ALL), exp('refused silent', PNG_ALL), exp('nothing', PNG_ALL)],
  },
  {
    name: 'pdf: free board, every picture decoded by the host',
    deps: { shown: [T1, P1, P2] },
    set: () => { h.answers['exportBoardPdf'] = [{ success: true, data: { path: '/out/b.pdf', bytes: 999, pictures: 2 } }]; },
    steps: [exp('pdf', PDF_ALL)],
  },
  {
    name: 'pdf: framed, two pictures blank in the host, no size said, no path said',
    deps: { shown: [P1, P2, NOURL], frame: FRAME },
    set: () => { h.answers['exportBoardPdf'] = [{ success: true, data: { pictures: 0 } }]; },
    steps: [exp('pdf', PDF_ALL)],
  },
  {
    name: 'pdf: the host counted more than were sent, and a count that is not a number',
    deps: { shown: [P1] },
    set: () => { h.answers['exportBoardPdf'] = [{ success: true, data: { path: '/o.pdf', pictures: 5 } }, { success: true, data: { pictures: '1' } }, { success: true }]; },
    steps: [exp('pdf', PDF_ALL), exp('pdf', PDF_ALL), exp('pdf', PDF_ALL)],
  },
  {
    name: 'pdf: backed out of, refused with and without a reason',
    deps: { shown: [P1] },
    set: () => { h.answers['save'] = [null, '/out/x.pdf']; h.answers['exportBoardPdf'] = [{ success: false, error: 'PRINT_FAILED' }, null]; },
    steps: [exp('cancel', PDF_ALL), exp('refused', PDF_ALL), exp('nothing', PDF_ALL)],
  },
  {
    name: 'a throw anywhere is reported: an error, then a raw value',
    deps: { shown: [P1] },
    set: () => { h.answers['save'] = [{ throws: new Error('dialog gone') }, { throws: 'raw' }]; },
    steps: [exp('png throws', PNG_ALL), exp('pdf throws raw', PDF_ALL)],
  },
  {
    name: 'the report set by hand, and new planes make a new export',
    deps: { shown: [P1] },
    steps: [
      S('set', r => r.setExportReport({ phase: 'failed', format: 'png', scope: 'board', reason: 'X', skipped: [], drawn: 0 })),
      S('clear', r => r.setExportReport(null)),
      { label: 'rerender, same deps', rerender: {} },
      { label: 'rerender, new planes', rerender: { shown: [P1, P2] } },
      exp('png', PNG_ALL),
    ],
  },
];

// ── Playing ───────────────────────────────────────────────────────────────────
async function flush(): Promise<void> {
  for (let i = 0; i < 50; i++) await Promise.resolve();
}

class FakeImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  naturalWidth = 0;
  naturalHeight = 0;
  set src(u: string) {
    rec('img.src', u);
    const dims = h.images[u];
    queueMicrotask(() => {
      if (dims) { this.naturalWidth = dims[0]; this.naturalHeight = dims[1]; this.onload?.(); } else this.onerror?.();
    });
  }
}

function fakeCanvas(): unknown {
  const c: Record<string, unknown> = { width: 0, height: 0 };
  c['getContext'] = (kind: string) => {
    rec('canvas.getContext', kind);
    const a = next('getContext');
    if (a === null) return null;
    const r = recordingContext({ width: 0, height: 0 });
    // The context's own calls go straight into the journal.
    return new Proxy(r.ctx as unknown as object, {
      get(t, p) {
        const v = Reflect.get(t, p) as unknown;
        if (typeof v === 'function') return (...args: unknown[]) => { rec(`ctx.${String(p)}`, ...args); return (v as (...x: unknown[]) => unknown)(...args); };
        return v;
      },
      set(t, p, v) { rec(`ctx.${String(p)}=`, v); return Reflect.set(t, p, v); },
    });
  };
  if (next('hasToBlob') !== false) {
    c['toBlob'] = (cb: (b: unknown) => void, mime: string, q: number) => {
      rec('canvas.toBlob', c['width'], c['height'], mime, q);
      const b = next('blob');
      queueMicrotask(() => cb(b === null ? null : { arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }));
    };
  }
  c['toDataURL'] = (mime: string, q: number) => { rec('canvas.toDataURL', c['width'], c['height'], mime, q); return next('dataUrl'); };
  return c;
}

let saved: unknown;

async function play(s: Scenario): Promise<unknown> {
  h.j.length = 0;
  h.answers = {
    save: ['/out/board.file'], exportImage: [{ success: true, data: { path: '/out/board.png', bytes: 10 } }],
    exportBoardPdf: [{ success: true, data: { path: '/out/b.pdf', bytes: 5, pictures: 1 } }],
    getContext: ['ctx'], hasToBlob: [true], blob: ['blob'], dataUrl: ['data:image/png;base64,QQ'],
  };
  h.images = { 'blob:p1': [600, 400], 'blob:p2': [300, 600] };
  s.set?.();
  const m = window.mnemo as unknown as Record<string, unknown>;
  m['dialog'] = {
    showSaveDialog: (o: unknown) => { rec('dialog.showSaveDialog', o); return answer('save'); },
    exportBoardPdf: (o: unknown) => { rec('dialog.exportBoardPdf', o); return answer('exportBoardPdf'); },
    exportImage: (o: unknown) => { rec('dialog.exportImage', o); return answer('exportImage'); },
  };
  const realCreate = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
    if (tag === 'canvas') { rec('createElement', tag); return fakeCanvas(); }
    return realCreate(tag);
  }) as typeof document.createElement);
  vi.stubGlobal('Image', FakeImage);

  let deps: BoardExportDeps = {
    shown: [P1], urls: URLS, selectedId: null, frame: null, format: A4,
    t: (key, params) => { rec('t', key, params ?? null); return `T(${key})`; },
    ...s.deps,
  };
  const out: unknown[] = [];
  let prev: Record<string, unknown> | null = null;
  const hook = renderHook((d: BoardExportDeps) => useBoardExport(d), { initialProps: deps });
  await act(async () => { await flush(); });
  const take = (label: string) => {
    const r = hook.result.current;
    const fns: Record<string, unknown> = { setExportReport: r.setExportReport, runExport: r.runExport };
    const changed = prev ? Object.keys(fns).filter(k => fns[k] !== prev?.[k]) : [];
    prev = fns;
    out.push({ step: label, state: plain(r.exportReport), changed, journal: h.j.splice(0) });
  };
  take('mount');
  for (const step of s.steps) {
    if ('rerender' in step) {
      deps = { ...deps, ...step.rerender };
      hook.rerender(deps);
    } else {
      const current = hook.result.current;
      await act(async () => {
        await step.run(current);
        await flush();
      });
    }
    take(step.label);
  }
  hook.unmount();
  out.push({ step: 'teardown', journal: h.j.splice(0) });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  return out;
}

const GOLDEN = join(__dirname, 'useBoardExport.useBoardExport.golden.json');

describe('useBoardExport, pinned (golden)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-11T09:00:00Z') });
    saved = (window.mnemo as unknown as Record<string, unknown>)['dialog'];
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    (window.mnemo as unknown as Record<string, unknown>)['dialog'] = saved;
  });

  it('every scripted export reports and does exactly what it did before the split', async () => {
    const record = await playTwice(SCENARIOS, async (s) => {
      vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { rec('console.error', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      return play(s);
    });
    checkGolden(GOLDEN, record);
  }, 120_000);
});
