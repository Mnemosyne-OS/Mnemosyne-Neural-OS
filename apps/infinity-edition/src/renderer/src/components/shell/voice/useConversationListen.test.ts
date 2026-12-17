// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useConversationListen — hands-free listening for the voice assistant. Never
 * had a test: jsdom has no getUserMedia/AudioContext/MediaRecorder at all, so
 * every browser API this hook touches is faked below.
 *
 * Covers the BATCH path (cloud / local-worker STT) — the one a default,
 * fresh install actually takes, since the streaming path needs a GPU sidecar
 * model most machines never download. What is under test is the same thing
 * that matters for every microphone hook in this app: does `stop()` actually
 * release the stream and the audio graph, and does the mic never open at all
 * when no engine is configured.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useConversationListen, micProvedDead, isPhantomName, DIGITAL_SILENCE_RMS } from './useConversationListen';
import * as pcmCaptureModule from '../../widgets/chat/pcmCapture';

vi.mock('../../widgets/chat/pcmCapture', () => ({ startPcmCapture: vi.fn() }));

class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = [];
  state: 'inactive' | 'recording' = 'inactive';
  mimeType = 'audio/webm';
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor(_stream: MediaStream) { FakeMediaRecorder.instances.push(this); }
  start() { this.state = 'recording'; }
  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob(['x'], { type: 'audio/webm' }) });
    this.onstop?.();
  }
}

function installFakeMediaApis() {
  const track = { stop: vi.fn() };
  const stream = { getTracks: () => [track] } as unknown as MediaStream;
  const getUserMedia = vi.fn().mockResolvedValue(stream);
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });

  const ctxClose = vi.fn().mockResolvedValue(undefined);
  class FakeAnalyser {
    fftSize = 1024;
    getByteTimeDomainData(arr: Uint8Array) { arr.fill(128); } // constant silence
  }
  class FakeAudioContext {
    close = ctxClose;
    createAnalyser() { return new FakeAnalyser(); }
    createMediaStreamSource() { return { connect: vi.fn() }; }
  }
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
  vi.stubGlobal('requestAnimationFrame', vi.fn().mockReturnValue(1));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());

  return { track, ctxClose, getUserMedia };
}

describe('useConversationListen — batch path cleanup', () => {
  beforeEach(() => {
    FakeMediaRecorder.instances = [];
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.mocked(window.mnemo.stt.status).mockReset();
    vi.mocked(window.mnemo.stt.status).mockResolvedValue({
      success: true,
      data: { cloudReady: false, cloudProvider: '', localReady: false, gpuEngineReady: false, gpuDevice: '', gpuHasNvidia: false, gpuCudaLibs: false },
    });
  });

  it('a local-batch engine opens the mic, and stop() releases it', async () => {
    const { track, ctxClose } = installFakeMediaApis();
    vi.mocked(window.mnemo.stt.status).mockResolvedValue({
      success: true,
      data: { cloudReady: false, cloudProvider: '', localReady: true, gpuEngineReady: false, gpuDevice: '', gpuHasNvidia: false, gpuCudaLibs: false },
    });

    const { result } = renderHook(() => useConversationListen());
    const onResult = vi.fn();
    const onError = vi.fn();

    await act(async () => { result.current.start(undefined, onResult, onError); await Promise.resolve(); });
    expect(result.current.listening).toBe(true);

    act(() => { result.current.stop(); });

    expect(track.stop).toHaveBeenCalled();
    expect(ctxClose).toHaveBeenCalled();
    expect(result.current.listening).toBe(false);
    // A cancelled recorder must not still resolve with a transcript.
    expect(onResult).not.toHaveBeenCalled();
  });

  it('no configured engine never touches the microphone at all', async () => {
    installFakeMediaApis();
    const { getUserMedia } = installFakeMediaApis(); // re-stub with a fresh spy
    vi.mocked(window.mnemo.stt.status).mockResolvedValue({
      success: true,
      data: { cloudReady: false, cloudProvider: '', localReady: false, gpuEngineReady: false, gpuDevice: '', gpuHasNvidia: false, gpuCudaLibs: false },
    });

    const { result } = renderHook(() => useConversationListen());
    const onError = vi.fn();
    await act(async () => { await result.current.start(undefined, vi.fn(), onError); });

    expect(onError).toHaveBeenCalledWith('no-engine');
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('a getUserMedia rejection reports an error, opens nothing, and leaves listening false', async () => {
    // NotAllowedError is what a real denial throws; jsdom's DOMException is not
    // spec-identical to Chromium's here (its `instanceof Error` differs), so
    // this only pins the behavior every engine shares: the promise rejects,
    // nothing is left listening, and the caller is told.
    const getUserMedia = vi.fn().mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
    vi.stubGlobal('requestAnimationFrame', vi.fn());
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.mocked(window.mnemo.stt.status).mockResolvedValue({
      success: true,
      data: { cloudReady: false, cloudProvider: '', localReady: true, gpuEngineReady: false, gpuDevice: '', gpuHasNvidia: false, gpuCudaLibs: false },
    });

    const { result } = renderHook(() => useConversationListen());
    const onError = vi.fn();
    await act(async () => { await result.current.start(undefined, vi.fn(), onError); });

    expect(onError).toHaveBeenCalledTimes(1);
    expect(typeof onError.mock.calls[0]?.[0]).toBe('string');
    expect(result.current.listening).toBe(false);
  });

  it('stop() before start() never had anything to release, and does not throw', () => {
    installFakeMediaApis();
    const { result } = renderHook(() => useConversationListen());
    expect(() => act(() => { result.current.stop(); })).not.toThrow();
    expect(result.current.listening).toBe(false);
  });

  it('🚨 stop() called WHILE the mic prompt is still pending must not leave the mic open', async () => {
    // The race this guards: start() is awaiting getUserMedia (e.g. the OS
    // permission dialog, or just a slow device) when stop() fires — a closed
    // orb, a barge-in, or (per the VoiceAssistant fix) an unmount. Without the
    // cancelledRef check right after the await, the code used to carry on:
    // assign the stream, start the MediaRecorder and report listening=true,
    // all AFTER the caller had already been told the session was over — a
    // live, unrecoverable microphone with nothing left tracking it.
    const track = { stop: vi.fn() };
    const stream = { getTracks: () => [track] } as unknown as MediaStream;
    let resolveGetUserMedia!: (s: MediaStream) => void;
    const getUserMedia = vi.fn().mockReturnValue(new Promise<MediaStream>((res) => { resolveGetUserMedia = res; }));
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });
    class FakeAnalyser2 {
      fftSize = 1024;
      getByteTimeDomainData(arr: Uint8Array) { arr.fill(128); }
    }
    class FakeAudioContext2 {
      close = vi.fn().mockResolvedValue(undefined);
      createAnalyser() { return new FakeAnalyser2(); }
      createMediaStreamSource() { return { connect: vi.fn() }; }
    }
    vi.stubGlobal('AudioContext', FakeAudioContext2);
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
    vi.stubGlobal('requestAnimationFrame', vi.fn().mockReturnValue(1));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.mocked(window.mnemo.stt.status).mockResolvedValue({
      success: true,
      data: { cloudReady: false, cloudProvider: '', localReady: true, gpuEngineReady: false, gpuDevice: '', gpuHasNvidia: false, gpuCudaLibs: false },
    });

    const { result } = renderHook(() => useConversationListen());
    const onResult = vi.fn();

    // Kick off start(), but the engine resolution + getUserMedia are still
    // pending — stop() before either settles.
    let startPromise!: Promise<void>;
    act(() => { startPromise = result.current.start(undefined, onResult, vi.fn()); });
    act(() => { result.current.stop(); });

    // NOW the permission prompt resolves, well after the human/caller moved on.
    await act(async () => { resolveGetUserMedia(stream); await startPromise; });

    expect(track.stop).toHaveBeenCalled();          // the mic was handed straight back
    expect(FakeMediaRecorder.instances.length).toBe(0); // never even started recording
    expect(result.current.listening).toBe(false);   // never reported as listening
    expect(onResult).not.toHaveBeenCalled();
  });
});

