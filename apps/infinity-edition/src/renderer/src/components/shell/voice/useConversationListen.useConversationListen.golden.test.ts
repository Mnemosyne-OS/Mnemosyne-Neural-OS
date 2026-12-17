// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useConversationListen (and its stream `finalize`), pinned before they are
 * split (CONVENTIONS §4.3).
 *
 * Each scenario mounts the hook on a scripted main (every `window.mnemo.stt`
 * answer, the pass asked during a silence, the stop), a scripted microphone
 * (the PCM capture's frames and chunks, the batch path's MediaRecorder,
 * AudioContext and animation frames) and plays its steps: starts, pushed
 * partials, level frames, held answers released late, clock ticks, stops.
 * After every step it records the state the hook exposes, which returned
 * functions changed identity, and the journal of every side effect in order
 * (each bridge call with its arguments, capture starts, flushes and stops,
 * the caller's callbacks, intervals set and cleared, journal notes, warnings).
 *
 * The pass ids carry a module-level session number: they are journaled as
 * per-play ordinals so both plays of a scenario read the same.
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
  engine: 'stream' as string | null,
  caps: [] as Array<{ onChunk: (pcm: Float32Array) => void; onRms: (rms: number, samples?: number) => void }>,
  partials: [] as Array<(p: unknown) => void>,
  wavThrows: false,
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

vi.mock('../../widgets/chat/pcmCapture', () => ({
  startPcmCapture: async (onChunk: (pcm: Float32Array) => void, ms: number, onRms: (rms: number, samples?: number) => void, door: string) => {
    const n = h.caps.length + 1;
    rec('startPcmCapture', n, ms, door);
    h.caps.push({ onChunk, onRms });
    const r = await answer('capture') as Record<string, unknown>;
    return {
      stop: async () => { rec('capture.stop', n); if (r['stopThrows']) throw new Error('capture stuck'); },
      flush: () => { rec('capture.flush', n); },
    };
  },
}));
vi.mock('../../widgets/chat/micDevice', () => ({
  openMic: async (door: string) => {
    rec('openMic', door);
    await answer('mic');
    return { getTracks: () => [{ stop: () => rec('track.stop') }] };
  },
}));
vi.mock('../../widgets/chat/audioDecode', () => ({
  blobToPcm16k: async (blob: Blob) => {
    rec('blobToPcm16k', blob.size, blob.type);
    const r = await answer('decode');
    return new Float32Array(Number(r) || 160);
  },
  pcmBuffer: (pcm: Float32Array) => ({ pcm: pcm.length }),
  pcmToWav: (pcm: Float32Array) => {
    rec('pcmToWav', pcm.length);
    if (h.wavThrows) throw new Error('wav encoder');
    return new ArrayBuffer(pcm.length);
  },
}));
vi.mock('../../widgets/chat/sttModels', () => ({
  readSttModel: () => 'model-x',
  isGpuSidecarModel: (m: string) => m === 'model-x',
  resolveSttEngine: (status: unknown, opts: unknown) => { rec('resolveSttEngine', status, opts); return h.engine; },
}));
vi.mock('../../../lib/userVoice', async (orig) => ({
  ...(await orig<typeof import('../../../lib/userVoice')>()),
  markUserVoice: (_now: unknown, toHer: boolean) => { rec('markUserVoice', toHer); },
}));

import { useConversationListen } from './useConversationListen';

type Hook = ReturnType<typeof useConversationListen>;

/** Pass ids, journaled as per-play ordinals. */
let peekIds = new Map<string, string>();
const peekName = (id: string): string => {
  if (!peekIds.has(id)) peekIds.set(id, `peek#${peekIds.size + 1}`);
  return peekIds.get(id)!;
};

function bridge(): Record<string, unknown> {
  const call = (channel: string) => (...args: unknown[]) => {
    rec(`stt.${channel}`, ...args);
    return answer(channel);
  };
  let offs = 0;
  return {
    status: call('status'),
    streamStart: call('streamStart'),
    streamStop: (arg?: { reuse?: string }) => {
      rec('stt.streamStop', arg?.reuse ? { reuse: peekName(arg.reuse) } : arg ?? null);
      return answer('streamStop');
    },
    streamPeek: (id: string) => { rec('stt.streamPeek', peekName(id)); return answer('streamPeek'); },
    streamChunk: (b: unknown) => { rec('stt.streamChunk', b); },
    transcribeLocal: (b: unknown, lang: unknown, model: unknown, ctx: unknown) => { rec('stt.transcribeLocal', b, lang, model, ctx ?? null); return answer('transcribeLocal'); },
    transcribeCloud: (wav: ArrayBuffer, lang: unknown) => { rec('stt.transcribeCloud', `<${wav.byteLength} bytes>`, lang); return answer('transcribeCloud'); },
    onStreamPartial: (fn: (p: unknown) => void) => {
      const n = ++offs;
      rec('onStreamPartial.subscribe', n);
      h.partials.push(fn);
      return () => { rec('onStreamPartial.off', n); };
    },
  };
}

// ── The browser's audio, scripted ─────────────────────────────────────────────
let level = 0;
let mime = '';
let recData = true;
let recStopThrows = false;
let recStopHeld: Array<() => void> = [];
let rafQueue: Array<{ id: number; fn: () => void }> = [];
let rafIds = 0;

class FakeRecorder {
  state = 'inactive';
  mimeType = mime;
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor() { rec('new MediaRecorder', mime); }
  start() { rec('rec.start'); this.state = 'recording'; }
  stop() {
    rec('rec.stop', this.onstop ? 'onstop set' : 'no onstop');
    if (recStopThrows) throw new Error('recorder stuck');
    this.state = 'inactive';
    const deliver = () => {
      if (recData) this.ondataavailable?.({ data: new Blob(['abcd']) });
      this.ondataavailable?.({ data: new Blob([]) });
      rec('rec.onstop fired');
      void this.onstop?.();
    };
    recStopHeld.push(deliver);
  }
}
class FakeAudioContext {
  constructor() { rec('new AudioContext'); }
  createAnalyser() {
    return {
      fftSize: 0,
      getByteTimeDomainData: (data: Uint8Array) => { data.fill(128 + Math.round(level * 127)); },
    };
  }
  createMediaStreamSource() { return { connect: () => rec('source.connect') }; }
  close() { rec('audioContext.close'); return Promise.resolve(); }
}

// ── The script ────────────────────────────────────────────────────────────────
interface StartOpts {
  lang?: string;
  partial?: boolean;
  pause?: boolean;
  passStale?: boolean;
  speechEnd?: boolean;
  keep?: boolean;
  context?: string | null;
  throwIn?: string[];
}
type Step =
  | { label: string; run: (r: Hook) => unknown }
  | { label: string; unmount: true };
interface Scenario {
  name: string;
  who?: string;
  set?: () => void;
  steps: Step[];
}
const S = (label: string, run: (r: Hook) => unknown): Step => ({ label, run });
const release = (channel: string): Step => S(`release ${channel}`, () => { h.held[channel]?.shift()?.(); });
const tick = (ms: number): Step => S(`tick ${ms}`, () => { vi.advanceTimersByTime(ms); });
const STOP = S('stop()', r => r.stop());

function callbacks(o: StartOpts) {
  const maybeThrow = (name: string) => { if (o.throwIn?.includes(name)) throw new Error(`${name} handler broke`); };
  return [
    (text: string, wav: ArrayBuffer | null) => rec('onResult', text, wav ? wav.byteLength : null),
    (e: unknown, lvl?: unknown) => rec('onError', e, lvl ?? null),
    o.speechEnd === false ? undefined : () => { rec('onSpeechEnd'); maybeThrow('speechEnd'); },
    o.partial === false ? undefined : (text: string) => rec('onPartial', text),
    o.keep ?? false,
    o.pause === false ? undefined : (words: string, from: string) => { rec('onPause', words, from); maybeThrow(`pause:${from}`); },
    o.passStale === false ? undefined : () => { rec('onPassStale'); maybeThrow('passStale'); },
    o.context,
  ] as const;
}
/** A start, not awaited: what it waits on is released by later steps. */
const start = (o: StartOpts = {}): Step => S(`start${o.keep ? ' (clip kept)' : ''}`, (r) => {
  const [res, err, end, part, keep, pause, stale, ctx] = callbacks(o);
  void r.start(o.lang ?? 'fr', res, err, end, part, keep, pause, stale, ctx);
});
/** One level frame on capture `n` (the newest by default), 256 ms after the last. */
const frame = (rms: number, n?: number, samples?: number): Step => S(`frame ${rms}${n ? ` on capture ${n}` : ''}`, () => {
  vi.advanceTimersByTime(256);
  (n ? h.caps[n - 1] : h.caps.at(-1))?.onRms(rms, samples);
});
const frames = (rms: number, count: number): Step => S(`${count} frames ${rms}`, () => {
  for (let i = 0; i < count; i++) { vi.advanceTimersByTime(256); h.caps.at(-1)?.onRms(rms); }
});
const chunk = (len: number, n?: number): Step => S(`chunk ${len}${n ? ` on capture ${n}` : ''}`, () => {
  (n ? h.caps[n - 1] : h.caps.at(-1))?.onChunk(new Float32Array(len));
});
const partial = (p: Record<string, unknown>, n?: number): Step => S(`partial «${String(p['partial'])}»`, () => {
  (n ? h.partials[n - 1] : h.partials.at(-1))?.({ committed: '', ...p });
});
/** Batch path: one animation frame at this level, 100 ms after the last. */
const raf = (lvl: number, count = 1): Step => S(`${count} raf ${lvl}`, () => {
  for (let i = 0; i < count; i++) {
    vi.advanceTimersByTime(100);
    level = lvl;
    const next = rafQueue.shift();
    next?.fn();
  }
});
const deliverStop: Step = S('recorder delivers its stop', () => { recStopHeld.shift()?.(); });
/** Talk: words, then voice frames long enough to count as speech. */
const talk = (words: string, extra: Record<string, unknown> = {}): Step[] => [partial({ partial: words, ...extra }), frames(0.5, 3)];

const STATUS = { success: true, data: { gpuEngineReady: true } };
const STOP_OK = { success: true, text: 'Bonjour je voudrais savoir', final: 'peek', ms: 4 };
const HELD = (text: string, more: Record<string, unknown> = {}) => ({ success: true, held: true, text, ms: 300, queuedMs: 20, ...more });

const SCENARIOS: Scenario[] = [
  { name: 'no engine can hear', set: () => { h.engine = null; }, steps: [start()] },
  {
    name: 'stream: stopped while the engine is resolved',
    set: () => { h.answers['status'] = ['hold']; h.answers['status:released'] = [STATUS]; },
    steps: [start(), STOP, release('status')],
  },
  { name: 'stream: start refused with a reason', set: () => { h.answers['streamStart'] = [{ success: false, error: 'NO_VRAM' }]; }, steps: [start()] },
  { name: 'stream: start refused with nothing said', set: () => { h.answers['streamStart'] = [{ success: false }]; }, steps: [start()] },
  { name: 'stream: start answers nothing', set: () => { h.answers['streamStart'] = [null]; }, steps: [start()] },
  {
    name: 'stream: start throws a denial, then a raw string',
    set: () => { const e = new Error('denied'); e.name = 'NotAllowedError'; h.answers['streamStart'] = [{ throws: e }, { throws: 'raw' }]; },
    steps: [start(), start()],
  },
  { name: 'stream: the sidecar never answers the start', set: () => { h.answers['streamStart'] = ['hold']; }, steps: [start(), tick(45_001)] },
  {
    name: 'stream: stopped while the sidecar warms up, and its stop fails',
    set: () => { h.answers['streamStart'] = ['hold']; h.answers['streamStop'] = [{ throws: new Error('pipe closed') }]; },
    steps: [start(), STOP, release('streamStart')],
  },
  {
    name: 'stream: a newer start while the sidecar warms up',
    set: () => { h.answers['streamStart'] = ['hold', { success: true }]; },
    steps: [start(), start(), frame(0.5), release('streamStart'), frame(0.5)],
  },
  {
    name: 'stream: stopped while the mic opens, and the mic refuses to close',
    set: () => { h.answers['capture'] = ['hold']; h.answers['capture:released'] = [{ stopThrows: true }]; h.answers['streamStop'] = [{ throws: new Error('gone') }]; },
    steps: [start(), STOP, release('capture')],
  },
  {
    name: 'stream: stopped while the mic opens, closed cleanly',
    set: () => { h.answers['capture'] = ['hold']; h.answers['capture:released'] = [{}]; },
    steps: [start({ partial: false }), STOP, release('capture')],
  },
  {
    name: 'stream: a newer start while the mic opens',
    set: () => { h.answers['capture'] = ['hold', {}]; h.answers['capture:released'] = [{ stopThrows: true }]; },
    steps: [start(), start(), release('capture'), frame(0.5)],
  },
  {
    name: 'stream: superseded mid-listen, the old mic stands down on a frame then a chunk',
    set: () => { h.answers['streamStart'] = [{ success: true }, 'hold']; },
    steps: [start(), frame(0.5), start(), frame(0.5, 1), chunk(100, 1), frame(0.5, 1)],
  },
  {
    name: 'stream: superseded mid-listen, the old mic stands down on a chunk',
    set: () => { h.answers['streamStart'] = [{ success: true }, 'hold']; },
    steps: [start(), start(), chunk(100, 1), frame(0.5, 1)],
  },
  {
    name: 'stream: the mic times out opening',
    set: () => { h.answers['capture'] = ['hold']; },
    steps: [start(), tick(15_001)],
  },
  {
    name: 'stream: a full turn, a pass reused, the clip kept',
    steps: [
      start({ keep: true, context: 'Quelle heure ?' }),
      partial({ partial: 'bonjour je', coveredTo: 0.1, stepMs: 40, heardTo: 0.5 }),
      frames(0.5, 3), chunk(4096), chunk(4096),
      partial({ committed: 'bonjour', partial: 'je voudrais savoir', heardTo: 0.6, coveredTo: 0.7, stepMs: 60 }),
      partial({ committed: 'bonjour', partial: 'je voudrais savoir.', heardTo: 0.7, coveredTo: 0.8 }),
      frames(0, 2), release('streamPeek'),
      frame(0.5), frame(0.5), frame(0.5),
      partial({ committed: 'bonjour je voudrais savoir', partial: 'quelle heure il est ?', heardTo: 1.4, coveredTo: 1.6, stepMs: 50 }),
      frames(0, 2), release('streamPeek'), frames(0, 3),
    ],
    set: () => {
      h.answers['streamPeek'] = ['hold'];
      h.answers['streamPeek:released'] = [HELD('Bonjour je voudrais savoir'), HELD('Bonjour je voudrais savoir quelle heure il est ?', { coveredTo: 3 })];
      h.answers['streamStop'] = [{ success: true, text: 'Bonjour je voudrais savoir quelle heure il est ?', final: 'peek', ms: 4 }];
    },
  },
  {
    name: 'stream: a pass asked of a newer sidecar answers wordless, and the clip cannot be encoded',
    set: () => { h.wavThrows = true; h.answers['streamPeek'] = [{ success: true, held: true, text: '', ms: 200 }]; h.answers['streamStop'] = [{ success: true, text: 'Il pleut', final: 'peek' }]; },
    steps: [start({ keep: true }), ...talk('il pleut'), chunk(800), frames(0, 10)],
  },
  {
    name: 'stream: nobody speaks',
    steps: [start({ partial: false }), frames(0.001, 28)],
  },
  {
    name: 'stream: a quiet voice heard only as words',
    set: () => { h.answers['streamStop'] = [{ success: true, text: 'J\'ai le droit', final: 'run' }]; },
    steps: [start(), partial({ partial: 'j\'ai le droit' }), frames(0.005, 9)],
  },
  {
    name: 'stream: a minute of speech hits the cap',
    set: () => { h.answers['streamStop'] = [{ success: true, text: 'long discours' }]; },
    steps: [start({ pause: false }), partial({ partial: 'long discours' }), frames(0.5, 240)],
  },
  {
    name: 'stream: the microphone stops sending',
    steps: [start(), ...talk('allo'), tick(4_000)],
  },
  {
    name: 'stream: the final stop throws',
    set: () => { h.answers['streamStop'] = [{ throws: new Error('sidecar gone') }]; h.answers['streamPeek'] = [{ success: true, held: false, skipped: 'short' }]; },
    steps: [start(), ...talk('allo'), frames(0, 10)],
  },
  {
    name: 'stream: the final stop throws a raw string after a stop()',
    set: () => { h.answers['streamStop'] = ['hold', { throws: 'raw' }]; h.answers['streamStop:released'] = [{ throws: 'raw' }]; h.answers['streamPeek'] = [{ success: true, held: false, skipped: 'short' }]; },
    steps: [start(), ...talk('allo'), frames(0, 10), STOP, release('streamStop')],
  },
  {
    name: 'stream: the final stop refuses',
    set: () => { h.answers['streamStop'] = [{ success: false, error: 'STREAM_LOST' }]; h.answers['streamPeek'] = [{ success: true, held: false, skipped: 'short' }]; },
    steps: [start(), ...talk('allo'), frames(0, 10)],
  },
  {
    name: 'stream: stopped while the final text is read',
    set: () => { h.answers['streamStop'] = ['hold']; h.answers['streamStop:released'] = [STOP_OK]; h.answers['streamPeek'] = [{ success: true, held: false, skipped: 'short' }]; },
    steps: [start(), ...talk('allo'), frames(0, 10), STOP, release('streamStop')],
  },
  {
    name: 'stream: words after the pass make the stop run it again',
    set: () => {
      h.answers['streamPeek'] = [HELD('Bonjour')];
      h.answers['streamStop'] = [{ success: true, final: 'tail', tail: '  et  encore  ' }, { success: true, text: 'Bonjour et encore', final: 'run', ms: 9 }];
    },
    steps: [start(), ...talk('bonjour'), frames(0, 10)],
  },
  {
    name: 'stream: a phantom after the pass is ignored',
    set: () => {
      h.answers['streamPeek'] = [HELD('Bonjour', { queuedMs: undefined })];
      h.answers['streamStop'] = [{ success: true, text: 'Bonjour', final: 'tail', tail: ' . ' }];
    },
    steps: [start(), ...talk('bonjour'), frames(0, 10)],
  },
  {
    name: 'stream: a tail with nothing in it',
    set: () => {
      h.answers['streamPeek'] = [{ success: true, held: true, text: 'Bonjour' }];
      h.answers['streamStop'] = [{ success: true, text: 'Bonjour', final: 'tail' }];
    },
    steps: [start(), ...talk('bonjour'), frames(0, 10)],
  },
  {
    name: 'stream: the stop refuses the pass it was offered',
    set: () => {
      h.answers['streamPeek'] = [HELD('Bonjour')];
      h.answers['streamStop'] = [{ success: true, text: 'Bonjour', final: 'run', why: 'audio moved' }, { success: true, text: 'Bonjour', final: 'run' }, { success: true, text: 'Bonjour' }];
    },
    steps: [start(), ...talk('bonjour'), frames(0, 10), start(), ...talk('bonjour'), frames(0, 10), start(), ...talk('bonjour'), frames(0, 10)],
  },
  {
    name: 'stream: the pass refused, then never asked again',
    set: () => { h.answers['streamPeek'] = [{ success: false, error: 'BUSY' }]; },
    steps: [start(), ...talk('un'), frames(0, 2), ...talk('un deux'), frames(0, 10)],
  },
  {
    name: 'stream: the pass refused with nothing said',
    set: () => { h.answers['streamPeek'] = [{ success: false }]; },
    steps: [start(), ...talk('un'), frames(0, 10)],
  },
  {
    name: 'stream: the pass skipped on the CPU',
    set: () => { h.answers['streamPeek'] = [{ success: true, held: false, skipped: 'cpu' }]; },
    steps: [start(), ...talk('un'), frames(0, 2), ...talk('un deux'), frames(0, 10)],
  },
  {
    name: 'stream: the pass skipped as failed',
    set: () => { h.answers['streamPeek'] = [{ success: true, held: false, skipped: 'failed: model crashed' }]; },
    steps: [start(), ...talk('un'), frames(0, 10)],
  },
  {
    name: 'stream: the pass skipped as too short, asked again at the next pause',
    set: () => { h.answers['streamPeek'] = [{ success: true, held: false, skipped: 'short' }, { success: true, held: false }]; },
    steps: [start(), ...talk('un'), frames(0, 2), ...talk('un deux'), frames(0, 10)],
  },
  {
    name: 'stream: the pass answers nothing',
    set: () => { h.answers['streamPeek'] = [null]; },
    steps: [start(), ...talk('un'), frames(0, 10)],
  },
  {
    name: 'stream: the pass never answers while the person talks on',
    set: () => { h.answers['streamPeek'] = ['hold']; },
    steps: [start(), ...talk('un'), frames(0, 2), frames(0.5, 62), partial({ partial: 'un deux trois' }), frames(0, 10)],
  },
  {
    name: 'stream: the pass throws, and one throws a string',
    set: () => { h.answers['streamPeek'] = [{ throws: new Error('pipe') }, { throws: 'raw' }]; },
    steps: [start(), ...talk('un'), frames(0, 2), start(), ...talk('deux'), frames(0, 2), STOP],
  },
  {
    name: 'stream: a pass answered after the end, and one that throws after it',
    set: () => { h.answers['streamPeek'] = ['hold']; h.answers['streamPeek:released'] = [HELD('Un'), { throws: new Error('late') }]; h.answers['streamStop'] = [{ success: true, text: 'Un', final: 'peek' }]; },
    steps: [start(), ...talk('un'), frames(0, 10), release('streamPeek'), start(), ...talk('deux'), frames(0, 10), release('streamPeek')],
  },
  {
    name: 'stream: a pass answered after voice came back is not adopted',
    set: () => { h.answers['streamPeek'] = ['hold']; h.answers['streamPeek:released'] = [HELD('Un', { ms: undefined })]; },
    steps: [start(), ...talk('un'), frames(0, 2), frame(0.5), release('streamPeek'), partial({ partial: '' }), frames(0, 10)],
  },
  {
    name: 'stream: every handler throws',
    set: () => { h.answers['streamPeek'] = [HELD('Un deux')]; },
    steps: [start({ throwIn: ['speechEnd', 'pause:pause', 'pause:pass', 'passStale'] }), ...talk('un deux'), frames(0, 2), frame(0.5), frames(0, 10)],
  },
  {
    name: 'stream: no pause handler, a pass still asked',
    set: () => { h.answers['streamPeek'] = [HELD('Un deux')]; h.answers['streamStop'] = [{ success: true, text: 'Un deux', final: 'peek' }]; },
    steps: [start({ pause: false, passStale: false, speechEnd: false }), ...talk('un deux'), frames(0, 2), frame(0.5), frames(0, 10)],
  },
  {
    name: 'stream: the coverage gate flushes, then the grace ends the turn',
    set: () => { h.answers['streamPeek'] = [{ success: true, held: false, skipped: 'cpu' }]; },
    steps: [start(), partial({ partial: 'est-ce que', coveredTo: 0.05 }), frames(0.5, 4), frames(0, 20)],
  },
  {
    name: 'stream: the coverage gate opens once the words are read',
    set: () => { h.answers['streamPeek'] = [{ success: true, held: false, skipped: 'cpu' }]; },
    steps: [start(), partial({ partial: 'il fait beau.', coveredTo: 0.05 }), frames(0.5, 4), frames(0, 7), partial({ partial: 'il fait beau.', coveredTo: 5 }), frames(0, 2)],
  },
  {
    name: 'stream: a stand-in capture that names its frame size',
    set: () => { h.answers['streamPeek'] = [{ success: true, held: false, skipped: 'cpu' }]; },
    steps: [start(), partial({ partial: 'oui', heardTo: 0.2 }), frame(0.5, undefined, 2048), frame(0.5, undefined, 2048), frame(0.5, undefined, 2048), partial({ partial: 'oui merci', heardTo: 0.3 }), frames(0, 10)],
  },
  {
    name: 'stream: words said under the threshold, dated after the last loud frame',
    set: () => { h.answers['streamPeek'] = [{ success: true, held: false, skipped: 'cpu' }]; },
    steps: [
      start(), frames(0.5, 3), partial({ partial: 'je pense', heardTo: 0.5 }),
      frames(0, 2), partial({ partial: 'je pense que oui', heardTo: 1.6, stepMs: 30 }),
      partial({ partial: 'je pense', heardTo: 1.7 }), frames(0, 12),
    ],
  },
  {
    name: 'stream: stop() mid-listen, and its streamStop fails',
    set: () => { h.answers['streamStop'] = [{ throws: new Error('pipe') }]; },
    steps: [start(), ...talk('allo'), STOP, frame(0.5), chunk(100), partial({ partial: 'tard' })],
  },
  {
    name: 'stream: a room listener',
    who: 'orb-listen',
    set: () => { h.answers['streamPeek'] = [{ success: true, held: false, skipped: 'cpu' }]; },
    steps: [start(), ...talk('dans la salle'), frames(0, 10)],
  },
  // ── Batch path ──────────────────────────────────────────────────────────────
  {
    name: 'batch local: a sentence, the clip kept',
    set: () => { h.engine = 'local'; mime = 'audio/ogg'; h.answers['transcribeLocal'] = [{ success: true, text: 'Bonjour  à tous' }]; },
    steps: [start({ keep: true, context: 'Une question ?' }), raf(0.5, 4), raf(0, 21), deliverStop],
  },
  {
    name: 'batch cloud: a sentence heard as nothing',
    set: () => { h.engine = 'cloud'; h.answers['transcribeCloud'] = [{ success: true, text: '' }]; },
    steps: [start(), raf(0.5, 4), raf(0, 21), deliverStop],
  },
  {
    name: 'batch: nobody speaks',
    set: () => { h.engine = 'local'; },
    steps: [start({ lang: 'en' }), raf(0.001, 71), deliverStop],
  },
  {
    name: 'batch: the transcription refuses, the clip cannot be decoded',
    set: () => { h.engine = 'cloud'; h.answers['transcribeCloud'] = [{ success: false, error: 'QUOTA' }]; h.answers['decode'] = [160, { throws: new Error('codec') }]; },
    steps: [start({ keep: true }), raf(0.5, 4), raf(0, 21), deliverStop],
  },
  {
    name: 'batch: the transcription throws a string',
    set: () => { h.engine = 'local'; h.answers['transcribeLocal'] = [{ throws: 'raw' }]; },
    steps: [start(), raf(0.5, 4), raf(0, 21), deliverStop],
  },
  {
    name: 'batch: a minute of speech hits the cap',
    set: () => { h.engine = 'local'; h.answers['transcribeLocal'] = [{ success: true, text: 'long' }]; },
    steps: [start({ speechEnd: false }), raf(0.5, 602), deliverStop],
  },
  {
    name: 'batch: speech but the recorder kept nothing',
    set: () => { h.engine = 'local'; recData = false; },
    steps: [start({ throwIn: ['speechEnd'] }), raf(0.5, 4), raf(0, 21), deliverStop],
  },
  {
    name: 'batch: stopped before the recorder delivers',
    set: () => { h.engine = 'local'; },
    steps: [start(), raf(0.5, 4), raf(0, 21), STOP, deliverStop],
  },
  {
    name: 'batch: stop() while recording',
    set: () => { h.engine = 'local'; },
    steps: [start(), raf(0.5, 2), STOP, raf(0.5), deliverStop],
  },
  {
    name: 'batch: the recorder refuses to stop',
    set: () => { h.engine = 'local'; },
    steps: [start(), raf(0.5, 2), S('recorder breaks', () => { recStopThrows = true; }), STOP, raf(0, 22)],
  },
  {
    name: 'batch: the recorder refuses to stop at the end of the sentence',
    set: () => { h.engine = 'local'; },
    steps: [start(), raf(0.5, 4), S('recorder breaks', () => { recStopThrows = true; }), raf(0, 21), deliverStop],
  },
  {
    name: 'batch: stopped while the mic permission is open',
    set: () => { h.engine = 'local'; h.answers['mic'] = ['hold']; },
    steps: [start(), STOP, release('mic')],
  },
  {
    name: 'batch: the mic is denied, then fails raw',
    set: () => { h.engine = 'cloud'; const e = new Error('denied'); e.name = 'NotAllowedError'; h.answers['mic'] = [{ throws: e }, { throws: 'raw' }]; },
    steps: [start(), start()],
  },
  {
    name: 'batch: an older webkit audio context',
    set: () => { h.engine = 'cloud'; vi.stubGlobal('AudioContext', undefined); vi.stubGlobal('webkitAudioContext', FakeAudioContext); h.answers['transcribeCloud'] = [{ success: true, text: 'Salut' }]; },
    steps: [start(), raf(0.5, 4), raf(0, 21), deliverStop],
  },
];

// ── Playing ───────────────────────────────────────────────────────────────────
async function flush(): Promise<void> {
  for (let i = 0; i < 40; i++) await Promise.resolve();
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
    status: [STATUS], streamStart: [{ success: true }], capture: [{}], mic: [{}],
    streamPeek: [HELD('Bonjour je voudrais savoir')], streamStop: [STOP_OK],
    transcribeLocal: [{ success: true, text: 'Bonjour' }], transcribeCloud: [{ success: true, text: 'Bonjour' }], decode: [160],
  };
  h.held = {};
  h.engine = 'stream';
  h.caps = [];
  h.partials = [];
  h.wavThrows = false;
  peekIds = new Map();
  level = 0;
  mime = '';
  recData = true;
  recStopThrows = false;
  recStopHeld = [];
  rafQueue = [];
  rafIds = 0;
  localStorage.clear();
  vi.setSystemTime(new Date('2026-12-11T09:00:00Z'));
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal('MediaRecorder', FakeRecorder);
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => { const id = ++rafIds; rec('requestAnimationFrame', id); rafQueue.push({ id, fn }); return id; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { rec('cancelAnimationFrame', id); rafQueue = rafQueue.filter(f => f.id !== id); });
  const m = window.mnemo as unknown as Record<string, unknown>;
  m['stt'] = bridge();
  m['logs'] = { note: (line: string) => rec('logs.note', line) };
  s.set?.();

  const out: unknown[] = [];
  let prev: Record<string, unknown> | null = null;
  const hook = renderHook(() => useConversationListen(s.who));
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
  // The hook owns no unmount cleanup: a stop() ends whatever is still running,
  // and the watchdog it leaves clears itself on its next tick.
  if (mounted) {
    const current = hook.result.current;
    await act(async () => { current.stop(); await flush(); vi.advanceTimersByTime(1_100); await flush(); });
    hook.unmount();
  }
  await act(async () => { await flush(); });
  out.push({ step: 'teardown', journal: h.j.splice(0) });
  vi.clearAllTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  return out;
}

const GOLDEN = join(__dirname, 'useConversationListen.useConversationListen.golden.json');

let savedStt: unknown;
let savedLogs: unknown;

describe('useConversationListen, pinned (golden)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'], now: new Date('2026-12-11T09:00:00Z') });
    const m = window.mnemo as unknown as Record<string, unknown>;
    savedStt = m['stt'];
    savedLogs = m['logs'];
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    const m = window.mnemo as unknown as Record<string, unknown>;
    m['stt'] = savedStt;
    m['logs'] = savedLogs;
  });

  it('every scripted listen exposes and does exactly what it did before the split', async () => {
    const realSet = window.setInterval.bind(window);
    const realClear = window.clearInterval.bind(window);
    const record = await playTwice(SCENARIOS, async (s) => {
      vi.spyOn(window, 'setInterval').mockImplementation(((fn: () => void, ms?: number) => { rec('setInterval', ms); return realSet(fn, ms); }) as typeof window.setInterval);
      vi.spyOn(window, 'clearInterval').mockImplementation(((id?: number) => { rec('clearInterval'); realClear(id); }) as typeof window.clearInterval);
      vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { rec('console.warn', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      return play(s);
    });
    checkGolden(GOLDEN, record);
  }, 120_000);
});
