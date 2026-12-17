// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useAltResponse, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario mounts the hook on a scripted main (`model.infer` answered,
 * refused, thrown or held; chunks and stages pushed as steps) with a scripted
 * conversation, and plays its steps: asks for the second opinion, tab
 * switches, pushed chunks, clock ticks, held answers released late. After
 * every step it records which returned functions changed identity, the
 * conversation as the hook left it, the cleanup slot, and the journal of
 * every side effect in order (each bridge call with its arguments, the
 * prompt builders, subscriptions dropped, the streaming flag).
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { join } from 'node:path';
import { checkGolden, playTwice, plain } from '../../../testing/goldenKit';
import type { Message, ChatVaultEntry } from './chatTypes';

type Answer = unknown | { throws: unknown } | 'hold';

const h = vi.hoisted(() => ({
  j: [] as unknown[][],
  answers: {} as Record<string, unknown[]>,
  held: {} as Record<string, Array<() => void>>,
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

vi.mock('../../../lib/modelErrors', () => ({ localizeModelError: (m: string) => `localized(${m})` }));
vi.mock('./turnPrompt', () => ({ composeTurnSystemPrompt: (o: unknown) => { rec('composeTurnSystemPrompt', o); return 'SYS'; } }));
vi.mock('./mbtiLens', () => ({ buildLensBlock: (l: unknown) => `LENS(${String(l)})` }));
vi.mock('./promptBuilders', () => ({
  buildContextPrompt: (history: Array<{ content: string }>, text: string, node: unknown) => {
    rec('buildContextPrompt', history.map(m => m.content), text, node ?? null);
    return 'PROMPT';
  },
}));

import { useAltResponse, type UseAltResponseParams } from './useAltResponse';

type Hook = ReturnType<typeof useAltResponse>;

let unsubs = 0;
function bridge(): Record<string, unknown> {
  return {
    infer: (req: Record<string, unknown>) => { rec('model.infer', req); return answer('infer'); },
    onChunk: (fn: (c: unknown) => void) => { const n = ++unsubs; rec('model.onChunk', n); h.chunkFns.push(fn); return () => rec('unsub chunk', n); },
    onStage: (fn: (s: unknown) => void) => { const n = ++unsubs; rec('model.onStage', n); h.stageFns.push(fn); return () => rec('unsub stage', n); },
  };
}

// ── The script ────────────────────────────────────────────────────────────────
type Step = { label: string; run: (r: Hook) => unknown };
interface Scenario { name: string; vaults?: ChatVaultEntry[]; messages?: Message[]; streaming?: boolean; set?: () => void; steps: Step[] }
const S = (label: string, run: (r: Hook) => unknown): Step => ({ label, run });
const release = (channel: string): Step => S(`release ${channel}`, () => { h.held[channel]?.shift()?.(); });
const tick = (ms: number): Step => S(`tick ${ms}`, () => { vi.advanceTimersByTime(ms); });
const gen = (idx: number): Step => S(`generate ${idx}`, (r) => { void r.generateAltResponse(idx); });
const tab = (idx: number, which: 'current' | 'alt'): Step => S(`switch ${idx} → ${which}`, r => r.switchTab(idx, which));
const chunk = (c: Record<string, unknown>): Step => S(`chunk ${JSON.stringify(c)}`, () => { h.chunkFns.at(-1)?.(c); });
const stage = (s: string): Step => S(`stage ${s}`, () => { h.stageFns.at(-1)?.({ stage: s }); });
const clearSlot = S('the stop clears the slot', () => { slot.current = null; });

const VAULTS = [{ id: 'V-NOTES', name: 'Mes Notes' }, { id: 'V-CODE', name: 'Code' }] as ChatVaultEntry[];
const CONV = [
  { role: 'mnemosyne', content: 'Bonjour' },
  { role: 'user', content: 'Première', focusedNode: 'n1' },
  { role: 'mnemosyne', content: 'R1', ragScope: { vaultId: 'V-NOTES' } },
  { role: 'user', content: 'Deuxième' },
  { role: 'mnemosyne', content: 'R2', ragScope: { vaultId: 'V-CODE' } },
  { role: 'mnemosyne', content: 'R3', altContent: 'déjà' },
  { role: 'mnemosyne', content: 'R4', isGeneratingAlt: true },
] as unknown as Message[];

const SCENARIOS: Scenario[] = [
  { name: 'nothing to do: no message, a question, while streaming', steps: [gen(42), gen(1)] },
  { name: 'nothing to do while streaming', streaming: true, steps: [gen(2)] },
  { name: 'nothing to do without a notes vault', vaults: [{ id: 'V-CODE', name: 'Code' }] as ChatVaultEntry[], steps: [gen(2)] },
  {
    name: 'grounded in notes: asked again without the filter, streamed to the end',
    set: () => { h.answers['infer'] = ['hold']; h.answers['infer:released'] = [{ success: true, ragSources: [{ id: 's1' }] }]; },
    steps: [gen(2), stage('searching'), chunk({ text: 'Al', done: false }), chunk({ text: '', done: false }), chunk({ text: 'ter', done: false }), chunk({ text: '', done: true }), release('infer')],
  },
  {
    name: 'grounded elsewhere: asked of the notes, answered without streaming',
    set: () => { h.answers['infer'] = [{ success: true, text: 'x', ragSources: [{ id: 's2' }] }]; },
    steps: [gen(4)],
  },
  {
    name: 'no question before it, no answer object',
    messages: [{ role: 'mnemosyne', content: 'Seul' }] as Message[],
    set: () => { h.answers['infer'] = [undefined]; },
    steps: [gen(0)],
  },
  {
    name: 'refusals: protected with and without vaults, credit, unknown, nothing said',
    set: () => {
      h.answers['infer'] = [
        { success: false, errorCode: 'PROTECTED_VAULT_CLOUD_BLOCKED', error: 'E', protectedVaults: ['JOURNAL', 'SANTE'] },
        { success: false, errorCode: 'PROTECTED_VAULT_CLOUD_BLOCKED', error: 'E' },
        { success: false, errorCode: 'CLOUD_CREDITS_EXHAUSTED', error: 'E' },
        { success: false, errorCode: 'OTHER', error: 'boom' },
        { success: false },
      ];
    },
    steps: [gen(2), gen(2), gen(2), gen(2), gen(4)],
  },
  {
    name: 'refused after words arrived',
    set: () => { h.answers['infer'] = ['hold']; h.answers['infer:released'] = [{ success: false, error: 'late' }]; },
    steps: [gen(2), chunk({ text: 'Mot', done: false }), release('infer')],
  },
  {
    name: 'infer throws',
    set: () => { h.answers['infer'] = [{ throws: new Error('ipc') }]; },
    steps: [gen(2)],
  },
  {
    name: 'the 300 s net, then the 60 s stall',
    set: () => { h.answers['infer'] = ['hold']; },
    steps: [gen(2), tick(300_000), gen(4), chunk({ text: 'Un', done: false }), tick(59_000), chunk({ text: 'Deux', done: false }), tick(60_000)],
  },
  {
    name: 'the nets after a stop do nothing',
    set: () => { h.answers['infer'] = ['hold']; },
    steps: [gen(2), clearSlot, tick(300_000), gen(4), chunk({ text: 'Un', done: false }), clearSlot, tick(60_000)],
  },
  {
    name: 'an older alternative ends after a newer one took the slot',
    set: () => { h.answers['infer'] = ['hold', 'hold']; h.answers['infer:released'] = [{ success: true }, { success: true }]; },
    steps: [gen(2), gen(4), release('infer'), release('infer')],
  },
  {
    name: 'tabs: alt asks, alt shown, current shown, generating, unknown, a question',
    set: () => { h.answers['infer'] = [{ success: true }]; },
    steps: [tab(99, 'alt'), tab(1, 'alt'), tab(5, 'alt'), tab(5, 'current'), tab(6, 'alt'), tab(2, 'alt')],
  },
];

// ── Playing ───────────────────────────────────────────────────────────────────
async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

let messages: Message[] = [];
const slot: { current: (() => void) | null } = { current: null };

async function play(s: Scenario): Promise<unknown> {
  h.j.length = 0;
  h.answers = { infer: [{ success: true }] };
  h.held = {};
  h.chunkFns = [];
  h.stageFns = [];
  unsubs = 0;
  slot.current = null;
  messages = structuredClone(s.messages ?? CONV);
  const m = window.mnemo as unknown as Record<string, unknown>;
  m['model'] = bridge();
  s.set?.();

  const setMessages = (u: unknown) => {
    messages = typeof u === 'function' ? (u as (p: Message[]) => Message[])(messages) : (u as Message[]);
    rec('setMessages', plain(messages));
  };
  const params: UseAltResponseParams = {
    messages, setMessages: setMessages as never, isStreaming: s.streaming ?? false,
    setIsStreaming: (v: boolean) => rec('setIsStreaming', v),
    vaultList: s.vaults ?? VAULTS, cleanupRef: slot, personaBlock: 'PERSONA', mbtiLens: 'INTJ' as never,
    profile: { name: 'Tony' }, lang: 'fr', topK: 7, queryMode: 'HYBRID', thinkingMode: 'auto' as never,
    lambda: 0.6, openMind: true, voiceMode: false, companionVoice: false,
    protectedLock: { vaults: ['JOURNAL'], since: '2026-12-01' },
    t: (k: string, v?: Record<string, string | number>) => (v ? `${k}${JSON.stringify(v)}` : k),
  };

  const out: unknown[] = [];
  let prev: Record<string, unknown> | null = null;
  const hook = renderHook(() => useAltResponse(params));
  const take = (label: string) => {
    const fns: Record<string, unknown> = { ...hook.result.current };
    const changed = prev ? Object.keys(fns).filter(k => fns[k] !== prev![k]) : [];
    prev = fns;
    out.push({ step: label, changed, slot: slot.current ? 'held' : 'empty', journal: h.j.splice(0) });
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
  vi.clearAllTimers();
  vi.restoreAllMocks();
  return out;
}

const GOLDEN = join(__dirname, 'useAltResponse.useAltResponse.golden.json');
let savedModel: unknown;

describe('useAltResponse, pinned (golden)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    savedModel = (window.mnemo as unknown as Record<string, unknown>)['model'];
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    (window.mnemo as unknown as Record<string, unknown>)['model'] = savedModel;
  });

  it('every scripted second opinion does exactly what it did before the split', async () => {
    const record = await playTwice(SCENARIOS, play);
    checkGolden(GOLDEN, record);
  }, 120_000);
});