describe('useConversationListen — streaming (GPU sidecar) path', () => {
  const GPU_MODEL = 'faster-whisper-medium';

  beforeEach(() => {
    localStorage.setItem('mnemo:stt_model', GPU_MODEL);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.removeItem('mnemo:stt_model');
    vi.mocked(window.mnemo.stt.status).mockReset();
    vi.mocked(window.mnemo.stt.status).mockResolvedValue({
      success: true,
      data: { cloudReady: false, cloudProvider: '', localReady: false, gpuEngineReady: false, gpuDevice: '', gpuHasNvidia: false, gpuCudaLibs: false },
    });
    vi.mocked(window.mnemo.stt.streamStop).mockClear();
  });

  it('🚨 stop() called WHILE the capture graph is still opening the mic must release it', async () => {
    // Same race, one step further in: streamStart (the sidecar) has already
    // resolved by the time stop() fires, and it is startPcmCapture — the
    // actual navigator.mediaDevices.getUserMedia call — that is still
    // pending. Without the second cancelledRef check, the resolved capture
    // was assigned to captureRef and setListening(true) fired regardless.
    vi.mocked(window.mnemo.stt.status).mockResolvedValue({
      success: true,
      data: { cloudReady: false, cloudProvider: '', localReady: true, gpuEngineReady: true, gpuDevice: '', gpuHasNvidia: true, gpuCudaLibs: true },
    });

    const capStop = vi.fn().mockResolvedValue(undefined);
    let resolveCapture!: (c: { stop: () => Promise<void> }) => void;
    vi.mocked(pcmCaptureModule.startPcmCapture).mockReturnValue(
      new Promise((res) => { resolveCapture = res; }),
    );

    const { result } = renderHook(() => useConversationListen());
    let startPromise!: Promise<void>;
    act(() => { startPromise = result.current.start(undefined, vi.fn(), vi.fn()); });

    // Let streamStart (a resolved mock) settle, then stop() while the capture
    // graph (the real getUserMedia-backed piece) is still opening.
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    act(() => { result.current.stop(); });
    await act(async () => { resolveCapture({ stop: capStop }); await startPromise; });

    expect(capStop).toHaveBeenCalled();                          // the mic capture was torn down
    expect(window.mnemo.stt.streamStop).toHaveBeenCalled();      // and the sidecar session with it
    expect(result.current.listening).toBe(false);
  });

  // Field 2026-10-02: two `stream start` in the same millisecond, and every
  // phrase came back doubled («Irina, Irina, … Ajakas, Ajakas»). The sidecar
  // has ONE stream; two mics pushing into it is the same audio heard twice.
  for (const shape of ['two orbs (two hook instances)', 'one orb started twice'] as const) {
    it(`🚨 ${shape}: only the newest start feeds the stream, the older mic is handed back`, async () => {
      vi.mocked(window.mnemo.stt.status).mockResolvedValue({
        success: true,
        data: { cloudReady: false, cloudProvider: '', localReady: true, gpuEngineReady: true, gpuDevice: '', gpuHasNvidia: true, gpuCudaLibs: true },
      });
      vi.mocked(window.mnemo.stt.streamChunk).mockClear();
      const caps: { stop: ReturnType<typeof vi.fn>; onChunk: (pcm: Float32Array) => void; onRms: (rms: number) => void }[] = [];
      vi.mocked(pcmCaptureModule.startPcmCapture).mockImplementation(async (onChunk, _ms, onRms) => {
        const cap = { stop: vi.fn().mockResolvedValue(undefined), onChunk, onRms: onRms as (rms: number) => void };
        caps.push(cap);
        return cap as unknown as Awaited<ReturnType<typeof pcmCaptureModule.startPcmCapture>>;
      });

      const a = renderHook(() => useConversationListen());
      const b = shape === 'one orb started twice' ? a : renderHook(() => useConversationListen());
      await act(async () => {
        await Promise.all([
          a.result.current.start('fr', vi.fn(), vi.fn()),
          b.result.current.start('fr', vi.fn(), vi.fn()),
        ]);
      });

      for (const c of caps) c.onChunk(new Float32Array(4));
      for (const c of caps) c.onRms(0.5);

      expect(window.mnemo.stt.streamChunk).toHaveBeenCalledTimes(1); // one mic into the one stream
      const older = caps.slice(0, -1);
      for (const c of older) expect(c.stop).toHaveBeenCalled();      // the older mic is closed
      expect(caps[caps.length - 1]!.stop).not.toHaveBeenCalled();     // the newest keeps listening
      expect(window.mnemo.stt.streamStop).not.toHaveBeenCalled();     // and nobody closed its stream
      expect(b.result.current.listening).toBe(true);
    });
  }

  // [DOC-31 §12.11] A stop during `resolveEngine` came too early for the check
  // after the IPC: the start still asked main for the sidecar's one stream, took
  // it from any listen still running, then closed it. Nothing may be asked.
  it('🚨 stop() while the engine is being resolved asks main for no stream at all', async () => {
    let answer!: (v: Awaited<ReturnType<typeof window.mnemo.stt.status>>) => void;
    vi.mocked(window.mnemo.stt.status).mockImplementation(() => new Promise((res) => { answer = res; }));
    vi.mocked(window.mnemo.stt.streamStart).mockClear();
    const onResult = vi.fn();
    const onError = vi.fn();
    const { result } = renderHook(() => useConversationListen('summoned-orb'));
    let started!: Promise<void>;
    act(() => { started = result.current.start('fr', onResult, onError); });
    act(() => { result.current.stop(); });
    await act(async () => {
      answer({
        success: true,
        data: { cloudReady: false, cloudProvider: '', localReady: true, gpuEngineReady: true, gpuDevice: '', gpuHasNvidia: true, gpuCudaLibs: true },
      });
      await started;
    });
    expect(window.mnemo.stt.streamStart).not.toHaveBeenCalled();
    expect(window.mnemo.stt.streamStop).not.toHaveBeenCalled();
    expect(onResult).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it('names the surface that asks for the stream, so main\'s journal can say who started it (doc 31 §12.11)', async () => {
    vi.mocked(window.mnemo.stt.status).mockResolvedValue({
      success: true,
      data: { cloudReady: false, cloudProvider: '', localReady: true, gpuEngineReady: true, gpuDevice: '', gpuHasNvidia: true, gpuCudaLibs: true },
    });
    vi.mocked(window.mnemo.stt.streamStart).mockClear();
    vi.mocked(pcmCaptureModule.startPcmCapture).mockImplementation(async () =>
      ({ stop: vi.fn().mockResolvedValue(undefined) }) as unknown as Awaited<ReturnType<typeof pcmCaptureModule.startPcmCapture>>);
    const named = renderHook(() => useConversationListen('summoned-orb'));
    const unnamed = renderHook(() => useConversationListen());
    await act(async () => { await named.result.current.start('fr', vi.fn(), vi.fn()); });
    await act(async () => { await unnamed.result.current.start('fr', vi.fn(), vi.fn()); });
    expect(window.mnemo.stt.streamStart).toHaveBeenNthCalledWith(1, GPU_MODEL, 'fr', 'summoned-orb', undefined);
    expect(window.mnemo.stt.streamStart).toHaveBeenNthCalledWith(2, GPU_MODEL, 'fr', 'listen', undefined);
    act(() => { named.result.current.stop(); unnamed.result.current.stop(); });
  });

  it("hands the orb's question to the stream it opens, and the next start without one sends none (orbQuestion.ts)", async () => {
    vi.mocked(window.mnemo.stt.status).mockResolvedValue({
      success: true,
      data: { cloudReady: false, cloudProvider: '', localReady: true, gpuEngineReady: true, gpuDevice: '', gpuHasNvidia: true, gpuCudaLibs: true },
    });
    vi.mocked(window.mnemo.stt.streamStart).mockClear();
    vi.mocked(pcmCaptureModule.startPcmCapture).mockImplementation(async () =>
      ({ stop: vi.fn().mockResolvedValue(undefined) }) as unknown as Awaited<ReturnType<typeof pcmCaptureModule.startPcmCapture>>);
    const orb = renderHook(() => useConversationListen('orb'));
    const asked = 'Tu veux que je te montre tes tâches ?';
    await act(async () => { await orb.result.current.start('fr', vi.fn(), vi.fn(), undefined, undefined, false, undefined, undefined, asked); });
    act(() => { orb.result.current.stop(); });
    await act(async () => { await orb.result.current.start('fr', vi.fn(), vi.fn()); });
    expect(window.mnemo.stt.streamStart).toHaveBeenNthCalledWith(1, GPU_MODEL, 'fr', 'orb', asked);
    expect(window.mnemo.stt.streamStart).toHaveBeenNthCalledWith(2, GPU_MODEL, 'fr', 'orb', undefined);
    act(() => { orb.result.current.stop(); });
  });

  it('🚨 a mic that sends no frame ends the listen as no-speech after 3 s, journaled (field 2026-10-05)', async () => {
    vi.mocked(window.mnemo.stt.status).mockResolvedValue({
      success: true,
      data: { cloudReady: false, cloudProvider: '', localReady: true, gpuEngineReady: true, gpuDevice: '', gpuHasNvidia: true, gpuCudaLibs: true },
    });
    vi.mocked(pcmCaptureModule.startPcmCapture).mockImplementation(async () =>
      ({ stop: vi.fn().mockResolvedValue(undefined) }) as unknown as Awaited<ReturnType<typeof pcmCaptureModule.startPcmCapture>>);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const onError = vi.fn();
      const onResult = vi.fn();
      const { result } = renderHook(() => useConversationListen());
      await act(async () => { await result.current.start('fr', onResult, onError); });
      expect(onError).not.toHaveBeenCalled();
      await act(async () => { await vi.advanceTimersByTimeAsync(4_500); });
      // No frame ever came: the caller is told the mic carried nothing.
      expect(onError).toHaveBeenCalledWith('no-speech', { peakRms: null, stalled: true });
      expect(onResult).not.toHaveBeenCalled();
      expect(window.mnemo.logs.note).toHaveBeenCalledWith(expect.stringContaining('sent no audio'));
    } finally {
      vi.useRealTimers();
    }
  });

  it('🚨 a quiet room ends the listen as no-speech WITH its level: the person said nothing, the mic is alive (field 2026-10-22)', async () => {
    vi.mocked(window.mnemo.stt.status).mockResolvedValue({
      success: true,
      data: { cloudReady: false, cloudProvider: '', localReady: true, gpuEngineReady: true, gpuDevice: '', gpuHasNvidia: true, gpuCudaLibs: true },
    });
    let frame: ((rms: number, samples?: number) => void) | null = null;
    vi.mocked(pcmCaptureModule.startPcmCapture).mockImplementation(async (_onPcm, _ms, onLevel) => {
      frame = onLevel as (rms: number, samples?: number) => void;
      return { stop: vi.fn().mockResolvedValue(undefined) } as unknown as Awaited<ReturnType<typeof pcmCaptureModule.startPcmCapture>>;
    });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const onError = vi.fn();
      const { result } = renderHook(() => useConversationListen());
      await act(async () => { await result.current.start('fr', vi.fn(), onError); });
      // Room noise under the speech threshold, one frame a second, past the 7 s no-speech wait.
      for (let i = 0; i < 9; i++) {
        await act(async () => { await vi.advanceTimersByTimeAsync(1_000); frame?.(i === 4 ? 0.006 : 0.003, 4096); });
      }
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      expect(onError).toHaveBeenCalledWith('no-speech', { peakRms: 0.006, stalled: false });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('micProvedDead: blame the microphone only on proof', () => {
  it('a mic that sent zeros, no frame, or frames that stopped is dead', () => {
    expect(micProvedDead({ peakRms: 0, stalled: false })).toBe(true);
    expect(micProvedDead({ peakRms: null, stalled: false })).toBe(true);
    expect(micProvedDead({ peakRms: 0.01, stalled: true })).toBe(true);
    expect(micProvedDead({ peakRms: DIGITAL_SILENCE_RMS / 2, stalled: false })).toBe(true);
  });

  it('a room level is a live mic, and an unread level proves nothing', () => {
    expect(micProvedDead({ peakRms: DIGITAL_SILENCE_RMS, stalled: false })).toBe(false);
    expect(micProvedDead({ peakRms: 0.003, stalled: false })).toBe(false);
    expect(micProvedDead(undefined)).toBe(false);
  });
});

describe('useConversationListen — the pause the caller may prepare in (doc 31 §12.5)', () => {
  const GPU_MODEL = 'faster-whisper-medium';
  /** One frame every 256 ms, as the capture graph sends them. */
  const FRAME_MS = 256;

  beforeEach(() => {
    localStorage.setItem('mnemo:stt_model', GPU_MODEL);
    vi.mocked(window.mnemo.stt.status).mockResolvedValue({
      success: true,
      data: { cloudReady: false, cloudProvider: '', localReady: true, gpuEngineReady: true, gpuDevice: '', gpuHasNvidia: true, gpuCudaLibs: true },
    });
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  });

  afterEach(() => {
    vi.useRealTimers();
    localStorage.removeItem('mnemo:stt_model');
    vi.mocked(window.mnemo.stt.onStreamPartial).mockReset();
    vi.mocked(window.mnemo.stt.onStreamPartial).mockReturnValue(() => {});
  });

  /** A live streaming listen: frames are pushed by hand, partials too. */
  async function session(onPause: (partial: string) => void) {
    let onRms!: (rms: number) => void;
    let partial: ((p: { committed: string; partial: string }) => void) | null = null;
    vi.mocked(window.mnemo.stt.onStreamPartial).mockImplementation((cb) => { partial = cb as typeof partial; return () => {}; });
    vi.mocked(pcmCaptureModule.startPcmCapture).mockImplementation(async (_onChunk, _ms, rms) => {
      onRms = rms as (r: number) => void;
      return { stop: vi.fn().mockResolvedValue(undefined) } as unknown as Awaited<ReturnType<typeof pcmCaptureModule.startPcmCapture>>;
    });
    const { result } = renderHook(() => useConversationListen());
    await act(async () => { await result.current.start('fr', vi.fn(), vi.fn(), undefined, vi.fn(), false, onPause); });
    return {
      words: (text: string) => partial!({ committed: '', partial: text }),
      frames: (rms: number, n: number) => { for (let i = 0; i < n; i++) { vi.advanceTimersByTime(FRAME_MS); onRms(rms); } },
    };
  }

  it('a pause is reported once, with the words so far; a new pause after more voice is reported again', async () => {
    const onPause = vi.fn();
    const s = await session(onPause);
    s.words('qu’est-ce que tu penses de la pluie');
    s.frames(0.5, 3);   // speech
    s.frames(0, 1);     // 256 ms: a gap between words, not a pause
    expect(onPause).not.toHaveBeenCalled();
    s.frames(0, 1);     // 512 ms of silence
    expect(onPause).toHaveBeenCalledTimes(1);
    expect(onPause.mock.calls[0]![0]).toContain('pluie');
    s.frames(0, 3);     // the same pause goes on
    expect(onPause).toHaveBeenCalledTimes(1);
    s.frames(0.5, 2);   // the person speaks again
    s.frames(0, 3);
    expect(onPause).toHaveBeenCalledTimes(2);
  });

  it('no words yet = nothing to prepare, even after a silence', async () => {
    const onPause = vi.fn();
    const s = await session(onPause);
    s.frames(0.5, 3);
    s.frames(0, 4);
    expect(onPause).not.toHaveBeenCalled();
  });
});

describe('useConversationListen — the wait that ends a sentence (doc 31 §12.6)', () => {
  const GPU_MODEL = 'faster-whisper-medium';
  const FRAME_MS = 256;
  /** onSpeechEnd: called the instant the wait is over, before the async transcription. */
  const ended = vi.fn();
  const stopped = () => ended.mock.calls.length > 0;
  // The turn's journal: the end-of-speech note and the block notes after it, joined.
  const listenLine = () => {
    const notes = vi.mocked(window.mnemo.logs.note).mock.calls.map(c => String(c[0]))
      .filter(l => l.startsWith('[listen] ') && !l.startsWith('[listen] engine='));
    return notes.some(l => l.startsWith('[listen] end of speech')) ? notes.join(' · ') : undefined;
  };

  beforeEach(() => {
    localStorage.setItem('mnemo:stt_model', GPU_MODEL);
    vi.mocked(window.mnemo.stt.status).mockResolvedValue({
      success: true,
      data: { cloudReady: false, cloudProvider: '', localReady: true, gpuEngineReady: true, gpuDevice: '', gpuHasNvidia: true, gpuCudaLibs: true },
    });
    vi.mocked(window.mnemo.stt.streamStop).mockClear();
    vi.mocked(window.mnemo.stt.streamStop).mockResolvedValue({ success: true, text: 'ok' });
    vi.mocked(window.mnemo.logs.note).mockClear();
    ended.mockClear();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  });

  afterEach(() => {
    vi.useRealTimers();
    localStorage.removeItem('mnemo:stt_model');
    vi.mocked(window.mnemo.stt.onStreamPartial).mockReset();
    vi.mocked(window.mnemo.stt.onStreamPartial).mockReturnValue(() => {});
    vi.mocked(window.mnemo.stt.streamStop).mockResolvedValue({ success: true, text: '' });
  });

  async function session() {
    let onRms!: (rms: number) => void;
    let partial: ((p: { committed: string; partial: string }) => void) | null = null;
    vi.mocked(window.mnemo.stt.onStreamPartial).mockImplementation((cb) => { partial = cb as typeof partial; return () => {}; });
    vi.mocked(pcmCaptureModule.startPcmCapture).mockImplementation(async (_onChunk, _ms, rms) => {
      onRms = rms as (r: number) => void;
      return { stop: vi.fn().mockResolvedValue(undefined) } as unknown as Awaited<ReturnType<typeof pcmCaptureModule.startPcmCapture>>;
    });
    const { result } = renderHook(() => useConversationListen());
    await act(async () => { await result.current.start('fr', vi.fn(), vi.fn(), ended, vi.fn(), false); });
    return {
      words: (text: string) => partial!({ committed: '', partial: text }),
      frames: (rms: number, n: number) => { for (let i = 0; i < n && !stopped(); i++) { vi.advanceTimersByTime(FRAME_MS); onRms(rms); } },
      settle: async () => { await act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); }); },
    };
  }

  it('🚨 a question waits under a second of silence, not two', async () => {
    const s = await session();
    s.words('Qu’est-ce que tu penses de la pluie ?');
    s.frames(0.5, 3);
    s.frames(0, 3);              // 768 ms
    expect(stopped()).toBe(false);
    s.frames(0, 1);              // 1024 ms > 900
    expect(stopped()).toBe(true);
    await s.settle();
    expect(listenLine()).toContain("ended on 'question', waits 900 ms");
  });

  it('🚨 a sentence still open keeps the full 2 s (someone thinking mid-sentence)', async () => {
    const s = await session();
    s.words('Je voudrais savoir si');
    s.frames(0.5, 3);
    s.frames(0, 7);              // 1792 ms
    expect(stopped()).toBe(false);
    s.frames(0, 1);              // 2048 ms
    expect(stopped()).toBe(true);
  });

  it('a full stop waits 1.4 s', async () => {
    const s = await session();
    s.words('Affiche le chantier.');
    s.frames(0.5, 3);
    s.frames(0, 5);              // 1280 ms
    expect(stopped()).toBe(false);
    s.frames(0, 1);              // 1536 ms
    expect(stopped()).toBe(true);
  });

  it('🚨 a mark arriving late is not speech: it does not restart the wait it just shortened', async () => {
    const s = await session();
    s.words('de la pluie');
    s.frames(0.5, 3);
    s.frames(0, 2);              // 512 ms of silence
    s.words('de la pluie ?');    // the sidecar adds the mark once it heard the silence
    s.frames(0, 2);              // 1024 ms since the voice
    expect(stopped()).toBe(true);
  });

  it('the journal says the silence the person left and the pauses they broke', async () => {
    const s = await session();
    s.words('Non, j’adore.');
    s.frames(0.5, 3);
    s.frames(0, 3);              // a pause after a full stop, under its 1.4 s
    s.frames(0.5, 2);            // the person goes on
    s.words('Non, j’adore. Il y a tellement de choses à faire.');
    s.frames(0, 6);
    expect(stopped()).toBe(true);
    await s.settle();
    const line = listenLine()!;
    expect(line).toMatch(/last voice frame \d+ ms before/);
    expect(line).toContain("pauses broken: 1024 ms after 'statement'");
  });
});

describe('useConversationListen — the final pass run during the silence (doc 31 §12.10)', () => {
  const GPU_MODEL = 'faster-whisper-medium';
  const FRAME_MS = 256;
  const ended = vi.fn();
  const stopped = () => ended.mock.calls.length > 0;
  // The turn's journal: the end-of-speech note and the block notes after it, joined.
  const listenLine = () => {
    const notes = vi.mocked(window.mnemo.logs.note).mock.calls.map(c => String(c[0]))
      .filter(l => l.startsWith('[listen] ') && !l.startsWith('[listen] engine='));
    return notes.some(l => l.startsWith('[listen] end of speech')) ? notes.join(' · ') : undefined;
  };
  type PeekReply = Awaited<ReturnType<typeof window.mnemo.stt.streamPeek>>;
  /** Each pass asked, in order, answered when the test says so. */
  let peeks: Array<{ id: string; answer: (r: PeekReply) => void }> = [];

  beforeEach(() => {
    localStorage.setItem('mnemo:stt_model', GPU_MODEL);
    vi.mocked(window.mnemo.stt.status).mockResolvedValue({
      success: true,
      data: { cloudReady: false, cloudProvider: '', localReady: true, gpuEngineReady: true, gpuDevice: '', gpuHasNvidia: true, gpuCudaLibs: true },
    });
    peeks = [];
    vi.mocked(window.mnemo.stt.streamPeek).mockReset();
    vi.mocked(window.mnemo.stt.streamPeek).mockImplementation((id: string) => new Promise<PeekReply>((answer) => { peeks.push({ id, answer }); }));
    vi.mocked(window.mnemo.stt.streamChunk).mockClear();
    vi.mocked(window.mnemo.stt.streamStop).mockReset();
    vi.mocked(window.mnemo.stt.streamStop).mockResolvedValue({ success: true, text: 'de la pluie' });
    vi.mocked(window.mnemo.logs.note).mockClear();
    ended.mockClear();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  });

  afterEach(() => {
    vi.useRealTimers();
    localStorage.removeItem('mnemo:stt_model');
    vi.mocked(window.mnemo.stt.onStreamPartial).mockReset();
    vi.mocked(window.mnemo.stt.onStreamPartial).mockReturnValue(() => {});
    vi.mocked(window.mnemo.stt.streamPeek).mockReset();
    vi.mocked(window.mnemo.stt.streamPeek).mockResolvedValue({ success: true, held: false, skipped: 'cpu' });
    vi.mocked(window.mnemo.stt.streamStop).mockReset();
    vi.mocked(window.mnemo.stt.streamStop).mockResolvedValue({ success: true, text: '' });
  });

  async function session(onPause: (text: string, from: 'pause' | 'pass') => void = vi.fn(), onPassStale?: () => void) {
    let onRms!: (rms: number) => void;
    let onChunk!: (pcm: Float32Array) => void;
    let partial: ((p: { committed: string; partial: string }) => void) | null = null;
    // The capture's flush hands over the frames it holds, as the real one does.
    const flush = vi.fn(() => onChunk(new Float32Array(4096)));
    vi.mocked(window.mnemo.stt.onStreamPartial).mockImplementation((cb) => { partial = cb as typeof partial; return () => {}; });
    vi.mocked(pcmCaptureModule.startPcmCapture).mockImplementation(async (chunk, _ms, rms) => {
      onRms = rms as (r: number) => void;
      onChunk = chunk;
      return { stop: vi.fn().mockResolvedValue(undefined), flush } as unknown as Awaited<ReturnType<typeof pcmCaptureModule.startPcmCapture>>;
    });
    const { result } = renderHook(() => useConversationListen());
    await act(async () => { await result.current.start('fr', vi.fn(), vi.fn(), ended, vi.fn(), false, onPause, onPassStale); });
    const settle = async () => { await act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); }); };
    return {
      flush,
      words: (text: string, read: { coveredTo?: number } = {}) => partial!({ committed: '', partial: text, ...read }),
      frames: (rms: number, n: number) => { for (let i = 0; i < n && !stopped(); i++) { vi.advanceTimersByTime(FRAME_MS); onRms(rms); } },
      settle,
      answer: async (k: number, r: PeekReply) => { peeks[k]!.answer(r); await settle(); },
    };
  }

  it('the pause asks for the pass AFTER the capture hands over the frames it holds (the last word is in them)', async () => {
    const s = await session();
    s.words('qu’est-ce que tu penses de la pluie');
    s.frames(0.5, 3);
    s.frames(0, 2);              // 512 ms: the pause
    expect(peeks).toHaveLength(1);
    expect(s.flush).toHaveBeenCalledTimes(1);
    const flushedChunk = vi.mocked(window.mnemo.stt.streamChunk).mock.invocationCallOrder.at(-1)!;
    expect(flushedChunk).toBeLessThan(vi.mocked(window.mnemo.stt.streamPeek).mock.invocationCallOrder[0]!);
  });

  it('🚨 nobody spoke after it: the stop asks for it by id, even while it still runs, and the journal says so', async () => {
    vi.mocked(window.mnemo.stt.streamStop).mockResolvedValue({ success: true, text: 'de la pluie', final: 'peek', ms: 3 });
    const s = await session();
    s.words('Qu’est-ce que tu penses de la pluie ?');
    s.frames(0.5, 3);
    s.frames(0, 4);              // the end of a question (900 ms), the pass still running
    expect(stopped()).toBe(true);
    await s.settle();
    expect(window.mnemo.stt.streamStop).toHaveBeenCalledWith({ reuse: peeks[0]!.id });
    expect(listenLine()).toMatch(/silence pass: reused \(asked \d+ ms before the end\) · engine stop 3 ms/);
  });

  it('🚨 a partial bringing NEW words after it, with no voice frame, does not void it (it is the audio the pass holds)', async () => {
    const s = await session();
    s.words('qu’est-ce que tu penses de la');
    s.frames(0.5, 3);
    s.frames(0, 2);              // the pass is asked
    vi.advanceTimersByTime(200); // the flushed tail's partial, answered just before the pass, lands after it
    s.words('qu’est-ce que tu penses de la pluie');
    await s.answer(0, { success: true, held: true, text: 'Qu’est-ce que tu penses de la pluie ?', ms: 800 });
    s.frames(0, 12);
    expect(stopped()).toBe(true);
    await s.settle();
    expect(peeks).toHaveLength(1);
    expect(window.mnemo.stt.streamStop).toHaveBeenCalledWith({ reuse: peeks[0]!.id });
  });

  it('🚨 [DOC-31 §12.14] a voice frame after it voids it; the next pause asks again AT ONCE, even while the stale one runs', async () => {
    const s = await session();
    s.words('je me demandais');
    s.frames(0.5, 3);
    s.frames(0, 2);              // pass 1 asked
    s.frames(0.5, 2);            // the person speaks again — pass 1 is stale
    s.frames(0, 2);              // a new pause, pass 1 still running
    expect(peeks).toHaveLength(2); // asked now: the sidecar drops pass 1 if it has not started
    await s.answer(0, { success: true, held: false, skipped: 'superseded' });
    expect(peeks).toHaveLength(2); // the stale answer asks nothing more
    await s.answer(1, { success: true, held: true, text: 'Je me demandais', ms: 600, queuedMs: 40 });
    s.frames(0, 8);
    expect(stopped()).toBe(true);
    await s.settle();
    expect(window.mnemo.stt.streamStop).toHaveBeenCalledWith({ reuse: peeks[1]!.id });
  });

  it('a pause while the pass in flight is still good asks nothing more', async () => {
    const s = await session();
    s.words('je me demandais');
    s.frames(0.5, 3);
    s.frames(0, 2);              // pass 1 asked
    s.frames(0, 1);              // the same silence goes on: no new pause, nothing asked
    expect(peeks).toHaveLength(1);
  });

  it('[DOC-31 §12.14] 🚨 the audio a pass read is coverage: the partials it jumped do not hold the end back', async () => {
    vi.mocked(window.mnemo.stt.streamStop).mockResolvedValue({ success: true, text: 'je me demandais', final: 'peek', ms: 3 });
    const s = await session();
    s.words('je me demandais', { coveredTo: 0.256 }); // the last partial read only the start
    s.frames(0.5, 3);            // voice up to 768 ms
    s.frames(0, 2);              // the pause: the pass is asked (the sidecar skips the partials ahead of it)
    await s.answer(0, { success: true, held: true, text: 'Je me demandais', ms: 600, queuedMs: 0, coveredTo: 1.5 });
    s.frames(0, 7);              // past the 2 000 ms an open sentence waits
    expect(stopped()).toBe(true);
    await s.settle();
    expect(listenLine()).toMatch(/pass 600 ms after 0 ms in line/);
  });

  it('[DOC-31 §12.14] the control: a pass that says nothing of what it read leaves the gate waiting for a partial', async () => {
    const s = await session();
    s.words('je me demandais', { coveredTo: 0.256 });
    s.frames(0.5, 3);
    s.frames(0, 2);
    await s.answer(0, { success: true, held: true, text: 'Je me demandais', ms: 600 });
    s.frames(0, 7);
    expect(stopped()).toBe(false);
  });

  it('[DOC-31 §12.14] a voice frame after a pass that never answers: the next pause asks again, and the stop asks for that one', async () => {
    const s = await session();
    s.words('je me demandais si');
    s.frames(0.5, 3);
    s.frames(0, 2);
    s.frames(0.5, 1);
    s.frames(0, 9);
    expect(stopped()).toBe(true);
    await s.settle();
    expect(peeks).toHaveLength(2);
    expect(window.mnemo.stt.streamStop).toHaveBeenCalledWith({ reuse: peeks[1]!.id });
  });

  it('point 2: the partials that come back after it, same words with a mark, do not restart the silence', async () => {
    const s = await session();
    s.words('qu’est-ce que tu penses de la pluie');
    s.frames(0.5, 3);
    s.frames(0, 2);              // 512 ms, the pass is asked
    s.words('qu’est-ce que tu penses de la pluie ?');
    s.frames(0, 1);              // 768 ms
    expect(stopped()).toBe(false);
    s.frames(0, 1);              // 1024 ms since the voice: a question ends at 900
    expect(stopped()).toBe(true);
  });

  it('the memory lookup gets the final words of a pass nobody spoke over, and not of a stale one', async () => {
    const onPause = vi.fn();
    const s = await session(onPause);
    s.words('qu’est-ce que tu penses de la pect');
    s.frames(0.5, 3);
    s.frames(0, 2);
    expect(onPause).toHaveBeenLastCalledWith('qu’est-ce que tu penses de la pect', 'pause');
    await s.answer(0, { success: true, held: true, text: ' Qu’est-ce que tu penses de la pluie ? ', ms: 700 });
    // [DOC-31 §12.13] Said as the PASS's words: the caller may start the answer on them.
    expect(onPause).toHaveBeenLastCalledWith('Qu’est-ce que tu penses de la pluie ?', 'pass');
    const calls = onPause.mock.calls.length;
    s.frames(0.5, 1);            // voice: the next pass will be stale on return
    s.frames(0, 2);              // pass 2 asked
    s.frames(0.5, 1);            // and spoken over
    s.frames(0, 1);
    await s.answer(1, { success: true, held: true, text: 'autre chose', ms: 700 });
    expect(onPause.mock.calls.slice(calls).map(c => c[0])).not.toContain('autre chose');
  });

  it('[DOC-31 §12.13] 🚨 a voice frame after a pass whose words were handed on says so, once', async () => {
    const onPassStale = vi.fn();
    const s = await session(vi.fn(), onPassStale);
    s.words('je me demandais');
    s.frames(0.5, 3);            // voice before any pass: nothing was handed on
    s.frames(0, 2);              // pass 1 asked
    expect(onPassStale).not.toHaveBeenCalled();
    await s.answer(0, { success: true, held: true, text: 'Je me demandais', ms: 600 });
    s.frames(0, 1);              // the silence goes on: the words still stand
    expect(onPassStale).not.toHaveBeenCalled();
    s.frames(0.5, 2);            // the person speaks again
    expect(onPassStale).toHaveBeenCalledTimes(1);
    s.frames(0.5, 2);            // more voice: already said
    expect(onPassStale).toHaveBeenCalledTimes(1);
  });

  it('[DOC-31 §12.13] a stale pass whose words were never handed on says nothing', async () => {
    const onPassStale = vi.fn();
    const s = await session(vi.fn(), onPassStale);
    s.words('je me demandais');
    s.frames(0.5, 3);
    s.frames(0, 2);              // pass 1 asked
    s.frames(0.5, 2);            // spoken over before it answered
    await s.answer(0, { success: true, held: true, text: 'Je me demandais', ms: 600 });
    s.frames(0.5, 2);
    expect(onPassStale).not.toHaveBeenCalled();
  });

  it('on the CPU the engine holds nothing: not asked again in this listen, and the journal says off', async () => {
    const s = await session();
    s.words('je me demandais');
    s.frames(0.5, 3);
    s.frames(0, 2);
    await s.answer(0, { success: true, held: false, skipped: 'cpu' });
    s.frames(0.5, 2);
    s.frames(0, 9);
    expect(stopped()).toBe(true);
    await s.settle();
    expect(peeks).toHaveLength(1);
    expect(window.mnemo.stt.streamStop).toHaveBeenCalledWith();
    expect(listenLine()).toContain('silence pass: off (the engine runs on the CPU)');
  });

  it('the engine refused to serve it: the journal says why', async () => {
    vi.mocked(window.mnemo.stt.streamStop).mockResolvedValue({ success: true, text: 'de la pluie et du vent', final: 'recomputed', why: 'words after it', ms: 640 });
    const s = await session();
    s.words('de la pluie');
    s.frames(0.5, 3);
    s.frames(0, 9);
    expect(stopped()).toBe(true);
    await s.settle();
    expect(listenLine()).toContain('silence pass: refused (words after it) · engine stop 640 ms');
  });

  const heardNote = () => vi.mocked(window.mnemo.logs.note).mock.calls.map(c => String(c[0])).find(l => l.startsWith('[listen] engine='));

  it('🚨 a tail of phantoms after it: the pass stands, ONE stop, and the journal names what was ignored', async () => {
    vi.mocked(window.mnemo.stt.streamStop).mockResolvedValue({ success: true, text: 'de la pluie', final: 'tail', tail: ' Sous-titrage Société Radio-Canada', ms: 30 });
    const s = await session();
    s.words('de la pluie');
    s.frames(0.5, 3);
    s.frames(0, 9);
    expect(stopped()).toBe(true);
    await s.settle();
    expect(window.mnemo.stt.streamStop).toHaveBeenCalledTimes(1);
    expect(listenLine()).toMatch(/silence pass: reused \(asked \d+ ms before the end, a phantom after it ignored: «Sous-titrage Société Radio-Canada»\)/);
    expect(heardNote()).toContain('heard=«de la pluie»');
  });

  it('🚨 a tail of real words: the whole pass again by a second stop, and its text is the one heard', async () => {
    vi.mocked(window.mnemo.stt.streamStop)
      .mockResolvedValueOnce({ success: true, text: 'de la pluie', final: 'tail', tail: 'et du vent', ms: 30 })
      .mockResolvedValueOnce({ success: true, text: 'de la pluie et du vent', final: 'fresh', ms: 700 });
    const s = await session();
    s.words('de la pluie');
    s.frames(0.5, 3);
    s.frames(0, 9);
    expect(stopped()).toBe(true);
    await s.settle();
    expect(window.mnemo.stt.streamStop).toHaveBeenNthCalledWith(1, { reuse: peeks[0]!.id });
    expect(window.mnemo.stt.streamStop).toHaveBeenNthCalledWith(2);
    expect(heardNote()).toContain('heard=«de la pluie et du vent»');
    expect(listenLine()).toContain('silence pass: refused (words after it: «et du vent») · engine stop 700 ms');
  });

  it('the line carries the time the pass itself took, measured by the sidecar', async () => {
    vi.mocked(window.mnemo.stt.streamStop).mockResolvedValue({ success: true, text: 'de la pluie', final: 'peek', ms: 3 });
    const s = await session();
    s.words('de la pluie');
    s.frames(0.5, 3);
    s.frames(0, 2);
    await s.answer(0, { success: true, held: true, text: 'de la pluie', ms: 812 });
    s.frames(0, 7);
    expect(stopped()).toBe(true);
    await s.settle();
    expect(listenLine()).toMatch(/silence pass: reused \(asked \d+ ms before the end, pass 812 ms\)/);
  });

  it('a pass that broke is not asked again in this listen, and the journal says so', async () => {
    const s = await session();
    s.words('je me demandais');
    s.frames(0.5, 3);
    s.frames(0, 2);
    await s.answer(0, { success: true, held: false, skipped: 'failed: final pass broke', ms: 5 });
    s.frames(0.5, 2);
    s.frames(0, 9);
    expect(stopped()).toBe(true);
    await s.settle();
    expect(peeks).toHaveLength(1);
    expect(listenLine()).toContain('silence pass: off (failed: final pass broke)');
  });

  it('a pass with no answer in 15 s is not waited for again: the next pauses ask nothing', async () => {
    const s = await session();
    s.words('je me demandais');
    s.frames(0.5, 3);
    s.frames(0, 2);              // pass 1 asked, never answered
    for (let i = 0; i < 16; i++) { s.frames(0.5, 3); s.frames(0, 1); } // talking on, 16 s, no pause
    await s.settle();            // the ceiling's rejection lands
    s.frames(0, 2);              // a real pause now
    expect(peeks).toHaveLength(1);
    s.frames(0, 8);
    expect(stopped()).toBe(true);
    await s.settle();
    expect(listenLine()).toContain('silence pass: off (no answer in 15 s)');
  });
});

