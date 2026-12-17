// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useRecorder.music.test — the hook in music mode (doc 249 §6).
 *
 * The two capture graphs are mocked: jsdom has no Web Audio, and what is
 * pinned here is the ORDER and the WIRING, which is where this mode can go
 * wrong without any unit noticing:
 *  - main is told first (that call arms the gate), with the mode;
 *  - the microphone graph is never opened;
 *  - a refused loopback closes the session main just armed, at once;
 *  - every chunk carries the format the capture measured;
 *  - the list is split, so no transcription surface is handed a music take.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useRecorder } from './useRecorder';

const dualStop = vi.fn(async () => {});
const startDualCapture = vi.fn(async (_o: unknown) => ({ systemAudio: false, stop: dualStop }));
vi.mock('./dualCapture', () => ({ startDualCapture: (o: unknown) => startDualCapture(o) }));

interface MusicOpts {
  onChunk: (pcm: Int16Array, format: { sampleRate: number; channels: number }) => void;
  onLevel?: (rms: number) => void;
}
type MusicStart = { capture: { format: { sampleRate: number; channels: number }; stop: () => Promise<void> } }
  | { failure: 'unsupported' | 'denied' | 'no-audio-track' };
const musicStop = vi.fn(async () => {});
const FORMAT = { sampleRate: 48_000, channels: 2 };
let musicOpts: MusicOpts | null = null;
const startMusicCapture = vi.fn(async (o: MusicOpts): Promise<MusicStart> => {
  musicOpts = o;
  return { capture: { format: FORMAT, stop: musicStop } };
});
vi.mock('./musicCapture', () => ({ startMusicCapture: (o: MusicOpts) => startMusicCapture(o) }));

type RecorderChannel = 'capabilities' | 'start' | 'chunk' | 'stop' | 'list';
const api = () => window.mnemo.recorder as unknown as Record<RecorderChannel, ReturnType<typeof vi.fn>>;

const TALK = {
  id: 'talk01', kind: 'conversation' as const, startedAt: '2026-11-19T09:00:00.000Z', endedAt: '2026-11-19T09:30:00.000Z',
  systemAudio: true, dir: 'C:/rec/talk', tracks: { me: { file: 'me.wav', bytes: 1, durationMs: 1000 } },
};
const OLD = {
  // A session listed by a main that knows no kind: a conversation.
  id: 'old001', startedAt: '2026-09-06T12:00:00.000Z', endedAt: '2026-09-06T12:01:00.000Z',
  systemAudio: false, dir: 'C:/rec/old', tracks: { me: { file: 'me.wav', bytes: 1, durationMs: 1000 } },
};
const TAKE = {
  id: 'beat01', kind: 'music' as const, sampleRate: 48_000, channels: 2,
  startedAt: '2026-11-19T10:00:00.000Z', endedAt: '2026-11-19T10:00:30.000Z',
  systemAudio: true, dir: 'C:/rec/beat', tracks: { mix: { file: 'mix.wav', bytes: 5_760_044, durationMs: 30_000 } },
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  musicOpts = null;
  startMusicCapture.mockImplementation(async (o: MusicOpts) => {
    musicOpts = o;
    return { capture: { format: FORMAT, stop: musicStop } };
  });
  api().capabilities.mockResolvedValue({ success: true, data: { systemAudio: true, platform: 'win32', dir: 'C:/rec' } });
  api().list.mockResolvedValue({ success: true, data: { sessions: [], active: null } });
  api().start.mockResolvedValue({ success: true, data: { id: 'aaaaaa', dir: 'C:/rec/x', startedAt: new Date().toISOString() } });
  api().stop.mockResolvedValue({ success: true, data: {} });
  api().chunk.mockResolvedValue({ success: true });
});

/** The hook mounted, its capabilities read, in music mode. */
async function inMusicMode() {
  const hook = renderHook(() => useRecorder());
  await waitFor(() => expect(hook.result.current.caps).not.toBeNull());
  act(() => { hook.result.current.setMode('music'); });
  expect(hook.result.current.mode).toBe('music');
  return hook;
}

