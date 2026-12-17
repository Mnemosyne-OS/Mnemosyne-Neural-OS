// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CanvasCapture's drop on the empty plane (`onDrop`), pinned before it is split (CONVENTIONS §4.3).
 *
 * Every road of the drop is taken once: a drop a widget owns, one with nothing in
 * it, a review film, a gallery selection (placed, at the cap, broken, empty), a
 * folder (no path, cancelled, split, kept as one), several files, one file an app
 * opens, refuses or both claim, a possible export main takes or turns down, SHIFT
 * held, unreadable files, and a reader that throws. The readers, the ornaments,
 * the pan and the repo question are journaling stand-ins; the rest is the real
 * component. Recorded: what each stand-in was asked, the console lines, the
 * Conversations hand-over, and the text on screen once the drop has settled.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, afterEach } from 'vitest';
import { join } from 'node:path';
import { render, cleanup, act } from '@testing-library/react';
import { createRef } from 'react';
import { checkGolden, playTwice } from '../../testing/goldenKit';

const h = vi.hoisted(() => ({
  journal: [] as unknown[][],
  triage: { kind: 'ordinary' } as Record<string, unknown>,
  cap: new Set<string>(),
  collected: null as null | { items: unknown[]; dropped: number; unreadable: number; unreadableReasons: string[] } | 'throw',
  launch: { success: true } as { success: boolean; error?: string },
}));

vi.mock('../widgets/launchApp', () => ({
  launchAppById: async (id: string) => { h.journal.push(['launch', id]); return h.launch; },
}));
vi.mock('../vault/repoTriage/useRepoTriage', () => ({
  useRepoTriage: () => ({
    ask: async (folder: string) => { h.journal.push(['triage', folder]); return h.triage; },
    modal: null,
  }),
}));
vi.mock('./ornaments/useOrnaments', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./ornaments/useOrnaments')>()),
  addImageItem: (kind: string, path: string, at: unknown) => { h.journal.push(['addImageItem', kind, path, at]); return !h.cap.has(path); },
}));
vi.mock('./canvasPan', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./canvasPan')>()),
  getCanvasPan: () => ({ x: 30, y: -12 }),
  getCanvasZoom: () => 2,
}));
vi.mock('./dropItems', async (importOriginal) => {
  const real = await importOriginal<typeof import('./dropItems')>();
  const answer = async (files: string[]) => {
    if (h.collected === 'throw') throw new Error('reader gone');
    return h.collected ?? { items: files.map((n) => ({ suggestedName: n, mime: 'text/plain', bytesBase64: 'eA==' })), dropped: 0, unreadable: 0, unreadableReasons: [] };
  };
  return {
    ...real,
    collectFromDataTransfer: async (dt: DataTransfer, cap: number) => {
      const names = Array.from(dt.files ?? []).map((f) => f.name);
      h.journal.push(['collect', names, cap]);
      return answer(names);
    },
    readFilesToItems: async (files: File[], cap: number) => {
      const names = files.map((f) => f.name);
      h.journal.push(['readFiles', names, cap]);
      return answer(names);
    },
  };
});

import CanvasCapture from './CanvasCapture';
import { __resetOpenedFiles } from '../../lib/openedFiles';
import { MNEMO_IMAGES_MIME, REVIEW_FILM_MIME } from '../../lib/mnemoImagesDrag';
import { OPEN_CHAT_IMPORT_EVENT } from '../widgets/chatimport/exportHandoff';

const BUDGET = '@mnemosyne-plugins/mnemo-budget';
const PROJECT = JSON.stringify({ format: 'mnemo-budget/project', v: 1 });

interface FileSpec { name: string; body?: string; path?: string; dir?: boolean }
interface Scenario {
  name: string;
  files?: FileSpec[];
  data?: Record<string, string>;
  types?: string[];
  noTransfer?: boolean;
  inWidget?: boolean;
  shift?: boolean;
  triage?: Record<string, unknown>;
  cap?: string[];
  collected?: typeof h.collected;
  apps?: Array<{ id: string; manifest: unknown }>;
  launch?: { success: boolean; error?: string };
  inspect?: { success: boolean; error?: string } | 'throw';
}

const APP = { id: BUDGET, manifest: { opensFormats: ['mnemo-budget/project'], widgets: [{ id: 'w' }] } };
const OTHER = { id: '@x/other', manifest: { opensFormats: ['mnemo-budget/project'], widgets: [{ id: 'w' }] } };
const refs = (list: unknown[]) => JSON.stringify(list);

