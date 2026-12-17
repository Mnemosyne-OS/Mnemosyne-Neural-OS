// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * dualCapture.test — the two streams must not outlive a setup that fails.
 *
 * Both `getUserMedia` and `getDisplayMedia` open LIVE hardware before the Web
 * Audio graph is even built. If building that graph throws (an AudioContext
 * that refuses to construct, a MediaStreamSource that rejects a stream), the
 * exception must not leave a live microphone — and a live loopback tap — with
 * nobody holding a reference to stop them. That is exactly the "worst thing
 * this feature could do" the module header warns about; this file reaches it
 * from setup instead of from an unmounted component, which is the one path
 * `useRecorder.test.ts`/`RecorderWidget.test.tsx` cannot exercise (they mock
 * this whole module out).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../chat/micDevice', () => ({
  micConstraints: () => ({ audio: true }),
  // The registry is exercised in micDevice.test.ts; here it would only stand
  // between this test and the fake stream it already installs.
  openMic: () => navigator.mediaDevices.getUserMedia({ audio: true }),
}));

const tapStream = vi.fn();
const createPcmContext = vi.fn();
vi.mock('../chat/pcmCapture', () => ({
  createPcmContext: (...a: unknown[]) => createPcmContext(...a),
  tapStream: (...a: unknown[]) => tapStream(...a),
}));

import { startDualCapture, floatToInt16 } from './dualCapture';

/** A MediaStream whose tracks report whether anyone stopped them. */
function fakeStream(kind: 'audio' | 'video' = 'audio') {
  const track = { stop: vi.fn(), kind };
  const stream = {
    getTracks: () => [track],
    getAudioTracks: () => (kind === 'audio' ? [track] : []),
    getVideoTracks: () => (kind === 'video' ? [track] : []),
    removeTrack: vi.fn(),
  } as unknown as MediaStream;
  return { stream, track };
}

const getUserMedia = vi.fn();
const getDisplayMedia = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia, getDisplayMedia },
  });
  createPcmContext.mockReturnValue({ close: vi.fn().mockResolvedValue(undefined) });
  tapStream.mockReturnValue({ stop: vi.fn() });
});

describe('floatToInt16', () => {
  it('clamps rather than wrapping a loopback peak into full-scale noise', () => {
    const out = floatToInt16(new Float32Array([1.5, -1.5, 0.5, 0]));
    expect(out[0]).toBe(0x7fff);
    expect(out[1]).toBe(-0x8000);
    expect(out[3]).toBe(0);
  });
});

describe('startDualCapture — setup failure must not leak a live stream', () => {
  it('stops the microphone and the loopback stream when building the graph throws', async () => {
    const mic = fakeStream('audio');
    const sys = fakeStream('audio');
    getUserMedia.mockResolvedValue(mic.stream);
    getDisplayMedia.mockResolvedValue(sys.stream);
    createPcmContext.mockImplementation(() => { throw new Error('AudioContext refused'); });

    await expect(startDualCapture({ wantSystemAudio: true, onChunk: vi.fn() }))
      .rejects.toThrow('AudioContext refused');

    expect(mic.track.stop).toHaveBeenCalled();
    expect(sys.track.stop).toHaveBeenCalled();
  });

  it('closes the AudioContext AND stops the already-opened tap when the SECOND tap throws', async () => {
    const mic = fakeStream('audio');
    const sys = fakeStream('audio');
    getUserMedia.mockResolvedValue(mic.stream);
    getDisplayMedia.mockResolvedValue(sys.stream);
    const meTap = { stop: vi.fn() };
    tapStream
      .mockImplementationOnce(() => meTap)
      .mockImplementationOnce(() => { throw new Error('createMediaStreamSource refused'); });
    const close = vi.fn().mockResolvedValue(undefined);
    createPcmContext.mockReturnValue({ close });

    await expect(startDualCapture({ wantSystemAudio: true, onChunk: vi.fn() }))
      .rejects.toThrow('createMediaStreamSource refused');

    // The tap opened for 'me' before 'them' threw must not be left running.
    expect(meTap.stop).toHaveBeenCalled();
    expect(mic.track.stop).toHaveBeenCalled();
    expect(sys.track.stop).toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
  });

  it('does not try to close a context that was never created', async () => {
    const mic = fakeStream('audio');
    getUserMedia.mockResolvedValue(mic.stream);
    createPcmContext.mockImplementation(() => { throw new Error('no AudioContext at all'); });

    // wantSystemAudio false: only the microphone is live when this throws.
    await expect(startDualCapture({ wantSystemAudio: false, onChunk: vi.fn() }))
      .rejects.toThrow('no AudioContext at all');
    expect(mic.track.stop).toHaveBeenCalled();
  });
});

describe('startDualCapture — the ordinary path', () => {
  it('reports systemAudio true once the loopback stream is obtained', async () => {
    const mic = fakeStream('audio');
    const sys = fakeStream('audio');
    getUserMedia.mockResolvedValue(mic.stream);
    getDisplayMedia.mockResolvedValue(sys.stream);

    const cap = await startDualCapture({ wantSystemAudio: true, onChunk: vi.fn() });
    expect(cap.systemAudio).toBe(true);
    expect(cap.systemAudioFailure).toBeUndefined();

    await cap.stop();
    expect(mic.track.stop).toHaveBeenCalled();
    expect(sys.track.stop).toHaveBeenCalled();
  });

  it('records microphone-only, with a reason, on a machine with no getDisplayMedia at all', async () => {
    const mic = fakeStream('audio');
    getUserMedia.mockResolvedValue(mic.stream);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia }, // no getDisplayMedia
    });

    const cap = await startDualCapture({ wantSystemAudio: true, onChunk: vi.fn() });
    expect(cap.systemAudio).toBe(false);
    expect(cap.systemAudioFailure).toBe('unsupported');
  });

  it('stop() is idempotent — the button and an unmount can both reach it', async () => {
    const mic = fakeStream('audio');
    getUserMedia.mockResolvedValue(mic.stream);
    const close = vi.fn().mockResolvedValue(undefined);
    createPcmContext.mockReturnValue({ close });

    const cap = await startDualCapture({ wantSystemAudio: false, onChunk: vi.fn() });
    await cap.stop();
    await cap.stop();
    expect(close).toHaveBeenCalledTimes(1);
    expect(mic.track.stop).toHaveBeenCalledTimes(1);
  });
});