describe('the mode', () => {
  it('is a conversation until somebody chooses otherwise', async () => {
    const { result, unmount } = renderHook(() => useRecorder());
    expect(result.current.mode).toBe('conversation');
    await waitFor(() => expect(result.current.caps).not.toBeNull());
    unmount();
  });

  it('is NOT remembered: the next window opens on a conversation, where the red button opens the microphone', async () => {
    const first = await inMusicMode();
    first.unmount();
    const second = renderHook(() => useRecorder());
    expect(second.result.current.mode).toBe('conversation');
    second.unmount();
  });

  it('does not change under a recording in flight', async () => {
    const { result, unmount } = await inMusicMode();
    await act(async () => { await result.current.start(); });
    act(() => { result.current.setMode('conversation'); });
    expect(result.current.mode).toBe('music');
    expect(result.current.activeKind).toBe('music');
    unmount();
  });
});

describe('starting a music take', () => {
  it('tells main FIRST, with the mode, then opens the music graph and never the microphone', async () => {
    const order: string[] = [];
    api().start.mockImplementation(async () => {
      order.push('main');
      return { success: true, data: { id: 'aaaaaa', dir: 'C:/rec/x', startedAt: '2026-11-19T10:00:00.000Z' } };
    });
    startMusicCapture.mockImplementation(async (o: MusicOpts) => {
      order.push('graph');
      musicOpts = o;
      return { capture: { format: FORMAT, stop: musicStop } };
    });
    const { result, unmount } = await inMusicMode();
    await act(async () => { await result.current.start(); });

    // `recorder.start` is what arms the loopback gate: the graph's request is
    // refused until it has answered.
    expect(order).toEqual(['main', 'graph']);
    expect(api().start).toHaveBeenCalledWith(true, undefined, 'music');
    // 🚨 The conversation graph is the one that opens a microphone.
    expect(startDualCapture).not.toHaveBeenCalled();
    expect(result.current.active).toEqual({ id: 'aaaaaa', startedAt: '2026-11-19T10:00:00.000Z' });
    expect(result.current.activeKind).toBe('music');
    expect(result.current.musicFormat).toEqual(FORMAT);
    unmount();
  });

  it('takes no appointment with it, whatever the agenda holds', async () => {
    const { result, unmount } = await inMusicMode();
    await act(async () => { await result.current.start(); });
    expect(api().start.mock.calls[0]?.[1]).toBeUndefined();
    unmount();
  });

  it('a meeting card that asks to record ITS appointment gets a conversation, even in music mode', async () => {
    const { result, unmount } = await inMusicMode();
    const meeting = { eventId: 'ev1', title: 'Point équipe' };
    await act(async () => { await result.current.start(meeting); });
    expect(startMusicCapture).not.toHaveBeenCalled();
    expect(startDualCapture).toHaveBeenCalledTimes(1);
    expect(api().start).toHaveBeenCalledWith(true, meeting);
    expect(result.current.activeKind).toBe('conversation');
    // The tile follows, so the window lists the conversations when this one stops.
    expect(result.current.mode).toBe('conversation');
    unmount();
  });

  it('sends every chunk on `mix` with the format the capture measured', async () => {
    const { result, unmount } = await inMusicMode();
    await act(async () => { await result.current.start(); });
    expect(result.current.systemAudioLive).toBe(false);          // opened, nothing arrived yet
    expect(result.current.systemAudioSilent).toBe(true);

    const pcm = new Int16Array([1, -1, 2, -2]);
    await act(async () => { musicOpts!.onChunk(pcm, FORMAT); });
    expect(api().chunk).toHaveBeenCalledTimes(1);
    const [track, buffer, format] = api().chunk.mock.calls[0] as [string, ArrayBuffer, typeof FORMAT];
    expect(track).toBe('mix');
    expect(Array.from(new Int16Array(buffer))).toEqual([1, -1, 2, -2]);
    expect(format).toEqual(FORMAT);
    // A chunk arrived: the stream delivers.
    expect(result.current.systemAudioLive).toBe(true);
    expect(result.current.systemAudioSilent).toBe(false);
    unmount();
  });

  it('says once that the disk refused a chunk, and not for ordinary teardown', async () => {
    const { result, unmount } = await inMusicMode();
    await act(async () => { await result.current.start(); });
    api().chunk.mockResolvedValue({ success: false, error: 'NOT_RECORDING' });
    await act(async () => { musicOpts!.onChunk(new Int16Array(4), FORMAT); });
    expect(result.current.error).toBeNull();
    api().chunk.mockResolvedValue({ success: false, error: 'FORMAT_CHANGED' });
    await act(async () => { musicOpts!.onChunk(new Int16Array(4), FORMAT); });
    await waitFor(() => expect(result.current.error).toBe('FORMAT_CHANGED'));
    unmount();
  });

  it('shows a refusal of main as it came, and opens no graph', async () => {
    api().start.mockResolvedValue({ success: false, error: 'SYSTEM_AUDIO_UNSUPPORTED' });
    const { result, unmount } = await inMusicMode();
    await act(async () => { await result.current.start(); });
    expect(result.current.error).toBe('SYSTEM_AUDIO_UNSUPPORTED');
    expect(startMusicCapture).not.toHaveBeenCalled();
    expect(result.current.active).toBeNull();
    unmount();
  });
});

