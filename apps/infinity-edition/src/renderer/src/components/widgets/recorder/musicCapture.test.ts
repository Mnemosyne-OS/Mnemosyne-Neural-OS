// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * musicCapture.test — the music capture's arithmetic, and its setup and
 * teardown against a FAKE audio context.
 *
 * ⛔ What this file does NOT prove: the Web Audio graph itself. jsdom has no
 * AudioContext, no MediaStream and no loopback, so the context, the source
 * node and the ScriptProcessor below are stand-ins written in this file. They
 * prove what the module ASKS for and what it does with the buffers it is
 * handed. They say nothing about what Chromium answers: whether the loopback
 * honours the three constraints, at which rate the context really runs, and
 * whether a real stream arrives in stereo are measured on a machine, not here.
 *
 * What is pinned:
 *  - the pure parts: interleaving, the level, the chunk length, the format;
 *  - no microphone is ever opened in this mode;
 *  - the loopback is asked the way `dualCapture` asks (video half, stopped at
 *    once), with echo cancellation, noise suppression and gain control off;
 *  - the three refusals stay three, and a refused loopback opens no context;
 *  - a setup that throws leaves no live stream behind; `stop()` is idempotent.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// `dualCapture` imports the microphone door; nothing here may reach it.
const openMic = vi.fn();
vi.mock('../chat/micDevice', () => ({
  micConstraints: () => ({ audio: true }),
  openMic: (...a: unknown[]) => openMic(...a),
}));

import {
  MUSIC_AUDIO_CONSTRAINTS, chunkFrames, createMusicChunker, interleave, measuredFormat, rmsOf, startMusicCapture,
  type MusicFormat,
} from './musicCapture';

const STEREO_48: MusicFormat = { sampleRate: 48_000, channels: 2 };
const f32 = (...v: number[]) => new Float32Array(v);

describe('interleave', () => {
  it('lays two channels out frame by frame: L R L R', () => {
    const out = interleave([f32(0.1, 0.2, 0.3), f32(-0.1, -0.2, -0.3)]);
    expect(Array.from(out).map(x => Math.round(x * 10) / 10)).toEqual([0.1, -0.1, 0.2, -0.2, 0.3, -0.3]);
  });

  it('leaves a mono channel as it is', () => {
    expect(Array.from(interleave([f32(0.5, -0.5)]))).toEqual([0.5, -0.5]);
  });

  it('stops at the shortest channel: a frame that lacks a channel is not a frame', () => {
    const out = interleave([f32(1, 1, 1, 1), f32(-1, -1)]);
    expect(Array.from(out)).toEqual([1, -1, 1, -1]);
  });

  it('answers an empty array for no channel, never a throw', () => {
    expect(interleave([]).length).toBe(0);
    expect(interleave([f32(), f32()]).length).toBe(0);
  });
});

describe('rmsOf', () => {
  it('is the RMS across every sample of every channel', () => {
    // Left at full scale, right silent: half the energy, RMS = sqrt(1/2).
    expect(rmsOf([f32(1, -1, 1, -1), f32(0, 0, 0, 0)])).toBeCloseTo(Math.SQRT1_2, 6);
    expect(rmsOf([f32(0.5, 0.5), f32(0.5, 0.5)])).toBeCloseTo(0.5, 6);
  });

  it('is 0 for silence and for nothing at all, never NaN', () => {
    expect(rmsOf([f32(0, 0), f32(0, 0)])).toBe(0);
    expect(rmsOf([])).toBe(0);
    expect(rmsOf([f32()])).toBe(0);
  });
});

describe('chunkFrames', () => {
  it('is one second of frames at the context rate', () => {
    expect(chunkFrames(48_000, 1000)).toBe(48_000);
    expect(chunkFrames(44_100, 1000)).toBe(44_100);
    expect(chunkFrames(48_000, 250)).toBe(12_000);
  });

  it('is never zero, whatever is asked', () => {
    expect(chunkFrames(48_000, 0)).toBe(1);
  });
});

