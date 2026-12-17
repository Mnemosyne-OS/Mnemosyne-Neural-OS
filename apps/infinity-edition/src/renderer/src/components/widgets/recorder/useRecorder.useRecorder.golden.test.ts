// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useRecorder, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario mounts the hook on a scripted main (every `window.mnemo.recorder`
 * answer, the capture graphs, the agenda), plays its steps (presses, pushed
 * events, timer ticks, held answers released late, an unmount) and records,
 * after every step: the state the hook exposes, which returned functions
 * changed identity, and the journal of every side effect in order (each bridge
 * call with its arguments, capture starts and stops, chunks sent, intervals set
 * and cleared, localStorage writes, console warnings, journal notes).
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
  /** Scripted answers per channel; the last one repeats. */
  answers: {} as Record<string, unknown[]>,
  /** Answers held back until a step releases them, per channel. */
  held: {} as Record<string, Array<() => void>>,
  dualOpts: null as null | { wantSystemAudio: boolean; onChunk: (t: string, pcm: Int16Array) => void; onLevel: (t: string, rms: number) => void },
  musicOpts: null as null | { onChunk: (pcm: Int16Array, f: unknown) => void; onLevel: (rms: number) => void },
  agendaStatus: 'idle',
  meeting: null as null | Record<string, unknown>,
  storageSetThrows: false,
  storageGetThrows: false,
}));
const rec = (...e: unknown[]) => { h.j.push(e); };

/** Answers one call from the script: a value, a throw, or held until released. */
function answer(channel: string): Promise<unknown> {
  const list = h.answers[channel] ?? [];
  const a = (list.length > 1 ? list.shift() : list[0]) as Answer;
  if (a === 'hold') {
    return new Promise((resolve, reject) => {
      (h.held[channel] ??= []).push(() => {
        const next = (h.answers[`${channel}:released`] ?? [{ success: true }]).shift() as Answer;
        if (next && typeof next === 'object' && 'throws' in next) reject((next as { throws: unknown }).throws);
        else resolve(next);
      });
    });
  }
  if (a && typeof a === 'object' && 'throws' in a) return Promise.reject((a as { throws: unknown }).throws);
  return Promise.resolve(a);
}

vi.mock('./dualCapture', () => ({
  startDualCapture: async (o: NonNullable<typeof h.dualOpts>) => {
    rec('startDualCapture', { wantSystemAudio: o.wantSystemAudio });
    h.dualOpts = o;
    const r = await answer('dual') as Record<string, unknown>;
    return {
      ...r,
      stop: async () => { rec('dualCapture.stop'); if (r['stopThrows']) throw new Error('graph stuck'); },
    };
  },
}));
vi.mock('./musicCapture', () => ({
  startMusicCapture: async (o: NonNullable<typeof h.musicOpts>) => {
    rec('startMusicCapture');
    h.musicOpts = o;
    const r = await answer('music') as Record<string, unknown>;
    if ('failure' in r) return r;
    return {
      capture: {
        format: r['format'],
        stop: async () => { rec('musicCapture.stop'); if (r['stopThrows']) throw new Error('tap stuck'); },
      },
    };
  },
}));
vi.mock('../agenda/agendaStore', () => ({
  readAgendaState: () => ({ status: h.agendaStatus }),
  readAgenda: () => ({ events: [{ id: 'ev-a' }, { id: 'ev-b' }] }),
}));
vi.mock('../agenda/agendaGoogleSync', () => ({
  meetingNow: (events: unknown[], now: number) => { rec('meetingNow', events.length, now); return h.meeting; },
}));

import { useRecorder, type UseRecorder } from './useRecorder';

let transcribeListener: ((e: unknown) => void) | null = null;
let queueListener: ((e: unknown) => void) | null = null;

function bridge(): Record<string, unknown> {
  const call = (channel: string) => (...args: unknown[]) => {
    rec(`recorder.${channel}`, ...args.map(a => (a instanceof ArrayBuffer ? `<${a.byteLength} bytes>` : a)));
    return answer(channel);
  };
  return {
    capabilities: call('capabilities'),
    list: call('list'),
    start: call('start'),
    stop: call('stop'),
    chunk: call('chunk'),
    delete: call('delete'),
    rename: call('rename'),
    reveal: call('reveal'),
    transcribe: call('transcribe'),
    cancelTranscribe: call('cancelTranscribe'),
    onTranscribe: (fn: (e: unknown) => void) => {
      rec('onTranscribe.subscribe');
      transcribeListener = fn;
      return () => { rec('onTranscribe.unsubscribe'); transcribeListener = null; };
    },
    onQueue: (fn: (e: unknown) => void) => {
      rec('onQueue.subscribe');
      queueListener = fn;
      return () => { rec('onQueue.unsubscribe'); queueListener = null; };
    },
  };
}

