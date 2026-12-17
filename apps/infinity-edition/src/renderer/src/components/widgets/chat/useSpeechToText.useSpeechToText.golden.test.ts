// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useSpeechToText, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario mounts the hook on a scripted main (`stt.status`, the live
 * stream's start, stages, partials and stop, the batch transcriptions), a
 * scripted batch recorder (`useMicRecorder`, its start answer and the clip
 * its stop hands back) and a scripted PCM capture, then plays its steps:
 * presses, pushed stages and partials, held answers released late, aborts,
 * an unmount. After every step it records the state the hook exposes, which
 * returned functions changed identity, and the journal of every side effect
 * in order.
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
  held: {} as Record<string, Array<() => void>>,
  model: 'gpu-small',
  choice: 'stream' as string | null,
  stageFns: [] as Array<(p: unknown) => void>,
  partialFns: [] as Array<(p: unknown) => void>,
  chunkFns: [] as Array<(pcm: Float32Array) => void>,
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

vi.mock('./useMicRecorder', async () => {
  const React = await import('react');
  return {
    useMicRecorder: () => {
      const [recording, setRecording] = React.useState(false);
      const start = React.useCallback(async () => {
        rec('mic.start');
        const ok = await answer('micStart') as boolean;
        if (ok) setRecording(true);
        return ok;
      }, []);
      const stop = React.useCallback(async () => {
        rec('mic.stop');
        setRecording(false);
        const size = await answer('micStop') as number | null;
        return size ? new Blob([new Uint8Array(size)]) : null;
      }, []);
      const cancel = React.useCallback(() => { rec('mic.cancel'); setRecording(false); }, []);
      return { recording, start, stop, cancel };
    },
  };
});
vi.mock('./audioDecode', () => ({
  blobToPcm16k: async (blob: Blob) => {
    rec('blobToPcm16k', blob.size);
    const d = await answer('decode') as { len: number; amp: number };
    return new Float32Array(d.len).fill(d.amp);
  },
  pcmBuffer: (pcm: Float32Array) => ({ pcm: pcm.length }),
  pcmToWav: (pcm: Float32Array) => ({ wav: pcm.length }),
}));
vi.mock('./sttModels', () => ({
  readSttModel: () => h.model,
  isGpuSidecarModel: (m: string) => m.startsWith('gpu'),
  resolveSttEngine: (status: unknown, opts: unknown) => { rec('resolveSttEngine', status, opts); return h.choice; },
}));
vi.mock('./pcmCapture', () => ({
  startPcmCapture: async (onChunk: (pcm: Float32Array) => void) => {
    const n = h.chunkFns.length + 1;
    rec('startPcmCapture', n);
    h.chunkFns.push(onChunk);
    const r = await answer('capture') as { stopThrows?: boolean };
    return { stop: async () => { rec('capture.stop', n); if (r?.stopThrows) throw new Error('capture stuck'); } };
  },
}));

import { useSpeechToText } from './useSpeechToText';

type Hook = ReturnType<typeof useSpeechToText>;

function bridge(): Record<string, unknown> {
  const call = (channel: string) => (...args: unknown[]) => { rec(`stt.${channel}`, ...args); return answer(channel); };
  let offs = 0;
  return {
    status: call('status'),
    streamStart: call('streamStart'),
    streamStop: call('streamStop'),
    streamChunk: (b: unknown) => { rec('stt.streamChunk', b); },
    transcribeLocal: call('transcribeLocal'),
    transcribeCloud: call('transcribeCloud'),
    onStreamStage: (fn: (p: unknown) => void) => { const n = ++offs; rec('onStreamStage', n); h.stageFns.push(fn); return () => rec('offStage', n); },
    onStreamPartial: (fn: (p: unknown) => void) => { const n = ++offs; rec('onStreamPartial', n); h.partialFns.push(fn); return () => rec('offPartial', n); },
  };
}

