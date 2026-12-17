// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useConversationManager, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario mounts the hook inside a small harness that owns what the
 * Chat widget owns (the messages, the streaming flag, the memory mode, the
 * target vault, the read scope), on a scripted main (`conversation.list`,
 * `get`, `save`, `delete`, `vectorize`: answered, refused, thrown or held),
 * and plays its steps: messages changing, the 500 ms autosave, switches,
 * loads, deletes, renames, colours, pins, the protected lock, a broadcast
 * from another window. After every step it records the state the hook
 * exposes, which returned functions changed identity, the widget's state,
 * and the journal of every side effect in order.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useCallback, useState } from 'react';
import { join } from 'node:path';
import { checkGolden, playTwice, plain } from '../../../testing/goldenKit';
import type { Message } from './chatTypes';

type Answer = unknown | { throws: unknown } | 'hold';

const h = vi.hoisted(() => ({
  j: [] as unknown[][],
  answers: {} as Record<string, unknown[]>,
  held: {} as Record<string, Array<() => void>>,
  ids: 0,
  storageThrows: false,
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
  return Promise.resolve(structuredClone(a));
}

vi.mock('./chatTypes', async (orig) => ({
  ...(await orig<typeof import('./chatTypes')>()),
  genConvId: () => `conv-${++h.ids}`,
}));
vi.mock('./verificationOutcomes', async (orig) => ({
  ...(await orig<typeof import('./verificationOutcomes')>()),
  resolvePending: (v: unknown) => { rec('resolvePending', v ?? null); return v; },
}));

import { useConversationManager } from './useConversationManager';

const t = (k: string) => `t:${k}`;
const inputRef = { current: { focus: () => rec('input.focus') } as unknown as HTMLTextAreaElement };

/** The widget around the hook: its own state, every setter journaled. */
function useHarness() {
  const [messages, setMessagesRaw] = useState<Message[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [vecMode, setVecModeRaw] = useState<VectorizationMode>('live');
  const [targetVaultId, setTargetRaw] = useState('');
  const [ragScopeVaultIds, setScopeRaw] = useState<string[]>([]);
  const setMessages = useCallback((u: Message[] | ((p: Message[]) => Message[])) => {
    setMessagesRaw((prev) => { const next = typeof u === 'function' ? u(prev) : u; rec('setMessages', plain(next)); return next; });
  }, []);
  const setVecMode = useCallback((m: VectorizationMode) => { rec('setVecMode', m); setVecModeRaw(m); }, []);
  const setTargetVaultId = useCallback((id: string) => { rec('setTargetVaultId', id); setTargetRaw(id); }, []);
  const setRagScopeVaultIds = useCallback((ids: string[]) => { rec('setRagScopeVaultIds', ids); setScopeRaw(ids); }, []);
  const mgr = useConversationManager({
    messages, setMessages: setMessages as never, isStreaming, vecMode, setVecMode, targetVaultId, setTargetVaultId,
    ragScopeVaultIds, setRagScopeVaultIds, inputRef, t,
  });
  return { mgr, widget: { messages, isStreaming, vecMode, targetVaultId, ragScopeVaultIds }, set: { setMessagesRaw, setIsStreaming, setVecModeRaw, setTargetRaw, setScopeRaw } };
}
type Harness = ReturnType<typeof useHarness>;

function bridge(): Record<string, unknown> {
  const call = (channel: string) => (...args: unknown[]) => { rec(`conversation.${channel}`, ...args.map(a => plain(a))); return answer(channel); };
  return { list: call('list'), get: call('get'), save: call('save'), delete: call('delete'), vectorize: call('vectorize') };
}

// ── The script ────────────────────────────────────────────────────────────────
type Step = { label: string; run: (r: Harness) => unknown };
interface Scenario { name: string; set?: () => void; steps: Step[] }
const S = (label: string, run: (r: Harness) => unknown): Step => ({ label, run });
const release = (channel: string): Step => S(`release ${channel}`, () => { h.held[channel]?.shift()?.(); });
const tick = (ms: number): Step => S(`tick ${ms}`, () => { vi.advanceTimersByTime(ms); });
const say = (...msgs: Array<Partial<Message>>): Step => S(`messages: ${msgs.length}`, (r) => { r.set.setMessagesRaw(msgs as Message[]); });
const streaming = (on: boolean): Step => S(`streaming ${on}`, (r) => { r.set.setIsStreaming(on); });
const U = (content: string): Partial<Message> => ({ role: 'user', content });
const A = (content: string, more: Partial<Message> = {}): Partial<Message> => ({ role: 'mnemosyne', content, ...more });

const STORED = {
  id: 'conv-x', title: 'Stockée', color: '#f00', pinned: true, vectorizationMode: 'manual', targetVaultId: 'NOTES',
  ragScopeVaultIds: ['A', 'B'], protectedLock: { vaults: ['JOURNAL'], since: '2026-12-01T00:00:00Z' },
  messages: [
    { role: 'user', content: 'Q', activeTab: undefined, spoken: true, command: false, aside: '' },
    { role: 'mnemosyne', content: 'R', activeTab: 'alt', verification: { status: 'pending', startedAt: 1 }, imageResults: [{ id: 'i' }] },
  ],
};

const SCENARIOS: Scenario[] = [
  { name: 'mount: the list, the history closed', steps: [S('look', () => {})] },
  {
    name: 'mount: a list that fails, the history stored open, then toggled with a storage that refuses',
    set: () => { h.answers['list'] = [{ throws: new Error('ipc') }]; localStorage.setItem('mnemo:chat_history_open', '1'); },
    steps: [S('close', r => r.mgr.setShowHistory(false)), S('storage refuses, open', (r) => { h.storageThrows = true; r.mgr.setShowHistory(true); })],
  },
  {
    name: 'mount: a storage that cannot be read',
    set: () => { h.storageThrows = true; },
    steps: [S('look', () => {})],
  },
  { name: 'another window changed the list', steps: [S('broadcast', () => { window.dispatchEvent(new CustomEvent('conv:changed')); })] },
  {
    name: 'autosave: debounced, titled from the first question, mirrored live',
    steps: [
      say(A('Bonjour')), tick(600),
      say(A('Bonjour'), U('Ma question qui est assez longue pour dépasser soixante caractères sans aucun doute ici')),
      tick(200), say(A('Bonjour'), U('Ma question'), A('…', { streaming: true })), tick(600),
      say(A('Bonjour'), U('Ma question'), A('Réponse', { ragScope: 'NOTES' as never, imageResults: [{ thumbDataUrl: 'data:x', path: 'p' }] as never, spoken: true })),
      tick(499), tick(1), tick(10),
      say(A('Bonjour'), U('Ma question'), A('Réponse', { ragScope: 'NOTES' as never, imageResults: [{ thumbDataUrl: 'data:x', path: 'p' }] as never, spoken: true })),
      tick(600),
    ],
  },
  {
    name: 'autosave: refused, thrown, and the live mirror failing',
    set: () => { h.answers['save'] = [false, { throws: new Error('disk') }, true]; h.answers['vectorize'] = [{ throws: new Error('embed') }]; },
    steps: [say(U('Un')), tick(600), say(U('Un'), A('Deux')), tick(600), say(U('Un'), A('Trois')), tick(600)],
  },
  {
    name: 'autosave: no mirror while streaming or in manual mode, a target vault given',
    steps: [
      S('target', r => r.set.setTargetRaw('NOTES')), streaming(true), say(U('Un')), tick(600),
      streaming(false), tick(600), S('manual', r => r.set.setVecModeRaw('manual' as never)), say(U('Un'), A('Deux')), tick(600),
      S('scope', r => r.set.setScopeRaw(['A', 'B'])), tick(600), S('scope one', r => r.set.setScopeRaw(['A'])), tick(600),
    ],
  },
  {
    name: 'new conversation: refused while streaming, then flushing the pending save',
    steps: [streaming(true), S('new', r => r.mgr.newConversation()), streaming(false), say(U('Un')), tick(100), S('new', r => r.mgr.newConversation()), tick(600)],
  },
  {
    name: 'a save that answers after the switch does not stamp the new conversation',
    set: () => { h.answers['save'] = ['hold']; h.answers['save:released'] = [true]; },
    steps: [say(U('Un')), tick(600), S('new', r => r.mgr.newConversation()), release('save'), say(U('Un')), tick(600)],
  },
  {
    name: 'load: refused while streaming, missing, then a full conversation',
    set: () => { h.answers['get'] = [null, STORED]; },
    steps: [
      streaming(true), S('load', r => r.mgr.loadConversation('conv-x')), streaming(false),
      say(U('Avant')), tick(100),
      S('load missing', r => r.mgr.loadConversation('nope')), S('load', r => r.mgr.loadConversation('conv-x')), tick(600),
    ],
  },
  {
    name: 'load: a conversation saved with no target, no list scope',
    set: () => { h.answers['get'] = [{ id: 'conv-y', title: 'Y', vectorizationMode: 'live', ragScopeVaultId: 'NOTES', messages: [{ role: 'user', content: 'Q' }] }]; },
    steps: [S('load', r => r.mgr.loadConversation('conv-y')), tick(600)],
  },
  {
    name: 'the protected lock: added, merged, unchanged, lifted',
    steps: [
      S('none', r => r.mgr.lockProtected([], '2026-12-11T09:00:00Z')),
      S('lock', r => r.mgr.lockProtected(['JOURNAL'], '2026-12-11T09:00:00Z')),
      S('same', r => r.mgr.lockProtected(['JOURNAL'], '2026-12-11T10:00:00Z')),
      S('more', r => r.mgr.lockProtected(['SANTE', 'JOURNAL'], '2026-12-11T11:00:00Z')),
      say(U('Un')), tick(600),
      S('lift', r => r.mgr.clearProtectedLock()), tick(600),
    ],
  },
  {
    name: 'delete: the active one while streaming, the active one, another one',
    steps: [
      say(U('Un')), streaming(true), S('delete active', r => r.mgr.deleteConversation('conv-1')),
      streaming(false), tick(100), S('delete active, forget', r => r.mgr.deleteConversation('conv-1', true)), tick(600),
      S('delete other', r => r.mgr.deleteConversation('conv-other')),
    ],
  },
  {
    name: 'rename: empty, the active one saved, refused, thrown, another, a missing one',
    set: () => { h.answers['save'] = [true, false, { throws: new Error('ipc') }, { throws: new Error('ipc') }, true]; h.answers['get'] = [{ id: 'o', title: 'Old', messages: [] }, null]; },
    steps: [
      S('empty', r => r.mgr.renameConversation('conv-1', '   ')),
      say(U('Un')), tick(100),
      S('rename active', r => r.mgr.renameConversation('conv-1', '  Nouveau  ')),
      S('rename refused', r => r.mgr.renameConversation('conv-1', 'Encore')), tick(600),
      S('rename thrown', r => r.mgr.renameConversation('conv-1', 'Toujours')), tick(600),
      S('rename other', r => r.mgr.renameConversation('o', 'Autre')),
      S('rename missing', r => r.mgr.renameConversation('m', 'Rien')),
    ],
  },
  {
    name: 'colour and pin: the active one, another, a missing one',
    set: () => { h.answers['get'] = [{ id: 'o', title: 'O', messages: [] }, null, { id: 'o', title: 'O', pinned: true, messages: [] }, null]; },
    steps: [
      say(U('Un')),
      S('colour active', r => r.mgr.setConversationColor('conv-1', '#0f0')),
      S('clear colour active', r => r.mgr.setConversationColor('conv-1', undefined)),
      S('colour other', r => r.mgr.setConversationColor('o', '#00f')),
      S('colour missing', r => r.mgr.setConversationColor('m', '#00f')),
      S('pin active', r => r.mgr.togglePinned('conv-1')), S('unpin active', r => r.mgr.togglePinned('conv-1')),
      S('pin other', r => r.mgr.togglePinned('o')), S('pin missing', r => r.mgr.togglePinned('m')),
      tick(600),
    ],
  },
];

// ── Playing ───────────────────────────────────────────────────────────────────
async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

function snapshot(r: Harness, prev: Record<string, unknown> | null): { state: unknown; changed: string[]; fns: Record<string, unknown> } {
  const fns: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r.mgr)) if (typeof v === 'function') fns[k] = v;
  const changed = prev ? Object.keys(fns).filter(k => fns[k] !== prev[k]) : [];
  return { state: plain({ ...r.mgr, widget: r.widget }), changed, fns };
}

async function play(s: Scenario): Promise<unknown> {
  h.j.length = 0;
  h.answers = { list: [[{ id: 'conv-a', title: 'A' }]], get: [null], save: [true], delete: [undefined], vectorize: [undefined] };
  h.held = {};
  h.ids = 0;
  h.storageThrows = false;
  vi.setSystemTime(new Date('2026-12-11T09:00:00Z'));
  localStorage.clear();
  const m = window.mnemo as unknown as Record<string, unknown>;
  m['conversation'] = bridge();
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => { rec('requestAnimationFrame'); fn(); return 1; });
  const store = window.localStorage;
  const setItem = store.setItem.bind(store);
  const getItem = store.getItem.bind(store);
  vi.spyOn(store, 'setItem').mockImplementation((k: string, v: string) => { rec('localStorage.setItem', k, v); if (h.storageThrows) throw new Error('quota'); setItem(k, v); });
  vi.spyOn(store, 'getItem').mockImplementation((k: string) => { if (h.storageThrows) throw new Error('denied'); return getItem(k); });
  s.set?.();

  const out: unknown[] = [];
  let prev: Record<string, unknown> | null = null;
  const hook = renderHook(() => useHarness());
  await act(async () => { await flush(); });
  const take = (label: string) => {
    const snap = snapshot(hook.result.current, prev);
    prev = snap.fns;
    out.push({ step: label, state: snap.state, changed: snap.changed, journal: h.j.splice(0) });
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
  await act(async () => { await flush(); });
  out.push({ step: 'teardown', journal: h.j.splice(0) });
  vi.clearAllTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  return out;
}

const GOLDEN = join(__dirname, 'useConversationManager.useConversationManager.golden.json');
let savedConv: unknown;

describe('useConversationManager, pinned (golden)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date('2026-12-11T09:00:00Z') });
    savedConv = (window.mnemo as unknown as Record<string, unknown>)['conversation'];
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    (window.mnemo as unknown as Record<string, unknown>)['conversation'] = savedConv;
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
