// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useNoteReadAloud, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario mounts the hook on a scripted machine (the OS voice present
 * or not, which sidecars report ready, the stored engine choice, the note's
 * detected language, the installed Piper voices, each synthesized unit) and
 * plays its steps: engine choices, plays, stops, utterances ending, audio
 * sources ending, held syntheses released late. After every step it records
 * the state the hook exposes, which returned functions changed identity, and
 * the journal of every side effect in order.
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
  lang: null as string | null,
  voice: 'fr_FR-siwis-medium',
  sources: [] as Array<{ onended: (() => void) | null }>,
  utterances: [] as Array<{ onend: (() => void) | null; onerror: (() => void) | null }>,
  stopThrows: false,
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

vi.mock('../chat/localTtsEngines', () => ({
  LOCAL_TTS_ENGINES: [
    { id: 'piper', name: 'Piper', available: true, voiceIsLanguage: false, voices: [] },
    { id: 'xtts', name: 'XTTS', available: true, voiceIsLanguage: true, voices: [{ id: 'fr' }, { id: 'en' }] },
    { id: 'kokoro', name: 'Kokoro', available: true, voiceIsLanguage: false, voices: [] },
    { id: 'zonos', name: 'Zonos', available: false, voiceIsLanguage: true, voices: [] },
  ],
  readLocalSpeed: () => 1.1,
  readLocalVoice: (engine: string) => { rec('readLocalVoice', engine); return h.voice; },
}));
vi.mock('../chat/ttsPreferences', async (orig) => ({
  ...(await orig<typeof import('../chat/ttsPreferences')>()),
  applyLexicon: (s: string) => s,
  readTtsVolume: () => 0.8,
}));
const fakeCtx = () => ({
    createBuffer: (ch: number, len: number, rate: number) => { rec('createBuffer', ch, len, rate); return { getChannelData: () => ({ set: (s: Float32Array) => rec('buffer.set', s.length) }) }; },
    createBufferSource: () => {
      const src = {
        buffer: null as unknown, onended: null as (() => void) | null,
        connect: () => rec('src.connect'),
        start: () => rec('src.start', h.sources.length - 1),
        stop: () => { rec('src.stop'); if (h.stopThrows) throw new Error('not started'); },
      };
      h.sources.push(src);
      return src;
    },
    createGain: () => ({ gain: { value: 0 }, connect: () => rec('gain.connect'), disconnect: () => rec('gain.disconnect') }),
});
vi.mock('../chat/ttsAudio', () => ({
  audioCtx: () => fakeCtx(),
  freshAudioCtx: () => fakeCtx(),
  ttsOutput: () => 'OUT',
  decodePcm: (b64: string) => { rec('decodePcm', b64); return new Float32Array(b64 === 'EMPTY' ? 0 : 4); },
}));
vi.mock('../../../hooks/pluginBridge/readerSpeech', () => ({
  synthesizeUnit: (req: unknown) => { rec('synthesizeUnit', req); return answer('synth'); },
}));
vi.mock('./noteLanguage', () => ({ detectNoteLanguage: (t: string) => { rec('detectNoteLanguage', t.length); return h.lang; } }));

import { useNoteReadAloud } from './useNoteReadAloud';

type Hook = ReturnType<typeof useNoteReadAloud>;

// ── The script ────────────────────────────────────────────────────────────────
type Step = { label: string; run: (r: Hook) => unknown };
interface Scenario { name: string; noSynth?: boolean; voices?: Array<{ lang: string; name: string }>; set?: () => void; steps: Step[] }
const S = (label: string, run: (r: Hook) => unknown): Step => ({ label, run });
const release = (channel: string): Step => S(`release ${channel}`, () => { h.held[channel]?.shift()?.(); });
const play = (text: string): Step => S(`play ${JSON.stringify(text.slice(0, 30))}`, (r) => { void r.play(text); });
const choose = (id: string): Step => S(`choose ${id}`, r => r.chooseEngine(id));
const stop = S('stop', r => r.stop());
const ended = (i: number): Step => S(`source ${i} ended`, () => { h.sources[i]?.onended?.(); });
const uttEnd = (i: number, how: 'onend' | 'onerror' = 'onend'): Step => S(`utterance ${i} ${how}`, () => { h.utterances[i]?.[how]?.(); });
const unit = (pcm = 'PCM') => ({ success: true, pcmBase64: pcm, sampleRate: 24000 });
const NOTE = '# Titre\n\nPremier paragraphe.\n\n---\n\nSecond paragraphe.';
const LONG = Array.from({ length: 30 }, (_, i) => `Phrase numéro ${i} qui dure un peu pour remplir le morceau.`).join(' ');