// ── The script ────────────────────────────────────────────────────────────────
const CAPS_OK = { success: true, data: { systemAudio: true, platform: 'win32', dir: 'C:/rec' } };
const CAPS_NO_LOOPBACK = { success: true, data: { systemAudio: false, platform: 'linux', dir: '/rec' } };
const conv = (id: string) => ({ id, kind: 'conversation', label: `conv ${id}` });
const take = (id: string) => ({ id, kind: 'music', label: `take ${id}` });
const LIST_OK = { success: true, data: { sessions: [conv('c1'), take('m1'), conv('c2')], active: null, transcribing: null } };
const LIST_FULL = {
  success: true,
  data: {
    sessions: [conv('c3')], readiness: { ready: true }, transcribing: { id: 'c3', pct: 10 },
    batches: [{ id: 'b1' }], batchesUnreadable: true, queue: { items: 2 },
    active: { id: 'c3', startedAt: '2026-12-11T08:00:00Z', kind: 'music', systemAudio: true },
  },
};
const LIST_ACTIVE_OLD_MAIN = {
  success: true,
  data: { sessions: [], transcribing: null, active: { id: 'c4', startedAt: '2026-12-11T08:01:00Z', systemAudio: false } },
};
const LIST_ACTIVE_CONV = {
  success: true,
  data: { sessions: [], transcribing: null, active: { id: 'c5', startedAt: '2026-12-11T08:02:00Z', kind: 'conversation', systemAudio: true } },
};
const STARTED = { success: true, data: { id: 'r1', dir: 'C:/rec/r1', startedAt: '2026-12-11T09:00:00Z' } };
const FORMAT = { sampleRate: 48000, channels: 2 };

type Step =
  | { label: string; run: (r: UseRecorder) => unknown }
  | { label: string; unmount: true }
  | { label: string; rerender: true };
interface Scenario {
  name: string;
  set?: () => void;
  steps: Step[];
}
const S = (label: string, run: (r: UseRecorder) => unknown): Step => ({ label, run });
const release = (channel: string): Step => S(`release ${channel}`, () => { h.held[channel]?.shift()?.(); });
const tick = (ms: number): Step => S(`tick ${ms}`, () => { vi.advanceTimersByTime(ms); });
const UNMOUNT: Step = { label: 'unmount', unmount: true };
const pushTranscribe = (e: unknown): Step => S('push transcribe', () => { transcribeListener?.(e); });
const pushQueue = (e: unknown): Step => S('push queue', () => { queueListener?.(e); });
const dualChunk = (track: string, n: number): Step => S(`dual chunk ${track}`, () => { h.dualOpts?.onChunk(track, new Int16Array(n)); });
const dualLevel = (track: string, rms: number): Step => S(`dual level ${track}`, () => { h.dualOpts?.onLevel(track, rms); });
const musicChunk = (n: number): Step => S('music chunk', () => { h.musicOpts?.onChunk(new Int16Array(n), FORMAT); });
const musicLevel = (rms: number): Step => S('music level', () => { h.musicOpts?.onLevel(rms); });

