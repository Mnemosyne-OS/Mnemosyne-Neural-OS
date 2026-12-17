// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useChatAttachments, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario mounts the hook (with or without a widget id and a draft
 * receiver) on a scripted main (the file dialog, the document extract, the
 * image read) and plays its steps: picker changes, pastes, drops, routed
 * window events, a document attach, removals. After every step it records
 * the attachments, which returned functions changed identity, and the
 * journal of every side effect in order.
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
  answers: {} as Record<string, unknown[]>,
}));
const rec = (...e: unknown[]) => { h.j.push(e); };

function answer(channel: string): Promise<unknown> {
  const list = h.answers[channel] ?? [];
  const a = (list.length > 1 ? list.shift() : list[0]) as Answer;
  if (a && typeof a === 'object' && 'throws' in a) return Promise.reject((a as { throws: unknown }).throws);
  return Promise.resolve(a);
}

vi.mock('./attachmentUtils', async (orig) => ({
  ...(await orig<typeof import('./attachmentUtils')>()),
  readFileAsMediaAttachment: async (f: File) => { rec('readFileAsMediaAttachment', f.name, f.type); return answer('readFile'); },
}));
vi.mock('../../../lib/ipcTimeout', async (orig) => ({
  ...(await orig<typeof import('../../../lib/ipcTimeout')>()),
  readImageAsDataUrl: async (path: string) => { rec('readImageAsDataUrl', path); return answer('readImage'); },
}));

import { useChatAttachments } from './useChatAttachments';

type Hook = ReturnType<typeof useChatAttachments>;

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const file = (name: string, type: string) => new File(['x'], name, { type });
const item = (kind: string, type: string, f: File | null) => ({ kind, type, getAsFile: () => f });

function ev(extra: Record<string, unknown>): Record<string, unknown> {
  return { preventDefault: () => rec('preventDefault'), ...extra };
}
function transfer(data: Record<string, string>, files: File[] = []): Record<string, unknown> {
  return { getData: (k: string) => data[k] ?? '', files };
}

// ── The script ────────────────────────────────────────────────────────────────
type Step = { label: string; run: (r: Hook) => unknown };
interface Scenario { name: string; widgetId?: string; draft?: boolean; noInput?: boolean; set?: () => void; steps: Step[] }
const S = (label: string, run: (r: Hook) => unknown): Step => ({ label, run });
const dispatch = (type: string, detail: unknown): Step => S(`event ${type}`, () => { window.dispatchEvent(new CustomEvent(type, { detail })); });