describe('useConversationListen — the words dated by the audio (doc 31 §12.9)', () => {
  const GPU_MODEL = 'faster-whisper-medium';
  /** One frame of 4096 samples every 256 ms: sample k is said k/16 ms after the start. */
  const FRAME_MS = 256;
  const ended = vi.fn();
  const stopped = () => ended.mock.calls.length > 0;
  // The turn's journal: the end-of-speech note and the block notes after it, joined.
  const listenLine = () => {
    const notes = vi.mocked(window.mnemo.logs.note).mock.calls.map(c => String(c[0]))
      .filter(l => l.startsWith('[listen] ') && !l.startsWith('[listen] engine='));
    return notes.some(l => l.startsWith('[listen] end of speech')) ? notes.join(' · ') : undefined;
  };
  type Partial = { committed: string; partial: string; heardTo?: number; coveredTo?: number; stepMs?: number };

  beforeEach(() => {
    localStorage.setItem('mnemo:stt_model', GPU_MODEL);
    vi.mocked(window.mnemo.stt.status).mockResolvedValue({
      success: true,
      data: { cloudReady: false, cloudProvider: '', localReady: true, gpuEngineReady: true, gpuDevice: '', gpuHasNvidia: true, gpuCudaLibs: true },
    });
    vi.mocked(window.mnemo.stt.streamStop).mockClear();
    vi.mocked(window.mnemo.stt.streamStop).mockResolvedValue({ success: true, text: 'ok' });
    vi.mocked(window.mnemo.logs.note).mockClear();
    ended.mockClear();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  });

  afterEach(() => {
    vi.useRealTimers();
    localStorage.removeItem('mnemo:stt_model');
    vi.mocked(window.mnemo.stt.onStreamPartial).mockReset();
    vi.mocked(window.mnemo.stt.onStreamPartial).mockReturnValue(() => {});
    vi.mocked(window.mnemo.stt.streamStop).mockResolvedValue({ success: true, text: '' });
  });

  async function session() {
    let onRms!: (rms: number, samples?: number) => void;
    let partial: ((p: Partial) => void) | null = null;
    const flush = vi.fn();
    let frame = 0;
    vi.mocked(window.mnemo.stt.onStreamPartial).mockImplementation((cb) => { partial = cb as typeof partial; return () => {}; });
    vi.mocked(pcmCaptureModule.startPcmCapture).mockImplementation(async (_chunk, _ms, rms) => {
      onRms = rms as typeof onRms;
      return { stop: vi.fn().mockResolvedValue(undefined), flush } as unknown as Awaited<ReturnType<typeof pcmCaptureModule.startPcmCapture>>;
    });
    const { result } = renderHook(() => useConversationListen());
    await act(async () => { await result.current.start('fr', vi.fn(), vi.fn(), ended, vi.fn(), false); });
    return {
      flush,
      /** Frames 1, 2, 3… each 256 ms later than the one before, carrying their 4096 samples. */
      frames: (rms: number, n: number) => { for (let i = 0; i < n && !stopped(); i++) { vi.advanceTimersByTime(FRAME_MS); frame += 1; onRms(rms, 4096); } },
      at: () => frame,
      words: (text: string, dated: Omit<Partial, 'committed' | 'partial'> = {}) => partial!({ committed: '', partial: text, ...dated }),
      settle: async () => { await act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); }); },
    };
  }

  it('🚨 a late partial counts the silence from when its last word was SAID, not from its arrival', async () => {
    const s = await session();
    s.words('je me demandais si');
    s.frames(0.5, 3);            // loud until 768 ms
    s.frames(0, 2);              // 1 280 ms: the words land now
    // Whisper ends the last word at 900 ms, stretched a little into the silence.
    s.words('je me demandais si tu aimes', { heardTo: 0.9, coveredTo: 1.28 });
    s.frames(0, 6);              // 2 816 ms: 1 916 ms after the word
    expect(stopped()).toBe(false);
    s.frames(0, 1);              // 3 072 ms: 2 172 ms after the word (open sentence: 2 000 ms)
    expect(stopped()).toBe(true);
    expect(s.at()).toBe(12);     // counted from the arrival, it would have ended at frame 13
    await s.settle();
    expect(listenLine()).toMatch(/partials late p50 380 ms, max 380 ms \(1\)/);
    // 132 ms past the last loud frame is a stretched word, not a voice under the threshold.
    expect(listenLine()).toContain('last word 132 ms after the last strong frame, 0 quiet words (> 256 ms)');
  });

  it('🚨 words said under the threshold push the end back to them, and the journal counts them', async () => {
    const s = await session();
    s.words('je me demandais');
    s.frames(0.5, 3);            // loud until 768 ms
    s.frames(0, 3);              // 1 536 ms
    s.words('je me demandais si tu aimes', { heardTo: 1.4, coveredTo: 1.536 }); // said at 1 400 ms, quietly
    s.frames(0, 7);              // 3 328 ms: 1 928 ms after them
    expect(stopped()).toBe(false);
    s.frames(0, 1);              // 3 584 ms
    expect(stopped()).toBe(true);
    await s.settle();
    expect(listenLine()).toContain('last word 632 ms after the last strong frame, 3 quiet words (> 256 ms)');
  });

  it('🚨 the end waits for the transcription to read the last loud frame, flushing the capture ONCE', async () => {
    const s = await session();
    s.frames(0.5, 2);
    s.words('tu penses quoi de la pluie ?', { heardTo: 0.4, coveredTo: 0.512 });
    s.frames(0.5, 1);            // loud until 768 ms, not read yet
    s.frames(0, 3);              // 1 536 ms: the pause has flushed for its pass (§12.10)
    const beforeTheEnd = s.flush.mock.calls.length;
    s.frames(0, 4);              // 2 560 ms: past the 900 ms of a question, still unread
    expect(stopped()).toBe(false);
    expect(s.flush).toHaveBeenCalledTimes(beforeTheEnd + 1);
    s.words('tu penses quoi de la pluie ?', { coveredTo: 1.024 }); // the silence after it, read
    s.frames(0, 1);
    expect(stopped()).toBe(true);
    await s.settle();
    expect(listenLine()).not.toContain('closed without coverage');
  });

  it('a transcription that never reads it: the end comes after the grace, and the journal says how much was missing', async () => {
    const s = await session();
    s.frames(0.5, 2);
    s.words('tu penses quoi de la pluie ?', { heardTo: 0.4, coveredTo: 0.512 });
    s.frames(0.5, 1);            // loud until 768 ms
    s.frames(0, 11);             // 3 584 ms: 2 816 ms after it, inside 900 + 2 000
    expect(stopped()).toBe(false);
    s.frames(0, 1);              // 3 840 ms
    expect(stopped()).toBe(true);
    await s.settle();
    expect(listenLine()).toContain('closed without coverage, short by 4096 samples');
  });

  it('🚨 a broken pause is measured on the counted silence, not on the microphone clock', async () => {
    const s = await session();
    s.words('je me demandais');
    s.frames(0.5, 3);            // loud until 768 ms
    s.frames(0, 3);              // 1 536 ms
    s.words('je me demandais si tu', { heardTo: 1.0, coveredTo: 1.536 }); // counted silence restarts at 1 000 ms
    s.frames(0.5, 1);            // 1 792 ms: voice again, 792 ms after the counted silence began
    s.words('je me demandais si tu aimes', { heardTo: 1.792, coveredTo: 1.792 });
    s.frames(0, 9);
    expect(stopped()).toBe(true);
    await s.settle();
    expect(listenLine()).toContain("pauses broken: 792 ms after 'open'");
  });

  it('a pause the counted silence keeps under 600 ms is not a broken pause, however long the mic heard nothing', async () => {
    const s = await session();
    s.words('je me demandais');
    s.frames(0.5, 3);            // loud until 768 ms
    s.frames(0, 3);              // 1 536 ms
    s.words('je me demandais si tu', { heardTo: 1.2, coveredTo: 1.536 }); // counted silence restarts at 1 200 ms
    s.frames(0.5, 1);            // 1 792 ms: 592 ms counted, 1 024 ms on the mic
    s.words('je me demandais si tu aimes', { heardTo: 1.792, coveredTo: 1.792 });
    s.frames(0, 9);
    expect(stopped()).toBe(true);
    await s.settle();
    expect(listenLine()).not.toContain('pauses broken');
  });

  it('🚨 every [listen] note stays under the 400 characters main keeps, in the longest turn there is', async () => {
    // Main keeps the first 400 characters of a note (logHandlers NOTE_MAX): one
    // line carrying every block lost the silence pass's verdict on 15/10.
    vi.mocked(window.mnemo.stt.streamPeek).mockResolvedValue({ success: true, held: true, text: 'je me demandais', ms: 99999 });
    vi.mocked(window.mnemo.stt.streamStop).mockResolvedValue({
      success: true, text: 'je me demandais', final: 'tail', ms: 99999,
      tail: 'Sous-titrage Société Radio-Canada Sous-titrage Société Radio-Canada',
    });
    try {
      const s = await session();
      s.words('je me demandais');
      s.frames(0.5, 3);
      for (let k = 1; k <= 8; k++) {            // eight pauses, each broken and logged
        s.frames(0, 3);
        await s.settle();
        s.frames(0.5, 1);
        s.words(`je me demandais ${'encore '.repeat(k)}`.trim(), { heardTo: s.at() * 0.256 - 0.1, coveredTo: s.at() * 0.256, stepMs: 99999 });
      }
      s.frames(0, 12);
      expect(stopped()).toBe(true);
      await s.settle();
      const notes = vi.mocked(window.mnemo.logs.note).mock.calls.map(c => String(c[0])).filter(l => l.startsWith('[listen] ') && !l.startsWith('[listen] engine='));
      expect(notes.map(n => n.split(':')[0])).toEqual(['[listen] end of speech → text', '[listen] pauses broken', '[listen] dated', '[listen] silence pass']);
      expect(notes.join(' · ')).toContain('a phantom after it ignored');
      for (const n of notes) expect(n.length, n).toBeLessThan(400);
    } finally {
      vi.mocked(window.mnemo.stt.streamPeek).mockResolvedValue({ success: true, held: false, skipped: 'cpu' });
    }
  });
});