describe('measuredFormat', () => {
  it('reports the rate the CONTEXT runs at, never a rate that was asked for', () => {
    expect(measuredFormat(48_000, 2)).toEqual({ sampleRate: 48_000, channels: 2 });
    expect(measuredFormat(44_100, 2)).toEqual({ sampleRate: 44_100, channels: 2 });
    expect(measuredFormat(96_000, 2)).toEqual({ sampleRate: 96_000, channels: 2 });
  });

  it('taps a track that says ONE channel in mono, and anything else in stereo', () => {
    expect(measuredFormat(48_000, 1).channels).toBe(1);
    // A track that says nothing is tapped in stereo, as is a 5.1 mix (downmixed by the graph).
    expect(measuredFormat(48_000, undefined).channels).toBe(2);
    expect(measuredFormat(48_000, 6).channels).toBe(2);
  });

  it('refuses a context that reports no usable rate', () => {
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => measuredFormat(bad, 2)).toThrow('BAD_SAMPLE_RATE');
    }
  });
});

describe('createMusicChunker', () => {
  it('sends interleaved Int16 once a chunk of frames is gathered, with the format', () => {
    const chunks: { pcm: Int16Array; format: MusicFormat }[] = [];
    const format = { sampleRate: 8, channels: 2 };          // 8 frames a second: readable numbers
    const c = createMusicChunker(format, 1000, (pcm, f) => chunks.push({ pcm, format: f }));
    c.push([f32(1, 0, -1), f32(0, 1, 0)]);
    expect(chunks).toHaveLength(0);                          // 3 frames of 8
    c.push([f32(0.5, 0.5, 0.5), f32(-0.5, -0.5, -0.5)]);
    expect(chunks).toHaveLength(0);                          // 6 of 8
    c.push([f32(0, 0), f32(0, 0)]);
    expect(chunks).toHaveLength(1);                          // 8 of 8
    const { pcm, format: sent } = chunks[0]!;
    expect(sent).toEqual(format);
    // 8 frames, two samples each.
    expect(pcm.length).toBe(16);
    // The first three frames: L R L R L R, clamped to full scale both ways.
    expect(Array.from(pcm.slice(0, 6))).toEqual([0x7fff, 0, 0, 0x7fff, -0x8000, 0]);
    // The fourth frame: +0.5 left, -0.5 right.
    expect(pcm[6]).toBe(Math.trunc(0.5 * 0x7fff));
    expect(pcm[7]).toBe(-0x4000);
  });

  it('every chunk is a whole number of frames (main refuses anything else)', () => {
    const lengths: number[] = [];
    const c = createMusicChunker(STEREO_48, 1000, pcm => lengths.push(pcm.length));
    // 4096-frame buffers, as the processor hands them: 12 make 49 152 frames.
    for (let i = 0; i < 30; i++) c.push([new Float32Array(4096), new Float32Array(4096)]);
    c.flush();
    expect(lengths.length).toBeGreaterThan(1);
    for (const n of lengths) expect(n % 2).toBe(0);
    // Nothing lost, nothing invented: 30 buffers of 4096 frames, two samples a frame.
    expect(lengths.reduce((a, b) => a + b, 0)).toBe(30 * 4096 * 2);
    // About a second each: the first chunk closes at the first buffer past 48 000 frames.
    expect(lengths[0]).toBe(12 * 4096 * 2);
  });

  it('copies what it is handed: the engine reuses its buffers', () => {
    const chunks: Int16Array[] = [];
    const c = createMusicChunker({ sampleRate: 4, channels: 2 }, 1000, pcm => chunks.push(pcm));
    const left = f32(1, 1);
    const right = f32(1, 1);
    c.push([left, right]);
    left.fill(-1);                                            // the engine writes the next buffer over it
    right.fill(-1);
    c.push([left, right]);
    expect(Array.from(chunks[0]!)).toEqual([0x7fff, 0x7fff, 0x7fff, 0x7fff, -0x8000, -0x8000, -0x8000, -0x8000]);
  });

  it('flush sends the trailing partial chunk once, and nothing when there is nothing', () => {
    const chunks: Int16Array[] = [];
    const c = createMusicChunker(STEREO_48, 1000, pcm => chunks.push(pcm));
    c.flush();
    expect(chunks).toHaveLength(0);
    c.push([new Float32Array(100), new Float32Array(100)]);
    c.flush();
    c.flush();
    expect(chunks).toHaveLength(1);
    expect(chunks[0]!.length).toBe(200);
  });

  it('a mono format sends one sample a frame', () => {
    const chunks: Int16Array[] = [];
    const c = createMusicChunker({ sampleRate: 4, channels: 1 }, 1000, pcm => chunks.push(pcm));
    c.push([f32(1, 0, -1, 0.5)]);
    expect(Array.from(chunks[0]!)).toEqual([0x7fff, 0, -0x8000, Math.trunc(0.5 * 0x7fff)]);
  });
});