const SCENARIOS: Scenario[] = [
  { name: 'mount: the list split, nothing in flight', steps: [S('look', () => {})] },
  { name: 'mount: every field main can say', set: () => { h.answers['list'] = [LIST_FULL]; }, steps: [S('look', () => {})] },
  { name: 'mount: an older main with a recording of no kind', set: () => { h.answers['list'] = [LIST_ACTIVE_OLD_MAIN]; }, steps: [S('look', () => {})] },
  { name: 'mount: a conversation in flight elsewhere', set: () => { h.answers['list'] = [LIST_ACTIVE_CONV]; }, steps: [tick(250), S('look', () => {})] },
  { name: 'capabilities refused with a reason', set: () => { h.answers['capabilities'] = [{ success: false, error: 'NO_DEVICE' }]; }, steps: [S('look', () => {})] },
  { name: 'capabilities refused with no reason', set: () => { h.answers['capabilities'] = [{ success: false }]; }, steps: [S('look', () => {})] },
  { name: 'first list refused with an error', set: () => { h.answers['list'] = [{ success: false, error: 'LIST_FAILED' }]; }, steps: [S('look', () => {})] },
  { name: 'first list refused with nothing said', set: () => { h.answers['list'] = [{ success: false }]; }, steps: [S('look', () => {})] },
  { name: 'first list answered with no data', set: () => { h.answers['list'] = [{ success: true }]; }, steps: [S('look', () => {})] },
  {
    name: 'list throws first, then reads, then throws a string',
    set: () => { h.answers['list'] = [{ throws: new Error('bridge gone') }, LIST_OK, { throws: 'raw' }, { success: false, error: 'LATER' }]; },
    steps: [S('refresh', r => r.refresh()), S('refresh again', r => r.refresh()), S('refresh refused', r => r.refresh())],
  },
  {
    name: 'unmounted before capabilities and the list answer',
    set: () => { h.answers['capabilities'] = ['hold']; h.answers['list'] = ['hold']; h.answers['list:released'] = [LIST_OK]; },
    steps: [UNMOUNT, release('capabilities'), release('list')],
  },
  {
    name: 'unmounted before the list throws',
    set: () => { h.answers['list'] = ['hold']; h.answers['list:released'] = [{ throws: new Error('late') }]; },
    steps: [UNMOUNT, release('list')],
  },
  {
    name: 'transcription pushed: running, done, failed with and without a reason',
    steps: [
      pushTranscribe({ job: { id: 'c1', pct: 40 } }),
      pushTranscribe({ job: null, finished: { ok: true } }),
      pushTranscribe({ job: null, finished: { ok: false, error: 'MODEL_GONE' } }),
      pushTranscribe({ job: null, finished: { ok: false } }),
      UNMOUNT,
      pushTranscribe({ job: { id: 'late' } }),
    ],
  },
  {
    name: 'queue pushed: running, ended, cleared, after unmount',
    steps: [pushQueue({ queue: { items: 3 } }), pushQueue({ queue: { items: 0, ended: true } }), pushQueue({ queue: null })],
  },
  {
    name: 'system audio wish: stored, and a storage that refuses',
    steps: [
      S('off', r => r.setWantSystemAudio(false)),
      S('on', r => r.setWantSystemAudio(true)),
      S('storage refuses', (r) => { h.storageSetThrows = true; r.setWantSystemAudio(false); h.storageSetThrows = false; }),
    ],
  },
  { name: 'a stored "no" to system audio', set: () => { localStorage.setItem('mnemo:recorder_system_audio', '0'); }, steps: [S('look', () => {})] },
  {
    name: 'a storage that cannot be read',
    set: () => { h.storageGetThrows = true; },
    steps: [S('look', () => {})],
  },
  {
    name: 'a conversation with both sides, levels, chunks, a disk that refuses, then stop',
    set: () => { h.answers['dual'] = [{ systemAudio: true }]; h.answers['chunk'] = [{ success: true }, { success: false, error: 'NOT_RECORDING' }, { success: false, error: 'ENOSPC' }, { success: false }, { throws: new Error('channel closed') }, null]; },
    steps: [
      S('mode music while idle', r => r.setMode('music')),
      S('mode back', r => r.setMode('conversation')),
      S('start', r => r.start()),
      S('mode while recording', r => r.setMode('music')),
      dualLevel('me', 0.25), dualLevel('them', 0.5), tick(100),
      dualChunk('me', 4), dualChunk('them', 4), dualChunk('them', 2), dualChunk('me', 2), dualChunk('me', 3), dualChunk('them', 1),
      S('start again while recording', r => r.start()),
      tick(200),
      S('stop', r => r.stop()),
      tick(300),
    ],
  },
  {
    name: 'a conversation on a machine with no loopback, the agenda read with a meeting',
    set: () => {
      h.answers['capabilities'] = [CAPS_NO_LOOPBACK];
      h.agendaStatus = 'ready';
      h.meeting = { id: 'ev-a', title: 'Point équipe', sourceId: 'google:primary:x' };
      h.answers['dual'] = [{ systemAudio: false, systemAudioFailure: 'unsupported' }];
    },
    steps: [S('start', r => r.start()), S('stop', r => r.stop())],
  },
  {
    name: 'the agenda read, a meeting with no source, then none',
    set: () => {
      h.agendaStatus = 'ready';
      h.meeting = { id: 'ev-b', title: 'Sans source' };
      h.answers['dual'] = [{ systemAudio: true }];
    },
    steps: [
      S('start', r => r.start()), S('stop', r => r.stop()),
      S('no meeting now', () => { h.meeting = null; }), S('start', r => r.start()), S('stop', r => r.stop()),
    ],
  },
  {
    name: 'a meeting card asks while the music tile is chosen',
    set: () => { h.agendaStatus = 'ready'; h.meeting = { id: 'ev-a', title: 'ignored' }; h.answers['dual'] = [{ systemAudio: true }]; },
    steps: [
      S('music tile', r => r.setMode('music')),
      S('start declared', r => r.start({ eventId: 'ev-z', title: 'Déclaré' } as RecordingMeetingDTO)),
      S('stop', r => r.stop()),
    ],
  },
  {
    name: 'start refused by main, with and without a reason',
    set: () => { h.answers['start'] = [{ success: false, error: 'GATE' }, { success: true }]; },
    steps: [S('start', r => r.start()), S('start', r => r.start())],
  },
  {
    name: 'the microphone fails: the session is closed',
    set: () => { h.answers['dual'] = [{ throws: new Error('NotAllowedError') }, { throws: 'raw failure' }]; },
    steps: [S('start', r => r.start()), S('start', r => r.start())],
  },
  {
    name: 'closed while main arms a conversation, and while its teardown fails',
    set: () => {
      h.answers['start'] = ['hold'];
      h.answers['start:released'] = [STARTED];
      h.answers['stop'] = [{ throws: new Error('gone') }];
    },
    steps: [S('start, not awaited', (r) => { void r.start(); }), UNMOUNT, release('start')],
  },
  {
    name: 'closed while the permission prompt is open',
    set: () => { h.answers['dual'] = ['hold']; h.answers['dual:released'] = [{ systemAudio: true, stopThrows: true }]; h.answers['stop'] = [{ throws: new Error('gone') }]; },
    steps: [S('start, not awaited', (r) => { void r.start(); }), UNMOUNT, release('dual')],
  },
  {
    name: 'two presses at once: the second is ignored while busy',
    set: () => { h.answers['start'] = ['hold']; h.answers['start:released'] = [STARTED]; h.answers['dual'] = [{ systemAudio: true }]; },
    steps: [
      S('start, not awaited', (r) => { void r.start(); }),
      S('start again', r => r.start()),
      S('stop while busy', r => r.stop()),
      release('start'),
      S('stop', r => r.stop()),
    ],
  },
  {
    name: 'unmounted while recording: graphs first, main second',
    set: () => { h.answers['dual'] = [{ systemAudio: true }]; },
    steps: [S('start', r => r.start()), UNMOUNT],
  },
  {
    name: 'stop answers: nothing captured, refused, refused with nothing said',
    set: () => { h.answers['stop'] = [{ success: false, error: 'NO_SOUND_CAPTURED' }, { success: false, error: 'FINALIZE' }, { success: false }]; },
    steps: [S('stop', r => r.stop()), S('stop', r => r.stop()), S('stop', r => r.stop())],
  },
  {
    name: 'a music take: chunks, levels, a refused write, stop with nothing captured',
    set: () => {
      h.answers['music'] = [{ format: FORMAT }];
      h.answers['chunk'] = [{ success: true }, { success: false, error: 'WAV_CLOSED' }, { success: false, error: 'EACCES' }, { success: false, error: 'EIO' }];
      h.answers['stop'] = [{ success: false, error: 'NO_SOUND_CAPTURED' }];
    },
    steps: [
      S('music tile', r => r.setMode('music')),
      S('start', r => r.start()),
      musicLevel(0.4), tick(100), musicChunk(4), musicChunk(2), musicChunk(2), musicChunk(1),
      S('stop', r => r.stop()),
      S('back to conversation', r => r.setMode('conversation')),
    ],
  },
  {
    name: 'a music take refused: no loopback',
    set: () => { h.answers['music'] = [{ failure: 'denied' }]; h.answers['stop'] = [{ throws: new Error('gone') }]; },
    steps: [S('music tile', r => r.setMode('music')), S('start', r => r.start()), S('choose again', r => r.setMode('music'))],
  },
  {
    name: 'a music take: main refuses, with and without a reason',
    set: () => { h.answers['start'] = [{ success: false, error: 'GATE' }, { success: false }]; },
    steps: [S('music tile', r => r.setMode('music')), S('start', r => r.start()), S('start', r => r.start())],
  },
  {
    name: 'a music take: the audio graph throws',
    set: () => { h.answers['music'] = [{ throws: new Error('AudioContext') }]; h.answers['stop'] = [{ throws: new Error('gone') }]; },
    steps: [S('music tile', r => r.setMode('music')), S('start', r => r.start())],
  },
  {
    name: 'a music take: closed while main arms it',
    set: () => { h.answers['start'] = ['hold']; h.answers['start:released'] = [STARTED]; h.answers['stop'] = [{ throws: new Error('gone') }]; },
    steps: [S('music tile', r => r.setMode('music')), S('start, not awaited', (r) => { void r.start(); }), UNMOUNT, release('start')],
  },
  {
    name: 'a music take: closed while the loopback prompt is open',
    set: () => {
      h.answers['music'] = ['hold'];
      h.answers['music:released'] = [{ format: FORMAT, stopThrows: true }];
      h.answers['stop'] = [{ throws: new Error('gone') }];
    },
    steps: [S('music tile', r => r.setMode('music')), S('start, not awaited', (r) => { void r.start(); }), UNMOUNT, release('music')],
  },
  {
    name: 'a music take: refused after the window closed',
    set: () => { h.answers['music'] = ['hold']; h.answers['music:released'] = [{ failure: 'no-audio-track' }]; },
    steps: [S('music tile', r => r.setMode('music')), S('start, not awaited', (r) => { void r.start(); }), UNMOUNT, release('music')],
  },
  {
    name: 'a music take: chunks after the window closed',
    set: () => { h.answers['music'] = [{ format: FORMAT }]; h.answers['chunk'] = [{ success: false, error: 'EIO' }]; },
    steps: [S('music tile', r => r.setMode('music')), S('start', r => r.start()), UNMOUNT, musicChunk(2), dualChunk('them', 2)],
  },
  {
    name: 'delete, rename, reveal: answered and refused',
    set: () => {
      h.answers['delete'] = [{ success: true }, { success: false, error: 'LOCKED' }, { success: false }];
      h.answers['rename'] = [{ success: true }, { success: false, error: 'BAD_NAME' }, { success: false }];
      h.answers['reveal'] = [{ success: true }, { success: false, error: 'NO_SHELL' }, { success: false }];
    },
    steps: [
      S('delete', r => r.remove('c1')), S('delete refused', r => r.remove('c1')), S('delete refused, silent', r => r.remove('c2')),
      S('rename', r => r.rename('c1', 'Réunion')), S('rename refused', r => r.rename('c1', '')), S('rename refused, silent', r => r.rename('c2', 'x')),
      S('reveal', r => r.reveal('c1')), S('reveal refused', r => r.reveal('c1')), S('reveal refused, silent', r => r.reveal('c2')),
    ],
  },
  {
    name: 'transcribe: started, refused with and without a reason, answered after unmount',
    set: () => { h.answers['transcribe'] = [{ success: true }, { success: false, error: 'NO_MODEL' }, { success: false }, 'hold']; h.answers['transcribe:released'] = [{ success: false, error: 'LATE' }]; },
    steps: [
      S('transcribe', r => r.transcribe('c1', 'whisper-small')),
      S('refused', r => r.transcribe('c1', 'whisper-small')),
      S('refused, silent', r => r.transcribe('c2', 'whisper-small')),
      S('held, not awaited', (r) => { void r.transcribe('c2', 'whisper-small'); }),
      UNMOUNT, release('transcribe'),
    ],
  },
  {
    name: 'cancel: stopped, nothing held, refused, thrown, thrown raw',
    set: () => {
      h.answers['cancelTranscribe'] = [
        { success: true, data: { stopped: true } }, { success: true, data: { stopped: false } }, { success: true },
        { success: false, error: 'BUSY' }, { success: false }, { throws: new Error('bridge') }, { throws: 'raw' },
      ];
    },
    steps: [
      S('cancel', r => r.cancelTranscribe()), S('cancel', r => r.cancelTranscribe()), S('cancel', r => r.cancelTranscribe()),
      S('cancel', r => r.cancelTranscribe()), S('cancel', r => r.cancelTranscribe()), S('cancel', r => r.cancelTranscribe()),
      S('cancel', r => r.cancelTranscribe()),
    ],
  },
  {
    name: 'cancel: main never answers, then the window is closed',
    set: () => { h.answers['cancelTranscribe'] = ['hold', 'hold']; },
    steps: [
      S('cancel, not awaited', (r) => { void r.cancelTranscribe(); }), tick(20_000),
      S('cancel again, not awaited', (r) => { void r.cancelTranscribe(); }), UNMOUNT, tick(20_000),
    ],
  },
  {
    name: 'cancel with no journal bridge',
    set: () => { (window.mnemo as unknown as Record<string, unknown>)['logs'] = undefined; h.answers['cancelTranscribe'] = [{ success: true, data: { stopped: false } }]; },
    steps: [S('cancel', r => r.cancelTranscribe())],
  },
];

