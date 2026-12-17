// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useRecorder.test — the capture must not outlive an unmounted widget, even
 * when it resolves AFTER the cleanup effect already ran with nothing to stop.
 *
 * `RecorderWidget.test.tsx` proves the ordinary "stop the graph on unmount"
 * path: capture already sits in `captureRef.current`, unmount stops it. It
 * cannot reach the window this file exists for — `getUserMedia` /
 * `getDisplayMedia` can sit open for as long as an OS permission prompt takes
 * to answer, and the widget can close in that window, before the ref is ever
 * assigned. A live microphone with no window showing it, and no code path
 * left to release it, is exactly the failure doc 112 names as the worst thing
 * this feature could do.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useRecorder } from './useRecorder';

const capture = { stop: vi.fn(async () => {}) };
interface FakeCapture {
  systemAudio: boolean;
  systemAudioFailure?: 'unsupported' | 'denied' | 'no-audio-track';
  stop: () => Promise<void>;
}
const startDualCapture = vi.fn(
  async (_o: unknown): Promise<FakeCapture> => ({ systemAudio: false, stop: capture.stop }),
);
vi.mock('./dualCapture', () => ({
  startDualCapture: (o: unknown) => startDualCapture(o),
}));

type RecorderChannel = 'capabilities' | 'start' | 'chunk' | 'stop' | 'list' | 'delete' | 'reveal';
const api = () => window.mnemo.recorder as unknown as Record<RecorderChannel, ReturnType<typeof vi.fn>>;

beforeEach(() => {
  vi.clearAllMocks();
  capture.stop.mockClear();
  startDualCapture.mockResolvedValue({ systemAudio: false, stop: capture.stop });
  api().capabilities.mockResolvedValue({
    success: true,
    data: { systemAudio: false, systemAudioReason: 'unsupported-platform', platform: 'linux', dir: '/tmp/rec' },
  });
  api().list.mockResolvedValue({ success: true, data: { sessions: [], active: null } });
  api().start.mockResolvedValue({ success: true, data: { id: 'aaaaaa', dir: '/tmp/rec/x', startedAt: new Date().toISOString() } });
  api().stop.mockResolvedValue({ success: true, data: {} });
});

describe('REC declares the appointment on at that moment (doc 153 §5)', () => {
  it('passes meetingNow from a READ agenda to recorder.start, and nothing when the agenda is not read', async () => {
    const { resetAgendaStore, loadAgenda } = await import('../agenda/agendaStore');
    resetAgendaStore();
    const { result, unmount } = renderHook(() => useRecorder());
    await waitFor(() => expect(api().capabilities).toHaveBeenCalled());
    await act(async () => { await result.current.start(); });
    expect(api().start.mock.calls[0]?.[1]).toBeUndefined();
    await act(async () => { await result.current.stop(); });

    const now = Date.now();
    vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' } as never);
    vi.mocked(window.mnemo.dialog.readFile).mockResolvedValue({ success: true, content: JSON.stringify({ events: [
      { id: 'ev1', title: 'Point équipe', startAt: now - 60_000, endAt: now + 3_600_000, sourceId: 'google:primary:abc' },
    ] }) } as never);
    await loadAgenda();
    await act(async () => { await result.current.start(); });
    expect(api().start.mock.calls.at(-1)?.[1]).toEqual({ eventId: 'ev1', title: 'Point équipe', sourceId: 'google:primary:abc' });
    unmount();
    resetAgendaStore();
  });
});

describe('a widget that closes while main is still arming the session', () => {
  it('closes the session main just started instead of leaving it running with nobody watching', async () => {
    let resolveStart!: (v: unknown) => void;
    api().start.mockReturnValue(new Promise((r) => { resolveStart = r; }));

    const { result, unmount } = renderHook(() => useRecorder());
    await waitFor(() => expect(api().capabilities).toHaveBeenCalled());

    act(() => { void result.current.start(); });
    await waitFor(() => expect(api().start).toHaveBeenCalled());

    // The widget is gone before main has even answered.
    unmount();

    await act(async () => {
      resolveStart({ success: true, data: { id: 'bbbbbb', dir: '/tmp/rec/y', startedAt: new Date().toISOString() } });
    });
    await waitFor(() => expect(api().stop).toHaveBeenCalled());

    // The mic/loopback graph must never have been opened for a window that no
    // longer exists.
    expect(startDualCapture).not.toHaveBeenCalled();
  });
});