describe('a refused loopback in music mode', () => {
  for (const failure of ['denied', 'no-audio-track', 'unsupported'] as const) {
    it(`${failure}: closes the session main just armed, records nothing, and says which refusal`, async () => {
      startMusicCapture.mockResolvedValue({ failure });
      // What main answers for a take that never got a sample.
      api().stop.mockResolvedValue({ success: false, error: 'NO_SOUND_CAPTURED' });
      const { result, unmount } = await inMusicMode();
      await act(async () => { await result.current.start(); });

      // 🚨 The gate was armed by the start: it must not stay armed over nothing.
      expect(api().stop).toHaveBeenCalledTimes(1);
      expect(result.current.active).toBeNull();
      expect(result.current.musicFailure).toBe(failure);
      // The refusal is the news, not the empty stop that follows from it.
      expect(result.current.error).toBeNull();
      // 🚨 And nothing fell back on the microphone.
      expect(startDualCapture).not.toHaveBeenCalled();
      unmount();
    });
  }

  it('is forgotten when another mode is chosen', async () => {
    startMusicCapture.mockResolvedValue({ failure: 'denied' });
    const { result, unmount } = await inMusicMode();
    await act(async () => { await result.current.start(); });
    expect(result.current.musicFailure).toBe('denied');
    act(() => { result.current.setMode('conversation'); });
    expect(result.current.musicFailure).toBeNull();
    unmount();
  });

  it('a graph that cannot be built closes the session too, and is said', async () => {
    startMusicCapture.mockRejectedValue(new Error('AudioContext refused'));
    const { result, unmount } = await inMusicMode();
    await act(async () => { await result.current.start(); });
    expect(api().stop).toHaveBeenCalledTimes(1);
    expect(result.current.error).toBe('AudioContext refused');
    expect(result.current.active).toBeNull();
    unmount();
  });
});

describe('stopping a music take', () => {
  it('takes the graph down BEFORE main finalizes the file', async () => {
    const order: string[] = [];
    musicStop.mockImplementation(async () => { order.push('graph'); });
    api().stop.mockImplementation(async () => { order.push('main'); return { success: true, data: {} }; });
    const { result, unmount } = await inMusicMode();
    await act(async () => { await result.current.start(); });
    await act(async () => { await result.current.stop(); });
    expect(order).toEqual(['graph', 'main']);
    expect(result.current.active).toBeNull();
    expect(result.current.activeKind).toBeNull();
    expect(result.current.musicFormat).toBeNull();
    unmount();
  });

  it('a take with no sound is said as that, never as a recorder error', async () => {
    const { result, unmount } = await inMusicMode();
    await act(async () => { await result.current.start(); });
    api().stop.mockResolvedValue({ success: false, error: 'NO_SOUND_CAPTURED' });
    await act(async () => { await result.current.stop(); });
    expect(result.current.musicNothingCaptured).toBe(true);
    expect(result.current.error).toBeNull();
    // The next start begins clean.
    api().stop.mockResolvedValue({ success: true, data: {} });
    await act(async () => { await result.current.start(); });
    expect(result.current.musicNothingCaptured).toBe(false);
    unmount();
  });

  it('any other failure of the stop is still an error', async () => {
    const { result, unmount } = await inMusicMode();
    await act(async () => { await result.current.start(); });
    api().stop.mockResolvedValue({ success: false, error: 'ENOSPC' });
    await act(async () => { await result.current.stop(); });
    expect(result.current.error).toBe('ENOSPC');
    expect(result.current.musicNothingCaptured).toBe(false);
    unmount();
  });

  it('a window that closes mid-take stops the graph, then tells main', async () => {
    const { result, unmount } = await inMusicMode();
    await act(async () => { await result.current.start(); });
    unmount();
    await waitFor(() => expect(musicStop).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(api().stop).toHaveBeenCalledTimes(1));
  });

  it('a window that closes while the loopback request is pending releases what arrives after', async () => {
    let resolve!: (v: MusicStart) => void;
    startMusicCapture.mockReturnValue(new Promise<MusicStart>((r) => { resolve = r; }));
    const { result, unmount } = await inMusicMode();
    act(() => { void result.current.start(); });
    await waitFor(() => expect(startMusicCapture).toHaveBeenCalled());
    unmount();
    await act(async () => { resolve({ capture: { format: FORMAT, stop: musicStop } }); });
    await waitFor(() => expect(musicStop).toHaveBeenCalled());
    await waitFor(() => expect(api().stop).toHaveBeenCalled());
  });
});