const SCENARIOS: Scenario[] = [
  { name: 'probe: the OS voice, ready sidecars, one probe refused, one thrown', set: () => { h.answers['status'] = [{ success: true, data: { ready: true } }, { success: false }, { throws: new Error('down') }]; }, steps: [S('look', () => {})] },
  { name: 'probe: no OS voice, nothing ready', noSynth: true, set: () => { h.answers['status'] = [{ success: true, data: { ready: false } }]; }, steps: [S('look', () => {})] },
  { name: 'probe: the stored choice is warmed', set: () => { localStorage.setItem('mnemo:notes_read_engine', 'xtts'); h.answers['warm'] = [{ throws: new Error('cold') }]; }, steps: [S('look', () => {})] },
  { name: 'probe: the stored choice is not ready', set: () => { localStorage.setItem('mnemo:notes_read_engine', 'xtts'); h.answers['status'] = [{ success: true, data: { ready: true } }, { success: true, data: { ready: false } }, { success: true }]; }, steps: [S('look', () => {})] },
  { name: 'probe: the stored choice is the OS voice', set: () => { localStorage.setItem('mnemo:notes_read_engine', 'system'); }, steps: [S('look', () => {})] },
  {
    name: 'probe: unmounted before it answers, the stored choice never warmed',
    set: () => {
      localStorage.setItem('mnemo:notes_read_engine', 'xtts');
      h.answers['status'] = ['hold', { success: true, data: { ready: true } }];
      h.answers['status:released'] = [{ success: true, data: { ready: true } }];
    },
    steps: [S('unmount early', () => { mounted?.unmount(); }), release('status')],
  },
  {
    name: 'choose: a sidecar warmed, a warm that fails, the OS voice, storage refusing',
    set: () => { h.answers['warm'] = [undefined, { throws: new Error('cold') }]; },
    steps: [choose('piper'), choose('xtts'), choose('system'), S('storage refuses', () => { storageThrows = true; }), choose('piper')],
  },
  { name: 'storage that cannot be read', set: () => { storageThrows = true; }, steps: [S('look', () => {})] },
  {
    name: 'OS voice: a note in a known language, utterances ending',
    voices: [{ lang: 'en-US', name: 'Sam' }, { lang: 'FR-fr', name: 'Amélie' }],
    set: () => { h.lang = 'fr'; },
    steps: [play(NOTE + ' ' + LONG), uttEnd(0), uttEnd(1, 'onerror'), S('the rest end', () => { for (let i = 2; i < h.utterances.length; i++) h.utterances[i]?.onend?.(); })],
  },
  {
    name: 'OS voice: language without a voice; a stopped read ignores its endings',
    voices: [{ lang: 'en-US', name: 'Sam' }],
    set: () => { h.lang = 'de'; },
    steps: [play('Guten Tag.'), stop, uttEnd(0)],
  },
  { name: 'OS voice: no language, nothing to say, markdown only', set: () => { h.lang = null; }, steps: [play('Bonjour.'), uttEnd(0), play('   '), play('---')] },
  { name: 'OS voice missing at play time', noSynth: true, steps: [play('Bonjour.')] },
  {
    name: 'local: two units played one ahead, an empty unit skipped, to the end',
    set: () => { localStorage.setItem('mnemo:notes_read_engine', 'kokoro'); h.lang = null; h.answers['synth'] = [unit(), unit('EMPTY'), unit()]; },
    steps: [play('Un.\n\nDeux.\n\nTrois.'), ended(0), ended(1)],
  },
  {
    name: 'local: no speakable unit',
    set: () => { localStorage.setItem('mnemo:notes_read_engine', 'kokoro'); },
    steps: [play('...\n\n---')],
  },
  {
    name: 'local: a synthesis refused',
    set: () => { localStorage.setItem('mnemo:notes_read_engine', 'kokoro'); h.answers['synth'] = [unit(), { success: false, error: 'SIDECAR_DOWN' }]; },
    steps: [play('Un.\n\nDeux.'), ended(0)],
  },
  {
    name: 'local: stopped while a unit plays, a stop that throws, then while a synthesis is held',
    set: () => { localStorage.setItem('mnemo:notes_read_engine', 'kokoro'); h.answers['synth'] = [unit(), 'hold']; h.answers['synth:released'] = [unit()]; },
    steps: [play('Un.\n\nDeux.'), S('stop throws', () => { h.stopThrows = true; }), stop, ended(0), play('Trois.\n\nQuatre.'), stop, release('synth')],
  },
  {
    name: 'local: a cloning engine speaks the note language, or falls back',
    set: () => { localStorage.setItem('mnemo:notes_read_engine', 'xtts'); h.lang = 'en'; },
    steps: [play('Hello.'), ended(0), S('german', () => { h.lang = 'de'; }), play('Hallo.'), ended(1)],
  },
  {
    name: 'local: Piper finds an installed voice, none, a refusal, a throw, already the right one',
    set: () => {
      localStorage.setItem('mnemo:notes_read_engine', 'piper'); h.lang = 'en';
      h.answers['piper'] = [{ success: true, data: { voices: ['fr_FR-x', 'EN_us-lessac'] } }, { success: true, data: { voices: ['fr_FR-x'] } }, { success: false }, { throws: new Error('ipc') }];
    },
    steps: [
      play('Hello.'), ended(0), play('Hello.'), ended(1), play('Hello.'), ended(2), play('Hello.'), ended(3),
      S('french voice, french note', () => { h.lang = 'fr'; }), play('Bonjour.'), ended(4),
    ],
  },
  {
    name: 'local: a newer play while Piper is looked up',
    set: () => { localStorage.setItem('mnemo:notes_read_engine', 'piper'); h.lang = 'en'; h.answers['piper'] = ['hold', { success: true, data: { voices: [] } }]; h.answers['piper:released'] = [{ success: true, data: { voices: ['en_US-x'] } }]; },
    steps: [play('Hello.'), play('Again.'), release('piper'), ended(0)],
  },
  {
    name: 'local: a kokoro voice keeps its own voice whatever the language',
    set: () => { localStorage.setItem('mnemo:notes_read_engine', 'kokoro'); h.lang = 'en'; },
    steps: [play('Hello.'), ended(0)],
  },
];

