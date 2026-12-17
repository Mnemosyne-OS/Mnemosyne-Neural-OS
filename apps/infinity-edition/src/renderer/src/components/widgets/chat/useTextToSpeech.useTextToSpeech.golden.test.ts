// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useTextToSpeech, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario mounts the hook on a scripted voice: the OS speech queue
 * (`speechSynthesis` and its utterances, whose start/end/error events are
 * steps), the gapless PCM pipeline (every enqueue, get, schedule, drain and
 * wake-up journaled; each chunk's answer scripted, held, or failed), the
 * engine choice, the measured engine speed and the lead policy. After every
 * step it records the state the hook exposes, which returned functions
 * changed identity, and the journal of every side effect in order.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { join } from 'node:path';
import { checkGolden, playTwice, plain } from '../../../testing/goldenKit';

type Answer = unknown | { throws: unknown } | 'hold';

interface PipeOpts {
  isCurrent: () => boolean;
  getText: (i: number) => string | undefined;
  onFirstAudio: () => void;
  label: string;
  breathMs?: number;
  streamWhenBehind?: boolean;
}

const h = vi.hoisted(() => ({
  j: [] as unknown[][],
  answers: {} as Record<string, unknown[]>,
  held: {} as Record<string, Array<() => void>>,
  family: 'system',
  elevenVoice: '',
  voiceEngine: '',
  localEngine: 'chatterbox',
  measured: null as null | { factor: number; chars: number; secPerChar: number },
  pipes: [] as Array<{ opts: PipeOpts }>,
  wakers: [] as Array<() => void>,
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

/** A scripted chunk answer: `{ sec, next? }` → a decoded chunk, `null` → a failed one. */
function chunkOf(i: number, a: unknown): unknown {
  if (a === null || a === undefined) return null;
  const d = a as { sec: number; next?: boolean };
  return { name: `c${i}`, samples: new Float32Array(Math.round(d.sec * 100)), sampleRate: 100, ...(d.next ? { next: Promise.resolve(null) } : {}) };
}

vi.mock('./localTtsEngines', async (orig) => ({
  ...(await orig<typeof import('./localTtsEngines')>()),
  localChunkChars: (engine: string) => { rec('localChunkChars', engine); return 120; },
  readVoiceEngine: () => h.voiceEngine,
}));
vi.mock('./avatarVoice', async (orig) => ({
  ...(await orig<typeof import('./avatarVoice')>()),
  speakingFamily: () => h.family,
  speakingElevenVoice: () => h.elevenVoice,
  speakingLang: (lang?: string) => lang ?? 'fr-FR',
  speakingLocalEngine: (fallback: string) => { rec('speakingLocalEngine', fallback); return fallback || 'app-engine'; },
}));
vi.mock('./ttsAudio', async (orig) => ({
  ...(await orig<typeof import('./ttsAudio')>()),
  audioCtx: () => ({ fake: 'ctx' }),
  freshAudioCtx: () => ({ fake: 'ctx' }),
}));
vi.mock('./ttsPipeline', async (orig) => ({
  ...(await orig<typeof import('./ttsPipeline')>()),
  ttsNote: (line: string) => rec('ttsNote', line),
  onceFallbackNotifier: () => () => {},
  warmLocalIfConfigured: (engine?: string) => rec('warmLocalIfConfigured', engine ?? null),
  makeElevenSynth: (_n: unknown, vaults?: () => string[] | undefined) => { rec('makeElevenSynth', vaults ? vaults() ?? null : 'no-gov'); return 'eleven-synth'; },
  makeLocalSynth: (_n: unknown, engine: string, lang?: string) => { rec('makeLocalSynth', engine, lang ?? null); return { engine: h.localEngine, synth: 'local-synth' }; },
  buildReadAloudLead: async (_pipe: unknown, chunks: string[], lookahead: number) => {
    rec('buildReadAloudLead', chunks, lookahead);
    return answer('lead');
  },
  createGaplessPipeline: (opts: PipeOpts & { synthesize: unknown; ctx: unknown }) => {
    const n = h.pipes.length + 1;
    rec('createGaplessPipeline', n, { label: opts.label, synth: opts.synthesize, breathMs: opts.breathMs ?? null, streamWhenBehind: opts.streamWhenBehind ?? null, ctx: opts.ctx });
    h.pipes.push({ opts });
    const wake = () => { const w = h.wakers.splice(0); for (const f of w) f(); };
    return {
      enqueue: (k: number) => rec(`pipe${n}.enqueue`, k),
      get: async (i: number) => { rec(`pipe${n}.get`, i, opts.getText(i) ?? null); return chunkOf(i, await answer('get')); },
      schedule: (c: { name: string }, onStart?: () => void) => { rec(`pipe${n}.schedule`, c.name, !!onStart); onStart?.(); },
      drain: async () => { rec(`pipe${n}.drain`); await answer('drain'); },
      waitForCapacity: async (c: number) => { rec(`pipe${n}.waitForCapacity`, c); await answer('capacity'); },
      untilWoken: () => { rec(`pipe${n}.untilWoken`); return new Promise<void>((r) => { h.wakers.push(r); }); },
      wakeUp: () => { rec(`pipe${n}.wakeUp`); wake(); },
      stopAll: () => { rec(`pipe${n}.stopAll`); wake(); },
      measured: () => h.measured,
    };
  },
}));

import { useTextToSpeech } from './useTextToSpeech';

type Hook = ReturnType<typeof useTextToSpeech>;
type Stream = ReturnType<Hook['speakStream']>;

// ── The OS speech queue, scripted ─────────────────────────────────────────────
interface FakeUtterance { n: number; text: string; volume?: number; lang?: string; voice?: { name: string }; onstart?: () => void; onend?: () => void; onerror?: () => void }
let utts: FakeUtterance[] = [];
let voices: Array<{ name: string; lang: string }> = [];
let voicesListener: (() => void) | null = null;
class FakeUtteranceClass {
  text: string;
  constructor(text: string) { this.text = text; }
}
function fakeSynth() {
  return {
    getVoices: () => voices,
    speak: (u: FakeUtterance) => {
      u.n = utts.length + 1;
      utts.push(u);
      rec('synth.speak', u.n, u.text, u.volume ?? null, u.lang ?? null, u.voice?.name ?? null);
    },
    cancel: () => rec('synth.cancel'),
    addEventListener: (ev: string, fn: () => void) => { rec('synth.addEventListener', ev); voicesListener = fn; },
    removeEventListener: (ev: string) => { rec('synth.removeEventListener', ev); voicesListener = null; },
  };
}

// ── The script ────────────────────────────────────────────────────────────────
type Step =
  | { label: string; run: (r: Hook) => unknown }
  | { label: string; unmount: true };
interface Scenario {
  name: string;
  noSynth?: boolean;
  set?: () => void;
  steps: Step[];
}
const S = (label: string, run: (r: Hook) => unknown): Step => ({ label, run });
const release = (channel: string): Step => S(`release ${channel}`, () => { h.held[channel]?.shift()?.(); });
const tick = (ms: number): Step => S(`tick ${ms}`, () => { vi.advanceTimersByTime(ms); });
const UNMOUNT: Step = { label: 'unmount', unmount: true };
const STOP = S('stop()', r => r.stop());
const speak = (key: string, text: string, lang?: string, gov?: { protectedVaults?: string[] }): Step =>
  S(`speak ${key}`, r => r.speak(key, text, lang, gov));
const toggle = (key: string, text: string, lang?: string): Step => S(`toggle ${key}`, r => r.toggle(key, text, lang));
const uStart = (n: number): Step => S(`utterance ${n} starts`, () => { utts[n - 1]?.onstart?.(); });
const uEnd = (n: number): Step => S(`utterance ${n} ends`, () => { utts[n - 1]?.onend?.(); });
const uError = (n: number): Step => S(`utterance ${n} errors`, () => { utts[n - 1]?.onerror?.(); });
const firstAudio = (n?: number): Step => S('first audio', () => { (n ? h.pipes[n - 1] : h.pipes.at(-1))?.opts.onFirstAudio(); });
const measure = (m: typeof h.measured): Step => S(`measured ${JSON.stringify(m)}`, () => { h.measured = m; });
let stream: Stream | null = null;
const openStream = (key: string, lang?: string, gov?: { protectedVaults?: string[] }): Step =>
  S(`speakStream ${key}`, (r) => { stream = r.speakStream(key, lang, gov); });
const push = (text: string, reveal = true): Step => S(`push «${text.slice(0, 30)}»`, () => {
  stream?.push(text, reveal ? () => rec('onStart', text.slice(0, 20)) : undefined);
});
const end: Step = S('end()', () => { stream?.end(); });
const voicesChange = (v: typeof voices): Step => S('voices change', () => { voices = v; voicesListener?.(); });

const FR = { name: 'Amélie', lang: 'fr-FR' };
const EN = { name: 'Daniel', lang: 'en-GB' };
const LONG = 'Première phrase assez longue pour remplir un morceau. Deuxième phrase, avec une virgule, puis la suite. Troisième phrase pour finir le texte.';
const SLOW = (chars: number) => ({ factor: 1.6, chars, secPerChar: 0.07 });

const SCENARIOS: Scenario[] = [
  { name: 'mount: no speech engine in this window', noSynth: true, steps: [speak('k', 'Bonjour')] },
  { name: 'mount: no voices, then voices arrive', set: () => { voices = []; }, steps: [voicesChange([FR]), UNMOUNT] },
  { name: 'mount: a local family is available without voices', set: () => { voices = []; h.family = 'local'; }, steps: [S('look', () => {})] },
  { name: 'mount: ElevenLabs needs a voice', set: () => { voices = []; h.family = 'elevenlabs'; }, steps: [S('voice set', () => { h.elevenVoice = 'v1'; }), S('rerender look', () => {})] },
  {
    name: 'system: a message in chunks, a matching voice, ends and an error',
    steps: [speak('m1', `**Gras** et ${LONG} ${LONG} ${LONG}`, 'fr'), uEnd(1), uError(2), uEnd(3)],
  },
  { name: 'system: a language with no voice', steps: [speak('m1', 'Hello there.', 'de'), uEnd(1)] },
  { name: 'system: no language', steps: [speak('m1', 'Bonjour à tous.'), uEnd(1)] },
  { name: 'system: nothing speakable', steps: [speak('m1', '   '), speak('m2', '```\n```')] },
  { name: 'system: superseded, the old utterance ends late', steps: [speak('m1', 'Un.'), speak('m2', 'Deux.'), uEnd(1), uEnd(2)] },
  { name: 'toggle: speak, then stop the same key, then another', steps: [toggle('m1', 'Un.'), toggle('m1', 'Un.'), toggle('m2', 'Deux.', 'en')] },
  {
    name: 'eleven: read aloud packed, no lead, played to the end',
    set: () => { h.family = 'elevenlabs'; h.elevenVoice = 'v1'; h.answers['lead'] = [0]; },
    steps: [speak('e1', LONG + ' ' + LONG), firstAudio(), S('settle', () => {})],
  },
  {
    name: 'eleven: read aloud by sentence, a lead of two',
    set: () => { h.family = 'elevenlabs'; h.elevenVoice = 'v1'; h.answers['lead'] = [2]; localStorage.setItem('mnemo:tts_chunking', 'sentence'); },
    steps: [speak('e1', LONG), firstAudio()],
  },
  {
    name: 'eleven: superseded while the lead is built',
    set: () => { h.family = 'elevenlabs'; h.elevenVoice = 'v1'; h.answers['lead'] = [null]; },
    steps: [speak('e1', LONG)],
  },
  {
    name: 'eleven: a chunk fails, the rest goes to the system voice',
    set: () => { h.family = 'elevenlabs'; h.elevenVoice = 'v1'; h.answers['lead'] = [0]; h.answers['get'] = [{ sec: 2 }, null]; },
    steps: [speak('e1', LONG, 'fr'), uEnd(1)],
  },
  {
    name: 'eleven: stopped while a chunk is fetched, while draining, while waiting for room',
    set: () => { h.family = 'elevenlabs'; h.elevenVoice = 'v1'; h.answers['lead'] = [0]; h.answers['get'] = ['hold', null, { sec: 1 }]; h.answers['get:released'] = [{ sec: 1 }]; h.answers['drain'] = ['hold', undefined]; h.answers['capacity'] = ['hold', undefined]; },
    steps: [
      speak('e1', LONG), STOP, release('get'),
      speak('e2', LONG), STOP, release('drain'),
      speak('e3', LONG), STOP, release('capacity'),
    ],
  },
  {
    name: 'eleven: stopped during the final drain',
    set: () => { h.family = 'elevenlabs'; h.elevenVoice = 'v1'; h.answers['lead'] = [0]; h.answers['drain'] = ['hold']; },
    steps: [speak('e1', 'Une seule phrase.'), STOP, release('drain')],
  },
  {
    name: 'eleven: protected memory keeps the voice local',
    set: () => { h.family = 'elevenlabs'; h.elevenVoice = 'v1'; },
    steps: [speak('e1', 'Secret.', 'fr', { protectedVaults: ['JOURNAL', 'SANTE'] }), uEnd(1)],
  },
  {
    name: 'eleven: no voice chosen falls to the system voice',
    set: () => { h.family = 'elevenlabs'; },
    steps: [speak('e1', 'Bonjour.'), speak('e2', 'Bonjour.', undefined, { protectedVaults: [] })],
  },
  {
    name: 'local: read aloud on the local engine',
    set: () => { h.family = 'local'; h.answers['lead'] = [1]; },
    steps: [speak('l1', LONG, 'fr'), firstAudio()],
  },
  // ── Streams ─────────────────────────────────────────────────────────────────
  {
    name: 'stream system: pushes, reveals, ends',
    steps: [
      openStream('s1', 'fr'), push('Bonjour **toi**.'), push('Deuxième phrase.'), push('   '),
      uStart(1), uStart(1), uStart(2), uEnd(1), end, uError(2),
    ],
  },
  {
    name: 'stream system: no language, ended before the audio',
    steps: [openStream('s1'), push('Un.'), end, uEnd(1), push('après la fin')],
  },
  {
    name: 'stream system: no speech engine in this window',
    noSynth: true,
    steps: [openStream('s1'), push('Un.'), end],
  },
  {
    name: 'stream system: superseded mid-turn',
    steps: [openStream('s1', 'en'), push('One.'), speak('m2', 'Autre.'), uStart(1), uEnd(1), push('Two.'), end],
  },
  {
    name: 'stream: ElevenLabs without a voice speaks on the system queue',
    set: () => { h.family = 'elevenlabs'; },
    steps: [openStream('s1'), push('Un.'), end, uEnd(1)],
  },
  {
    name: 'stream: protected memory on ElevenLabs speaks on the system queue',
    set: () => { h.family = 'elevenlabs'; h.elevenVoice = 'v1'; },
    steps: [openStream('s1', 'fr', { protectedVaults: ['JOURNAL'] }), push('Un.'), end, uEnd(1)],
  },
  {
    name: 'stream eleven: fast lead policy, pushes ramp, a failed chunk reveals',
    set: () => { h.family = 'elevenlabs'; h.elevenVoice = 'v1'; localStorage.setItem('mnemo:tts_stream_lead', 'fast'); h.answers['get'] = [{ sec: 1 }, null, { sec: 1 }]; },
    steps: [openStream('s1', 'fr', { protectedVaults: [] }), firstAudio(), push(LONG), push('Court.'), push(''), push(LONG, false), end],
  },
  {
    name: 'stream eleven: B, the first chunk out, then nothing measured',
    set: () => { h.family = 'elevenlabs'; h.elevenVoice = 'v1'; },
    steps: [openStream('s1'), push('Première.'), push('Deuxième.'), end],
  },
  {
    name: 'stream eleven: B, faster than speech',
    set: () => { h.family = 'elevenlabs'; h.elevenVoice = 'v1'; h.measured = { factor: 0.5, chars: 80, secPerChar: 0.07 }; },
    steps: [openStream('s1'), push('Première.'), push('Deuxième.'), end],
  },
  {
    name: 'stream eleven: B, measured on too few characters',
    set: () => { h.family = 'elevenlabs'; h.elevenVoice = 'v1'; h.measured = SLOW(9); },
    steps: [openStream('s1'), push('Première.'), push('Deuxième.'), end],
  },
  {
    name: 'stream eleven: B, a chunk that streamed',
    set: () => { h.family = 'elevenlabs'; h.elevenVoice = 'v1'; h.measured = SLOW(80); h.answers['get'] = [{ sec: 1 }, { sec: 1, next: true }]; },
    steps: [openStream('s1'), push('Première.'), push('Deuxième.'), end],
  },
  {
    name: 'stream eleven: B, the lead built from chunks in hand',
    set: () => { h.family = 'elevenlabs'; h.elevenVoice = 'v1'; h.measured = SLOW(80); h.answers['get'] = [{ sec: 1 }, { sec: 30 }]; },
    steps: [openStream('s1'), push('Première.'), push('Deuxième.'), push('Troisième.'), end],
  },
  {
    name: 'stream eleven: B, the turn over before the lead',
    set: () => { h.family = 'elevenlabs'; h.elevenVoice = 'v1'; h.measured = SLOW(80); h.answers['get'] = [{ sec: 1 }, { sec: 0.1 }]; },
    steps: [openStream('s1'), push('Première.'), push('Deuxième.'), end],
  },
  {
    name: 'stream eleven: B, holds, then the clock releases the lead',
    set: () => { h.family = 'elevenlabs'; h.elevenVoice = 'v1'; h.measured = SLOW(80); h.answers['get'] = [{ sec: 1 }, { sec: 0.1 }]; },
    steps: [openStream('s1'), push('Première.'), push(LONG), push('Encore une phrase.'), tick(4000), push('Après.'), tick(6000), end],
  },
  {
    name: 'stream eleven: B, holds until the budget is spent',
    set: () => { h.family = 'elevenlabs'; h.elevenVoice = 'v1'; h.measured = SLOW(80); h.answers['get'] = [{ sec: 1 }, { sec: 0.1 }]; },
    steps: [openStream('s1'), push('Première.'), push(LONG), tick(9500), push('Plus tard.'), end],
  },
  {
    name: 'stream eleven: B, the clock fires after a stop',
    set: () => { h.family = 'elevenlabs'; h.elevenVoice = 'v1'; h.measured = SLOW(80); h.answers['get'] = [{ sec: 1 }, { sec: 0.1 }]; },
    steps: [openStream('s1'), push('Première.'), push(LONG), STOP, tick(10_000)],
  },
  {
    name: 'stream eleven: smooth holds chunk 0',
    set: () => { h.family = 'elevenlabs'; h.elevenVoice = 'v1'; localStorage.setItem('mnemo:tts_stream_lead', 'smooth'); h.measured = SLOW(80); h.answers['get'] = [{ sec: 0.1 }]; },
    steps: [openStream('s1'), push(LONG), tick(500), end],
  },
  {
    name: 'stream eleven: superseded while a chunk is fetched, while waiting for room, while draining',
    set: () => {
      h.family = 'elevenlabs'; h.elevenVoice = 'v1'; localStorage.setItem('mnemo:tts_stream_lead', 'fast');
      h.answers['get'] = ['hold', { sec: 1 }]; h.answers['get:released'] = [{ sec: 1 }];
      h.answers['capacity'] = [undefined, 'hold', undefined]; h.answers['drain'] = ['hold', undefined];
    },
    steps: [
      openStream('s1'), push('Un.'), STOP, release('get'),
      openStream('s2'), push('Un.'), push('Deux.'), STOP, release('capacity'),
      openStream('s3'), push('Un.'), end, STOP, release('drain'),
    ],
  },
  {
    name: 'stream eleven: B, superseded while the first chunk waits for room, and while held',
    set: () => { h.family = 'elevenlabs'; h.elevenVoice = 'v1'; h.measured = { factor: 0.5, chars: 80, secPerChar: 0.07 }; h.answers['capacity'] = ['hold', 'hold', undefined]; },
    steps: [openStream('s1'), push('Un.'), STOP, release('capacity'), openStream('s2'), push('Un.'), push('Deux.'), release('capacity'), STOP, release('capacity')],
  },
  {
    name: 'stream local: qwen3 streams when behind',
    set: () => { h.family = 'local'; h.localEngine = 'qwen3'; h.voiceEngine = 'qwen3'; localStorage.setItem('mnemo:tts_stream_lead', 'fast'); },
    steps: [openStream('s1', 'fr'), push(LONG), end],
  },
  {
    name: 'stream local: another engine does not',
    set: () => { h.family = 'local'; h.localEngine = 'chatterbox'; localStorage.setItem('mnemo:tts_stream_lead', 'fast'); },
    steps: [openStream('s1'), push('Une phrase.'), end, push('trop tard'), end],
  },
  { name: 'unmount while a stream plays', set: () => { h.family = 'elevenlabs'; h.elevenVoice = 'v1'; }, steps: [openStream('s1'), push('Un.'), UNMOUNT] },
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
  h.answers = { lead: [0], get: [{ sec: 1 }], drain: [undefined], capacity: [undefined] };
  h.held = {};
  h.family = 'system';
  h.elevenVoice = '';
  h.voiceEngine = '';
  h.localEngine = 'chatterbox';
  h.measured = null;
  h.pipes = [];
  h.wakers = [];
  utts = [];
  voices = [FR, EN];
  voicesListener = null;
  stream = null;
  localStorage.clear();
  vi.setSystemTime(new Date('2026-12-11T09:00:00Z'));
  const t0 = Date.now();
  vi.spyOn(performance, 'now').mockImplementation(() => Date.now() - t0);
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtteranceClass);
  s.set?.();
  vi.stubGlobal('speechSynthesis', s.noSynth ? undefined : fakeSynth());

  const out: unknown[] = [];
  let prev: Record<string, unknown> | null = null;
  const hook = renderHook(() => useTextToSpeech());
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
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  return out;
}

const GOLDEN = join(__dirname, 'useTextToSpeech.useTextToSpeech.golden.json');

describe('useTextToSpeech, pinned (golden)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date('2026-12-11T09:00:00Z') });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('every scripted voice exposes and does exactly what it did before the split', async () => {
    const record = await playTwice(SCENARIOS, async (s) => {
      vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { rec('console.warn', ...a); });
      return play(s);
    });
    checkGolden(GOLDEN, record);
  }, 120_000);
});