describe('the list is split in two', () => {
  it('conversations in `sessions`, takes in `musicTakes`, and never the other way', async () => {
    api().list.mockResolvedValue({ success: true, data: { sessions: [TAKE, TALK, OLD], active: null } });
    const { result, unmount } = renderHook(() => useRecorder());
    await waitFor(() => expect(result.current.listState).toBe('ready'));
    // 🚨 What every transcription surface reads: no music take in it.
    expect(result.current.sessions.map(s => s.id)).toEqual(['talk01', 'old001']);
    expect(result.current.musicTakes.map(s => s.id)).toEqual(['beat01']);
    unmount();
  });

  it('a take whose kind did not come is still kept out, by its mix track', async () => {
    const { kind: _kind, ...kindless } = TAKE;
    api().list.mockResolvedValue({ success: true, data: { sessions: [kindless, TALK], active: null } });
    const { result, unmount } = renderHook(() => useRecorder());
    await waitFor(() => expect(result.current.listState).toBe('ready'));
    expect(result.current.sessions.map(s => s.id)).toEqual(['talk01']);
    expect(result.current.musicTakes.map(s => s.id)).toEqual(['beat01']);
    unmount();
  });

  it('reads what the recording in flight is, for a window that mounted midway', async () => {
    api().list.mockResolvedValue({
      success: true,
      data: { sessions: [], active: { id: 'beat02', dir: 'C:/rec/b', startedAt: '2026-11-19T11:00:00.000Z', systemAudio: true, kind: 'music' } },
    });
    const { result, unmount } = renderHook(() => useRecorder());
    await waitFor(() => expect(result.current.active?.id).toBe('beat02'));
    expect(result.current.activeKind).toBe('music');
    // An older main says no kind: a conversation.
    api().list.mockResolvedValue({
      success: true,
      data: { sessions: [], active: { id: 'talk02', dir: 'C:/rec/t', startedAt: '2026-11-19T11:00:00.000Z', systemAudio: false } },
    });
    await act(async () => { await result.current.refresh(); });
    expect(result.current.activeKind).toBe('conversation');
    unmount();
  });
});

describe('a conversation is started exactly as before', () => {
  it('calls recorder.start with two arguments and recorder.chunk with two', async () => {
    let dualOpts: { onChunk: (track: 'me' | 'them', pcm: Int16Array) => void } | null = null;
    startDualCapture.mockImplementation(async (o: unknown) => {
      dualOpts = o as typeof dualOpts;
      return { systemAudio: false, stop: dualStop };
    });
    const { result, unmount } = renderHook(() => useRecorder());
    await waitFor(() => expect(result.current.caps).not.toBeNull());
    await act(async () => { await result.current.start(); });
    // No third argument: main reads an absent mode as a conversation.
    expect(api().start.mock.calls[0]).toHaveLength(2);
    expect(startMusicCapture).not.toHaveBeenCalled();
    await act(async () => { dualOpts!.onChunk('me', new Int16Array(2)); });
    expect(api().chunk.mock.calls[0]).toHaveLength(2);
    expect(api().chunk.mock.calls[0]?.[0]).toBe('me');
    unmount();
  });
});