// ── The setup and the teardown, against a fake graph ─────────────────────────

/** A MediaStream whose tracks report whether anyone stopped them. */
function fakeLoopback(opts: { audio?: boolean; channelCount?: number } = {}) {
  const audio = { stop: vi.fn(), kind: 'audio', getSettings: () => ({ channelCount: opts.channelCount }) };
  const video = { stop: vi.fn(), kind: 'video' };
  let tracks: Array<typeof audio | typeof video> = opts.audio === false ? [video] : [audio, video];
  const stream = {
    getTracks: () => tracks,
    getAudioTracks: () => tracks.filter(t => t.kind === 'audio'),
    getVideoTracks: () => tracks.filter(t => t.kind === 'video'),
    removeTrack: vi.fn((t: unknown) => { tracks = tracks.filter(x => x !== t); }),
  } as unknown as MediaStream;
  return { stream, audio, video };
}

interface FakeProcessor {
  onaudioprocess: ((e: unknown) => void) | null;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

/** A stand-in for AudioContext: what the module builds is recorded, nothing runs. */
function installFakeContext(opts: { sampleRate?: number; state?: string; failOn?: 'construct' | 'source' | 'processor' } = {}) {
  const made: {
    constructedWith: unknown[];
    processorArgs: number[] | null;
    processor: FakeProcessor | null;
    gain: { gain: { value: number }; connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> } | null;
    source: { connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> } | null;
    close: ReturnType<typeof vi.fn>;
    resume: ReturnType<typeof vi.fn>;
    destination: object;
    count: number;
  } = {
    constructedWith: [], processorArgs: null, processor: null, gain: null, source: null,
    close: vi.fn(async () => undefined), resume: vi.fn(async () => undefined), destination: {}, count: 0,
  };
  class FakeAudioContext {
    sampleRate = opts.sampleRate ?? 48_000;
    state = opts.state ?? 'running';
    destination = made.destination;
    close = made.close;
    resume = made.resume;
    constructor(...args: unknown[]) {
      if (opts.failOn === 'construct') throw new Error('AudioContext refused');
      made.constructedWith = args;
      made.count += 1;
    }
    createMediaStreamSource() {
      if (opts.failOn === 'source') throw new Error('createMediaStreamSource refused');
      made.source = { connect: vi.fn(), disconnect: vi.fn() };
      return made.source;
    }
    createScriptProcessor(...args: number[]) {
      if (opts.failOn === 'processor') throw new Error('createScriptProcessor refused');
      made.processorArgs = args;
      made.processor = { onaudioprocess: null, connect: vi.fn(), disconnect: vi.fn() };
      return made.processor;
    }
    createGain() {
      made.gain = { gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() };
      return made.gain;
    }
  }
  vi.stubGlobal('AudioContext', FakeAudioContext);
  return made;
}

/** One buffer as the processor's callback receives it. */
function audioEvent(left: Float32Array, right: Float32Array) {
  const out = [new Float32Array(left.length).fill(0.9), new Float32Array(left.length).fill(0.9)];
  return {
    event: {
      inputBuffer: { getChannelData: (c: number) => (c === 0 ? left : right) },
      outputBuffer: { numberOfChannels: 2, getChannelData: (c: number) => out[c] as Float32Array },
    },
    out,
  };
}

const getUserMedia = vi.fn();
const getDisplayMedia = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia, getDisplayMedia } });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('startMusicCapture asks for the computer\'s sound, and only that', () => {
  it('opens NO microphone', async () => {
    installFakeContext();
    getDisplayMedia.mockResolvedValue(fakeLoopback().stream);
    const res = await startMusicCapture({ onChunk: vi.fn() });
    expect('capture' in res).toBe(true);
    // 🚨 Neither door to the microphone was touched.
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(openMic).not.toHaveBeenCalled();
    if ('capture' in res) await res.capture.stop();
  });

  it('asks the loopback with the three voice treatments OFF, and the video half Chromium needs', async () => {
    installFakeContext();
    const sys = fakeLoopback();
    getDisplayMedia.mockResolvedValue(sys.stream);
    await startMusicCapture({ onChunk: vi.fn() });
    expect(getDisplayMedia).toHaveBeenCalledTimes(1);
    expect(getDisplayMedia).toHaveBeenCalledWith({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      video: true,
    });
    expect(MUSIC_AUDIO_CONSTRAINTS).toEqual({ echoCancellation: false, noiseSuppression: false, autoGainControl: false });
    // The video half was only there to satisfy Chromium: stopped at once.
    expect(sys.video.stop).toHaveBeenCalledTimes(1);
    expect(sys.audio.stop).not.toHaveBeenCalled();
  });

  it('creates the context with NO sample rate, so it runs at the device\'s own', async () => {
    const made = installFakeContext({ sampleRate: 44_100 });
    getDisplayMedia.mockResolvedValue(fakeLoopback().stream);
    const res = await startMusicCapture({ onChunk: vi.fn() });
    // 🚨 `new AudioContext({ sampleRate: 16000 })` is what the conversation
    // graph does, and it is the whole reason this file exists.
    expect(made.constructedWith).toEqual([]);
    // And the format reported is the one the context runs at.
    expect('capture' in res && res.capture.format).toEqual({ sampleRate: 44_100, channels: 2 });
  });

  it('taps TWO channels, through a muted sink', async () => {
    const made = installFakeContext();
    getDisplayMedia.mockResolvedValue(fakeLoopback({ channelCount: 2 }).stream);
    await startMusicCapture({ onChunk: vi.fn() });
    expect(made.processorArgs).toEqual([4096, 2, 2]);
    expect(made.gain?.gain.value).toBe(0);
    expect(made.source?.connect).toHaveBeenCalledWith(made.processor);
    expect(made.processor?.connect).toHaveBeenCalledWith(made.gain);
    expect(made.gain?.connect).toHaveBeenCalledWith(made.destination);
  });

  it('taps a track that reports one channel in mono, and says so', async () => {
    const made = installFakeContext();
    getDisplayMedia.mockResolvedValue(fakeLoopback({ channelCount: 1 }).stream);
    const res = await startMusicCapture({ onChunk: vi.fn() });
    expect(made.processorArgs).toEqual([4096, 1, 1]);
    expect('capture' in res && res.capture.format.channels).toBe(1);
  });

  it('resumes a context born suspended, without waiting on it', async () => {
    const made = installFakeContext({ state: 'suspended' });
    made.resume.mockReturnValue(new Promise(() => undefined));   // never settles
    getDisplayMedia.mockResolvedValue(fakeLoopback().stream);
    const res = await startMusicCapture({ onChunk: vi.fn() });
    expect(made.resume).toHaveBeenCalledTimes(1);
    expect('capture' in res).toBe(true);
  });
});