// ── The script ────────────────────────────────────────────────────────────────
type Step =
  | { label: string; run: (r: Hook) => unknown }
  | { label: string; unmount: true };
interface Scenario { name: string; set?: () => void; steps: Step[] }
const S = (label: string, run: (r: Hook) => unknown): Step => ({ label, run });
const release = (channel: string): Step => S(`release ${channel}`, () => { h.held[channel]?.shift()?.(); });
const tick = (ms: number): Step => S(`tick ${ms}`, () => { vi.advanceTimersByTime(ms); });
const UNMOUNT: Step = { label: 'unmount', unmount: true };
const cb = {
  onText: (t: string) => rec('onText', t),
  onError: (e: string) => rec('onError', e),
  onPartial: (t: string) => rec('onPartial', t),
};
/** A press, not awaited. `live` passes onPartial (the composer that can show partials). */
const press = (o: { live?: boolean; noError?: boolean; lang?: string } = {}): Step => S(`toggle${o.live ? ' (live)' : ''}`, (r) => {
  void r.toggle(o.lang ?? 'fr', cb.onText, o.noError ? undefined : cb.onError, o.live ? cb.onPartial : undefined);
});
const stage = (s: string): Step => S(`stage ${s}`, () => { h.stageFns.at(-1)?.({ stage: s }); });
const partial = (committed: string, p: string): Step => S(`partial «${p}»`, () => { h.partialFns.at(-1)?.({ committed, partial: p }); });
const chunk = (n: number): Step => S(`chunk ${n}`, () => { h.chunkFns.at(-1)?.(new Float32Array(n)); });
const ABORT = S('abort()', r => r.abort());

const READY = { success: true, data: { cloudReady: true, cloudProvider: 'openai', localReady: true } };