describe('isPhantomName: her name alone on a silent mic', () => {
  it('is the name alone, whatever its marks, while the mic heard no voice', () => {
    for (const heard of ['Irina', 'Irina.', '¡Irina!', 'irina?', ' IRINA ', 'Irina. Irina.', 'Irina, Irina, Irina']) {
      expect(isPhantomName(heard, 'Irina', 0), heard).toBe(true);
    }
  });

  it('is never more than the name, never after a voice, never without a name', () => {
    expect(isPhantomName('Irina', 'Irina', 256)).toBe(false);
    expect(isPhantomName('Irina, ¿qué tengo el lunes?', 'Irina', 0)).toBe(false);
    expect(isPhantomName('Irina. Irinas.', 'Irina', 0)).toBe(false);
    expect(isPhantomName('Hola', 'Irina', 0)).toBe(false);
    expect(isPhantomName('', 'Irina', 0)).toBe(false);
    expect(isPhantomName('…', 'Irina', 0)).toBe(false);
    expect(isPhantomName('Irina', '', 0)).toBe(false);
    expect(isPhantomName('Irina', undefined, 0)).toBe(false);
  });
});

/**
 * Field 2026-12-11: after each of her own questions the orb listened again,
 * the microphone stayed under the speech gate, and Whisper wrote « Irina »
 * twelve times in three minutes. Each one went through as a sentence and was
 * answered aloud, to nobody.
 */
