// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RecorderWidget.music.test — the SEAM of the music mode (doc 249 §6).
 *
 * Each piece has its own suite (the hook, the card, the list of takes). What
 * is walked here is the window as a person uses it: choose the tile, see what
 * the machine can do, record, stop, find the take in the list with its length
 * and its format, and find NO way from there to a transcription.
 *
 * The two audio graphs are mocked: jsdom has no Web Audio.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor, act, fireEvent } from '@testing-library/react';
import type { ReactNode } from 'react';

vi.mock('./WidgetShell', () => ({
  default: ({ children, title, onClose }: { children: ReactNode; title: string; onClose: () => void }) => (
    <div data-testid="shell" data-title={title}>
      <button type="button" data-testid="shell-close" onClick={onClose}>x</button>
      {children}
    </div>
  ),
}));

const dualStop = vi.fn(async () => {});
const startDualCapture = vi.fn(async (_o: unknown) => ({ systemAudio: true, stop: dualStop }));
vi.mock('./recorder/dualCapture', () => ({ startDualCapture: (o: unknown) => startDualCapture(o) }));

interface MusicOpts { onChunk: (pcm: Int16Array, format: { sampleRate: number; channels: number }) => void }
type MusicStart = { capture: { format: { sampleRate: number; channels: number }; stop: () => Promise<void> } }
  | { failure: 'unsupported' | 'denied' | 'no-audio-track' };
const FORMAT = { sampleRate: 48_000, channels: 2 };
const musicStop = vi.fn(async () => {});
let musicOpts: MusicOpts | null = null;
const startMusicCapture = vi.fn(async (o: MusicOpts): Promise<MusicStart> => {
  musicOpts = o;
  return { capture: { format: FORMAT, stop: musicStop } };
});
vi.mock('./recorder/musicCapture', () => ({ startMusicCapture: (o: MusicOpts) => startMusicCapture(o) }));

import RecorderWidget from './RecorderWidget';

const props = {
  id: 'recorder' as never, initialX: 0, initialY: 0, zIndex: 1,
  canvasRef: { current: null }, others: [],
  onFocus: vi.fn(), onClose: vi.fn(), onDragEnd: vi.fn(), onResizeEnd: vi.fn(), onGuide: vi.fn(),
};

type RecorderChannel = 'capabilities' | 'start' | 'chunk' | 'stop' | 'list' | 'delete' | 'reveal' | 'transcribe' | 'queueStart' | 'excerpt';
const api = () => window.mnemo.recorder as unknown as Record<RecorderChannel, ReturnType<typeof vi.fn>>;

const TAKE = {
  id: 'beat01', kind: 'music', sampleRate: 48_000, channels: 2,
  startedAt: '2026-11-19T10:00:00.000Z', endedAt: '2026-11-19T10:01:30.000Z', systemAudio: true,
  tracks: { mix: { file: 'mix.wav', bytes: 17_280_044, durationMs: 90_000 } }, dir: 'C:/rec/beat',
};
const TALK = {
  id: 'talk01', kind: 'conversation', startedAt: '2026-11-19T09:00:00.000Z', endedAt: '2026-11-19T09:30:00.000Z',
  systemAudio: true, dir: 'C:/rec/talk', label: 'Point équipe',
  tracks: { me: { file: 'me.wav', bytes: 57_600_044, durationMs: 1_800_000 }, them: { file: 'them.wav', bytes: 57_600_044, durationMs: 1_800_000 } },
};
const listOf = (sessions: unknown[], active: unknown = null) => ({
  success: true,
  data: { sessions, active, transcribing: null, readiness: { engineReady: true, models: ['faster-whisper-medium'] }, live: null, batches: [], batchesUnreadable: false, queue: null },
});

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  localStorage.clear();
  musicOpts = null;
  startMusicCapture.mockImplementation(async (o: MusicOpts) => {
    musicOpts = o;
    return { capture: { format: FORMAT, stop: musicStop } };
  });
  api().capabilities.mockResolvedValue({ success: true, data: { systemAudio: true, platform: 'win32', dir: 'C:/rec' } });
  api().list.mockResolvedValue(listOf([]));
  api().start.mockResolvedValue({ success: true, data: { id: 'aaaaaa', dir: 'C:/rec/x', startedAt: new Date().toISOString() } });
  api().stop.mockResolvedValue({ success: true, data: {} });
  api().chunk.mockResolvedValue({ success: true });
});

