// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * Verification probe (doc 152 §3.3): « le levier "couper
 * tous les micros" ... désarme avec la cause micro coupé ».
 *
 * `cutAllMics()` calls `track.stop()` in the SAME page. Per spec, `ended` does
 * not fire on a same-realm `stop()`; what the Guard sees is the processor's
 * readable closing (`done: true`). This probe plays exactly that and asks
 * whether `onEnded` is reported.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';

const openMic = vi.fn();
vi.mock('../../components/widgets/chat/micDevice', () => ({
  openMic: (...a: unknown[]) => openMic(...a),
  readMicDeviceId: () => '',
}));

import { startGuardCapture } from './guardCapture';

function fakeTrack() {
  const listeners = new Map<string, Set<() => void>>();
  const track = {
    label: 'Fake mic',
    readyState: 'live' as 'live' | 'ended',
    kind: 'audio',
    stop: vi.fn(() => { track.readyState = 'ended'; track.onStop?.(); }),
    onStop: null as null | (() => void),
    addEventListener: (ev: string, cb: () => void) => { (listeners.get(ev) ?? listeners.set(ev, new Set()).get(ev)!).add(cb); },
    removeEventListener: (ev: string, cb: () => void) => { listeners.get(ev)?.delete(cb); },
  };
  return track;
}

afterEach(() => {
  vi.unstubAllGlobals();
  openMic.mockReset();
});

describe('probe: the title-bar mic cut reaches the Guard', () => {
  it('a track stopped from the same page (cutAllMics) ends the readable; does the session learn it?', async () => {
    const track = fakeTrack();
    const stream = { getAudioTracks: () => [track], getTracks: () => [track] };
    openMic.mockResolvedValue(stream);

    // A processor whose readable closes when the track is stopped (what Chromium does).
    let closeReadable: () => void = () => {};
    class FakeProcessor {
      readable: ReadableStream<unknown>;
      constructor(_init: { track: unknown }) {
        this.readable = new ReadableStream({
          start(controller) { closeReadable = () => controller.close(); },
        });
      }
    }
    vi.stubGlobal('MediaStreamTrackProcessor', FakeProcessor);
    track.onStop = () => closeReadable();

    const onEnded = vi.fn();
    const cap = await startGuardCapture({ onSamples: () => {}, onEnded });
    expect(cap.deviceLabel).toBe('Fake mic');

    // The title-bar lever: stop() with NO 'ended' event dispatched.
    track.stop();
    await new Promise(r => setTimeout(r, 20));

    expect(onEnded).toHaveBeenCalledTimes(1);
  });
});
