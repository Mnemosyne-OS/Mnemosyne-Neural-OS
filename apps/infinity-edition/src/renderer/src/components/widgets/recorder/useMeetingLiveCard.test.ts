// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The live card follows what main pushes (doc 154 lot 9): published at each
 * push, retired when the view ends, read once at mount, and the cards the
 * cockpit restored for recordings no longer live leave.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useMeetingLiveCard, type LiveCardDeps } from './useMeetingLiveCard';

const t = (k: string) => k;
function state(sessionId: string): MeetingLiveState {
  return {
    sessionId, phase: 'live', pause: null, reason: null, error: null, modelId: 'm', device: 'cpu',
    startedAt: '2026-10-14T10:00:00.000Z', lines: [], pending: [], lagMs: 0, behind: false, skippedMs: 0, topics: [],
  };
}

let push: ((s: MeetingLiveState | null) => void) | null = null;
const off = vi.fn();
function deps() {
  const d: LiveCardDeps = { publish: vi.fn(), retire: vi.fn(), retireStale: vi.fn() };
  return { d, load: async () => d };
}

beforeEach(() => {
  vi.clearAllMocks();
  push = null;
  vi.mocked(window.mnemo.recorder.onLive).mockImplementation((cb) => { push = cb; return off; });
});

describe('useMeetingLiveCard', () => {
  it('publishes at each push and retires the card when the view ends', async () => {
    const { d, load } = deps();
    renderHook(() => useMeetingLiveCard({ enabled: true, t, deps: load }));
    push!(state('s1'));
    await waitFor(() => expect(d.publish).toHaveBeenCalledTimes(1));
    push!(state('s1'));
    await waitFor(() => expect(d.publish).toHaveBeenCalledTimes(2));
    push!(null);
    await waitFor(() => expect(d.retire).toHaveBeenCalledWith('s1'));
  });

  it('retires the previous recording\'s card when another one goes live', async () => {
    const { d, load } = deps();
    renderHook(() => useMeetingLiveCard({ enabled: true, t, deps: load }));
    push!(state('s1'));
    push!(state('s2'));
    await waitFor(() => expect(d.retire).toHaveBeenCalledWith('s1'));
    expect(d.publish).toHaveBeenLastCalledWith(expect.objectContaining({ sessionId: 's2' }), t);
  });

  it('reads the live view once at mount (a window reloaded mid-meeting), and retires stale restored cards', async () => {
    vi.mocked(window.mnemo.recorder.list).mockResolvedValueOnce({
      success: true,
      data: { sessions: [], active: null, transcribing: null, readiness: { engineReady: true, models: [] }, live: state('s9'), batches: [], batchesUnreadable: false, queue: null },
    });
    const { d, load } = deps();
    renderHook(() => useMeetingLiveCard({ enabled: true, t, deps: load }));
    await waitFor(() => expect(d.publish).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 's9' }), t));
    expect(d.retireStale).toHaveBeenCalledWith('s9');
  });

  it('a mount-time read older than a push is dropped: it never brings back a view that ended', async () => {
    let answer!: (v: Awaited<ReturnType<typeof window.mnemo.recorder.list>>) => void;
    vi.mocked(window.mnemo.recorder.list).mockReturnValueOnce(new Promise((r) => { answer = r; }));
    const { d, load } = deps();
    renderHook(() => useMeetingLiveCard({ enabled: true, t, deps: load }));
    push!(null);
    answer({ success: true, data: { sessions: [], active: null, transcribing: null, readiness: { engineReady: true, models: [] }, live: state('s9'), batches: [], batchesUnreadable: false, queue: null } });
    await new Promise((r) => setTimeout(r, 20));
    expect(d.publish).not.toHaveBeenCalled();
  });

  it('a refused list read retires nothing: only an answer may say a card is stale', async () => {
    vi.mocked(window.mnemo.recorder.list).mockResolvedValueOnce({ success: false, error: 'BOOM' });
    const { d, load } = deps();
    renderHook(() => useMeetingLiveCard({ enabled: true, t, deps: load }));
    await new Promise((r) => setTimeout(r, 20));
    expect(d.retireStale).not.toHaveBeenCalled();
  });

  it('does nothing on a secondary window, and unsubscribes on unmount', async () => {
    const { d, load } = deps();
    renderHook(() => useMeetingLiveCard({ enabled: false, t, deps: load }));
    expect(window.mnemo.recorder.onLive).not.toHaveBeenCalled();
    const h = renderHook(() => useMeetingLiveCard({ enabled: true, t, deps: load }));
    h.unmount();
    expect(off).toHaveBeenCalled();
    expect(d.publish).not.toHaveBeenCalled();
  });
});