const SCENARIOS: Scenario[] = [
  {
    name: 'picker: opened for images, then videos; files chosen, one refused, one not media',
    set: () => { h.answers['readFile'] = [{ kind: 'image', name: 'a.png' }, { throws: new Error('too big') }, { kind: 'video', name: 'c.mp4' }]; },
    steps: [
      S('open images', r => r.openMediaPicker('image/*')),
      S('open videos', r => r.openMediaPicker('video/*')),
      S('chosen', r => r.onMediaInputChange({ target: { files: [file('a.png', 'image/png'), file('b.png', 'image/png'), file('n.txt', 'text/plain'), file('c.mp4', 'video/mp4')], value: 'C:/x' } } as never)),
      S('nothing chosen', r => r.onMediaInputChange({ target: { files: null, value: 'C:/y' } } as never)),
      S('remove first', r => r.removeAttachment(0)),
    ],
  },
  { name: 'picker: no input mounted', noInput: true, steps: [S('open', r => r.openMediaPicker('image/*'))] },
  {
    name: 'document: chosen and extracted, truncated',
    set: () => { h.answers['select'] = ['C:/doc.pdf']; h.answers['extract'] = [{ success: true, data: { name: 'doc.pdf', text: 'texte', truncated: true } }]; },
    steps: [S('attach', r => r.attachDocument())],
  },
  {
    name: 'document: cancelled, refused, refused silently, thrown',
    set: () => {
      h.answers['select'] = [null, 'C:/a.pdf', 'C:/b.pdf', 'C:/c.pdf'];
      h.answers['extract'] = [{ success: false, error: 'UNREADABLE' }, null, { throws: new Error('ipc') }];
    },
    steps: [S('cancelled', r => r.attachDocument()), S('refused', r => r.attachDocument()), S('nothing', r => r.attachDocument()), S('thrown', r => r.attachDocument())],
  },
  {
    name: 'document: no dialog bridge',
    set: () => { (window.mnemo as unknown as Record<string, unknown>)['dialog'] = undefined; },
    steps: [S('attach', r => r.attachDocument())],
  },
  {
    name: 'paste: media files, a data url, plain text, nothing',
    set: () => { h.answers['readFile'] = [{ kind: 'image', name: 'p.png' }]; },
    steps: [
      S('files', r => r.onInputPaste(ev({ clipboardData: { items: [item('file', 'image/png', file('p.png', 'image/png')), item('file', 'image/png', null), item('string', 'text/plain', null), item('file', 'application/pdf', file('x.pdf', 'application/pdf'))], getData: () => '' } }) as never)),
      S('data url', r => r.onInputPaste(ev({ clipboardData: { items: [], getData: () => PNG } }) as never)),
      S('text', r => r.onInputPaste(ev({ clipboardData: { items: [item('string', 'text/plain', null)], getData: () => 'bonjour' } }) as never)),
      S('no clipboard', r => r.onInputPaste(ev({}) as never)),
    ],
  },
  {
    name: 'drop: a collection, a bad collection, an empty one, files, a dragged thumbnail, plain text, nothing',
    set: () => { h.answers['readImage'] = [PNG, null, null]; h.answers['readFile'] = [{ kind: 'video', name: 'v.mp4' }]; },
    steps: [
      S('collection', r => r.onInputDrop(ev({ dataTransfer: transfer({ 'application/x-mnemo-images': JSON.stringify([{ filePath: 'C:/a.jpg', fileName: 'a.jpg' }, { filePath: 'C:/b.jpg', fileName: 'b.jpg', thumbDataUrl: PNG }, { filePath: 'C:/c.jpg', fileName: 'c.jpg' }]) }) }) as never)),
      S('bad collection', r => r.onInputDrop(ev({ dataTransfer: transfer({ 'application/x-mnemo-images': '{nope' }) }) as never)),
      S('empty collection', r => r.onInputDrop(ev({ dataTransfer: transfer({ 'application/x-mnemo-images': '[]' }) }) as never)),
      S('files', r => r.onInputDrop(ev({ dataTransfer: transfer({}, [file('v.mp4', 'video/mp4'), file('t.txt', 'text/plain')]) }) as never)),
      S('uri list', r => r.onInputDrop(ev({ dataTransfer: transfer({ 'text/uri-list': PNG }) }) as never)),
      S('plain', r => r.onInputDrop(ev({ dataTransfer: transfer({ 'text/plain': PNG }) }) as never)),
      S('text only', r => r.onInputDrop(ev({ dataTransfer: transfer({ 'text/plain': 'mot' }) }) as never)),
      S('no transfer', r => r.onInputDrop(ev({}) as never)),
    ],
  },
  {
    name: 'drop: a collection over the cap',
    set: () => { h.answers['readImage'] = [PNG]; },
    steps: [S('collection', r => r.onInputDrop(ev({ dataTransfer: transfer({ 'application/x-mnemo-images': JSON.stringify(Array.from({ length: 14 }, (_, i) => ({ filePath: `C:/${i}.jpg`, fileName: `${i}.jpg` }))) }) }) as never))],
  },
  {
    name: 'routed images and documents, for this chat and others',
    widgetId: 'chat-1',
    draft: true,
    set: () => { h.answers['readImage'] = [PNG]; },
    steps: [
      dispatch('mnemo:attach-images', { targetId: 'chat-2', images: [{ filePath: 'C:/x.jpg', fileName: 'x.jpg' }] }),
      dispatch('mnemo:attach-images', { images: [{ filePath: 'C:/x.jpg', fileName: 'x.jpg' }] }),
      dispatch('mnemo:attach-images', { targetId: 'chat-1', images: [] }),
      dispatch('mnemo:attach-images', { targetId: 'chat-1', images: 'nope' }),
      dispatch('mnemo:attach-images', { targetId: 'chat-1', images: [{ filePath: 'C:/x.jpg', fileName: 'x.jpg' }] }),
      dispatch('mnemo:attach-document', { targetId: 'chat-2', document: { name: 'r.md', text: 'r' } }),
      dispatch('mnemo:attach-document', { targetId: 'chat-1' }),
      dispatch('mnemo:attach-document', { targetId: 'chat-1', document: { name: 3, text: 'r' } }),
      dispatch('mnemo:attach-document', { targetId: 'chat-1', document: { name: 'r.md', text: 4 } }),
      dispatch('mnemo:attach-document', { targetId: 'chat-1', document: { name: 'r.md', text: '   ' } }),
      dispatch('mnemo:attach-document', { targetId: 'chat-1', document: { name: 'r.md', text: 'Rapport', truncated: true }, draft: 'Lis ceci' }),
      dispatch('mnemo:attach-document', { targetId: 'chat-1', document: { name: 's.md', text: 'Suite' }, draft: '  ' }),
      dispatch('mnemo:attach-document', { targetId: 'chat-1', document: { name: 't.md', text: 'Tiers', truncated: 'yes' } }),
    ],
  },
  {
    name: 'routed document without a draft receiver; no widget id hears nothing',
    widgetId: 'chat-1',
    steps: [dispatch('mnemo:attach-document', { targetId: 'chat-1', document: { name: 'r.md', text: 'Rapport' }, draft: 'Lis' })],
  },
  {
    name: 'no widget id: routed events are not heard',
    steps: [dispatch('mnemo:attach-document', { targetId: undefined, document: { name: 'r.md', text: 'R' } }), dispatch('mnemo:attach-images', { images: [{ filePath: 'C:/x.jpg' }] })],
  },
  {
    name: 'the list set from outside',
    steps: [S('set', r => r.setAttachments([{ kind: 'document', name: 'x', text: 'y', truncated: false }] as never))],
  },
];

