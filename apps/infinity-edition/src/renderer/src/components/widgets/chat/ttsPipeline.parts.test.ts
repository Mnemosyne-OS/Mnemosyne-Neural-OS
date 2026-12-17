// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The parts of one streamed chunk, through the real scheduler (doc 31 §12.7,
 * doc 40). A streamed chunk's head plays while XTTS still generates its end;
 * the parts must land back to back at `nextStartTime`, untouched at their
 * seams, and nothing after the chunk may slip in between them.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createGaplessPipeline, type DecodedPart, type PcmChunk, type Synthesize } from './ttsPipeline';

/** What the scheduler did with each buffer, in the order it was started. */
interface Started { at: number; duration: number; samples: Float32Array; end: () => void }

function fakeCtx(started: Started[]) {
  return {
    currentTime: 0,
    createBuffer: (_ch: number, length: number, sampleRate: number) => {
      const data = new Float32Array(length);
      return { duration: length / sampleRate, length, copyToChannel: (d: Float32Array) => data.set(d.subarray(0, length)), data };
    },
    createGain: () => ({ gain: { value: 1 }, connect() {}, disconnect() {} }),
    createBufferSource() {
      const src = {
        buffer: null as null | { duration: number; data: Float32Array },
        onended: null as null | (() => void),
        connect() {},
        stop() {},
        start(at: number) {
          started.push({ at, duration: src.buffer?.duration ?? 0, samples: src.buffer?.data ?? new Float32Array(), end: () => src.onended?.() });
        },
      };
      return src;
    },
  } as unknown as AudioContext;
}

/** 16-bit LE PCM, base64, from float samples. */
function pcm(samples: number[]): string {
  const b = Buffer.alloc(samples.length * 2);
  samples.forEach((v, k) => b.writeInt16LE(Math.round(v * 32767), k * 2));
  return b.toString('base64');
}
const SR = 1000; // a round rate: 1 sample = 1 ms
const tone = (n: number) => Array.from({ length: n }, () => 0.5);
const zeros = (n: number) => new Array<number>(n).fill(0);

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