// ── Playing ───────────────────────────────────────────────────────────────────
async function flush(): Promise<void> {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}

let mounted: { unmount: () => void } | null = null;
let storageThrows = false;

function installSpeech(s: Scenario): void {
  if (s.noSynth) { vi.stubGlobal('speechSynthesis', undefined); return; }
  vi.stubGlobal('speechSynthesis', {
    getVoices: () => s.voices ?? [],
    speak: (u: { text: string; volume: number; voice?: { name: string }; lang?: string }) => rec('speak', u.text, u.volume, u.voice?.name ?? null, u.lang ?? null),
    cancel: () => rec('speechSynthesis.cancel'),
  });
  vi.stubGlobal('SpeechSynthesisUtterance', class {
    text: string; volume = 1; voice?: unknown; lang?: string;
    onend: (() => void) | null = null; onerror: (() => void) | null = null;
    constructor(text: string) { this.text = text; h.utterances.push(this); }
  });
}

async function playScenario(s: Scenario): Promise<unknown> {
  h.j.length = 0;
  h.answers = { status: [{ success: true, data: { ready: true } }], warm: [undefined], piper: [{ success: true, data: { voices: [] } }], synth: [unit()] };
  h.held = {};
  h.lang = null;
  h.voice = 'fr_FR-siwis-medium';
  h.sources = [];
  h.utterances = [];
  h.stopThrows = false;
  storageThrows = false;
  localStorage.clear();
  installSpeech(s);
  const m = window.mnemo as unknown as Record<string, unknown>;
  m['tts'] = {
    localStatus: (id: string) => { rec('tts.localStatus', id); return answer('status'); },
    localWarm: (id: string) => { rec('tts.localWarm', id); return answer('warm'); },
    piperInstalled: () => { rec('tts.piperInstalled'); return answer('piper'); },
  };
  s.set?.();
  const store = window.localStorage;
  const getItem = store.getItem.bind(store);
  const setItem = store.setItem.bind(store);
  vi.spyOn(store, 'getItem').mockImplementation((k: string) => { if (storageThrows) throw new Error('denied'); return getItem(k); });
  vi.spyOn(store, 'setItem').mockImplementation((k: string, v: string) => { rec('localStorage.setItem', k, v); if (storageThrows) throw new Error('quota'); setItem(k, v); });

  const out: unknown[] = [];
  let prev: Record<string, unknown> | null = null;
  const hook = renderHook(() => useNoteReadAloud());
  let gone = false;
  mounted = { unmount: () => { gone = true; hook.unmount(); } };
  await act(async () => { await flush(); });
  const take = (label: string) => {
    const cur = hook.result.current as unknown as Record<string, unknown>;
    const fns: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(cur)) if (typeof v === 'function') fns[k] = v;
    const changed = prev ? Object.keys(fns).filter(k => fns[k] !== prev![k]) : [];
    prev = fns;
    out.push({ step: label, state: plain(cur), changed, journal: h.j.splice(0) });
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
  if (!gone) hook.unmount();
  out.push({ step: 'teardown', journal: h.j.splice(0) });
  mounted = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  return out;
}

const GOLDEN = join(__dirname, 'useNoteReadAloud.useNoteReadAloud.golden.json');
let savedTts: unknown;

describe('useNoteReadAloud, pinned (golden)', () => {
  beforeEach(() => {
    savedTts = (window.mnemo as unknown as Record<string, unknown>)['tts'];
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    (window.mnemo as unknown as Record<string, unknown>)['tts'] = savedTts;
  });

  it('every scripted read does exactly what it did before the split', async () => {
    const record = await playTwice(SCENARIOS, async (s) => {
      vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { rec('console.warn', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      return playScenario(s);
    });
    checkGolden(GOLDEN, record);
  }, 120_000);
});