// ── Playing ───────────────────────────────────────────────────────────────────
async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

async function play(s: Scenario): Promise<unknown> {
  h.j.length = 0;
  h.answers = { readFile: [{ kind: 'image', name: 'f' }], readImage: [null], select: [null], extract: [null] };
  const m = window.mnemo as unknown as Record<string, unknown>;
  m['dialog'] = { selectFile: (f: unknown) => { rec('dialog.selectFile', f); return answer('select'); } };
  m['conversation'] = { extractDocument: (p: string) => { rec('conversation.extractDocument', p); return answer('extract'); } };
  s.set?.();
  const onDraft = (d: string) => rec('onDraft', d);

  const out: unknown[] = [];
  let prev: Record<string, unknown> | null = null;
  const hook = renderHook(() => useChatAttachments(s.widgetId, s.draft ? onDraft : undefined));
  if (!s.noInput) {
    const input = { accept: '', click: () => rec('input.click', input.accept) };
    (hook.result.current.mediaInputRef as { current: unknown }).current = input;
  }
  await act(async () => { await flush(); });
  const take = (label: string) => {
    const fns: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(hook.result.current)) if (typeof v === 'function') fns[k] = v;
    const changed = prev ? Object.keys(fns).filter(k => fns[k] !== prev![k]) : [];
    prev = fns;
    out.push({ step: label, attachments: plain(hook.result.current.attachments), changed, journal: h.j.splice(0) });
  };
  take('mount');
  for (const step of s.steps) {
    const current = hook.result.current;
    await act(async () => {
      await step.run(current);
      await flush();
    });
    take(step.label);
  }
  hook.unmount();
  out.push({ step: 'teardown', journal: h.j.splice(0) });
  vi.restoreAllMocks();
  return out;
}

const GOLDEN = join(__dirname, 'useChatAttachments.useChatAttachments.golden.json');
let saved: Record<string, unknown> = {};

describe('useChatAttachments, pinned (golden)', () => {
  beforeEach(() => {
    const m = window.mnemo as unknown as Record<string, unknown>;
    saved = { dialog: m['dialog'], conversation: m['conversation'] };
  });
  afterEach(() => {
    vi.restoreAllMocks();
    Object.assign(window.mnemo as unknown as Record<string, unknown>, saved);
  });

  it('every scripted attachment does exactly what it did before the split', async () => {
    const record = await playTwice(SCENARIOS, async (s) => {
      vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { rec('console.warn', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { rec('console.error', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      return play(s);
    });
    checkGolden(GOLDEN, record);
  }, 120_000);
});
