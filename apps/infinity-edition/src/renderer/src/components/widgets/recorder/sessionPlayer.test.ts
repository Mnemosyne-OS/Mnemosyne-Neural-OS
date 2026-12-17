// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * sessionPlayer.test — the whole-recording player against a fake audio engine.
 *
 * jsdom has no AudioContext, so the engine is a fake whose clock the test
 * moves by hand. What is pinned: both tracks start at the same instant (the
 * mix), the next minute is fetched once the current one plays, the playhead
 * follows the engine's clock and stops where the audio stops, and an answer
 * for a play nobody wants any more is dropped.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const BYTES_PER_MS = 32; // 16 kHz, 16-bit mono

class FakeSource {
  buffer: { duration: number } | null = null;
  onended: (() => void) | null = null;
  started: [number, number] | null = null;
  stopped = false;
  connect = vi.fn();
  disconnect = vi.fn();
  start(when: number, offset: number) { this.started = [when, offset]; }
  stop() { this.stopped = true; }
}

class FakeContext {
  currentTime = 0;
  state: 'running' | 'suspended' | 'closed' = 'running';
  destination = {};
  made: FakeSource[] = [];
  closed = false;
  createGain() { return { connect: vi.fn() }; }
  createAnalyser() {
    return { fftSize: 1024, connect: vi.fn(), getByteTimeDomainData: (b: Uint8Array) => b.fill(128) };
  }
  createBufferSource() { const s = new FakeSource(); this.made.push(s); return s; }
  decodeAudioData(buf: ArrayBuffer) {
    return Promise.resolve({ duration: (buf.byteLength - 44) / BYTES_PER_MS / 1000 });
  }
  resume() { this.state = 'running'; return Promise.resolve(); }
  close() { this.closed = true; this.state = 'closed'; return Promise.resolve(); }
}

let engine: FakeContext;
type Player = typeof import('./sessionPlayer');
let P: Player;

/** A track of `ms` milliseconds: the excerpt door answers what main would. */
function serveTracks(lengths: Record<string, number>) {
  vi.mocked(window.mnemo.recorder.excerpt).mockImplementation(async (_id, track, fromMs, durationMs) => {
    const len = lengths[track] ?? 0;
    const body = Math.max(0, Math.min(durationMs, len - fromMs));
    return { success: true, data: { wav: new ArrayBuffer(44 + body * BYTES_PER_MS) } };
  });
}

const SESSION = {
  id: 's1',
  tracks: { me: { durationMs: 150_000 }, them: { durationMs: 150_000 } },
};

async function flush() {
  await vi.advanceTimersByTimeAsync(0);
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  vi.stubGlobal('AudioContext', vi.fn(() => (engine = new FakeContext())));
  P = await import('./sessionPlayer');
});

afterEach(() => {
  P.stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.mocked(window.mnemo.recorder.excerpt).mockReset();
});

