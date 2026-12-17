// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useBargeIn — a monitor that opens a raw microphone stream while the
 * assistant is speaking (to catch "talk over me"). jsdom has no Web Audio or
 * getUserMedia at all, so every browser API it touches is faked here; what is
 * under test is OUR bookkeeping — does `stop()` actually release the mic and
 * the audio graph, does a denied prompt leave the hook armable again, and does
 * sustained loud audio fire the callback and self-stop.
 *
 * This hook has never had a test: a leaked stream here is a live microphone
 * with no on-screen indication anything is still listening.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useBargeIn } from './useBargeIn';

type Frame = (ts: number) => void;

function installFakeMediaApis(sampleValue: () => number) {
  const track = { stop: vi.fn() };
  const stream = { getTracks: () => [track] } as unknown as MediaStream;
  const getUserMedia = vi.fn().mockResolvedValue(stream);
  Object.defineProperty(navigator, 'mediaDevices', {
    value: { getUserMedia },
    configurable: true,
  });

  const ctxClose = vi.fn().mockResolvedValue(undefined);
  class FakeAnalyser {
    fftSize = 1024;
    getByteTimeDomainData(arr: Uint8Array) { arr.fill(sampleValue()); }
  }
  class FakeAudioContext {
    close = ctxClose;
    createAnalyser() { return new FakeAnalyser(); }
    createMediaStreamSource() { return { connect: vi.fn() }; }
  }
  vi.stubGlobal('AudioContext', FakeAudioContext);

  const frames: Frame[] = [];
  vi.stubGlobal('requestAnimationFrame', (cb: Frame) => { frames.push(cb); return frames.length; });
  const cancelAnimationFrame = vi.fn();
  vi.stubGlobal('cancelAnimationFrame', cancelAnimationFrame);

  return { track, getUserMedia, ctxClose, frames, cancelAnimationFrame };
}

describe('useBargeIn — cleanup', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('stop() after start() releases the mic track and closes the audio context', async () => {
    const { track, ctxClose, cancelAnimationFrame } = installFakeMediaApis(() => 128); // silence
    const { result } = renderHook(() => useBargeIn());

    await act(async () => { await result.current.start(vi.fn()); });
    act(() => { result.current.stop(); });

    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(ctxClose).toHaveBeenCalledTimes(1);
    expect(cancelAnimationFrame).toHaveBeenCalled();
  });

  it('a denied prompt never opens a stream and leaves the monitor armable again', async () => {
    const getUserMedia = vi.fn().mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });
    vi.stubGlobal('requestAnimationFrame', vi.fn());
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    const { result } = renderHook(() => useBargeIn());
    const onBargeIn = vi.fn();
    const onFailure = vi.fn();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await act(async () => { await result.current.start(onBargeIn, onFailure); });
    expect(onBargeIn).not.toHaveBeenCalled();
    // 🚨 Said, never swallowed: the switch is on and the monitor is not listening.
    expect(onFailure).toHaveBeenCalledWith('MIC_REFUSED');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();

    // A second start() must actually try again — a denial must not leave the
    // hook thinking it is still "armed" forever (onRef stuck true).
    await act(async () => { await result.current.start(onBargeIn); });
    expect(getUserMedia).toHaveBeenCalledTimes(2);
  });

  it('a second start() while already armed does not open a second stream', async () => {
    const { getUserMedia } = installFakeMediaApis(() => 128);
    const { result } = renderHook(() => useBargeIn());

    // Fire both without awaiting the first — the guard is checked synchronously.
    let p1: Promise<void>, p2: Promise<void>;
    act(() => {
      p1 = result.current.start(vi.fn());
      p2 = result.current.start(vi.fn());
    });
    await act(async () => { await Promise.all([p1, p2]); });

    expect(getUserMedia).toHaveBeenCalledTimes(1);
    act(() => { result.current.stop(); });
  });

  it('sustained loud audio fires onBargeIn once and releases the mic itself', async () => {
    let loud = false;
    const { track, frames } = installFakeMediaApis(() => (loud ? 200 : 128)); // 200 → rms well above threshold
    vi.useFakeTimers();

    const { result } = renderHook(() => useBargeIn());
    const onBargeIn = vi.fn();
    await act(async () => { await result.current.start(onBargeIn); });

    // First frame establishes the clock; go loud and keep feeding frames past
    // the sustain window (650ms) in small steps so the decay never wins.
    frames.shift()?.(0);
    loud = true;
    for (let i = 0; i < 8; i++) {
      vi.advanceTimersByTime(100);
      const next = frames.shift();
      next?.(0);
    }

    expect(onBargeIn).toHaveBeenCalledTimes(1);
    // The monitor stops itself the instant it fires — the mic must not stay open.
    expect(track.stop).toHaveBeenCalled();
  });

  it('quiet audio never fires the callback', async () => {
    const { track } = installFakeMediaApis(() => 128); // constant silence
    const { result, unmount } = renderHook(() => useBargeIn());
    const onBargeIn = vi.fn();
    await act(async () => { await result.current.start(onBargeIn); });

    expect(onBargeIn).not.toHaveBeenCalled();
    act(() => { result.current.stop(); });
    expect(track.stop).toHaveBeenCalled();
    unmount();
  });

  it('an audio graph that fails after the stream opened releases the mic and names the failure', async () => {
    const { track } = installFakeMediaApis(() => 128);
    vi.stubGlobal('AudioContext', class { constructor() { throw new Error('no audio device'); } });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { result } = renderHook(() => useBargeIn());
    const onFailure = vi.fn();

    await act(async () => { await result.current.start(vi.fn(), onFailure); });

    // The stream opened: leaving it would keep the mic light on with nothing reading it.
    expect(track.stop).toHaveBeenCalled();
    expect(onFailure).toHaveBeenCalledWith('MIC_FAILED');
    warn.mockRestore();
  });

  it('a failure that lands after stop() is logged, never reported to a session that ended', async () => {
    let reject!: (err: unknown) => void;
    const getUserMedia = vi.fn().mockReturnValue(new Promise((_res, rej) => { reject = rej; }));
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });
    vi.stubGlobal('requestAnimationFrame', vi.fn());
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { result } = renderHook(() => useBargeIn());
    const onFailure = vi.fn();

    let pending!: Promise<void>;
    act(() => { pending = result.current.start(vi.fn(), onFailure); });
    act(() => { result.current.stop(); });
    await act(async () => { reject(new DOMException('busy', 'NotReadableError')); await pending; });

    expect(onFailure).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