describe('what the tap does with a buffer', () => {
  it('sends stereo interleaved, reports the level, and plays NOTHING back', async () => {
    const made = installFakeContext();
    getDisplayMedia.mockResolvedValue(fakeLoopback().stream);
    const chunks: { pcm: Int16Array; format: MusicFormat }[] = [];
    const levels: number[] = [];
    const res = await startMusicCapture({
      onChunk: (pcm, format) => chunks.push({ pcm, format }),
      onLevel: rms => levels.push(rms),
      chunkMs: 1,                                               // 48 frames: one small buffer is a chunk
    });
    const left = new Float32Array(48).fill(1);
    const right = new Float32Array(48).fill(-1);
    const { event, out } = audioEvent(left, right);
    made.processor!.onaudioprocess!(event);

    expect(levels).toEqual([1]);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]!.format).toEqual(STEREO_48);
    expect(chunks[0]!.pcm.length).toBe(96);
    expect(Array.from(chunks[0]!.pcm.slice(0, 4))).toEqual([0x7fff, -0x8000, 0x7fff, -0x8000]);
    // 🚨 What is played is what the loopback records: the output is zeroed, so
    // the take is never captured a second time on top of itself.
    expect(Array.from(out[0]!).every(x => x === 0)).toBe(true);
    expect(Array.from(out[1]!).every(x => x === 0)).toBe(true);
    if ('capture' in res) await res.capture.stop();
  });

  it('stop() sends the trailing partial second before the graph goes', async () => {
    const made = installFakeContext();
    const sys = fakeLoopback();
    getDisplayMedia.mockResolvedValue(sys.stream);
    const chunks: Int16Array[] = [];
    const res = await startMusicCapture({ onChunk: pcm => chunks.push(pcm) });
    made.processor!.onaudioprocess!(audioEvent(new Float32Array(4096), new Float32Array(4096)).event);
    expect(chunks).toHaveLength(0);                             // 4096 of 48 000 frames
    if (!('capture' in res)) throw new Error('no capture');
    await res.capture.stop();
    expect(chunks).toHaveLength(1);
    expect(chunks[0]!.length).toBe(8192);
    // And nothing is heard after the stop: the callback is gone.
    expect(made.processor!.onaudioprocess).toBeNull();
  });
});