describe('a widget that closes while the mic/loopback permission prompt is pending', () => {
  it('stops the capture that resolves AFTER the cleanup effect already ran and found nothing', async () => {
    let resolveCapture!: (v: FakeCapture) => void;
    startDualCapture.mockReturnValue(new Promise<FakeCapture>((r) => { resolveCapture = r; }));

    const { result, unmount } = renderHook(() => useRecorder());
    await waitFor(() => expect(api().capabilities).toHaveBeenCalled());

    act(() => { void result.current.start(); });
    await waitFor(() => expect(startDualCapture).toHaveBeenCalled());

    // The OS permission prompt is still open; the widget closes underneath it.
    // At this instant `captureRef.current` is still null, so the unmount
    // cleanup effect finds nothing to stop.
    unmount();

    await act(async () => {
      resolveCapture({ systemAudio: false, stop: capture.stop });
    });

    // This is the ONLY code path left that can release the stream — the
    // cleanup effect already ran and had nothing in the ref.
    await waitFor(() => expect(capture.stop).toHaveBeenCalled());
    await waitFor(() => expect(api().stop).toHaveBeenCalled());
  });
});

describe('the ordinary case — capture assigned before the widget closes', () => {
  it('does NOT stop a capture the component is still using', async () => {
    // Guards against a fix that is too eager: once the ref is assigned and
    // the widget is still mounted, nothing here should touch it early.
    const { result } = renderHook(() => useRecorder());
    await waitFor(() => expect(api().capabilities).toHaveBeenCalled());

    await act(async () => { await result.current.start(); });

    expect(startDualCapture).toHaveBeenCalledTimes(1);
    expect(capture.stop).not.toHaveBeenCalled();
    expect(api().stop).not.toHaveBeenCalled();
  });
});

describe('« Arrêter » (field 2026-10-23: the ring kept turning and the journal said nothing)', () => {
  const rec = () => window.mnemo.recorder as unknown as Record<'cancelTranscribe' | 'list', ReturnType<typeof vi.fn>>;

  it('writes the press and main\'s answer to the app journal', async () => {
    rec().cancelTranscribe.mockResolvedValue({ success: true, data: { stopped: true } });
    const { result, unmount } = renderHook(() => useRecorder());
    await waitFor(() => expect(api().capabilities).toHaveBeenCalled());
    await act(async () => { await result.current.cancelTranscribe(); });
    const notes = vi.mocked(window.mnemo.logs.note).mock.calls.map(c => c[0]);
    expect(notes).toContain('[RECORDER] stop pressed');
    expect(notes).toContain('[RECORDER] stop answered: stopped=true');
    unmount();
  });

  it('🎭 main holds no job: the screen showing one is read again instead of left turning', async () => {
    rec().cancelTranscribe.mockResolvedValue({ success: true, data: { stopped: false } });
    const { result, unmount } = renderHook(() => useRecorder());
    await waitFor(() => expect(rec().list).toHaveBeenCalled());
    const before = rec().list.mock.calls.length;
    await act(async () => { await result.current.cancelTranscribe(); });
    expect(rec().list.mock.calls.length).toBeGreaterThan(before);
    unmount();
  });

  it('a stop main really took re-reads nothing: the event carries the end', async () => {
    rec().cancelTranscribe.mockResolvedValue({ success: true, data: { stopped: true } });
    const { result, unmount } = renderHook(() => useRecorder());
    await waitFor(() => expect(rec().list).toHaveBeenCalled());
    const before = rec().list.mock.calls.length;
    await act(async () => { await result.current.cancelTranscribe(); });
    expect(rec().list.mock.calls.length).toBe(before);
    unmount();
  });
});
