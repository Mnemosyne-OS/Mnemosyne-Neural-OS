// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useInferenceRunner, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario mounts the hook on a scripted main (`model.infer` answered,
 * held, refused or thrown; chunks and stages pushed as steps; `abort` and
 * `verifyAnswer` scripted) and plays its steps: turns started, pushed
 * chunks, clock ticks, held answers released late, stop, a consented replay,
 * a language change. After every step it records the state the hook exposes
 * (its functions), which of them changed identity, the conversation as the
 * hook left it, and the journal of every side effect in order (each bridge
 * call with its arguments, subscriptions dropped, the streaming flag, focus,
 * the archiver, the verdict store, the brain's comets, warnings).
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { join } from 'node:path';
import { checkGolden, playTwice, plain } from '../../../testing/goldenKit';
import type { Message } from './chatTypes';

type Answer = unknown | { throws: unknown } | 'hold';

const h = vi.hoisted(() => ({
  j: [] as unknown[][],
  answers: {} as Record<string, unknown[]>,
  held: {} as Record<string, Array<() => void>>,
  lang: 'fr',
  manualLocale: undefined as string | undefined,
  docRequest: false,
  chunkFns: [] as Array<(c: unknown) => void>,
  stageFns: [] as Array<(s: unknown) => void>,
}));
const rec = (...e: unknown[]) => { h.j.push(e); };

function answer(channel: string): Promise<unknown> {
  const list = h.answers[channel] ?? [];
  const a = (list.length > 1 ? list.shift() : list[0]) as Answer;
  if (a === 'hold') {
    return new Promise((resolve, reject) => {
      (h.held[channel] ??= []).push(() => {
        const next = (h.answers[`${channel}:released`] ?? [undefined]).shift() as Answer;
        if (next && typeof next === 'object' && 'throws' in next) reject((next as { throws: unknown }).throws);
        else resolve(next);
      });
    });
  }
  if (a && typeof a === 'object' && 'throws' in a) return Promise.reject((a as { throws: unknown }).throws);
  return Promise.resolve(a);
}

const t = (k: string, p?: Record<string, unknown>) => (p ? `${k}${JSON.stringify(p)}` : k);
vi.mock('../../../i18n/useI18n', () => ({ useI18n: () => ({ t, lang: h.lang }) }));
vi.mock('../../../lib/harnessPrefs', async (orig) => ({
  ...(await orig<typeof import('../../../lib/harnessPrefs')>()),
  chatManualLocale: (q: string, lang: string) => { rec('chatManualLocale', q, lang); return h.manualLocale; },
}));
vi.mock('./chatArchiver', () => ({
  detectCreateDocRequest: (text: string) => { rec('detectCreateDocRequest', text); return { matches: h.docRequest }; },
  runArchiver: async (text: string, answerText: string) => { rec('runArchiver', text, answerText); return answer('archiver'); },
}));
vi.mock('../../../lib/modelErrors', () => ({ localizeModelError: (m: string) => `localized(${m})` }));
vi.mock('./verificationOutcomes', () => ({
  rememberOutcome: (at: number, v: unknown) => rec('rememberOutcome', at, v),
  persistOutcome: async (id: string, at: number, v: unknown) => { rec('persistOutcome', id, at, v); },
}));
vi.mock('../../canvas/canvasPan', async (orig) => ({
  ...(await orig<typeof import('../../canvas/canvasPan')>()),
  announceMemoryServed: (e: unknown) => rec('announceMemoryServed', e),
}));

import { useInferenceRunner, type InferRequest } from './useInferenceRunner';

type Hook = ReturnType<typeof useInferenceRunner>;

let unsubs = 0;
function bridge(): Record<string, unknown> {
  return {
    infer: (req: Record<string, unknown>) => { rec('model.infer', req); return answer('infer'); },
    abort: () => { rec('model.abort'); return answer('abort'); },
    verifyAnswer: (token: string, text: string) => { rec('model.verifyAnswer', token, text); return answer('verify'); },
    onChunk: (fn: (c: unknown) => void) => {
      const n = ++unsubs;
      rec('model.onChunk', n);
      h.chunkFns.push(fn);
      return () => rec('unsub chunk', n);
    },
    onStage: (fn: (s: unknown) => void) => {
      const n = ++unsubs;
      rec('model.onStage', n);
      h.stageFns.push(fn);
      return () => rec('unsub stage', n);
    },
  };
}

// ── The script ────────────────────────────────────────────────────────────────
type Step =
  | { label: string; run: (r: Hook) => unknown }
  | { label: string; rerender: true };
interface Scenario {
  name: string;
  opts?: { grounding?: boolean; convId?: string; widgetId?: string };
  set?: () => void;
  steps: Step[];
}
const S = (label: string, run: (r: Hook) => unknown): Step => ({ label, run });
const release = (channel: string): Step => S(`release ${channel}`, () => { h.held[channel]?.shift()?.(); });
const tick = (ms: number): Step => S(`tick ${ms}`, () => { vi.advanceTimersByTime(ms); });
const REQ = (over: Partial<InferRequest> = {}): InferRequest => ({
  prompt: 'P', ragQuery: 'question', systemPrompt: 'SYS', streamIdx: 1, reqTopK: 5, reqQueryMode: 'HYBRID',
  vaultId: 'NOTES', userText: 'question', ...over,
});
const start = (over: Partial<InferRequest> = {}): Step => S(`startInfer${over.streamIdx !== undefined ? ` #${over.streamIdx}` : ''}`, (r) => { void r.startInfer(REQ(over)); });
const chunk = (c: Record<string, unknown>, n?: number): Step => S(`chunk ${JSON.stringify(c)}`, () => { (n ? h.chunkFns[n - 1] : h.chunkFns.at(-1))?.(c); });
const stage = (s: Record<string, unknown>): Step => S(`stage ${String(s['stage'])}`, () => { h.stageFns.at(-1)?.(s); });
const STOP = S('stop()', r => r.stop());
const retry = (idx: number): Step => S(`retry ${idx}`, r => r.retryWithProtectedConsent(idx).then(ok => rec('retry →', ok)));
const switchConv = (id: string): Step => S(`conversation ${id} on screen`, () => { convRef.current = id; });

const refusal = (errorCode: string, more: Record<string, unknown> = {}) => ({ success: false, errorCode, error: `[ERR] ${errorCode}`, ...more });

const SCENARIOS: Scenario[] = [
  {
    name: 'an answer that did not stream, archived as a document with an open code block',
    set: () => { h.docRequest = true; h.answers['infer'] = [{ success: true, text: '<think>hm</think>Voici\n```js\nx' }]; h.answers['archiver'] = ['\n\n📄 saved'] },
    steps: [start()],
  },
  {
    name: 'an answer that did not stream, a document request with closed blocks and no report',
    set: () => { h.docRequest = true; h.answers['infer'] = [{ success: true, text: 'Voici\n```\nx\n```' }]; h.answers['archiver'] = [''] },
    steps: [start()],
  },
  {
    name: 'streamed: stages, chunks, a cut, then main answers',
    set: () => { h.answers['infer'] = ['hold']; h.answers['infer:released'] = [{ success: true }]; },
    steps: [
      start(), stage({ stage: 'searching' }), stage({ stage: 'freeing', freed: ['llama'] }), stage({ stage: 'empty', freed: [] }),
      chunk({ text: 'Bon', done: false }), chunk({ text: '', done: false }), chunk({ text: 'jour', done: false }),
      chunk({ text: '', done: true, cut: 'length', finishReason: 'max_tokens' }), release('infer'),
    ],
  },
  {
    name: 'streamed: done with a cut of no reason, a document not asked',
    set: () => { h.answers['infer'] = ['hold']; h.answers['infer:released'] = [{ success: true, text: 'Salut' }]; },
    steps: [start(), chunk({ text: 'Salut', done: false }), chunk({ text: '', done: true, cut: 'safety' }), release('infer')],
  },
  {
    name: 'streamed then refused: the words stand',
    set: () => { h.answers['infer'] = ['hold']; h.answers['infer:released'] = [refusal('CLOUD_TIMEOUT')]; },
    steps: [start(), chunk({ text: 'Moitié', done: false }), release('infer')],
  },
  {
    name: 'refusals, one per code',
    set: () => {
      h.answers['infer'] = [
        refusal('PROTECTED_VAULT_CLOUD_BLOCKED', { protectedVaults: ['JOURNAL', 'SANTE'] }),
        refusal('PROTECTED_VAULT_CLOUD_BLOCKED'),
        refusal('CLOUD_QUOTA_EXHAUSTED'), refusal('CLOUD_CREDITS_EXHAUSTED'), refusal('no_account'),
        refusal('CLOUD_AUTH_FAILED'), refusal('CLOUD_TIMEOUT'), refusal('CLOUD_RATE_LIMITED'),
        refusal('CLOUD_LOCAL_RATE_LIMITED'), refusal('SOMETHING_ELSE'), { success: false },
      ];
    },
    steps: Array.from({ length: 11 }, () => start()),
  },
  {
    name: 'a protected refusal replayed with consent, then once more',
    set: () => { h.answers['infer'] = [refusal('PROTECTED_VAULT_CLOUD_BLOCKED', { protectedVaults: ['JOURNAL'] }), { success: true, text: 'OK' }]; },
    steps: [start({ conversationLockVaults: ['JOURNAL'] }), retry(1), retry(1), retry(0)],
  },
  {
    name: 'infer throws before and after chunks',
    set: () => { h.answers['infer'] = [{ throws: new Error('ipc gone') }, 'hold']; h.answers['infer:released'] = [{ throws: 'raw' }]; },
    steps: [start(), start(), chunk({ text: 'Déjà', done: false }), release('infer')],
  },
  {
    name: 'the 300 s net with nothing, then the 60 s stall after a word',
    set: () => { h.answers['infer'] = ['hold']; },
    steps: [start(), tick(300_000), start(), chunk({ text: 'Un', done: false }), tick(59_000), chunk({ text: ' deux', done: false }), tick(60_000)],
  },
  {
    name: 'the stall net after a stop does nothing',
    set: () => { h.answers['infer'] = ['hold']; h.answers['abort'] = [{ throws: new Error('abort failed') }]; },
    steps: [start(), chunk({ text: 'Un', done: false }), STOP, tick(60_000), tick(300_000), STOP],
  },
  {
    name: 'the stall net before any word fires 300 s in',
    set: () => { h.answers['infer'] = ['hold']; },
    steps: [start(), tick(299_000), chunk({ text: '', done: false }), tick(1_000)],
  },
  {
    name: 'a grounded answer with sources, comets and a verdict',
    opts: { grounding: true, widgetId: 'chat-1', convId: 'conv-a' },
    set: () => {
      h.answers['infer'] = [{
        success: true, text: '<think>x</think>Réponse', verifyToken: 'tok', readProtectedVaults: ['JOURNAL'],
        ragSources: [{ id: 'r1' }], imageResults: [{ id: 'i1' }, { id: 'i2' }], imageAllPaths: ['a.png'], withheldVaults: ['W'],
      }];
      h.answers['verify'] = [{ success: true, data: { score: 0.9 }, sourceLabels: ['L'], sourceKinds: ['memory'] }];
    },
    steps: [start({ verify: true, conversationId: 'conv-a' })],
  },
  {
    name: 'a verdict that comes back once the conversation was switched, with a detail',
    opts: { convId: 'conv-a' },
    set: () => {
      h.answers['infer'] = [{ success: true, text: 'Réponse', verifyToken: 'tok', provisionalVaults: ['P'] }];
      h.answers['verify'] = ['hold']; h.answers['verify:released'] = [{ success: false, error: 'VERIFY_REFUSED', detail: '429' }];
    },
    steps: [start({ verify: true, conversationId: 'conv-a' }), switchConv('conv-b'), release('verify')],
  },
  {
    name: 'a verdict that fails, one that throws, one that never comes',
    opts: { convId: 'conv-a' },
    set: () => {
      h.answers['infer'] = [{ success: true, text: 'R', verifyToken: 'tok', inactiveVaults: ['I'] }, { success: true, text: 'R', verifyToken: 'tok', imagesOutOfScope: 2 }, { success: true, text: 'R', verifyToken: 'tok', memoryTrimmed: { kept: 1, found: 3, windowTokens: 100, declared: true } }];
      h.answers['verify'] = [{ success: false, error: 'NO_MODEL' }, { throws: new Error('bridge') }, 'hold'];
    },
    steps: [start({ verify: true }), start({ verify: true, conversationId: 'conv-a' }), start({ verify: true, conversationId: 'conv-z' }), tick(100_000)],
  },
  {
    name: 'a verify turn with no token, and org results',
    set: () => { h.answers['infer'] = [{ success: true, text: 'R', orgNotRead: [{ space: 's', reason: 'r' }] }, { success: true, text: 'R', verifyToken: 'tok', orgTrimmed: 2 }]; },
    steps: [start({ verify: true }), start({ verify: false })],
  },
  {
    name: 'the manual locale is sent when the harness asks',
    set: () => { h.manualLocale = 'fr'; h.answers['infer'] = [{ success: true, text: 'R' }]; },
    steps: [start({ ragQuery: undefined, vaultIds: ['A', 'B'], orgSpaces: ['o'], disableRAG: true, disableImageRecall: true, images: [{ mimeType: 'image/png', data: 'x' }] })],
  },
  {
    name: 'main answers nothing, then done arrives',
    set: () => { h.answers['infer'] = [undefined]; },
    steps: [start({ userText: undefined }), chunk({ text: 'Tard', done: false }), chunk({ text: '', done: true })],
  },
  {
    name: 'a newer turn keeps its subscriptions when the older one ends',
    set: () => { h.answers['infer'] = ['hold', 'hold']; h.answers['infer:released'] = [{ success: true, text: 'Vieux' }, { success: true }]; },
    steps: [start(), start({ streamIdx: 3 }), release('infer'), STOP, release('infer')],
  },
  { name: 'stop with nothing running', steps: [STOP] },
  {
    name: 'the language changes',
    steps: [S('to english', () => { h.lang = 'en'; }), { label: 'rerender', rerender: true }],
  },
];

// ── Playing ───────────────────────────────────────────────────────────────────
async function flush(): Promise<void> {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}

function snapshot(r: Hook, prev: Record<string, unknown> | null): { changed: string[]; fns: Record<string, unknown> } {
  const fns: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) if (typeof v === 'function') fns[k] = v;
  const changed = prev ? Object.keys(fns).filter(k => fns[k] !== prev[k]) : [];
  return { changed, fns };
}

let messages: Message[] = [];
const convRef = { current: '' };

async function play(s: Scenario): Promise<unknown> {
  h.j.length = 0;
  h.answers = { infer: [{ success: true, text: 'Réponse' }], abort: [undefined], verify: [{ success: true, data: {} }], archiver: [''] };
  h.held = {};
  h.lang = 'fr';
  h.manualLocale = undefined;
  h.docRequest = false;
  h.chunkFns = [];
  h.stageFns = [];
  unsubs = 0;
  vi.setSystemTime(new Date('2026-12-11T09:00:00Z'));
  messages = [
    { role: 'user', content: 'q' },
    { role: 'mnemosyne', content: '', streaming: true },
    { role: 'user', content: 'q2' },
    { role: 'mnemosyne', content: 'old', streaming: true },
  ] as Message[];
  convRef.current = s.opts?.convId ?? '';
  const m = window.mnemo as unknown as Record<string, unknown>;
  m['model'] = bridge();
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => { rec('requestAnimationFrame'); fn(); return 1; });
  s.set?.();

  const setMessages = (u: unknown) => {
    messages = typeof u === 'function' ? (u as (p: Message[]) => Message[])(messages) : (u as Message[]);
    rec('setMessages', plain(messages));
  };
  const cleanupRef: { current: (() => void) | null } = { current: null };
  const inputRef = { current: { focus: () => rec('input.focus') } as unknown as HTMLTextAreaElement };
  const onGrounding = (v: string[]) => rec('onGrounding', v);
  const options = {
    setMessages: setMessages as never,
    setIsStreaming: (on: boolean) => rec('setIsStreaming', on),
    cleanupRef,
    inputRef,
    ...(s.opts?.grounding ? { onGrounding } : {}),
    ...(s.opts?.convId !== undefined ? { currentConversationId: convRef } : {}),
    ...(s.opts?.widgetId ? { widgetId: s.opts.widgetId } : {}),
  };

  const out: unknown[] = [];
  let prev: Record<string, unknown> | null = null;
  const hook = renderHook(() => useInferenceRunner(options));
  await act(async () => { await flush(); });
  const take = (label: string) => {
    const snap = snapshot(hook.result.current, prev);
    prev = snap.fns;
    out.push({ step: label, changed: snap.changed, slot: cleanupRef.current ? 'held' : 'empty', journal: h.j.splice(0) });
  };
  take('mount');
  for (const step of s.steps) {
    if ('rerender' in step) {
      hook.rerender();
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
  await act(async () => { await flush(); });
  out.push({ step: 'teardown', journal: h.j.splice(0) });
  vi.clearAllTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  return out;
}

const GOLDEN = join(__dirname, 'useInferenceRunner.useInferenceRunner.golden.json');
let savedModel: unknown;

describe('useInferenceRunner, pinned (golden)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date('2026-12-11T09:00:00Z') });
    savedModel = (window.mnemo as unknown as Record<string, unknown>)['model'];
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    (window.mnemo as unknown as Record<string, unknown>)['model'] = savedModel;
  });

  it('every scripted turn exposes and does exactly what it did before the split', async () => {
    const record = await playTwice(SCENARIOS, async (s) => {
      vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { rec('console.warn', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { rec('console.error', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      return play(s);
    });
    checkGolden(GOLDEN, record);
  }, 120_000);
});