// ── Playing ───────────────────────────────────────────────────────────────────
async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

function snapshot(r: UseRecorder, prev: Record<string, unknown> | null): { state: unknown; changed: string[]; fns: Record<string, unknown> } {
  const fns: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) if (typeof v === 'function') fns[k] = v;
  const changed = prev ? Object.keys(fns).filter(k => fns[k] !== prev[k]) : [];
  return { state: plain(r), changed, fns };
}

let savedLogs: unknown;

async function play(s: Scenario): Promise<unknown> {
  h.j.length = 0;
  h.answers = {
    capabilities: [CAPS_OK], list: [LIST_OK], start: [STARTED], stop: [{ success: true, data: {} }],
    chunk: [{ success: true }], dual: [{ systemAudio: true }], music: [{ format: FORMAT }],
    delete: [{ success: true }], rename: [{ success: true }], reveal: [{ success: true }],
    transcribe: [{ success: true }], cancelTranscribe: [{ success: true, data: { stopped: true } }],
  };
  h.held = {};
  h.dualOpts = null;
  h.musicOpts = null;
  h.agendaStatus = 'idle';
  h.meeting = null;
  h.storageSetThrows = false;
  h.storageGetThrows = false;
  localStorage.clear();
  const m = window.mnemo as unknown as Record<string, unknown>;
  m['recorder'] = bridge();
  m['logs'] = { note: (line: string) => rec('logs.note', line) };
  s.set?.();

  const out: unknown[] = [];
  let prev: Record<string, unknown> | null = null;
  const hook = renderHook(() => useRecorder());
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
    } else if ('rerender' in step) {
      hook.rerender();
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
  vi.restoreAllMocks();
  return out;
}

