// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The later-chunk stream through the real hook, with a faked local engine
 * (doc 31 §12.7.1): the lead keeps holding when no head streamed, which engine
 * may ask, and the read-aloud path that never asks. The release on a streamed
 * head is in useTextToSpeech.streamLead.test.ts.
 *
 * Written by the verification pass of 15/10 as a probe,
 * against mutants the suite let through.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useTextToSpeech } from './useTextToSpeech';
import { TTS_ENGINE_KEY, TTS_STREAM_LEAD_KEY } from './ttsPreferences';
import { LOCAL_ENGINE_KEY } from './localTtsEngines';

const SR = 1000; // 1 sample = 1 ms
const pcm = (n: number): string => {
  const b = Buffer.alloc(n * 2);
  for (let k = 0; k < n; k++) b.writeInt16LE(16000, k * 2);
  return b.toString('base64');
};
const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };

type LocalSpeakOpts = { stream?: boolean; continuation?: string };

let clock = 0;
let started = 0;

beforeEach(() => {
  clock = 0;
  started = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  vi.spyOn(console, 'info').mockImplementation(() => {});
  localStorage.setItem(TTS_ENGINE_KEY, 'local');
  localStorage.setItem(LOCAL_ENGINE_KEY, 'qwen3');
  class Ctx {
    state = 'running'; currentTime = 0; destination = {};
    resume = async () => {};
    createAnalyser() { return { fftSize: 0, smoothingTimeConstant: 0, connect() {} }; }
    createGain() { return { gain: { value: 1 }, connect() {}, disconnect() {} }; }
    createBuffer(_c: number, length: number, rate: number) { return { duration: length / rate, copyToChannel() {} }; }
    createBufferSource() { return { connect() {}, stop() {}, onended: null, buffer: null, start: () => { started += 1; } }; }
  }
  vi.stubGlobal('AudioContext', Ctx);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.removeItem(TTS_ENGINE_KEY);
  localStorage.removeItem(LOCAL_ENGINE_KEY);
  localStorage.removeItem(TTS_STREAM_LEAD_KEY);
});