describe('sessionPlayer', () => {
  it('plays both tracks of a conversation from the same instant: that is the mix', async () => {
    serveTracks({ me: 150_000, them: 150_000 });
    P.play(SESSION);
    await flush();
    const calls = vi.mocked(window.mnemo.recorder.excerpt).mock.calls;
    expect(calls).toEqual(expect.arrayContaining([
      ['s1', 'me', 0, 60_000],
      ['s1', 'them', 0, 60_000],
    ]));
    const first = engine.made.slice(0, 2);
    expect(first.map(s => s.started)).toEqual([[0.05, 0], [0.05, 0]]);
    expect(P.getSnapshot().state).toBe('playing');
    expect(P.getSnapshot().durationMs).toBe(150_000);
  });

  it('fetches the next minute once the current one plays, and schedules it right after', async () => {
    serveTracks({ me: 150_000 });
    P.play({ id: 's1', tracks: { me: { durationMs: 150_000 } } });
    await flush();
    await vi.advanceTimersByTimeAsync(100);
    await flush();
    expect(window.mnemo.recorder.excerpt).toHaveBeenCalledWith('s1', 'me', 60_000, 60_000);
    // Never the whole file at once: the minute after next waits its turn.
    expect(window.mnemo.recorder.excerpt).not.toHaveBeenCalledWith('s1', 'me', 120_000, 60_000);
    expect(engine.made[1]!.started![0]).toBeCloseTo(60.05, 5);
  });

  it('the playhead follows the engine clock', async () => {
    serveTracks({ me: 150_000 });
    P.play({ id: 's1', tracks: { me: { durationMs: 150_000 } } });
    await flush();
    engine.currentTime = 10.05;
    await vi.advanceTimersByTimeAsync(100);
    expect(P.getSnapshot().positionMs).toBeCloseTo(10_000, 0);
  });

  it('pause stops the sound and keeps the place; play resumes from there', async () => {
    serveTracks({ me: 150_000 });
    const s = { id: 's1', tracks: { me: { durationMs: 150_000 } } };
    P.play(s);
    await flush();
    engine.currentTime = 12.05;
    P.pause();
    expect(P.getSnapshot()).toMatchObject({ state: 'paused' });
    expect(P.getSnapshot().positionMs).toBeCloseTo(12_000, 0);
    expect(engine.made.every(src => src.stopped || src.started === null)).toBe(true);
    P.play(s);
    await flush();
    const resumed = engine.made[engine.made.length - 1]!;
    expect(resumed.started![1]).toBeCloseTo(12, 3);
  });

  it('ends where the audio ends, and says so', async () => {
    serveTracks({ me: 70_000 });
    P.play({ id: 's1', tracks: { me: { durationMs: 70_000 } } });
    await flush();
    await vi.advanceTimersByTimeAsync(100);
    await flush();
    engine.currentTime = 70.1;
    await vi.advanceTimersByTimeAsync(100);
    expect(P.getSnapshot()).toMatchObject({ state: 'ended', positionMs: 70_000 });
  });

  it('🎭 the audio running out before the next minute arrives reads as loading, never as playing', async () => {
    serveTracks({ me: 150_000 });
    P.play({ id: 's1', tracks: { me: { durationMs: 150_000 } } });
    await flush();
    // The next minute never answers.
    vi.mocked(window.mnemo.recorder.excerpt).mockImplementation(() => new Promise(() => {}));
    engine.currentTime = 61;
    await vi.advanceTimersByTimeAsync(100);
    expect(P.getSnapshot().state).toBe('loading');
    expect(P.getSnapshot().positionMs).toBe(60_000);
  });

  it('a refused slice is said with its reason', async () => {
    vi.mocked(window.mnemo.recorder.excerpt).mockResolvedValue({ success: false, error: 'NOT_FOUND' });
    P.play(SESSION);
    await flush();
    expect(P.getSnapshot()).toMatchObject({ state: 'error', error: 'NOT_FOUND' });
  });

  it('🚨 an answer for a play nobody wants any more is dropped', async () => {
    let answer: (v: { success: boolean; data: { wav: ArrayBuffer } }) => void = () => {};
    vi.mocked(window.mnemo.recorder.excerpt).mockImplementation(() => new Promise(r => { answer = r; }));
    P.play({ id: 's1', tracks: { me: { durationMs: 150_000 } } });
    await flush();
    P.stop();
    answer({ success: true, data: { wav: new ArrayBuffer(44 + 60_000 * BYTES_PER_MS) } });
    await flush();
    expect(engine.made).toHaveLength(0);
    expect(P.getSnapshot().state).toBe('idle');
  });

  it('starting another recording stops the first', async () => {
    serveTracks({ me: 150_000 });
    P.play({ id: 's1', tracks: { me: { durationMs: 150_000 } } });
    await flush();
    const first = engine.made[0]!;
    P.play({ id: 's2', tracks: { me: { durationMs: 150_000 } } });
    await flush();
    expect(first.stopped).toBe(true);
    expect(P.getSnapshot().sessionId).toBe('s2');
  });

  it('a recording whose audio was removed is refused, never a silent play', () => {
    P.play({ id: 's1', tracks: {} });
    expect(P.getSnapshot()).toMatchObject({ state: 'error', error: 'NO_TRACK' });
  });

  it('🚨 the last viewer gone closes the audio, but a hand-over (one unmounts, one mounts) does not', async () => {
    serveTracks({ me: 150_000 });
    const releaseA = P.retain();
    P.play({ id: 's1', tracks: { me: { durationMs: 150_000 } } });
    await flush();
    releaseA();
    const releaseB = P.retain();
    await vi.advanceTimersByTimeAsync(10);
    expect(engine.closed).toBe(false);
    expect(P.getSnapshot().state).toBe('playing');
    releaseB();
    await vi.advanceTimersByTimeAsync(10);
    // Not yet: the grace covers a lazy panel that mounts after its chunk loads.
    expect(engine.closed).toBe(false);
    await vi.advanceTimersByTimeAsync(1_600);
    expect(engine.closed).toBe(true);
    expect(P.getSnapshot().state).toBe('idle');
  });

  it('🚨 an audio engine that will not start says so instead of spinning forever', async () => {
    serveTracks({ me: 150_000 });
    vi.stubGlobal('AudioContext', vi.fn(() => {
      engine = new FakeContext();
      engine.state = 'suspended';
      engine.resume = () => new Promise(() => {});
      return engine;
    }));
    P.play({ id: 's1', tracks: { me: { durationMs: 150_000 } } });
    await flush();
    expect(P.getSnapshot().state).toBe('loading');
    await vi.advanceTimersByTimeAsync(5_100);
    expect(P.getSnapshot()).toMatchObject({ state: 'error', error: 'AUDIO_RESUME_TIMEOUT' });
  });

  it('moving the playhead after a failure starts afresh there, never an error left with nothing to say', async () => {
    vi.mocked(window.mnemo.recorder.excerpt).mockResolvedValue({ success: false, error: 'NOT_FOUND' });
    const s = { id: 's1', tracks: { me: { durationMs: 150_000 } } };
    P.play(s);
    await flush();
    expect(P.getSnapshot().state).toBe('error');
    P.seek(s, 30_000);
    expect(P.getSnapshot()).toMatchObject({ state: 'paused', error: null, positionMs: 30_000 });
  });
});

