// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useConversationListen.verifyClip.test.ts — the probe clip costs only when
 * it is asked for, and a failed teardown is said.
 *
 * The speaker check's clip used to be built for EVERY utterance: the stream
 * path held every PCM chunk (up to ~3.8 MB for a 60 s utterance) and the batch
 * path decoded the recording a second time — all for a verdict that only
 * exists when a voice is enrolled, which on most machines is never. The
 * caller now asks for the clip (`keepVerifyClip`); off, `wav` is null and
 * nothing is retained or decoded for it.
 *
 * Same file, other rule: a `streamStop` that fails after a cancelled start
 * leaves the GPU STT session open with nothing left to close it. That used
 * to be `.catch(() => {})`.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useConversationListen } from './useConversationListen';
import * as pcmCaptureModule from '../../widgets/chat/pcmCapture';
import * as audioDecode from '../../widgets/chat/audioDecode';

vi.mock('../../widgets/chat/pcmCapture', () => ({ startPcmCapture: vi.fn() }));
vi.mock('../../widgets/chat/audioDecode', () => ({
  blobToPcm16k: vi.fn(async () => new Float32Array(1600)),
  pcmToWav: vi.fn(() => new ArrayBuffer(44)),
  // 🪤 A module factory REPLACES the module, so anything it leaves out is
  // `undefined` at the call site — and a `pcmBuffer(...)` on undefined throws
  // inside the very path these tests count decodes through. Given its real
  // behaviour rather than a stub: these tests assert how many times the
  // recording is encoded, and a stub that answered a constant would make that
  // count true of nothing.
  pcmBuffer: vi.fn((pcm: Float32Array) => new Float32Array(pcm).buffer),
}));

const SPOKEN = 'open the notes please';
const STATUS_LOCAL = { cloudReady: false, cloudProvider: '', localReady: true, gpuEngineReady: false, gpuDevice: '', gpuHasNvidia: false, gpuCudaLibs: false };
const STATUS_GPU = { ...STATUS_LOCAL, gpuEngineReady: true, gpuHasNvidia: true, gpuCudaLibs: true };

class FakeMediaRecorder {
  state: 'inactive' | 'recording' = 'inactive';
  mimeType = 'audio/webm';
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor(_stream: MediaStream) {}
  start() { this.state = 'recording'; }
  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob(['x'], { type: 'audio/webm' }) });
    this.onstop?.();
  }
}

/** Real timers stay; only the clock the VAD reads is ours. */
let now = 1_000_000;
let clock: { mockRestore(): void } | null = null;
const flush = () => new Promise<void>(r => setTimeout(r, 0));

/** The batch path's browser APIs, with a level the test turns up and down
 *  and the animation frames handed back so the test drives the VAD loop. */
function installBatchMedia(level: { value: number }) {
  const track = { stop: vi.fn() };
  const stream = { getTracks: () => [track] } as unknown as MediaStream;
  Object.defineProperty(navigator, 'mediaDevices', {
    value: { getUserMedia: vi.fn().mockResolvedValue(stream) }, configurable: true,
  });
  class FakeAnalyser {
    fftSize = 1024;
    getByteTimeDomainData(arr: Uint8Array) { arr.fill(level.value); }
  }
  class FakeAudioContext {
    close = vi.fn().mockResolvedValue(undefined);
    createAnalyser() { return new FakeAnalyser(); }
    createMediaStreamSource() { return { connect: vi.fn() }; }
  }
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
  const frames: Array<() => void> = [];
  vi.stubGlobal('requestAnimationFrame', vi.fn((cb: () => void) => { frames.push(cb); return frames.length; }));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  return { frames };
}

/** ~300 ms of voice, then enough silence to end the utterance. */
async function speakThenFallSilent(frames: Array<() => void>, level: { value: number }) {
  level.value = 200; now += 300;
  await act(async () => { frames.shift()!(); });
  level.value = 128; now += 2_100;
  await act(async () => { frames.shift()!(); await flush(); await flush(); });
}

beforeEach(() => {
  now = 1_000_000;
  clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
  vi.mocked(audioDecode.blobToPcm16k).mockClear();
  vi.mocked(audioDecode.pcmToWav).mockClear();
  vi.mocked(window.mnemo.stt.transcribeLocal).mockResolvedValue({ success: true, text: SPOKEN });
  vi.mocked(window.mnemo.stt.streamStart).mockResolvedValue({ success: true });
  vi.mocked(window.mnemo.stt.streamStop).mockResolvedValue({ success: true, text: SPOKEN });
});

afterEach(() => {
  vi.unstubAllGlobals();
  // Only the clock is restored by hand: `vi.restoreAllMocks()` would also
  // strip the setup file's `window.mnemo.*` defaults for the next test.
  clock?.mockRestore(); clock = null;
  localStorage.removeItem('mnemo:stt_model');
  vi.mocked(window.mnemo.stt.status).mockReset();
  vi.mocked(window.mnemo.stt.status).mockResolvedValue({ success: true, data: { ...STATUS_LOCAL, localReady: false } });
  vi.mocked(window.mnemo.stt.transcribeLocal).mockReset();
  vi.mocked(window.mnemo.stt.transcribeLocal).mockResolvedValue({ success: true, text: '' });
  vi.mocked(window.mnemo.stt.streamStop).mockReset();
  vi.mocked(window.mnemo.stt.streamStop).mockResolvedValue({ success: true, text: '' });
});

