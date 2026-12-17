// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The install progress must outlive the card that started it.
 *
 * Reported by the founder mid-install: leave the Voice settings page, come back,
 * and XTTS offered to download a torch wheel that was already 13% in — while the
 * app header, which reads a global activity bus, kept showing the real progress.
 * The subscription used to be created inside the async download call, so it
 * belonged to one mount instead of to the session.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import {
  useLocalTtsInstall, beginLocalTtsInstall, endLocalTtsInstall,
  getLocalTtsInstall, resetLocalTtsInstalls,
} from './localTtsInstalls';

const onLocalProgress = window.mnemo.tts.onLocalProgress as unknown as ReturnType<typeof vi.fn>;
const localJobs = window.mnemo.tts.localJobs as unknown as ReturnType<typeof vi.fn>;

/** Push one main-side progress event through whatever the store subscribed with. */
function emit(engine: string, data: unknown) {
  for (const [cb] of onLocalProgress.mock.calls) {
    (cb as (e: { engine: string; data: unknown }) => void)({ engine, data });
  }
}

describe('localTtsInstalls', () => {
  beforeEach(() => {
    resetLocalTtsInstalls();
    onLocalProgress.mockClear();
    localJobs.mockReset().mockResolvedValue({ success: true, data: { jobs: [] } });
  });

  it('THE regression — a remounted card sees the install already running', () => {
    const first = renderHook(() => useLocalTtsInstall());
    act(() => { beginLocalTtsInstall('xtts'); });
    act(() => { emit('xtts', { progress: 13.4, stage: 'torch · 71 MB / 2.3 GB' }); });
    expect(first.result.current).toEqual({ engine: 'xtts', pct: 13, stage: 'torch · 71 MB / 2.3 GB' });

    first.unmount();                                   // user leaves the Voice page
    act(() => { emit('xtts', { progress: 21, stage: 'torch' }); });  // main keeps going

    const second = renderHook(() => useLocalTtsInstall());  // …and comes back
    expect(second.result.current).toEqual({ engine: 'xtts', pct: 21, stage: 'torch' });
  });

  it('subscribes once for the whole session, not once per mount', () => {
    renderHook(() => useLocalTtsInstall()).unmount();
    renderHook(() => useLocalTtsInstall()).unmount();
    renderHook(() => useLocalTtsInstall());
    expect(onLocalProgress).toHaveBeenCalledTimes(1);
  });

  it('shows 0% from the click, before main has said anything', () => {
    const { result } = renderHook(() => useLocalTtsInstall());
    act(() => { beginLocalTtsInstall('xtts'); });
    expect(result.current).toEqual({ engine: 'xtts', pct: 0 });
  });

  it('clears when the install settles, even if the card is long gone', () => {
    const { result, unmount } = renderHook(() => useLocalTtsInstall());
    act(() => { beginLocalTtsInstall('xtts'); });
    unmount();
    endLocalTtsInstall('xtts');            // the async call outlives the mount
    expect(getLocalTtsInstall()).toBeNull();
    const back = renderHook(() => useLocalTtsInstall());
    expect(back.result.current).toBeNull();
    expect(result.current).not.toBeNull(); // the dead mount is simply not updated
  });

  it('a stale end for another engine does not wipe the running one', () => {
    act(() => { beginLocalTtsInstall('xtts'); });
    endLocalTtsInstall('piper');
    expect(getLocalTtsInstall()).toMatchObject({ engine: 'xtts' });
  });

  it('ignores a single Piper VOICE download — that is its own job in main', () => {
    const { result } = renderHook(() => useLocalTtsInstall());
    act(() => { emit('piper', { voiceId: 'fr_FR-gilles-low', progress: 42 }); });
    expect(result.current).toBeNull();
  });

  it('ignores the warming stage, which carries no progress', () => {
    const { result } = renderHook(() => useLocalTtsInstall());
    act(() => { emit('xtts', { stage: 'warming' }); });
    expect(result.current).toBeNull();
  });

  /**
   * The reload case. A pushed event the window was not alive for is gone
   * forever, so main — the only thing that outlived the reload — is asked.
   */
  describe('seeding from main after a renderer reload', () => {
    it('picks up an install that started before this window existed', async () => {
      localJobs.mockResolvedValue({
        success: true,
        data: { jobs: [{ key: 'xtts', label: 'XTTS-v2', pct: 51.4, stage: 'torch · 1.2 GB / 2.3 GB' }] },
      });
      const { result } = renderHook(() => useLocalTtsInstall());
      await waitFor(() =>
        expect(result.current).toEqual({ engine: 'xtts', pct: 51, stage: 'torch · 1.2 GB / 2.3 GB' }));
    });

    it('never overwrites a live event with the older snapshot', async () => {
      let answer: (v: unknown) => void = () => {};
      localJobs.mockReturnValue(new Promise((r) => { answer = r; }));
      const { result } = renderHook(() => useLocalTtsInstall());

      act(() => { emit('xtts', { progress: 60, stage: 'coqui' }); });   // arrives first
      act(() => { answer({ success: true, data: { jobs: [{ key: 'xtts', label: 'XTTS-v2', pct: 13 }] } }); });

      await waitFor(() => expect(localJobs).toHaveBeenCalled());
      expect(result.current).toEqual({ engine: 'xtts', pct: 60, stage: 'coqui' });
    });

    it('does not seed from a single Piper voice download', async () => {
      localJobs.mockResolvedValue({
        success: true,
        data: { jobs: [{ key: 'piper-voice:fr_FR-gilles-low', label: 'Piper · …', pct: 40 }] },
      });
      const { result } = renderHook(() => useLocalTtsInstall());
      await waitFor(() => expect(localJobs).toHaveBeenCalled());
      expect(result.current).toBeNull();
    });

    it('survives main answering nothing at all', async () => {
      localJobs.mockRejectedValue(new Error('no bridge'));
      const { result } = renderHook(() => useLocalTtsInstall());
      await waitFor(() => expect(localJobs).toHaveBeenCalled());
      expect(result.current).toBeNull();
    });
  });
});