function wav(ms: number) { return { success: true, data: { wav: new ArrayBuffer(44 + ms * BYTES_PER_MS) } }; }
const S = { id: 's1', tracks: { me: { durationMs: 150_000 } } };

/** Added by the cold verification (doc 112 §15.5): each of these rules survived a mutant against the suite above. */
describe('sessionPlayer — what the verification pinned', () => {
  it('🚨 a next minute that arrives late starts NOW and the playhead names what is heard', async () => {
    let answerNext: ((v: unknown) => void) | null = null;
    vi.mocked(window.mnemo.recorder.excerpt).mockImplementation((_id, _t, fromMs) => {
      if (fromMs === 0) return Promise.resolve(wav(60_000)) as never;
      return new Promise((r) => { answerNext = r; }) as never;
    });
    P.play(S);
    await flush();
    await vi.advanceTimersByTimeAsync(100); // the prefetch of minute 2 is requested
    engine.currentTime = 65; // minute 1 ran out 5 s ago
    await vi.advanceTimersByTimeAsync(100);
    expect(P.getSnapshot().state).toBe('loading');
    answerNext!(wav(60_000));
    await flush();
    const late = engine.made[engine.made.length - 1]!;
    // Started now (65 + lead), not at the long-gone 60.05.
    expect(late.started![0]).toBeCloseTo(65.05, 3);
    engine.currentTime = 66.05;
    await vi.advanceTimersByTimeAsync(100);
    expect(P.getSnapshot().state).toBe('playing');
    // One second after the re-anchor, the playhead is at 61 s, not 66 s.
    expect(P.getSnapshot().positionMs).toBeCloseTo(61_000, -2);
  });

  it('a refused slice is asked again on the next press, never served from the cache', async () => {
    vi.mocked(window.mnemo.recorder.excerpt).mockResolvedValueOnce({ success: false, error: 'EIO' });
    vi.mocked(window.mnemo.recorder.excerpt).mockResolvedValue(wav(60_000));
    P.play(S);
    await flush();
    expect(P.getSnapshot()).toMatchObject({ state: 'error', error: 'EIO' });
    P.play(S);
    await flush();
    expect(window.mnemo.recorder.excerpt).toHaveBeenCalledTimes(2);
    expect(P.getSnapshot().state).toBe('playing');
  });

  it('play after « ended » restarts from the beginning', async () => {
    vi.mocked(window.mnemo.recorder.excerpt).mockResolvedValue(wav(5_000));
    const short = { id: 's1', tracks: { me: { durationMs: 5_000 } } };
    P.play(short);
    await flush();
    engine.currentTime = 5.1;
    await vi.advanceTimersByTimeAsync(100);
    expect(P.getSnapshot().state).toBe('ended');
    const before = engine.made.length;
    P.play(short);
    await flush();
    // A NEW source, from offset 0, and sound: not a second « ended » under a dead button.
    expect(engine.made.length).toBe(before + 1);
    const again = engine.made[engine.made.length - 1]!;
    expect(again.started![1]).toBe(0);
    expect(P.getSnapshot().state).toBe('playing');
  });

  it('🚨 one minute ahead, never the whole file: the minute after next waits until the current one starts', async () => {
    vi.mocked(window.mnemo.recorder.excerpt).mockResolvedValue(wav(60_000));
    P.play(S);
    await flush();
    await vi.advanceTimersByTimeAsync(100); // minute 2 requested as minute 1 starts
    await flush();
    expect(window.mnemo.recorder.excerpt).toHaveBeenCalledWith('s1', 'me', 60_000, 60_000);
    // 30 s into minute 1: minute 3 is NOT asked yet, whatever the number of ticks.
    engine.currentTime = 30;
    await vi.advanceTimersByTimeAsync(5_000);
    await flush();
    expect(window.mnemo.recorder.excerpt).not.toHaveBeenCalledWith('s1', 'me', 120_000, 60_000);
    // Minute 2 starts: now minute 3 is asked.
    engine.currentTime = 61;
    await vi.advanceTimersByTimeAsync(100);
    await flush();
    expect(window.mnemo.recorder.excerpt).toHaveBeenCalledWith('s1', 'me', 120_000, 60_000);
  });

  it('a seek on a recording that is not the current one waits there, silent, with the place shown', async () => {
    vi.mocked(window.mnemo.recorder.excerpt).mockResolvedValue(wav(60_000));
    P.seek(S, 42_000);
    await flush();
    const s = P.getSnapshot();
    expect(s.sessionId).toBe('s1');
    expect(s.state).toBe('paused');
    expect(s.positionMs).toBe(42_000);
    expect(engine.made.filter(m => m.started && !m.stopped)).toHaveLength(0);
  });
});
