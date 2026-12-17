// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useMicRecorder — had zero coverage despite carrying the exact race-condition
 * risk this repo has caught elsewhere in a mic hook: jsdom has no getUserMedia/
 * MediaRecorder at all, so every browser API this hook touches is faked below
 * (same pattern as useConversationListen.test.ts).
 *
 * Covers the two races start() used to lose:
 *   - a second start() firing while the first is still awaiting getUserMedia
 *     (`if (recorderRef.current) return true;` only catches an ALREADY-open
 *     recorder, not one still being requested — both calls used to pass it and
 *     open two mic streams, the second silently orphaning the first);
 *   - stop()/cancel()/unmount landing during that same window, which used to be
 *     ignored because cleanup() only tears down refs that are already set.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useMicRecorder } from './useMicRecorder';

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
  vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
  return { track, getUserMedia, stream };
}

beforeEach(() => { FakeMediaRecorder.instances = []; });
afterEach(() => { vi.unstubAllGlobals(); });

describe('happy path', () => {
  it('start() opens the mic and records; stop() releases it and returns the blob', async () => {
    const { track } = installFakeMediaApis();
    const { result } = renderHook(() => useMicRecorder());

    let ok: boolean | undefined;
    await act(async () => { ok = await result.current.start(); });
    expect(ok).toBe(true);
    expect(result.current.recording).toBe(true);

    let blob: Blob | null | undefined;
    await act(async () => { blob = await result.current.stop(); });
    expect(blob).not.toBeNull();
    expect(track.stop).toHaveBeenCalled();
    expect(result.current.recording).toBe(false);
  });

  it('cancel() stops and releases without resolving a blob', async () => {
    const { track } = installFakeMediaApis();
    const { result } = renderHook(() => useMicRecorder());
    await act(async () => { await result.current.start(); });
    act(() => { result.current.cancel(); });
    expect(track.stop).toHaveBeenCalled();
    expect(result.current.recording).toBe(false);
  });

  it('a getUserMedia rejection reports no recording and opens nothing', async () => {
    const getUserMedia = vi.fn().mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
    const { result } = renderHook(() => useMicRecorder());
    let ok: boolean | undefined;
    await act(async () => { ok = await result.current.start(); });
    expect(ok).toBe(false);
    expect(result.current.recording).toBe(false);
    expect(FakeMediaRecorder.instances.length).toBe(0);
  });
});

describe('🚨 a second start() firing while the first is still awaiting getUserMedia', () => {
  it('does not open a second mic stream — the second call is refused', async () => {
    const track1 = { stop: vi.fn() };
    const stream1 = { getTracks: () => [track1] } as unknown as MediaStream;
    let resolveFirst!: (s: MediaStream) => void;
    const getUserMedia = vi.fn()
      .mockReturnValueOnce(new Promise<MediaStream>((res) => { resolveFirst = res; }));
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder);

    const { result } = renderHook(() => useMicRecorder());

    let firstOk!: Promise<boolean>;
    act(() => { firstOk = result.current.start(); });
    // Second call while the first is still pending — must not call getUserMedia again.
    let secondOk: boolean | undefined;
    await act(async () => { secondOk = await result.current.start(); });

    expect(secondOk, 'a concurrent start() opened a second stream instead of being refused').toBe(false);
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    await act(async () => { resolveFirst(stream1); await firstOk; });
    expect(result.current.recording).toBe(true);
    expect(FakeMediaRecorder.instances.length).toBe(1);
  });
});

describe('🚨 stop()/cancel() called WHILE the mic prompt is still pending must not leave the mic open', () => {
  it('stop() during the pending getUserMedia releases the stream once it arrives', async () => {
    const track = { stop: vi.fn() };
    const stream = { getTracks: () => [track] } as unknown as MediaStream;
    let resolveGetUserMedia!: (s: MediaStream) => void;
    const getUserMedia = vi.fn().mockReturnValue(new Promise<MediaStream>((res) => { resolveGetUserMedia = res; }));
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder);

    const { result } = renderHook(() => useMicRecorder());
    let startPromise!: Promise<boolean>;
    act(() => { startPromise = result.current.start(); });
    let stopPromise!: Promise<Blob | null>;
    act(() => { stopPromise = result.current.stop(); });

    // stop() had nothing to release yet (no recorder exists) — resolves null immediately.
    await expect(stopPromise).resolves.toBeNull();

    // NOW the permission prompt resolves, well after the caller moved on.
    let started: boolean | undefined;
    await act(async () => { resolveGetUserMedia(stream); started = await startPromise; });

    expect(started, 'start() reported success after the caller already stopped').toBe(false);
    expect(track.stop, 'the mic granted after stop() was never released').toHaveBeenCalled();
    expect(FakeMediaRecorder.instances.length, 'a recorder was created after stop() fired').toBe(0);
    expect(result.current.recording).toBe(false);
  });

  it('unmounting while getUserMedia is pending releases the stream once it arrives', async () => {
    const track = { stop: vi.fn() };
    const stream = { getTracks: () => [track] } as unknown as MediaStream;
    let resolveGetUserMedia!: (s: MediaStream) => void;
    const getUserMedia = vi.fn().mockReturnValue(new Promise<MediaStream>((res) => { resolveGetUserMedia = res; }));
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder);

    const { result, unmount } = renderHook(() => useMicRecorder());
    let startPromise!: Promise<boolean>;
    act(() => { startPromise = result.current.start(); });
    unmount();

    let started: boolean | undefined;
    await act(async () => { resolveGetUserMedia(stream); started = await startPromise; });

    expect(started).toBe(false);
    expect(track.stop, 'the mic granted after unmount was never released').toHaveBeenCalled();
    expect(FakeMediaRecorder.instances.length).toBe(0);
  });
});
