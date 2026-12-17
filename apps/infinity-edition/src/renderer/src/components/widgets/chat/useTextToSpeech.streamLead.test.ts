// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The spoken turn's lead (doc 31 §12.7.1-§12.7.2), through the real hook with a
 * faked local engine.
 *
 * Live on 15/10: chunk 0 « D'accord. » (9 characters) measured 1.34× realtime,
 * so the lead held the first sound until `measured()` dropped under 1.05, which
 * only happened once chunk 1 was whole: 5.3 s of silence while chunk 1 was
 * already streaming at 0.67×. Two releases came out of it: a streamed head is the
 * sidecar's own reading that this chunk runs faster than speech, and a factor
 * read on fewer than 30 characters is the engine's cost per call, not its speed.
 *
 * Since §12.7.5 the default is B (chunk 0 never held). The first two describes
 * pin A, kept under 'smooth'; the last one pins B.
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

/** 33 characters: over the floor, so its factor is trusted. */
const REAL_MEASURE = 'Le ciel est bleu, comme toujours.';
const LONG = 'Le ciel est bleu parce que la lumière bleue se diffuse davantage dans l air';

let clock = 0;
let started = 0;
let notes: string[] = [];
let ctxNow = 0;                                  // the audio context's clock, in seconds

beforeEach(() => {
  clock = 0;
  started = 0;
  notes = [];
  ctxNow = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  vi.spyOn(console, 'info').mockImplementation((line: unknown) => { notes.push(String(line)); });
  localStorage.setItem(TTS_ENGINE_KEY, 'local');
  // The later-chunk stream is asked of Qwen3 only (doc 31 §12.7.1, §13.6).
  localStorage.setItem(LOCAL_ENGINE_KEY, 'qwen3');
  class Ctx {
    state = 'running'; destination = {};
    get currentTime() { return ctxNow; }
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

const leadLine = () => notes.find(n => n.includes('[tts] stream lead:'));

/**
 * Chunk 0 is slow (2 s for 0.6 s of speech and its breath, so a lead is due).
 * Chunk 1 waits for the test to answer it.
 */
function slowFirstEngine() {
  let answer!: (v: unknown) => void;
  const second = new Promise((r) => { answer = r; });
  vi.mocked(window.mnemo.tts.localSpeak).mockImplementation((async () => {
    if (vi.mocked(window.mnemo.tts.localSpeak).mock.calls.length === 1) {
      clock += 2000;
      return { success: true, pcmBase64: pcm(600), sampleRate: SR };
    }
    return second;
  }) as never);
  return { answer: (v: unknown) => answer(v) };
}

describe('the spoken lead, A under smooth (doc 31 §12.7.1-§12.7.2)', () => {
  beforeEach(() => { localStorage.setItem(TTS_STREAM_LEAD_KEY, 'smooth'); });

  it('🚨 a streamed head releases a lead that a slow chunk 0 started', async () => {
    let restResolve!: (v: unknown) => void;
    const rest = new Promise((r) => { restResolve = r; });
    const asked: Array<{ text: string; stream?: boolean; continuation?: string }> = [];
    vi.mocked(window.mnemo.tts.localSpeak).mockImplementation((async (
      _engine: string, text: string, _voice?: string, _speed?: number, _x?: number, _ex?: number,
      opts?: { stream?: boolean; continuation?: string },
    ) => {
      asked.push({ text, stream: opts?.stream, continuation: opts?.continuation });
      if (opts?.continuation) return rest;
      if (asked.length === 1) {
        clock += 2000; // 2 s for 0.6 s of speech and its breath, on a measure long enough to trust
        return { success: true, pcmBase64: pcm(600), sampleRate: SR };
      }
      return { success: true, pcmBase64: pcm(300), sampleRate: SR, more: 'rest-1' };
    }) as never);

    const { result } = renderHook(() => useTextToSpeech());
    await act(async () => {
      const s = result.current.speakStream('assistant', 'fr');
      s.push(REAL_MEASURE);
      s.push(LONG);
      await flush();
    });
    await act(async () => { await flush(); });

    // Chunk 1 asked for a stream and its head is in; its rest is not.
    expect(asked.map(a => a.stream ?? (a.continuation ? 'rest' : undefined))).toEqual([true, true, 'rest']);
    // The first sound is out: chunk 0 and chunk 1's head both started.
    expect(started).toBe(2);
    expect(result.current.activeKey).toBe('assistant');
    expect(leadLine()).toContain('→ chunk 1 streamed:');

    await act(async () => {
      restResolve({ success: true, pcmBase64: pcm(200), sampleRate: SR });
      await flush();
    });
  });

  it('🚨 a short slow chunk 0 does not hold: « D\'accord. » sounds before chunk 1 is synthesized', async () => {
    const engine = slowFirstEngine();
    const { result } = renderHook(() => useTextToSpeech());
    await act(async () => {
      const s = result.current.speakStream('assistant', 'fr');
      s.push("D'accord.");
      s.push(LONG);
      await flush();
    });

    // Chunk 1 is still being synthesized, and chunk 0 already plays.
    expect(started).toBe(1);
    expect(result.current.activeKey).toBe('assistant');
    // The journal says why, and that nothing waited past chunk 0.
    expect(leadLine()).toContain('over 9ch → measured on 9ch, under 30: first sound waited 0ms past chunk 0');

    await act(async () => {
      clock += 500;
      engine.answer({ success: true, pcmBase64: pcm(1000), sampleRate: SR });
      await flush();
    });
    // The lead let go for the whole turn: chunk 1 plays as soon as it is in.
    expect(started).toBe(2);
  });

  it('a slow chunk 0 long enough to trust still holds the first sound until the lead is built', async () => {
    const engine = slowFirstEngine();
    const { result } = renderHook(() => useTextToSpeech());
    await act(async () => {
      const s = result.current.speakStream('assistant', 'fr');
      s.push(REAL_MEASURE);
      s.push(LONG);
      await flush();
    });

    // A measure on 33 characters at more than 2× realtime: the lead holds.
    expect(started).toBe(0);
    expect(leadLine()).toBeUndefined();

    await act(async () => {
      clock += 200;
      engine.answer({ success: true, pcmBase64: pcm(2000), sampleRate: SR });
      await flush();
    });
    // Chunk 1 brought the measure under realtime: both go out, and the wait is
    // counted from chunk 0 in hand, not from the turn's start (that one is 2 200 ms).
    expect(started).toBe(2);
    expect(leadLine()).toContain('→ faster than speech: first sound waited 200ms past chunk 0, 2200ms into the turn');
  });

  it('a short chunk 0 that ran faster than speech says so: the journal names the real reason', async () => {
    vi.mocked(window.mnemo.tts.localSpeak).mockImplementation((async () => {
      clock += 200; // 0.2 s for 0.6 s of speech
      return { success: true, pcmBase64: pcm(600), sampleRate: SR };
    }) as never);
    const { result } = renderHook(() => useTextToSpeech());
    await act(async () => {
      const s = result.current.speakStream('assistant', 'fr');
      s.push("D'accord.");
      await flush();
    });
    expect(started).toBe(1);
    expect(leadLine()).toContain('over 9ch → faster than speech:');
  });

  it('a slow engine releases once the lead it needs is in hand', async () => {
    const engine = slowFirstEngine();
    const { result } = renderHook(() => useTextToSpeech());
    await act(async () => {
      const s = result.current.speakStream('assistant', 'fr');
      s.push(REAL_MEASURE);
      s.push(LONG);
      await flush();
    });
    expect(started).toBe(0);
    await act(async () => {
      clock += 1500; // still slower than speech over both chunks
      engine.answer({ success: true, pcmBase64: pcm(1200), sampleRate: SR });
      await flush();
    });
    expect(started).toBe(2);
    expect(leadLine()).toContain('→ lead built: first sound waited 1500ms past chunk 0');
  });

  it('the floor sits at 30 characters measured: 29 plays at once, 30 holds', async () => {
    for (const [opener, firstSounds] of [['Oui, le ciel est bleu ce soir', 1], ['Oui, le ciel est bleu ce soir.', 0]] as const) {
      started = 0;
      clock = 0;
      vi.mocked(window.mnemo.tts.localSpeak).mockReset();
      slowFirstEngine();
      const { result, unmount } = renderHook(() => useTextToSpeech());
      await act(async () => {
        const s = result.current.speakStream('assistant', 'fr');
        s.push(opener);
        s.push(LONG);
        await flush();
      });
      expect(started, `${opener.length} characters`).toBe(firstSounds);
      act(() => { result.current.stop(); });
      unmount();
    }
  });
});

describe('the lead ceiling is kept on the clock, A under smooth (doc 31 §12.7.4)', () => {
  beforeEach(() => {
    localStorage.setItem(TTS_STREAM_LEAD_KEY, 'smooth');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });
  afterEach(() => { vi.useRealTimers(); });

  /** Moves both clocks: the hook reads `performance.now`, the timer runs on the fake one. */
  const advance = async (ms: number) => {
    await act(async () => {
      clock += ms;
      vi.advanceTimersByTime(ms);
      await flush();
    });
  };

  it('🚨 a slow chunk 1 cannot keep the first sound past 9 s into the turn', async () => {
    // Live on 15/10 at 22:39: chunk 1 took 9 s and the first sound came at 14 s.
    const engine = slowFirstEngine();
    const { result } = renderHook(() => useTextToSpeech());
    await act(async () => {
      const s = result.current.speakStream('assistant', 'fr');
      s.push(REAL_MEASURE);
      s.push(LONG);
      await flush();
    });
    expect(started).toBe(0); // held: chunk 0 is in hand at 2 s, chunk 1 is not

    await advance(6999);
    expect(started).toBe(0); // one millisecond before the ceiling
    await advance(1);
    // 9 000 ms into the turn, with chunk 1 still synthesizing: chunk 0 goes out.
    expect(started).toBe(1);
    expect(leadLine()).toContain('→ budget spent (clock): first sound waited 7000ms past chunk 0, 9000ms into the turn');

    // The lead is over for the turn: chunk 1 plays as soon as it is in.
    await act(async () => {
      engine.answer({ success: true, pcmBase64: pcm(1000), sampleRate: SR });
      await flush();
    });
    expect(started).toBe(2);
    expect(notes.filter(n => n.includes('[tts] stream lead:'))).toHaveLength(1);
  });

  it('the clock is cleared when a chunk lets the lead go, and when the turn is stopped', async () => {
    const engine = slowFirstEngine();
    const { result } = renderHook(() => useTextToSpeech());
    await act(async () => {
      const s = result.current.speakStream('assistant', 'fr');
      s.push(REAL_MEASURE);
      s.push(LONG);
      await flush();
    });
    expect(vi.getTimerCount()).toBe(1); // the ceiling, and nothing else
    await act(async () => {
      clock += 200;
      engine.answer({ success: true, pcmBase64: pcm(2000), sampleRate: SR });
      await flush();
    });
    expect(leadLine()).toContain('→ faster than speech:');
    expect(vi.getTimerCount()).toBe(0);

    // A second turn, stopped while it holds.
    notes = [];
    vi.mocked(window.mnemo.tts.localSpeak).mockReset();
    clock = 0;
    slowFirstEngine();
    await act(async () => {
      const s = result.current.speakStream('assistant', 'fr');
      s.push(REAL_MEASURE);
      s.push(LONG);
      await flush();
    });
    expect(vi.getTimerCount()).toBe(1);
    act(() => { result.current.stop(); });
    expect(vi.getTimerCount()).toBe(0);
    expect(leadLine()).toBeUndefined();
  });

  it('a held chunk keeps its own reveal when a chunk in the middle of the lead fails', async () => {
    let calls = 0;
    vi.mocked(window.mnemo.tts.localSpeak).mockImplementation((async () => {
      calls += 1;
      if (calls === 1) { clock += 2000; return { success: true, pcmBase64: pcm(600), sampleRate: SR }; }
      if (calls === 2) return { success: false, error: 'boom' };
      clock += 100;
      return { success: true, pcmBase64: pcm(2000), sampleRate: SR };
    }) as never);
    const shown: string[] = [];
    const { result } = renderHook(() => useTextToSpeech());
    await act(async () => {
      const s = result.current.speakStream('assistant', 'fr');
      s.push(REAL_MEASURE, () => shown.push('A'));
      s.push('Le deuxième morceau échoue.', () => shown.push('B'));
      s.push('Le troisième passe sans peine.', () => shown.push('C'));
      await flush();
    });
    await advance(5000);
    // B is revealed when its synthesis fails; A when chunk 0 starts, C when chunk 2 does.
    expect(shown.sort()).toEqual(['A', 'B', 'C']);
    expect(started).toBe(2);
  });
});

describe('B, the default: the first chunk is never held (doc 31 §12.7.5)', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
  afterEach(() => { vi.useRealTimers(); });

  const LATER = 'La lumière rouge traverse mieux l atmosphère que la bleue';

  /** Chunks 0 and 1 answer from `replies` (ms of synthesis, samples); chunk 2 waits. */
  function engineOf(replies: Array<[number, number]>) {
    let answer!: (v: unknown) => void;
    const last = new Promise((r) => { answer = r; });
    let calls = 0;
    vi.mocked(window.mnemo.tts.localSpeak).mockImplementation((async () => {
      const reply = replies[calls];
      calls += 1;
      if (!reply) return last;
      clock += reply[0];
      return { success: true, pcmBase64: pcm(reply[1]), sampleRate: SR };
    }) as never);
    return { answer: (v: unknown) => answer(v) };
  }

  it('🚨 a slow chunk 0 long enough to trust goes out at once (A held it)', async () => {
    slowFirstEngine();
    const { result } = renderHook(() => useTextToSpeech());
    await act(async () => {
      const s = result.current.speakStream('assistant', 'fr');
      s.push(REAL_MEASURE);
      s.push(LONG);
      await flush();
    });
    expect(started).toBe(1); // chunk 1 is still synthesizing
    expect(result.current.activeKey).toBe('assistant');
    expect(leadLine()).toBeUndefined(); // nothing was held
  });

  it('the lead may still hold a later chunk, and the 9 s clock lets it go', async () => {
    engineOf([[2000, 600], [2000, 600]]); // both slower than speech, chunk 2 never answers
    const { result } = renderHook(() => useTextToSpeech());
    await act(async () => {
      const s = result.current.speakStream('assistant', 'fr');
      s.push(REAL_MEASURE);
      s.push(LONG);
      s.push(LATER);
      await flush();
    });
    expect(started).toBe(1); // chunk 0 out, chunk 1 held at 4 s into the turn
    await act(async () => { clock += 5000; vi.advanceTimersByTime(5000); await flush(); });
    expect(started).toBe(2);
    expect(leadLine()).toContain('→ budget spent (clock): chunk 1 waited 5000ms, 9000ms into the turn');
  });

  it('the lead counts only the text still to speak once chunk 0 is out', async () => {
    // 3 s of audio per chunk: chunk 1 brings the lead it needs on its own.
    engineOf([[4000, 3000], [4000, 3000]]);
    const { result } = renderHook(() => useTextToSpeech());
    await act(async () => {
      const s = result.current.speakStream('assistant', 'fr');
      s.push(REAL_MEASURE);
      s.push(LONG);
      s.push('Voilà la suite de la réponse.');
      await flush();
    });
    const line = leadLine() ?? '';
    expect(line).toContain('→ lead built: chunk 1 waited 0ms');
    // Chunks 1 and 2 are 104 characters of the 137: about 6 s of audio, never 8.
    const total = Number(/needed [\d.]+s of (\d+)s/.exec(line)?.[1]);
    expect(total).toBeGreaterThanOrEqual(5);
    expect(total).toBeLessThanOrEqual(7);
  });

  it('the hole after the first chunk is written once per turn, 0 included', async () => {
    const engine = engineOf([[300, 600]]); // chunk 0 fast; chunk 1 answered by the test
    const { result } = renderHook(() => useTextToSpeech());
    await act(async () => {
      const s = result.current.speakStream('assistant', 'fr');
      s.push("D'accord.");
      s.push(LONG);
      await flush();
    });
    expect(started).toBe(1);
    // Chunk 0 played from 0; the audio clock is at 3 s when chunk 1 is in.
    ctxNow = 3;
    await act(async () => {
      engine.answer({ success: true, pcmBase64: pcm(1000), sampleRate: SR });
      await flush();
    });
    const holes = notes.filter(n => n.includes('hole after the first chunk'));
    expect(holes).toHaveLength(1);
    const ms = Number(/: (\d+)ms/.exec(holes[0] ?? '')?.[1]);
    // 3 s minus chunk 0 (0.6 s of speech and its breath, under 0.4 s).
    expect(ms).toBeGreaterThan(2000);
    expect(ms).toBeLessThan(2400);
  });

  it('a second chunk that is in before the first one ends leaves a hole of 0 ms, written once', async () => {
    engineOf([[300, 600], [300, 1000], [300, 1000]]);
    const { result } = renderHook(() => useTextToSpeech());
    await act(async () => {
      const s = result.current.speakStream('assistant', 'fr');
      s.push("D'accord.");
      s.push(LONG);
      s.push(LATER);
      await flush();
    });
    expect(started).toBe(3);
    expect(notes.filter(n => n.includes('hole after the first chunk'))).toEqual(['[tts] stream hole after the first chunk: 0ms']);
  });

  it("'fast' still holds nothing: a slow chunk 1 plays as soon as it is in", async () => {
    localStorage.setItem(TTS_STREAM_LEAD_KEY, 'fast');
    engineOf([[2000, 600], [2000, 600]]); // the turn B holds chunk 1 on
    const { result } = renderHook(() => useTextToSpeech());
    await act(async () => {
      const s = result.current.speakStream('assistant', 'fr');
      s.push(REAL_MEASURE);
      s.push(LONG);
      s.push(LATER);
      await flush();
    });
    expect(started).toBe(2);
    expect(leadLine()).toBeUndefined();
  });
});