const SCENARIOS: Scenario[] = [
  { name: 'mount: status read', steps: [S('look', () => {})] },
  { name: 'mount: status refused', set: () => { h.answers['status'] = [{ success: false }]; }, steps: [S('look', () => {})] },
  { name: 'mount: status throws', set: () => { h.answers['status'] = [{ throws: new Error('bridge') }]; }, steps: [S('refresh', r => r.refreshStatus())] },
  { name: 'mount: a stored local engine', set: () => { localStorage.setItem('mnemo:chat_stt_engine', 'local'); h.answers['status'] = [{ success: true, data: { cloudReady: false, cloudProvider: '', localReady: false } }]; }, steps: [S('look', () => {})] },
  {
    name: 'engine set, stored, and a storage that refuses',
    steps: [
      S('local', r => r.setEngine('local')), S('cloud', r => r.setEngine('cloud')),
      S('storage refuses', (r) => { vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => { throw new Error('quota'); }); r.setEngine('local'); }),
    ],
  },
  {
    name: 'live: start, stages, partials, chunks, then stop with a clean final',
    set: () => { h.answers['streamStop'] = [{ success: true, text: 'Bonjour  le monde' }]; },
    steps: [press({ live: true }), stage('loading'), stage('ready'), partial('bonjour', 'le'), chunk(100), press({ live: true })],
  },
  {
    name: 'live: stopped, the final goes to onText when no partial handler',
    set: () => { h.answers['streamStop'] = [{ success: true, text: 'Salut' }, { success: false, error: 'GONE' }, { success: false }, { throws: new Error('pipe') }, { throws: 'raw' }]; },
    steps: [
      press({ live: true }), press(),
      press({ live: true }), press({ live: true }),
      press({ live: true }), press({ live: true, noError: true }),
      press({ live: true }), press({ live: true }),
      press({ live: true }), press({ live: true }),
    ],
  },
  {
    name: 'live: the final transcription aborted, then answering',
    set: () => { h.answers['streamStop'] = ['hold', 'hold']; h.answers['streamStop:released'] = [{ success: true, text: 'Tard' }, { throws: new Error('late') }]; },
    steps: [press({ live: true }), press({ live: true }), ABORT, release('streamStop'), press({ live: true }), press({ live: true }), ABORT, release('streamStop')],
  },
  {
    name: 'live: the start refused, with and without a reason',
    set: () => { h.answers['streamStart'] = [{ success: false, error: 'NO_GPU' }, { success: false }, null]; },
    steps: [press({ live: true }), press({ live: true }), press({ live: true, noError: true })],
  },
  {
    name: 'live: a double press while the engine warms up, then aborted',
    set: () => { h.answers['streamStart'] = ['hold']; h.answers['streamStart:released'] = [{ success: true }]; },
    steps: [press({ live: true }), stage('checking'), press({ live: true }), ABORT, stage('loading'), release('streamStart')],
  },
  {
    name: 'live: unmounted while the engine warms up',
    set: () => { h.answers['streamStart'] = ['hold']; h.answers['streamStart:released'] = [{ success: false, error: 'LATE' }]; },
    steps: [press({ live: true }), UNMOUNT, release('streamStart')],
  },
  {
    name: 'live: aborted while the mic opens, the mic refuses to close',
    set: () => { h.answers['capture'] = ['hold']; h.answers['capture:released'] = [{ stopThrows: true }]; },
    steps: [press({ live: true }), ABORT, partial('', 'perdu'), release('capture')],
  },
  {
    name: 'live: the mic open times out, then opens anyway',
    set: () => { h.answers['capture'] = ['hold']; h.answers['capture:released'] = [{ stopThrows: true }]; },
    steps: [press({ live: true }), tick(15_001), release('capture')],
  },
  {
    name: 'live: the mic times out and the start error teardown',
    set: () => { h.answers['capture'] = ['hold']; h.answers['capture:released'] = [{}]; },
    steps: [press({ live: true, noError: true }), tick(15_001), release('capture')],
  },
  {
    name: 'live: the engine never answers the start',
    set: () => { h.answers['streamStart'] = ['hold']; },
    steps: [press({ live: true }), tick(45_001)],
  },
  {
    name: 'live: unmounted while streaming, and its stops fail',
    set: () => { h.answers['capture'] = [{ stopThrows: true }]; h.answers['streamStop'] = [{ throws: new Error('gone') }]; },
    steps: [press({ live: true }), UNMOUNT, chunk(10), partial('', 'après')],
  },
  {
    name: 'live: a model changed since the mount is probed again',
    set: () => { h.answers['status'] = [READY, { success: false }, READY]; },
    steps: [S('model changed', () => { h.model = 'gpu-large'; }), press({ live: true }), S('model changed again', () => { h.model = 'gpu-xl'; }), press({ live: true })],
  },
  {
    name: 'batch: recorded, then transcribed locally',
    set: () => { localStorage.setItem('mnemo:chat_stt_engine', 'local'); h.choice = 'local'; h.answers['transcribeLocal'] = [{ success: true, text: 'Bonjour  toi' }]; },
    steps: [press(), press({ lang: 'en' })],
  },
  {
    name: 'batch: a stream model in batch mode transcribes locally, a cleaned-away text says nothing',
    set: () => { h.answers['transcribeLocal'] = [{ success: true, text: ' . ' }]; },
    steps: [press(), press()],
  },
  {
    name: 'batch: cloud, refused, refused silently, nothing, thrown',
    set: () => {
      h.choice = 'cloud'; h.model = 'whisper-base';
      h.answers['transcribeCloud'] = [{ success: false, error: 'KEY' }, { success: false }, { success: true }, { throws: 'raw' }, { throws: new Error('net') }];
    },
    steps: [press(), press(), press(), press(), press(), press(), press(), press(), press(), press({ noError: true })],
  },
  {
    name: 'batch: no clip, no engine, too short, too quiet',
    set: () => {
      h.choice = 'cloud';
      h.answers['micStop'] = [null, 1000];
      h.answers['decode'] = [{ len: 4000, amp: 0.1 }, { len: 16000, amp: 0.001 }];
    },
    steps: [
      press(), press(),
      press(), S('no engine', () => { h.choice = null; }), press(),
      S('engine back', () => { h.choice = 'cloud'; }), press(), press(),
      press(), press(),
    ],
  },
  {
    name: 'batch: the transcription aborted, then answering or throwing',
    set: () => { h.choice = 'cloud'; h.answers['transcribeCloud'] = ['hold', 'hold']; h.answers['transcribeCloud:released'] = [{ success: true, text: 'Tard' }, { throws: new Error('late') }]; },
    steps: [press(), press(), ABORT, release('transcribeCloud'), press(), press(), ABORT, release('transcribeCloud')],
  },
  {
    name: 'batch: the mic refuses',
    set: () => { h.choice = 'cloud'; h.answers['micStart'] = [false]; },
    steps: [press(), press({ noError: true }), S('cancel', r => r.cancel())],
  },
];