const GOLDEN = join(__dirname, 'useRecorder.useRecorder.golden.json');

describe('useRecorder, pinned (golden)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'], now: new Date('2026-12-11T09:00:00Z') });
    savedLogs = (window.mnemo as unknown as Record<string, unknown>)['logs'];
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    (window.mnemo as unknown as Record<string, unknown>)['logs'] = savedLogs;
  });

  it('every scripted session exposes and does exactly what it did before the split', async () => {
    const realSet = window.setInterval.bind(window);
    const realClear = window.clearInterval.bind(window);
    const record = await playTwice(SCENARIOS, async (s) => {
      vi.spyOn(window, 'setInterval').mockImplementation(((fn: () => void, ms?: number) => { rec('setInterval', ms); return realSet(fn, ms); }) as typeof window.setInterval);
      vi.spyOn(window, 'clearInterval').mockImplementation(((id?: number) => { rec('clearInterval'); realClear(id); }) as typeof window.clearInterval);
      vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { rec('console.warn', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      // setup.ts gives the window an in-memory storage object (not Storage.prototype).
      const store = window.localStorage;
      const setItem = store.setItem.bind(store);
      const getItem = store.getItem.bind(store);
      vi.spyOn(store, 'setItem').mockImplementation((k: string, v: string) => {
        rec('localStorage.setItem', k, v);
        if (h.storageSetThrows) throw new Error('quota');
        setItem(k, v);
      });
      vi.spyOn(store, 'getItem').mockImplementation((k: string) => {
        if (h.storageGetThrows) throw new Error('denied');
        return getItem(k);
      });
      return play(s);
    });
    checkGolden(GOLDEN, record);
  }, 120_000);
});
