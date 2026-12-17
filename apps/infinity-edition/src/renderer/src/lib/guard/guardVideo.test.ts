// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Sentinel's eyes (doc 152 §21.5), what jsdom can hold: the camera it opened
 * is closed, the gesture engine's is left running, the photos use the open
 * stream, and a clip never grows past its limit unannounced. No real camera,
 * no real MediaRecorder: the frames themselves are guardMotion's tests.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const gesture: { stream: MediaStream | null } = vi.hoisted(() => ({ stream: null }));
vi.mock('../../components/canvas/gesture/gestureDebugStatus', () => ({ getGestureDebugStream: () => gesture.stream }));

import { startVideoWatch, sentinelStream, MAX_CLIP_BYTES } from './guardVideo';
import { sharedPhotoStream } from './guardPhoto';

function fakeStream() {
  const track = { readyState: 'live', stop: vi.fn(() => { track.readyState = 'ended'; }), addEventListener: vi.fn(), removeEventListener: vi.fn() };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream;
  return { stream, track };
}

beforeEach(() => {
  gesture.stream = null;
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Sentinel's eyes", () => {
  it('the camera it opened is closed at the stop; meanwhile the photos are taken on it (M102, M104)', async () => {
    const own = fakeStream();
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn(async () => own.stream) } });
    const w = await startVideoWatch({ sensitivity: 'medium', onFrame: () => {} });
    expect(sentinelStream()).toBe(own.stream);
    expect(sharedPhotoStream()).toBe(own.stream);
    w.stop();
    expect(own.track.stop).toHaveBeenCalled();
    expect(sentinelStream()).toBeNull();
  });

  it("the gesture engine's webcam is read and left running", async () => {
    const shared = fakeStream();
    gesture.stream = shared.stream;
    const getUserMedia = vi.fn();
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    const w = await startVideoWatch({ sensitivity: 'medium', onFrame: () => {} });
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(sharedPhotoStream()).toBe(shared.stream);
    w.stop();
    expect(shared.track.stop).not.toHaveBeenCalled();
  });

  it('a clip stops at its limit, said, and keeps what came before it (M103)', async () => {
    vi.useFakeTimers();
    const own = fakeStream();
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn(async () => own.stream) } });
    vi.stubGlobal('MediaStream', class { constructor(readonly tracks: unknown[]) {} });
    const recorders: { stop: ReturnType<typeof vi.fn>; state: string; ondataavailable: ((e: { data: { size: number } }) => void) | null; onstop: (() => void) | null }[] = [];
    vi.stubGlobal('MediaRecorder', Object.assign(class {
      state = 'inactive';
      ondataavailable: ((e: { data: { size: number } }) => void) | null = null;
      onstop: (() => void) | null = null;
      stop = vi.fn(() => { this.state = 'inactive'; this.onstop?.(); });
      constructor() { recorders.push(this as never); }
      start() { this.state = 'recording'; }
    }, { isTypeSupported: (t: string) => t === 'video/mp4;codecs=avc1' }));
    const w = await startVideoWatch({ sensitivity: 'medium', onFrame: () => {} });
    const clip = w.recordClip(30_000);
    await Promise.resolve();
    const rec = recorders[0]!;
    rec.ondataavailable?.({ data: { size: MAX_CLIP_BYTES - 10 } });
    expect(rec.stop).not.toHaveBeenCalled();
    rec.ondataavailable?.({ data: { size: 100 } });
    expect(rec.stop).toHaveBeenCalled();
    w.finishClip();
    await vi.advanceTimersByTimeAsync(10);
    const got = await clip;
    expect(got?.mime).toBe('video/mp4');
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('the limit'));
    w.stop();
    vi.useRealTimers();
  });

  it('a camera that refuses is named, never a watch on nothing', async () => {
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn(async () => { throw Object.assign(new Error('x'), { name: 'NotAllowedError' }); }) } });
    await expect(startVideoWatch({ sensitivity: 'medium', onFrame: () => {} })).rejects.toMatchObject({ code: 'CAMERA_REFUSED' });
    expect(sentinelStream()).toBeNull();
  });
});