// ── Playing ───────────────────────────────────────────────────────────────────
async function flush(): Promise<void> {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}

function snapshot(r: Hook, prev: Record<string, unknown> | null): { state: unknown; changed: string[]; fns: Record<string, unknown> } {
  const fns: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) if (typeof v === 'function') fns[k] = v;
  const changed = prev ? Object.keys(fns).filter(k => fns[k] !== prev[k]) : [];
  return { state: plain(r), changed, fns };
}

async function play(s: Scenario): Promise<unknown> {
  h.j.length = 0;
  h.answers = {
    status: [READY], streamStart: [{ success: true }], streamStop: [{ success: true, text: 'Fin' }], capture: [{}],
    micStart: [true], micStop: [1000], decode: [{ len: 16000, amp: 0.1 }],
    transcribeLocal: [{ success: true, text: 'Local' }], transcribeCloud: [{ success: true, text: 'Cloud' }],
  };
  h.held = {};
  h.model = 'gpu-small';
  h.choice = 'stream';
  h.stageFns = [];
  h.partialFns = [];
  h.chunkFns = [];
  localStorage.clear();
  const m = window.mnemo as unknown as Record<string, unknown>;
  m['stt'] = bridge();
  s.set?.();

  const out: unknown[] = [];
  let prev: Record<string, unknown> | null = null;
  const hook = renderHook(() => useSpeechToText());
  await act(async () => { await flush(); });
  let mounted = true;
  const take = (label: string) => {
    const snap = snapshot(hook.result.current, prev);
    prev = snap.fns;
    out.push({ step: label, state: snap.state, changed: snap.changed, journal: h.j.splice(0) });
  };
  take('mount');
  for (const step of s.steps) {
    if ('unmount' in step) {
      hook.unmount();
      mounted = false;
      await act(async () => { await flush(); });
    } else {
      const current = hook.result.current;
      await act(async () => {
        await step.run(current);
        await flush();
      });
    }
    if (mounted) take(step.label);
    else out.push({ step: step.label, journal: h.j.splice(0) });
  }
  if (mounted) hook.unmount();
  await act(async () => { await flush(); });
  out.push({ step: 'teardown', journal: h.j.splice(0) });
  vi.clearAllTimers();
  vi.restoreAllMocks();
  return out;
}

const GOLDEN = join(__dirname, 'useSpeechToText.useSpeechToText.golden.json');
let savedStt: unknown;

describe('useSpeechToText, pinned (golden)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    savedStt = (window.mnemo as unknown as Record<string, unknown>)['stt'];
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    (window.mnemo as unknown as Record<string, unknown>)['stt'] = savedStt;
  });

  it('every scripted press exposes and does exactly what it did before the split', async () => {
    const record = await playTwice(SCENARIOS, async (s) => {
      vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { rec('console.warn', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      vi.spyOn(console, 'info').mockImplementation((...a: unknown[]) => { rec('console.info', ...a); });
      return play(s);
    });
    checkGolden(GOLDEN, record);
  }, 120_000);
});