describe('batch path — the recording is decoded ONCE unless a clip is wanted', () => {
  it('by default: transcript delivered, wav null, no second decode', async () => {
    const level = { value: 128 };
    const { frames } = installBatchMedia(level);
    vi.mocked(window.mnemo.stt.status).mockResolvedValue({ success: true, data: STATUS_LOCAL });

    const { result } = renderHook(() => useConversationListen());
    const onResult = vi.fn();
    const onError = vi.fn();
    await act(async () => { await result.current.start(undefined, onResult, onError); });
    expect(result.current.listening).toBe(true);

    await speakThenFallSilent(frames, level);

    expect(onError).not.toHaveBeenCalled();
    expect(onResult).toHaveBeenCalledWith(SPOKEN, null);
    // One decode: the transcript's. The old code decoded twice, every turn.
    expect(audioDecode.blobToPcm16k).toHaveBeenCalledTimes(1);
  });

  it('asked for: the clip rides along, at the cost of the second decode', async () => {
    const level = { value: 128 };
    const { frames } = installBatchMedia(level);
    vi.mocked(window.mnemo.stt.status).mockResolvedValue({ success: true, data: STATUS_LOCAL });

    const { result } = renderHook(() => useConversationListen());
    const onResult = vi.fn();
    await act(async () => { await result.current.start(undefined, onResult, vi.fn(), undefined, undefined, true); });

    await speakThenFallSilent(frames, level);

    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult.mock.calls[0]?.[0]).toBe(SPOKEN);
    expect(onResult.mock.calls[0]?.[1]).toBeInstanceOf(ArrayBuffer);
    expect(audioDecode.blobToPcm16k).toHaveBeenCalledTimes(2);
  });
});

describe('stream path — PCM is retained ONLY when a clip is wanted', () => {
  type Capture = { onPcm: (pcm: Float32Array) => void; onRms: (rms: number) => void };

  function installStream(): Capture {
    localStorage.setItem('mnemo:stt_model', 'faster-whisper-medium');
    vi.mocked(window.mnemo.stt.status).mockResolvedValue({ success: true, data: STATUS_GPU });
    const cap: Partial<Capture> = {};
    vi.mocked(pcmCaptureModule.startPcmCapture).mockImplementation(async (onChunk, _ms, onLevel) => {
      cap.onPcm = onChunk; cap.onRms = onLevel!;
      return { stop: vi.fn().mockResolvedValue(undefined) };
    });
    return cap as Capture;
  }

  async function speakTwoChunksThenFallSilent(cap: Capture) {
    act(() => { cap.onPcm(new Float32Array(800)); cap.onPcm(new Float32Array(800)); });
    now += 300;
    act(() => { cap.onRms(0.5); });
    now += 2_100;
    await act(async () => { cap.onRms(0); await flush(); await flush(); });
  }

  it('by default: nothing is encoded, wav is null', async () => {
    const cap = installStream();
    const { result } = renderHook(() => useConversationListen());
    const onResult = vi.fn();
    const onError = vi.fn();
    await act(async () => { await result.current.start(undefined, onResult, onError); });
    expect(onError).not.toHaveBeenCalled();
    expect(result.current.listening).toBe(true);

    await speakTwoChunksThenFallSilent(cap);

    expect(onResult).toHaveBeenCalledWith(SPOKEN, null);
    expect(audioDecode.pcmToWav).not.toHaveBeenCalled();
  });

  it('asked for: the chunks are concatenated into the clip', async () => {
    const cap = installStream();
    const { result } = renderHook(() => useConversationListen());
    const onResult = vi.fn();
    const onError = vi.fn();
    await act(async () => { await result.current.start(undefined, onResult, onError, undefined, undefined, true); });
    expect(onError).not.toHaveBeenCalled();

    await speakTwoChunksThenFallSilent(cap);

    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult.mock.calls[0]?.[1]).toBeInstanceOf(ArrayBuffer);
    expect(audioDecode.pcmToWav).toHaveBeenCalledTimes(1);
    expect((vi.mocked(audioDecode.pcmToWav).mock.calls[0]?.[0] as Float32Array).length).toBe(1600);
  });
});

describe('stream path — a streamStop that fails after a cancelled start is SAID', () => {
  it('warns with the reason instead of swallowing it', async () => {
    localStorage.setItem('mnemo:stt_model', 'faster-whisper-medium');
    vi.mocked(window.mnemo.stt.status).mockResolvedValue({ success: true, data: STATUS_GPU });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
    const sidecarGone = new Error('sidecar gone');
    vi.mocked(window.mnemo.stt.streamStop).mockRejectedValue(sidecarGone);

    let resolveCapture!: (c: { stop: () => Promise<void> }) => void;
    vi.mocked(pcmCaptureModule.startPcmCapture).mockReturnValue(new Promise(res => { resolveCapture = res; }));

    const { result } = renderHook(() => useConversationListen());
    let startPromise!: Promise<void>;
    act(() => { startPromise = result.current.start(undefined, vi.fn(), vi.fn()); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    act(() => { result.current.stop(); });
    await act(async () => { resolveCapture({ stop: vi.fn().mockResolvedValue(undefined) }); await startPromise; await flush(); });

    expect(window.mnemo.stt.streamStop).toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[listen] streamStop failed'), sidecarGone);
    } finally { warn.mockRestore(); }
  });
});