describe('useConversationListen — her name written on a silent mic (field 2026-12-11)', () => {
  const GPU_MODEL = 'faster-whisper-medium';
  const FRAME_MS = 256;

  beforeEach(() => {
    localStorage.setItem('mnemo:stt_model', GPU_MODEL);
    vi.mocked(window.mnemo.stt.status).mockResolvedValue({
      success: true,
      data: { cloudReady: false, cloudProvider: '', localReady: true, gpuEngineReady: true, gpuDevice: '', gpuHasNvidia: true, gpuCudaLibs: true },
    });
    vi.mocked(window.mnemo.stt.streamStop).mockResolvedValue({ success: true, text: 'Irina' });
    vi.mocked(window.mnemo.logs.note).mockClear();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  });

  afterEach(() => {
    vi.useRealTimers();
    localStorage.removeItem('mnemo:stt_model');
    vi.mocked(window.mnemo.stt.onStreamPartial).mockReset();
    vi.mocked(window.mnemo.stt.onStreamPartial).mockReturnValue(() => {});
    vi.mocked(window.mnemo.stt.streamStop).mockResolvedValue({ success: true, text: '' });
  });

  /** A streamed listen that knows her name, with its result, error and speech-end spies. */
  async function session(name: string | undefined) {
    let onRms!: (rms: number) => void;
    let partial: ((p: { committed: string; partial: string }) => void) | null = null;
    vi.mocked(window.mnemo.stt.onStreamPartial).mockImplementation((cb) => { partial = cb as typeof partial; return () => {}; });
    vi.mocked(pcmCaptureModule.startPcmCapture).mockImplementation(async (_onChunk, _ms, rms) => {
      onRms = rms as (r: number) => void;
      return { stop: vi.fn().mockResolvedValue(undefined) } as unknown as Awaited<ReturnType<typeof pcmCaptureModule.startPcmCapture>>;
    });
    const onResult = vi.fn();
    const onError = vi.fn();
    const ended = vi.fn();
    const { result } = renderHook(() => useConversationListen());
    await act(async () => {
      await result.current.start('es', onResult, onError, ended, vi.fn(), false, undefined, undefined, '¿Algo más?', name);
    });
    return {
      onResult, onError, ended,
      words: (text: string) => partial!({ committed: '', partial: text }),
      frames: (rms: number, n: number) => { for (let i = 0; i < n; i++) { vi.advanceTimersByTime(FRAME_MS); onRms(rms); } },
      settle: async () => { await act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); }); },
    };
  }

  it('🚨 the name alone on room noise is no sentence: the listen ends as no-speech, unanswered', async () => {
    const s = await session('Irina');
    s.frames(0.003, 2);          // room noise, under the speech gate
    s.words('Irina');            // Whisper writes her name on the silence
    s.frames(0.003, 4);
    s.words('Irina. Irina.');    // the longer silence grows it (cleanTranscript folds the copy): still the phantom, journaled once
    s.frames(0.003, 26);         // 8.2 s in all: past the no-speech wait
    await s.settle();
    expect(s.ended).not.toHaveBeenCalled();
    expect(s.onResult).not.toHaveBeenCalled();
    expect(s.onError).toHaveBeenCalledWith('no-speech', { peakRms: 0.003, stalled: false });
    const notes = vi.mocked(window.mnemo.logs.note).mock.calls.map(c => String(c[0]));
    expect(notes.filter(n => n.includes("the name's phantom"))).toHaveLength(1);
  });

  it('a listen that was not told her name keeps the old rule: words are speech', async () => {
    const s = await session(undefined);
    s.frames(0.003, 2);
    s.words('Irina');
    s.frames(0.003, 9);          // 2.3 s after the word: the open sentence ends
    await s.settle();
    expect(s.onResult).toHaveBeenCalledWith('Irina', null);
  });

  it('her name said aloud still goes through, even said too briefly for the voice gate alone', async () => {
    const s = await session('Irina');
    s.frames(0.5, 1);            // one loud frame: 256 ms, under the 280 ms the gate needs on its own
    s.words('Irina');
    s.frames(0, 9);
    await s.settle();
    expect(s.onResult).toHaveBeenCalledWith('Irina', null);
  });

  it('a quiet sentence that carries more than the name still counts (field 2026-10-04)', async () => {
    vi.mocked(window.mnemo.stt.streamStop).mockResolvedValue({ success: true, text: 'Irina, ¿qué tengo el lunes?' });
    const s = await session('Irina');
    s.words('Irina, ¿qué tengo el lunes?');
    s.frames(0.003, 9);
    await s.settle();
    expect(s.onResult).toHaveBeenCalledWith('Irina, ¿qué tengo el lunes?', null);
  });
});