beforeEach(() => {
  // ttsOutput() opens the shared analyser on the GLOBAL AudioContext.
  vi.stubGlobal('AudioContext', class {
    state = 'running';
    destination = {};
    createAnalyser() { return { fftSize: 0, smoothingTimeConstant: 0, connect() {} }; }
  });
  vi.spyOn(console, 'info').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('a streamed chunk in the gapless pipeline', () => {
  it('🚨 its parts play back to back, untouched at the seams, and the next chunk waits for the LAST one', async () => {
    const started: Started[] = [];
    const part1 = deferred<PcmChunk | null>();
    const part2 = deferred<PcmChunk | null>();
    const asked: Array<{ text: string; stream?: boolean }> = [];
    const synthesize: Synthesize = async (text, _x, opts) => {
      asked.push({ text, stream: opts?.stream });
      if (asked.length === 1) {
        // The head: 50 ms of silence, 200 ms of voice, then 100 ms of silence that is MID-SENTENCE.
        return { pcmBase64: pcm([...zeros(50), ...tone(200), ...zeros(100)]), sampleRate: SR, more: () => part1.promise };
      }
      return { pcmBase64: pcm(tone(300)), sampleRate: SR };
    };
    const items = ['Bonjour à toi, mon ami', 'Comment vas-tu ?'];
    const onFirstAudio = vi.fn();
    const pipe = createGaplessPipeline({
      ctx: fakeCtx(started), isCurrent: () => true, getText: (i) => items[i], synthesize,
      label: 'stream', onFirstAudio, streamWhenBehind: true, breathMs: 100,
    });
    pipe.enqueue(0);
    pipe.enqueue(1);
    const head = await pipe.get(0) as DecodedPart;
    pipe.schedule(head);
    await flush();
    // Chunk 0 asks for a stream, and the engine stays ours until its last part.
    expect(asked).toEqual([{ text: items[0], stream: true }]);
    expect(onFirstAudio).toHaveBeenCalledTimes(1);
    expect(pipe.measured()).toBeNull(); // half a chunk is not the engine's speed
    // Leading silence trimmed (a 15 ms margin kept); the silence at its END kept: it is mid-sentence.
    expect(started[0]?.samples.length).toBe(15 + 200 + 100);

    part1.resolve({ pcmBase64: pcm([...zeros(80), ...tone(120)]), sampleRate: SR, more: () => part2.promise });
    await flush();
    expect(started[1]?.at).toBeCloseTo(0.315);
    // A middle part is played exactly as it came: no trim, no fade, no breath.
    expect(started[1]?.samples.length).toBe(200);
    expect(started[1]?.samples[80]).toBeCloseTo(0.5, 3);
    expect(asked).toHaveLength(1);

    part2.resolve({ pcmBase64: pcm([...tone(100), ...zeros(60)]), sampleRate: SR });
    await flush();
    expect(started[2]?.at).toBeCloseTo(0.515);
    // The last part: its trailing silence trimmed (15 ms kept), THEN the breath.
    expect(started[2]?.samples.length).toBe(100 + 15 + 100);
    // Now — and only now — the next chunk synthesizes. The 0.73 s in hand covers it
    // (this fake engine is instant), so it does not ask for a stream.
    expect(asked).toEqual([{ text: items[0], stream: true }, { text: items[1], stream: undefined }]);

    const next = await pipe.get(1);
    pipe.schedule(next as DecodedPart);
    expect(started[3]?.at).toBeCloseTo(0.73);
    // The streamed chunk counts with ALL its parts, as one chunk of its characters.
    const played = 0.315 + 0.2 + 0.215 + (started[3]?.samples.length ?? 0) / SR;
    expect(pipe.measured()?.secPerChar).toBeCloseTo(played / (items[0]!.length + items[1]!.length), 6);
  });

  it('🚨 a chunk scheduled while the parts are still coming waits behind them, never at the end of the head', async () => {
    const started: Started[] = [];
    const rest = deferred<DecodedPart | null>();
    const pipe = createGaplessPipeline({
      ctx: fakeCtx(started), isCurrent: () => true, getText: () => undefined,
      synthesize: async () => null, label: 'stream', onFirstAudio: () => {},
    });
    const head: DecodedPart = { samples: new Float32Array(100), sampleRate: SR, next: rest.promise };
    pipe.schedule(head);
    pipe.schedule({ samples: new Float32Array(50), sampleRate: SR });
    await flush();
    expect(started).toHaveLength(1);
    rest.resolve({ samples: new Float32Array(30), sampleRate: SR });
    await flush();
    expect(started.map(s => Math.round(s.at * 1000))).toEqual([0, 100, 130]);
  });

  it('🚨 drain waits for the parts still coming, not for the head alone', async () => {
    const started: Started[] = [];
    const rest = deferred<DecodedPart | null>();
    const pipe = createGaplessPipeline({
      ctx: fakeCtx(started), isCurrent: () => true, getText: () => undefined,
      synthesize: async () => null, label: 'stream', onFirstAudio: () => {},
    });
    pipe.schedule({ samples: new Float32Array(100), sampleRate: SR, next: rest.promise });
    let drained = false;
    void pipe.drain().then(() => { drained = true; });
    started[0]?.end(); // the head finished playing; the rest has not arrived
    await flush();
    expect(drained).toBe(false);
    rest.resolve({ samples: new Float32Array(30), sampleRate: SR });
    await flush();
    expect(drained).toBe(false); // the last part is still playing
    started[1]?.end();
    await flush();
    expect(drained).toBe(true);
  });

  it('a lost rest ends the chunk where its audio stopped, says so, and lets the next one through', async () => {
    const started: Started[] = [];
    const synthesize: Synthesize = async (text) => (text === 'un deux trois quatre cinq'
      ? { pcmBase64: pcm(tone(100)), sampleRate: SR, more: async () => null }
      : { pcmBase64: pcm(tone(50)), sampleRate: SR });
    const items = ['un deux trois quatre cinq', 'six'];
    const pipe = createGaplessPipeline({
      ctx: fakeCtx(started), isCurrent: () => true, getText: (i) => items[i], synthesize,
      label: 'stream', onFirstAudio: () => {}, streamWhenBehind: true,
    });
    pipe.enqueue(0);
    pipe.enqueue(1);
    pipe.schedule(await pipe.get(0) as DecodedPart);
    pipe.schedule(await pipe.get(1) as DecodedPart);
    await flush();
    expect(started).toHaveLength(2);
    expect(started[1]?.at).toBeCloseTo(started[0]!.duration);
    expect(console.info).toHaveBeenCalledWith(expect.stringMatching(/stream 0 part 1 lost — the chunk stops there/));
  });

  it('read-aloud never asks for a stream', async () => {
    const asked: Array<boolean | undefined> = [];
    const pipe = createGaplessPipeline({
      ctx: fakeCtx([]), isCurrent: () => true, getText: (i) => ['a', 'b'][i],
      synthesize: async (_t, _x, opts) => { asked.push(opts?.stream); return { pcmBase64: pcm(tone(10)), sampleRate: SR }; },
      label: 'chunk', onFirstAudio: () => {},
    });
    pipe.enqueue(0);
    pipe.enqueue(1);
    await pipe.get(1);
    expect(asked).toEqual([undefined, undefined]);
  });
});

describe('a later chunk streams when it would leave a silence (doc 31 §12.7.1)', () => {
  /** performance.now, moved by hand: synthesis time is what prices a chunk. */
  let clock = 0;
  beforeEach(() => { clock = 0; vi.spyOn(performance, 'now').mockImplementation(() => clock); });

  const LINE = 'Bonjour à toi, mon ami.';          // 23 characters
  const LONG = 'Une phrase bien plus longue que la première, avec beaucoup de mots dedans.';

  it('🚨 a chunk whose synthesis would outlast the audio in hand asks to stream: the silence after chunk 0', async () => {
    const asked: Array<boolean | undefined> = [];
    const synthesize: Synthesize = async (_t, _x, opts) => {
      asked.push(opts?.stream);
      clock += 1000;                                // 1 s to synthesize 0.5 s of speech
      return { pcmBase64: pcm(tone(500)), sampleRate: SR };
    };
    const items = [LINE, LONG];
    const pipe = createGaplessPipeline({
      ctx: fakeCtx([]), isCurrent: () => true, getText: (i) => items[i], synthesize,
      label: 'stream', onFirstAudio: () => {}, streamWhenBehind: true, breathMs: 0,
    });
    pipe.enqueue(0);
    pipe.enqueue(1);
    await pipe.get(1);
    // ≈4.0 s at chunk 0's rate with the margin, against 0.5 s of audio in hand.
    expect(asked).toEqual([true, true]);
    expect(console.info).toHaveBeenCalledWith('[tts] stream 1 asks to stream: ≈4.0s to synthesize, 0.5s of audio ahead');
  });

  it('a chunk the audio in hand covers does not ask: its path stays the one it was', async () => {
    const asked: Array<boolean | undefined> = [];
    const synthesize: Synthesize = async (_t, _x, opts) => {
      asked.push(opts?.stream);
      clock += 300;                                 // 0.3 s for 3 s of speech
      return { pcmBase64: pcm(tone(3000)), sampleRate: SR };
    };
    const items = [LINE, LONG];
    const pipe = createGaplessPipeline({
      ctx: fakeCtx([]), isCurrent: () => true, getText: (i) => items[i], synthesize,
      label: 'stream', onFirstAudio: () => {}, streamWhenBehind: true, breathMs: 0,
    });
    pipe.enqueue(0);
    pipe.enqueue(1);
    await pipe.get(1);
    expect(asked).toEqual([true, undefined]);
    expect(console.info).not.toHaveBeenCalledWith(expect.stringMatching(/asks to stream/));
  });

  it('🚨 what is in hand is what is LEFT TO PLAY: a part that lands after the head ran dry counts from now', async () => {
    const asked: Array<boolean | undefined> = [];
    const ctx = fakeCtx([]);
    const last = deferred<PcmChunk | null>();
    const synthesize: Synthesize = async (_t, _x, opts) => {
      asked.push(opts?.stream);
      if (asked.length === 1) return { pcmBase64: pcm(tone(300)), sampleRate: SR, more: () => last.promise };
      return { pcmBase64: pcm(tone(100)), sampleRate: SR };
    };
    const items = [LINE, 'Bonjour à toi, mon amie'];  // the same length: priced at chunk 0's own rate
    const pipe = createGaplessPipeline({
      ctx, isCurrent: () => true, getText: (i) => items[i], synthesize,
      label: 'stream', onFirstAudio: () => {}, streamWhenBehind: true, breathMs: 0,
    });
    pipe.enqueue(0);
    pipe.enqueue(1);
    await pipe.get(0);
    // The 0.3 s head played out long ago; the last part, 4 s of speech, lands at 2 s.
    (ctx as { currentTime: number }).currentTime = 2;
    clock = 2000;
    last.resolve({ pcmBase64: pcm(tone(4000)), sampleRate: SR });
    await pipe.get(1);
    // 4 s left to play covers the 3.3 s chunk 1 is priced at. Counted from the sum
    // of what was synthesized (0.3 + 4 − 2 = 2.3 s), it would not.
    expect(asked).toEqual([true, undefined]);
  });

  it('a streamed head still playing is in hand too, with the parts behind it', async () => {
    const asked: Array<boolean | undefined> = [];
    const ctx = fakeCtx([]);
    const last = deferred<PcmChunk | null>();
    const synthesize: Synthesize = async (_t, _x, opts) => {
      asked.push(opts?.stream);
      if (asked.length === 1) return { pcmBase64: pcm(tone(1000)), sampleRate: SR, more: () => last.promise };
      return { pcmBase64: pcm(tone(100)), sampleRate: SR };
    };
    const items = [LINE, 'Bonjour à toi, mon amie'];
    const pipe = createGaplessPipeline({
      ctx, isCurrent: () => true, getText: (i) => items[i], synthesize,
      label: 'stream', onFirstAudio: () => {}, streamWhenBehind: true, breathMs: 0,
    });
    pipe.enqueue(0);
    pipe.enqueue(1);
    await pipe.get(0);
    // The last second lands 0.2 s into a 1 s head: 1.8 s left to play.
    (ctx as { currentTime: number }).currentTime = 0.2;
    clock = 1000;
    last.resolve({ pcmBase64: pcm(tone(1000)), sampleRate: SR });
    await pipe.get(1);
    // Chunk 1 is priced at 1.6 s. Without the head, only 1 s would be in hand.
    expect(asked).toEqual([true, undefined]);
  });

  it('what already played is no longer in hand', async () => {
    const asked: Array<boolean | undefined> = [];
    const ctx = fakeCtx([]);
    const last = deferred<PcmChunk | null>();
    const synthesize: Synthesize = async (_t, _x, opts) => {
      asked.push(opts?.stream);
      if (asked.length === 1) return { pcmBase64: pcm(tone(1000)), sampleRate: SR, more: () => last.promise };
      return { pcmBase64: pcm(tone(100)), sampleRate: SR };
    };
    const items = [LINE, 'Bonjour à toi, mon amie'];
    const pipe = createGaplessPipeline({
      ctx, isCurrent: () => true, getText: (i) => items[i], synthesize,
      label: 'stream', onFirstAudio: () => {}, streamWhenBehind: true, breathMs: 0,
    });
    pipe.enqueue(0);
    pipe.enqueue(1);
    await pipe.get(0);
    // The last second lands 0.9 s into the 1 s head: 1.1 s left of 2 s decoded.
    (ctx as { currentTime: number }).currentTime = 0.9;
    clock = 1000;
    last.resolve({ pcmBase64: pcm(tone(1000)), sampleRate: SR });
    await pipe.get(1);
    expect(asked).toEqual([true, true]);
    expect(console.info).toHaveBeenCalledWith('[tts] stream 1 asks to stream: ≈1.6s to synthesize, 1.1s of audio ahead');
  });

  it('🚨 two streamed chunks in a row: the second asks only once the first is whole, and plays right behind it', async () => {
    const started: Started[] = [];
    const ctx = fakeCtx(started);
    const last0 = deferred<PcmChunk | null>();
    const last1 = deferred<PcmChunk | null>();
    const asked: Array<boolean | undefined> = [];
    const synthesize: Synthesize = async (_t, _x, opts) => {
      asked.push(opts?.stream);
      return asked.length === 1
        ? { pcmBase64: pcm(tone(300)), sampleRate: SR, more: () => last0.promise }
        : { pcmBase64: pcm(tone(300)), sampleRate: SR, more: () => last1.promise };
    };
    const items = [LINE, 'Bonjour à toi, mon amie'];
    const pipe = createGaplessPipeline({
      ctx, isCurrent: () => true, getText: (i) => items[i], synthesize,
      label: 'stream', onFirstAudio: () => {}, streamWhenBehind: true, breathMs: 0,
    });
    pipe.enqueue(0);
    pipe.enqueue(1);
    pipe.schedule(await pipe.get(0) as DecodedPart);
    await flush();
    expect(asked).toEqual([true]);                  // the engine is still chunk 0's
    (ctx as { currentTime: number }).currentTime = 0.4;
    clock = 1000;
    last0.resolve({ pcmBase64: pcm(tone(200)), sampleRate: SR });
    const head1 = await pipe.get(1) as DecodedPart;
    // 0.2 s left to play against a 1.6 s price: chunk 1 streams too.
    expect(asked).toEqual([true, true]);
    pipe.schedule(head1);
    last1.resolve({ pcmBase64: pcm(tone(100)), sampleRate: SR });
    await flush();
    expect(started.map(s => Math.round(s.at * 1000))).toEqual([0, 400, 600, 900]);
    let drained = false;
    void pipe.drain().then(() => { drained = true; });
    for (const s of started.slice(0, 3)) s.end();
    await flush();
    expect(drained).toBe(false);                    // chunk 1's last part still plays
    started[3]?.end();
    await flush();
    expect(drained).toBe(true);
  });

  it('every later chunk is priced, not only chunk 1: a chunk 2 behind a whole chunk 1 asks too', async () => {
    // From the verification probe of 15/10: the journal shows chunks 2, 3 and 4 asking.
    const asked: Array<boolean | undefined> = [];
    const synthesize: Synthesize = async (_t, _x, opts) => {
      asked.push(opts?.stream);
      clock += 1000;                                // 1 s to synthesize 0.5 s of speech: 2x realtime
      return { pcmBase64: pcm(tone(500)), sampleRate: SR };
    };
    const items = [LINE, 'Une deuxième phrase, moyenne.', 'Une troisième phrase bien plus longue que les deux autres réunies, pour être sûr.'];
    const pipe = createGaplessPipeline({
      ctx: fakeCtx([]), isCurrent: () => true, getText: (i) => items[i], synthesize,
      label: 'stream', onFirstAudio: () => {}, streamWhenBehind: true, breathMs: 0,
    });
    pipe.enqueue(0);
    pipe.enqueue(1);
    pipe.enqueue(2);
    await pipe.get(2);
    expect(asked).toEqual([true, true, true]);
    expect(console.info).toHaveBeenCalledWith(expect.stringMatching(/^\[tts\] stream 2 asks to stream: /));
  });

  /** Chunk 0 synthesized in 1 s; what chunk 1 is asked depends on the rest. */
  async function askedAfter(chunk0Ms: number, chars0: number, chars1: number): Promise<Array<boolean | undefined>> {
    const asked: Array<boolean | undefined> = [];
    const synthesize: Synthesize = async (_t, _x, opts) => {
      asked.push(opts?.stream);
      clock += 1000;
      return { pcmBase64: pcm(tone(chunk0Ms)), sampleRate: SR };
    };
    const items = ['b'.repeat(chars0), 'c'.repeat(chars1)];
    const pipe = createGaplessPipeline({
      ctx: fakeCtx([]), isCurrent: () => true, getText: (i) => items[i], synthesize,
      label: 'stream', onFirstAudio: () => {}, streamWhenBehind: true, breathMs: 0,
    });
    pipe.enqueue(0);
    pipe.enqueue(1);
    await pipe.get(1);
    return asked;
  }

  it('🚨 a short chunk is priced as at least 30 characters: XTTS gives it more audio per character', async () => {
    // 40 characters in 1 s for 0.6 s of speech. A 10-character chunk 1 priced at
    // its own length (0.3 s with the margin) would look covered; priced as 30 it
    // is 0.9 s, more than the 0.6 s in hand.
    expect(await askedAfter(600, 40, 10)).toEqual([true, true]);
  });

  it('the price carries a 25 % margin: a chunk priced just under what is in hand still streams', async () => {
    // 40 characters in 1 s for 1.1 s of speech. Another 40 is priced at 1 s, which
    // the 1.1 s in hand covers, and at 1.25 s with the margin, which it does not.
    expect(await askedAfter(1100, 40, 40)).toEqual([true, true]);
  });

  it('🎭 a price that cannot be made is not "fast": with chunk 0 failed, chunk 1 streams', async () => {
    const asked: Array<boolean | undefined> = [];
    const synthesize: Synthesize = async (_t, _x, opts) => {
      asked.push(opts?.stream);
      return asked.length === 1 ? null : { pcmBase64: pcm(tone(100)), sampleRate: SR };
    };
    const items = [LINE, LONG];
    const pipe = createGaplessPipeline({
      ctx: fakeCtx([]), isCurrent: () => true, getText: (i) => items[i], synthesize,
      label: 'stream', onFirstAudio: () => {}, streamWhenBehind: true,
    });
    pipe.enqueue(0);
    pipe.enqueue(1);
    await pipe.get(1);
    expect(asked).toEqual([true, true]);
    expect(console.info).toHaveBeenCalledWith('[tts] stream 1 asks to stream: ≈?s to synthesize, 0.0s of audio ahead');
  });
});