describe('the later-chunk stream through the hook (doc 31 §12.7.1)', () => {
  it('🚨 the lead HOLDS when chunk 1 comes back whole on a slow engine (the inverse of the release)', async () => {
    // Judged right after chunk 1, with chunk 2 still in flight: later on, the lead
    // can release for its own legitimate reasons (enough in hand, or the 9 s budget).
    // Chunk 0 is 33 characters, over the floor under which a measure is not trusted
    // (doc 31 §12.7.2), so its slow factor does hold.
    // Under A ('smooth'): since §12.7.5 the default (B) never holds chunk 0. B's own
    // case, a whole chunk 1 held until the clock, is in useTextToSpeech.streamLead.test.ts.
    localStorage.setItem(TTS_STREAM_LEAD_KEY, 'smooth');
    const asked: Array<{ text: string; stream?: boolean }> = [];
    const pending: Array<(v: unknown) => void> = [];
    vi.mocked(window.mnemo.tts.localSpeak).mockImplementation((async (
      _engine: string, text: string, _voice?: string, _speed?: number, _x?: number, _ex?: number,
      opts?: LocalSpeakOpts,
    ) => {
      asked.push({ text, stream: opts?.stream });
      const n = asked.length;
      if (n === 1) { clock += 1500; return { success: true, pcmBase64: pcm(600), sampleRate: SR }; }   // 33 ch, 2.5x
      if (n === 2) { clock += 3000; return { success: true, pcmBase64: pcm(800), sampleRate: SR }; }   // ~77 ch, 3x, whole
      return new Promise((r) => { pending.push(r); });                                                 // chunk 2: in flight
    }) as never);

    const { result } = renderHook(() => useTextToSpeech());
    await act(async () => {
      const s = result.current.speakStream('assistant', 'fr');
      s.push('Le ciel est bleu, comme toujours.');
      s.push('Le ciel est bleu parce que la lumière bleue se diffuse davantage dans l air.');
      s.push('Et la mer est salée parce que les fleuves y apportent des sels depuis des millions d années.');
      s.push('Les nuages restent blancs parce que leurs gouttes diffusent toutes les couleurs à peu près autant.');
      await flush();
    });
    await act(async () => { await flush(); });

    // Chunk 0 asked (always), chunk 1 asked (behind) and came back WHOLE (no `more`).
    expect(asked.length).toBeGreaterThanOrEqual(2);
    expect(asked[0]?.stream).toBe(true);
    expect(asked[1]?.stream).toBe(true);
    // The lead is still holding: not one buffer started, the turn is not closed,
    // 1.8 s in hand is under what a 2.5x engine needs for ~5 s of speech, 4.5 s spent of 9.
    expect(started).toBe(0);
    expect(result.current.loadingKey).toBe('assistant');
    expect(result.current.activeKey).toBeNull();
    for (const r of pending) r({ success: true, pcmBase64: pcm(100), sampleRate: SR });
  });

  it('🚨 only Qwen3 is asked: on Chatterbox no chunk asks, because nothing there would answer', async () => {
    localStorage.setItem(LOCAL_ENGINE_KEY, 'chatterbox');
    const asked: Array<{ engine: string; stream?: boolean }> = [];
    vi.mocked(window.mnemo.tts.localSpeak).mockImplementation((async (
      engine: string, _text: string, _voice?: string, _speed?: number, _x?: number, _ex?: number,
      opts?: LocalSpeakOpts,
    ) => {
      asked.push({ engine, stream: opts?.stream });
      clock += 1300; // Chatterbox at ~1.3x realtime: every later chunk would be behind
      return { success: true, pcmBase64: pcm(1000), sampleRate: SR };
    }) as never);

    const { result } = renderHook(() => useTextToSpeech());
    await act(async () => {
      const s = result.current.speakStream('assistant', 'fr');
      s.push("D'accord.");
      s.push('Le ciel est bleu parce que la lumière bleue se diffuse davantage dans l air.');
      s.end();
      await flush();
    });
    await act(async () => { await flush(); });

    expect(asked.length).toBeGreaterThanOrEqual(2);
    expect(asked.every(a => a.engine === 'chatterbox')).toBe(true);
    // main reads `req.stream` in its Qwen3 branch only: an ask here would be written
    // to the journal and answered by nobody.
    expect(asked.every(a => a.stream === undefined)).toBe(true);
    expect(console.info).not.toHaveBeenCalledWith(expect.stringMatching(/asks to stream/));
  });

  it('read-aloud on a local engine never asks for a stream, whatever its speed', async () => {
    const asked: Array<boolean | undefined> = [];
    vi.mocked(window.mnemo.tts.localSpeak).mockImplementation((async (
      _engine: string, _text: string, _voice?: string, _speed?: number, _x?: number, _ex?: number,
      opts?: LocalSpeakOpts,
    ) => {
      asked.push(opts?.stream);
      clock += 2000; // 2 s for 1 s of speech: slower than speech, every later chunk is "behind"
      return { success: true, pcmBase64: pcm(1000), sampleRate: SR };
    }) as never);

    const { result } = renderHook(() => useTextToSpeech());
    await act(async () => {
      result.current.speak('msg-1',
        'Première phrase à lire. Deuxième phrase, un peu plus longue que la première. Troisième phrase pour finir la lecture.', 'fr');
      await flush();
    });
    await act(async () => { await flush(); });
    await act(async () => { await flush(); });

    expect(asked.length).toBeGreaterThanOrEqual(2);
    expect(asked.every(s => s === undefined)).toBe(true);
    expect(console.info).not.toHaveBeenCalledWith(expect.stringMatching(/asks to stream/));
  });
});