/** The window open, the music tile chosen. */
async function openInMusicMode() {
  render(<RecorderWidget {...props} />);
  const tile = await screen.findByTestId('mode-music');
  await act(async () => { fireEvent.click(tile); });
  await waitFor(() => expect(screen.getByTestId('mode-music').getAttribute('aria-checked')).toBe('true'));
}
const line = () => screen.getByTestId('system-audio-line').textContent ?? '';

describe('choosing the mode', () => {
  it('opens on the conversation mode, with its library', async () => {
    render(<RecorderWidget {...props} />);
    expect((await screen.findByTestId('mode-conversation')).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('import-zone')).toBeTruthy();
    expect(screen.queryByTestId('music-takes')).toBeNull();
  });

  it('the music tile swaps the library for the list of takes', async () => {
    await openInMusicMode();
    expect(screen.getByTestId('music-takes')).toBeTruthy();
    // The library, its import zone and its import note are for conversations.
    expect(screen.queryByTestId('import-zone')).toBeNull();
    expect(screen.queryByTestId('import-note')).toBeNull();
    // And back.
    await act(async () => { fireEvent.click(screen.getByTestId('mode-conversation')); });
    expect(screen.getByTestId('import-zone')).toBeTruthy();
    expect(screen.queryByTestId('music-takes')).toBeNull();
  });
});