describe('the three refusals stay three, and open nothing', () => {
  it('unsupported: a machine with no getDisplayMedia at all', async () => {
    const made = installFakeContext();
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
    expect(await startMusicCapture({ onChunk: vi.fn() })).toEqual({ failure: 'unsupported' });
    expect(made.count).toBe(0);
  });

  it('denied: main refused (gate shut, sub-frame) or the request threw', async () => {
    const made = installFakeContext();
    getDisplayMedia.mockRejectedValue(new Error('NotAllowedError'));
    expect(await startMusicCapture({ onChunk: vi.fn() })).toEqual({ failure: 'denied' });
    expect(made.count).toBe(0);
  });

  it('no-audio-track: the stream arrived without sound, and is released', async () => {
    const made = installFakeContext();
    const sys = fakeLoopback({ audio: false });
    getDisplayMedia.mockResolvedValue(sys.stream);
    expect(await startMusicCapture({ onChunk: vi.fn() })).toEqual({ failure: 'no-audio-track' });
    expect(sys.video.stop).toHaveBeenCalled();
    expect(made.count).toBe(0);
    // 🚨 No refusal falls back on the microphone: there is none in this mode.
    expect(getUserMedia).not.toHaveBeenCalled();
  });
});

describe('a setup that fails must not leak a live loopback', () => {
  it('stops the stream when the AudioContext refuses to construct', async () => {
    installFakeContext({ failOn: 'construct' });
    const sys = fakeLoopback();
    getDisplayMedia.mockResolvedValue(sys.stream);
    await expect(startMusicCapture({ onChunk: vi.fn() })).rejects.toThrow('AudioContext refused');
    expect(sys.audio.stop).toHaveBeenCalled();
  });

  it('stops the stream AND closes the context when the source node refuses the stream', async () => {
    const made = installFakeContext({ failOn: 'source' });
    const sys = fakeLoopback();
    getDisplayMedia.mockResolvedValue(sys.stream);
    await expect(startMusicCapture({ onChunk: vi.fn() })).rejects.toThrow('createMediaStreamSource refused');
    expect(sys.audio.stop).toHaveBeenCalled();
    expect(made.close).toHaveBeenCalledTimes(1);
  });

  it('does the same when the processor cannot be made', async () => {
    const made = installFakeContext({ failOn: 'processor' });
    const sys = fakeLoopback();
    getDisplayMedia.mockResolvedValue(sys.stream);
    await expect(startMusicCapture({ onChunk: vi.fn() })).rejects.toThrow('createScriptProcessor refused');
    expect(sys.audio.stop).toHaveBeenCalled();
    expect(made.close).toHaveBeenCalledTimes(1);
  });

  it('does the same when the context reports no usable rate', async () => {
    const made = installFakeContext({ sampleRate: 0 });
    const sys = fakeLoopback();
    getDisplayMedia.mockResolvedValue(sys.stream);
    await expect(startMusicCapture({ onChunk: vi.fn() })).rejects.toThrow('BAD_SAMPLE_RATE');
    expect(sys.audio.stop).toHaveBeenCalled();
    expect(made.close).toHaveBeenCalledTimes(1);
  });
});

describe('stop()', () => {
  it('releases the track, the nodes and the context, once', async () => {
    const made = installFakeContext();
    const sys = fakeLoopback();
    getDisplayMedia.mockResolvedValue(sys.stream);
    const res = await startMusicCapture({ onChunk: vi.fn() });
    if (!('capture' in res)) throw new Error('no capture');
    await res.capture.stop();
    // The button and an unmount can both reach it.
    await res.capture.stop();
    expect(sys.audio.stop).toHaveBeenCalledTimes(1);
    expect(made.close).toHaveBeenCalledTimes(1);
    expect(made.processor?.disconnect).toHaveBeenCalledTimes(1);
    expect(made.source?.disconnect).toHaveBeenCalledTimes(1);
  });
});