const SCENARIOS: Scenario[] = [
  { name: 'a widget owns the drop', inWidget: true, files: [{ name: 'a.txt' }] },
  { name: 'no data transfer', noTransfer: true },
  { name: 'a review film is not captured', types: [REVIEW_FILM_MIME], files: [{ name: 'a.txt' }] },
  { name: 'gallery: placed, skipped, at the cap', types: [MNEMO_IMAGES_MIME], data: { [MNEMO_IMAGES_MIME]: refs([{ filePath: 'C:/v/a.png' }, { filePath: '' }, { nope: 1 }, { filePath: 'C:/v/full.png' }, { filePath: 'C:/v/b.png' }]) }, cap: ['C:/v/full.png'] },
  { name: 'gallery: all at the cap', types: [MNEMO_IMAGES_MIME], data: { [MNEMO_IMAGES_MIME]: refs([{ filePath: 'C:/v/full.png' }]) }, cap: ['C:/v/full.png'] },
  { name: 'gallery: nothing usable', types: [MNEMO_IMAGES_MIME], data: { [MNEMO_IMAGES_MIME]: refs([{ filePath: 3 }, null]) } },
  { name: 'gallery: broken payload', types: [MNEMO_IMAGES_MIME], data: { [MNEMO_IMAGES_MIME]: '{not json' } },
  { name: 'folder with no path', files: [{ name: 'photos', dir: true }] },
  { name: 'folder, the question cancelled', files: [{ name: 'repo', dir: true, path: 'C:/w/repo' }], triage: { kind: 'cancel' } },
  { name: 'folder split as a repo', files: [{ name: 'repo', dir: true, path: 'C:/w/repo' }], triage: { kind: 'split', applied: { parent: { name: 'REPO' } } } },
  { name: 'folder kept whole, others counted', files: [{ name: 'docs', dir: true, path: 'C:/w/docs' }, { name: 'more', dir: true, path: 'C:/w/more' }, { name: 'x.md' }] },
  { name: 'two files go to the capture', files: [{ name: 'a.txt', body: 'aa' }, { name: 'b.md', body: 'bbb' }] },
  { name: 'one plain file', files: [{ name: 'note.txt', body: 'hello' }] },
  { name: 'a project its app opens', files: [{ name: 'Studio v1.json', body: PROJECT }], apps: [APP] },
  { name: 'a project its app refuses', files: [{ name: 'Studio v1.json', body: PROJECT }], apps: [APP], launch: { success: false, error: 'NOT_INSTALLED' } },
  { name: 'two apps claim it, main says export', files: [{ name: 'Studio v1.json', body: PROJECT, path: 'C:/d/Studio v1.json' }], apps: [APP, OTHER], inspect: { success: true } },
  { name: 'an export main turns down', files: [{ name: 'conversations.json', body: '[]', path: 'C:/d/conversations.json' }], inspect: { success: false, error: 'UNKNOWN_FORMAT' } },
  { name: 'an export main refuses as too slow', files: [{ name: 'chats.zip', body: 'PK', path: 'C:/d/chats.zip' }], inspect: { success: false, error: 'TIMEOUT' } },
  { name: 'the ask itself fails', files: [{ name: 'chats.zip', body: 'PK', path: 'C:/d/chats.zip' }], inspect: 'throw' },
  { name: 'an export name with no path', files: [{ name: 'chats.zip', body: 'PK' }] },
  { name: 'shift keeps the capture', files: [{ name: 'Studio v1.json', body: PROJECT }], apps: [APP], shift: true },
  { name: 'shift with a path asks main', files: [{ name: 'Studio v1.json', body: PROJECT, path: 'C:/d/s.json' }], apps: [APP], shift: true, inspect: { success: false, error: 'EMPTY_ZIP' } },
  { name: 'unreadable files are said', files: [{ name: 'a.txt' }, { name: 'b.txt' }], collected: { items: [{ suggestedName: 'a.txt', mime: 'text/plain', bytesBase64: 'eA==' }], dropped: 3, unreadable: 2, unreadableReasons: ['gone', 'gone'] } },
  { name: 'nothing readable at all', files: [{ name: 'a.txt' }, { name: 'b.txt' }], collected: { items: [], dropped: 0, unreadable: 1, unreadableReasons: ['gone'] } },
  { name: 'the reader throws', files: [{ name: 'a.txt' }, { name: 'b.txt' }], collected: 'throw' },
];