describe('what the window says of this machine, in music mode', () => {
  it('asking: the probe is in flight, and nothing is called impossible', async () => {
    let resolve!: (v: unknown) => void;
    api().capabilities.mockReturnValue(new Promise((r) => { resolve = r; }));
    await openInMusicMode();
    expect(line()).toMatch(/checking/i);
    expect(line()).not.toMatch(/cannot/i);
    expect((screen.getByTestId('recorder-toggle') as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { resolve({ success: true, data: { systemAudio: true, platform: 'win32', dir: 'C:/rec' } }); });
    await waitFor(() => expect((screen.getByTestId('recorder-toggle') as HTMLButtonElement).disabled).toBe(false));
  });

  it('cannot: says why, and the button is off', async () => {
    api().capabilities.mockResolvedValue({
      success: true, data: { systemAudio: false, systemAudioReason: 'unsupported-platform', platform: 'freebsd', dir: '/rec' },
    });
    await openInMusicMode();
    await waitFor(() => expect(line()).toMatch(/cannot share its audio output/i));
    // 🎭 Not the conversation's sentence: no microphone is recorded in this mode.
    expect(line()).not.toMatch(/microphone/i);
    expect((screen.getByTestId('recorder-toggle') as HTMLButtonElement).disabled).toBe(true);
  });

  it('cannot, on an old Mac: the sentence it can act on', async () => {
    api().capabilities.mockResolvedValue({
      success: true, data: { systemAudio: false, systemAudioReason: 'needs-macos-13', platform: 'darwin', dir: '/rec' },
    });
    await openInMusicMode();
    await waitFor(() => expect(line()).toMatch(/macOS 13 or later/i));
    expect(line()).not.toMatch(/microphone/i);
  });

  it('ready: says what the mode records', async () => {
    await openInMusicMode();
    await waitFor(() => expect(line()).toMatch(/computer's sound only/i));
    expect(screen.queryByTestId('headset-notice')).toBeNull();
    expect(screen.getByTestId('consent-notice')).toBeTruthy();
  });
});

describe('recording a take', () => {
  it('starts main in music mode, shows the level and the clock, then the measured format', async () => {
    await openInMusicMode();
    await waitFor(() => expect((screen.getByTestId('recorder-toggle') as HTMLButtonElement).disabled).toBe(false));
    await act(async () => { fireEvent.click(screen.getByTestId('recorder-toggle')); });

    expect(api().start).toHaveBeenCalledWith(true, undefined, 'music');
    expect(startDualCapture).not.toHaveBeenCalled();
    await screen.findByTestId('recorder-elapsed');
    expect(screen.getByTestId('level-mix')).toBeTruthy();
    // Opened, nothing arrived yet: said as that, never as « recording ».
    expect(line()).toMatch(/has sent no sound yet/i);

    await act(async () => { musicOpts!.onChunk(new Int16Array(4), FORMAT); });
    await waitFor(() => expect(line()).toMatch(/Recording the computer's sound · 48 kHz · stereo/));
    expect(api().chunk.mock.calls[0]?.[0]).toBe('mix');
    expect(api().chunk.mock.calls[0]?.[2]).toEqual(FORMAT);
  });

  it('after the stop, the take is in the list with its length and its format', async () => {
    await openInMusicMode();
    await waitFor(() => expect((screen.getByTestId('recorder-toggle') as HTMLButtonElement).disabled).toBe(false));
    await act(async () => { fireEvent.click(screen.getByTestId('recorder-toggle')); });
    await screen.findByTestId('recorder-elapsed');
    api().list.mockResolvedValue(listOf([TAKE, TALK]));
    await act(async () => { fireEvent.click(screen.getByTestId('recorder-toggle')); });

    await screen.findByTestId('take-beat01');
    expect(musicStop).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('take-duration-beat01').textContent).toBe('1:30');
    expect(screen.getByTestId('take-format-beat01').textContent).toBe('48 kHz · stereo');
    // The conversation recorded beside it is not in this list.
    expect(screen.queryByTestId('take-talk01')).toBeNull();
    expect(screen.queryByTestId('session-talk01')).toBeNull();
  });

  for (const [failure, words] of [
    ['denied', /refused: nothing was recorded/i],
    ['no-audio-track', /carried no audio: nothing was recorded/i],
    ['unsupported', /cannot share its audio output/i],
  ] as const) {
    it(`a refused loopback (${failure}) is said in its own sentence, and nothing records`, async () => {
      startMusicCapture.mockResolvedValue({ failure });
      api().stop.mockResolvedValue({ success: false, error: 'NO_SOUND_CAPTURED' });
      await openInMusicMode();
      await waitFor(() => expect((screen.getByTestId('recorder-toggle') as HTMLButtonElement).disabled).toBe(false));
      await act(async () => { fireEvent.click(screen.getByTestId('recorder-toggle')); });
      await waitFor(() => expect(line()).toMatch(words));
      expect(screen.queryByTestId('recorder-elapsed')).toBeNull();
      expect(api().stop).toHaveBeenCalledTimes(1);
      // The refusal is the news: no raw code beside it.
      expect(screen.queryByTestId('recorder-error')).toBeNull();
    });
  }

  it('a take stopped before any sound arrived says so, without an error code', async () => {
    await openInMusicMode();
    await waitFor(() => expect((screen.getByTestId('recorder-toggle') as HTMLButtonElement).disabled).toBe(false));
    await act(async () => { fireEvent.click(screen.getByTestId('recorder-toggle')); });
    await screen.findByTestId('recorder-elapsed');
    api().stop.mockResolvedValue({ success: false, error: 'NO_SOUND_CAPTURED' });
    await act(async () => { fireEvent.click(screen.getByTestId('recorder-toggle')); });
    await waitFor(() => expect(line()).toMatch(/no take was kept/i));
    expect(screen.queryByTestId('recorder-error')).toBeNull();
  });
});

describe('a music take is never offered to the transcription', () => {
  it('is absent from the library of conversations, its filters and its counts', async () => {
    api().list.mockResolvedValue(listOf([TAKE, TALK]));
    render(<RecorderWidget {...props} />);
    await screen.findByTestId('session-talk01');
    // 🚨 The library holds one recording, not two: the take is not « to transcribe ».
    expect(screen.queryByTestId('session-beat01')).toBeNull();
    expect(screen.getByTestId('library-meta').textContent).toMatch(/^1\b/);
    expect(screen.getByTestId('filter-all').textContent).toMatch(/1$/);
    expect(screen.getByTestId('filter-pending').textContent).toMatch(/1$/);
  });

  it('its row has no door to a transcript: nothing opens, nothing transcribes', async () => {
    api().list.mockResolvedValue(listOf([TAKE, TALK]));
    await openInMusicMode();
    const row = await screen.findByTestId('take-beat01');
    await act(async () => { fireEvent.click(row); });
    await act(async () => { fireEvent.contextMenu(row); });
    // No transcript panel, no ⋯ menu, no transcribe entry.
    expect(screen.queryByText(/transcrib/i)).toBeNull();
    expect(document.querySelector('[data-testid^="menu-panel-"]')).toBeNull();
    expect(api().transcribe).not.toHaveBeenCalled();
    expect(api().queueStart).not.toHaveBeenCalled();
  });

  it('opens its folder through main, by id', async () => {
    api().list.mockResolvedValue(listOf([TAKE]));
    await openInMusicMode();
    await act(async () => { fireEvent.click(await screen.findByTestId('take-reveal-beat01')); });
    expect(api().reveal).toHaveBeenCalledWith('beat01');
  });
});
