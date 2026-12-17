// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest';
import { takeGuardPhoto, PHOTO_MS, type PhotoDeps } from './guardPhoto';

function fakeStream() {
  const track = { readyState: 'live', stop: vi.fn() };
  return { stream: { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream, track };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('takeGuardPhoto', () => {
  it('names a refused camera', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const deps: PhotoDeps = {
      sharedStream: () => null,
      openCamera: () => Promise.reject(Object.assign(new Error('x'), { name: 'NotAllowedError' })),
      wait: async () => {},
    };
    expect(await takeGuardPhoto(deps)).toEqual({ ok: false, error: 'CAMERA_REFUSED' });
  });

  it('the camera Sentinel opened is closed even when the frame fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const own = fakeStream();
    const deps: PhotoDeps = { sharedStream: () => null, openCamera: async () => own.stream, wait: async () => {} };
    const r = await takeGuardPhoto(deps); // jsdom has no video frames
    expect(r.ok).toBe(false);
    expect(own.track.stop).toHaveBeenCalled();
  });

  it('the gesture engine\'s stream is used and left running', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const shared = fakeStream();
    const openCamera = vi.fn();
    await takeGuardPhoto({ sharedStream: () => shared.stream, openCamera, wait: async () => {} });
    expect(openCamera).not.toHaveBeenCalled();
    expect(shared.track.stop).not.toHaveBeenCalled();
  });

  it('a camera that never answers ends in TIMEOUT, and a late stream is stopped', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const late = fakeStream();
    let deliver: (s: MediaStream) => void = () => {};
    const deps: PhotoDeps = {
      sharedStream: () => null,
      openCamera: () => new Promise(res => { deliver = res; }),
      wait: async () => {},
    };
    const p = takeGuardPhoto(deps);
    await vi.advanceTimersByTimeAsync(PHOTO_MS + 1);
    expect(await p).toEqual({ ok: false, error: 'TIMEOUT' });
    deliver(late.stream);
    await vi.advanceTimersByTimeAsync(0);
    expect(late.track.stop).toHaveBeenCalled();
  });
});