function fileOf(spec: FileSpec): File {
  const f = new File([spec.body ?? 'x'], spec.name, { type: spec.name.endsWith('.json') ? 'application/json' : 'text/plain' });
  if (spec.path) Object.defineProperty(f, 'path', { value: spec.path });
  return f;
}

function dropEvent(s: Scenario, target: HTMLElement): DragEvent {
  const e = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent;
  const files = (s.files ?? []).map(fileOf);
  const transfer = s.noTransfer ? null : {
    files,
    items: (s.files ?? []).map((spec) => ({ webkitGetAsEntry: () => ({ isDirectory: spec.dir === true }) })),
    types: s.types ?? ['Files'],
    getData: (mime: string) => s.data?.[mime] ?? '',
  };
  Object.defineProperty(e, 'dataTransfer', { value: transfer });
  Object.defineProperty(e, 'target', { value: target });
  Object.defineProperty(e, 'shiftKey', { value: s.shift === true });
  Object.defineProperty(e, 'clientX', { value: 410 });
  Object.defineProperty(e, 'clientY', { value: 230 });
  return e;
}

async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) {
    await act(async () => { await new Promise((r) => setTimeout(r, 2)); });
  }
}

const text = (v: unknown) => (v instanceof Error ? `Error: ${v.message}` : typeof v === 'string' ? v : JSON.stringify(v));

async function play(s: Scenario): Promise<unknown> {
  cleanup();
  document.body.innerHTML = '';
  localStorage.clear();
  sessionStorage.clear();
  __resetOpenedFiles();
  h.journal = [];
  h.triage = s.triage ?? { kind: 'ordinary' };
  h.cap = new Set(s.cap ?? []);
  h.collected = s.collected ?? null;
  h.launch = s.launch ?? { success: true };
  vi.mocked(window.mnemo.plugins.getInstalled).mockResolvedValue({ success: true, plugins: s.apps ?? [] } as never);
  if (s.inspect === 'throw') vi.mocked(window.mnemo.chatImport.inspect).mockRejectedValue(new Error('bridge down'));
  else vi.mocked(window.mnemo.chatImport.inspect).mockResolvedValue((s.inspect ?? { success: false, error: 'NOT_FOUND' }) as never);
  vi.mocked(window.mnemo.capture.destinations).mockResolvedValue({ success: true, data: { vaults: [{ workspaceId: 'notes', name: 'NOTES', extensions: ['.json', '.md', '.txt'] }] } } as never);

  const info = vi.spyOn(console, 'info').mockImplementation((...a: unknown[]) => { h.journal.push(['info', ...a.map(text)]); });
  const warn = vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { h.journal.push(['warn', ...a.map(text)]); });
  const onHandOver = (e: Event) => { h.journal.push(['handOver', (e as CustomEvent).detail]); };
  window.addEventListener(OPEN_CHAT_IMPORT_EVENT, onHandOver);
  try {
    const canvasEl = document.createElement('div');
    document.body.appendChild(canvasEl);
    const widget = document.createElement('div');
    widget.setAttribute('data-widget-id', 'w1');
    canvasEl.appendChild(widget);
    const ref = createRef<HTMLDivElement>();
    (ref as { current: HTMLDivElement | null }).current = canvasEl;
    render(<CanvasCapture canvasRef={ref} />);
    const e = dropEvent(s, s.inWidget ? widget : canvasEl);
    await act(async () => { canvasEl.dispatchEvent(e); });
    await settle();
    return {
      prevented: e.defaultPrevented,
      journal: h.journal,
      screen: document.body.textContent,
    };
  } finally {
    window.removeEventListener(OPEN_CHAT_IMPORT_EVENT, onHandOver);
    info.mockRestore();
    warn.mockRestore();
  }
}

const GOLDEN = join(__dirname, 'CanvasCapture.onDrop.golden.json');

afterEach(() => { cleanup(); document.body.innerHTML = ''; });

describe('CanvasCapture onDrop, pinned (golden)', () => {
  it('every road of a drop on the plane ends exactly as before the split', async () => {
    // The review and its panels are lazy: one pass first, so every recorded pass finds them loaded.
    for (const s of SCENARIOS) await play(s);
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  }, 60_000);
});
