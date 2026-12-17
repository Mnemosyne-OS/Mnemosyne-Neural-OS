// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RecorderWidget.test — the SEAM, not the pieces.
 *
 * recorderModel is already pinned on its own, and every piece of it was green
 * while nothing was wired (the lesson TodoWidget.test.tsx paid for). What is
 * exercised here is what the window SAYS about a machine's actual answer, and
 * the one property that cannot be tested anywhere else: a recording never
 * outlives this component.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor, act, fireEvent, createEvent } from '@testing-library/react';
import type { ReactNode } from 'react';

vi.mock('./WidgetShell', () => ({
  // The close button is part of the shell in production; the mock exposes one
  // so the "do not close mid-recording" path can actually be walked.
  default: ({ children, title, onClose }: { children: ReactNode; title: string; onClose: () => void }) => (
    <div data-testid="shell" data-title={title}>
      <button type="button" data-testid="shell-close" onClick={onClose}>x</button>
      {children}
    </div>
  ),
}));

/** The audio graph is the one thing jsdom has nothing to offer for. */
const capture = { stop: vi.fn(async () => {}) };
interface FakeCapture {
  systemAudio: boolean;
  systemAudioFailure?: 'unsupported' | 'denied' | 'no-audio-track';
  stop: () => Promise<void>;
}
const startDualCapture = vi.fn(
  async (_o: unknown): Promise<FakeCapture> => ({ systemAudio: true, stop: capture.stop }),
);
vi.mock('./recorder/dualCapture', () => ({
  startDualCapture: (o: unknown) => startDualCapture(o),
}));

import RecorderWidget from './RecorderWidget';
import { peekSettingsDeepLink, consumeSettingsDeepLink, OPEN_SETTINGS_EVENT } from '../../lib/settingsDeepLink';
import { VOICEPRINT_CHANGED_EVENT } from './recorder/recorderModel';

const props = {
  id: 'recorder' as never, initialX: 0, initialY: 0, zIndex: 1,
  canvasRef: { current: null }, others: [],
  onFocus: vi.fn(), onClose: vi.fn(), onDragEnd: vi.fn(), onResizeEnd: vi.fn(), onGuide: vi.fn(),
};

type RecorderChannel = 'capabilities' | 'start' | 'chunk' | 'stop' | 'list' | 'delete' | 'reveal';
// A literal-key Record, not `Record<string, …>`: the index signature would make
// every lookup possibly-undefined under noUncheckedIndexedAccess.
const api = () => window.mnemo.recorder as unknown as Record<RecorderChannel, ReturnType<typeof vi.fn>>;

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  capture.stop.mockClear();
  startDualCapture.mockResolvedValue({ systemAudio: true, stop: capture.stop });
  api().capabilities.mockResolvedValue({
    success: true,
    data: { systemAudio: true, platform: 'win32', dir: 'C:/rec' },
  });
  api().list.mockResolvedValue({ success: true, data: { sessions: [], active: null } });
  api().start.mockResolvedValue({ success: true, data: { id: 'aaaaaa', dir: 'C:/rec/x', startedAt: new Date().toISOString() } });
  api().stop.mockResolvedValue({ success: true, data: {} });
  props.onClose.mockClear();
});

const clickRecord = async () => {
  const btn = await screen.findByRole('button', { name: /record|enregistrer/i });
  await act(async () => { btn.click(); });
  return btn;
};

describe('what the window says about this machine', () => {
  it('does not claim system audio is unavailable while the probe is in flight', async () => {
    // 🎭 null caps is "asking", never "cannot" — the wrong one tells someone
    // their machine is broken for the half-second before the answer lands.
    let resolve!: (v: unknown) => void;
    api().capabilities.mockReturnValue(new Promise((r) => { resolve = r; }));
    render(<RecorderWidget {...props} />);
    // Nothing is said at rest until the probe answers: no refusal, no line.
    expect(screen.queryByText(/cannot share|ne sait pas partager/i)).toBeNull();
    await act(async () => {
      resolve({ success: true, data: { systemAudio: true, platform: 'win32', dir: 'C:/rec' } });
    });
  });

  it('says what a machine without loopback can and cannot do', async () => {
    api().capabilities.mockResolvedValue({
      success: true,
      data: { systemAudio: false, systemAudioReason: 'unsupported-platform', platform: 'freebsd', dir: '/rec' },
    });
    render(<RecorderWidget {...props} />);
    await waitFor(() => {
      expect(screen.getByTestId('system-audio-line').textContent).toMatch(/cannot share its audio output/i);
    });
    // The checkbox is GONE rather than shown dead: a control that cannot be
    // honoured is a promise the interface cannot keep.
    expect(screen.queryByTestId('speakers-toggle')).toBeNull();
  });

  it('tells an OLD MAC that it is old, not that the feature does not exist', async () => {
    // 🎭 One of these two refusals has a next step the person can act on.
    api().capabilities.mockResolvedValue({
      success: true,
      data: { systemAudio: false, systemAudioReason: 'needs-macos-13', platform: 'darwin', dir: '/rec' },
    });
    render(<RecorderWidget {...props} />);
    await waitFor(() => {
      expect(screen.getByTestId('system-audio-line').textContent).toMatch(/macOS 13 or later/i);
    });
  });

  it('reports a REFUSED loopback distinctly from a machine that has none', async () => {
    startDualCapture.mockResolvedValue({ systemAudio: false, systemAudioFailure: 'denied', stop: capture.stop });
    render(<RecorderWidget {...props} />);
    await screen.findByTestId('speakers-toggle');
    await clickRecord();
    await waitFor(() => {
      expect(screen.getByTestId('system-audio-line').textContent).toMatch(/refused/i);
    });
  });
});

describe('the recording itself', () => {
  it('arms main BEFORE opening the audio graph — the gate is what lets loopback through', async () => {
    render(<RecorderWidget {...props} />);
    await screen.findByTestId('speakers-toggle');
    await clickRecord();
    await waitFor(() => expect(startDualCapture).toHaveBeenCalled());
    const startOrder = api().start.mock.invocationCallOrder[0]!;
    const captureOrder = startDualCapture.mock.invocationCallOrder[0]!;
    expect(startOrder).toBeLessThan(captureOrder);
  });

  it('shows the live voice wave while recording, and none at rest', async () => {
    render(<RecorderWidget {...props} />);
    await screen.findByTestId('speakers-toggle');
    expect(screen.queryByTestId('live-wave')).toBeNull();
    await clickRecord();
    await waitFor(() => expect(screen.getByTestId('live-wave')).toBeTruthy());
  });

  it('shows a running clock the whole time', async () => {
    render(<RecorderWidget {...props} />);
    await screen.findByTestId('speakers-toggle');
    await clickRecord();
    await waitFor(() => expect(screen.getByTestId('recorder-elapsed')).toBeTruthy());
  });

  it('the lit record button takes its label colour from a theme token, never a literal white', async () => {
    render(<RecorderWidget {...props} />);
    await screen.findByTestId('speakers-toggle');
    const btn = await clickRecord();
    await waitFor(() => expect(btn.getAttribute('aria-pressed')).toBe('true'));
    // Glass tinted red by a class whose colours are theme tokens (recorderCss).
    expect(btn.className).toContain('rec-danger');
    expect(btn.getAttribute('style') ?? '').not.toMatch(/#fff\b/i);
  });

  it('closes the session main opened when the microphone itself fails', async () => {
    // Otherwise the list keeps an empty interrupted row for a recording that
    // never captured a sample.
    startDualCapture.mockRejectedValue(new Error('NotAllowedError'));
    render(<RecorderWidget {...props} />);
    await screen.findByTestId('speakers-toggle');
    await clickRecord();
    await waitFor(() => expect(api().stop).toHaveBeenCalled());
    expect(screen.getByTestId('recorder-error').textContent).toMatch(/NotAllowedError/);
  });

  it('does not close on the first click while recording — it asks', async () => {
    render(<RecorderWidget {...props} />);
    await screen.findByTestId('speakers-toggle');
    await clickRecord();
    await waitFor(() => expect(screen.getByTestId('recorder-elapsed')).toBeTruthy());

    await act(async () => { screen.getByTestId('shell-close').click(); });
    expect(props.onClose).not.toHaveBeenCalled();
    // And the question is on screen, with both answers.
    const keep = screen.getByRole('button', { name: /keep recording|continuer/i });
    const stopClose = screen.getByRole('button', { name: /stop and close|arrêter et fermer/i });
    expect(stopClose).toBeTruthy();

    await act(async () => { keep.click(); });
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it('closes when the answer is "stop and close"', async () => {
    render(<RecorderWidget {...props} />);
    await screen.findByTestId('speakers-toggle');
    await clickRecord();
    await waitFor(() => expect(screen.getByTestId('recorder-elapsed')).toBeTruthy());
    await act(async () => { screen.getByTestId('shell-close').click(); });
    await act(async () => {
      screen.getByRole('button', { name: /stop and close|arrêter et fermer/i }).click();
    });
    expect(props.onClose).toHaveBeenCalled();
  });

  it('closes on the first click when nothing is recording', async () => {
    render(<RecorderWidget {...props} />);
    await screen.findByTestId('speakers-toggle');
    await act(async () => { screen.getByTestId('shell-close').click(); });
    expect(props.onClose).toHaveBeenCalled();
  });
});

describe('the capture never outlives the window', () => {
  it('stops the graph on unmount', async () => {
    // 🚨 The failure this guards against is a live microphone with no window
    // showing it. Nothing else in the suite can see it.
    const view = render(<RecorderWidget {...props} />);
    await screen.findByTestId('speakers-toggle');
    await clickRecord();
    await waitFor(() => expect(startDualCapture).toHaveBeenCalled());
    await act(async () => { view.unmount(); });
    expect(capture.stop).toHaveBeenCalled();
  });
});

describe('the session list', () => {
  it('renders an interrupted recording with its measured duration, not a zero', async () => {
    api().list.mockResolvedValue({
      success: true,
      data: {
        active: null,
        sessions: [{
          id: 'bbbbbb', startedAt: '2026-09-06T12:00:00.000Z', endedAt: null, systemAudio: true,
          tracks: { me: { file: 'me.wav', bytes: 3_200_044, durationMs: 100_000 },
                    them: { file: 'them.wav', bytes: 3_200_044, durationMs: 99_000 } },
          dir: 'C:/rec/y',
        }],
      },
    });
    render(<RecorderWidget {...props} />);
    const row = await screen.findByTestId('session-bbbbbb');
    expect(row.textContent).toMatch(/1:40/);          // max of the two tracks
    expect(row.textContent).toMatch(/interrupted/i);
  });

  /**
   * The CABLE, which nothing exercised: every piece of the transcript panel had
   * its own green test and no test had ever opened one from the list. That is
   * the shape of the 2026-08-31 todo-canvas report — all units correct, the
   * feature unreachable, and the field the first to find out.
   */
  it('opens a recording from the list, and comes back', async () => {
    api().list.mockResolvedValue({
      success: true,
      data: {
        active: null, transcribing: null, readiness: { engineReady: true, models: [] },
        sessions: [{
          id: 'dddddd', startedAt: '2026-09-16T10:00:00.000Z', endedAt: '2026-09-16T10:30:00.000Z',
          systemAudio: false, tracks: { me: { file: 'me.wav', bytes: 1_000_044, durationMs: 60_000 } },
          dir: 'C:/rec/d', transcript: false,
        }],
      },
    });
    render(<RecorderWidget {...props} />);

    fireEvent.click(await screen.findByTestId('open-dddddd'));
    // The panel is lazy: what proves it mounted is a sentence only it renders.
    await screen.findByText(/No transcription model/i, {}, { timeout: 5000 });
    expect(screen.queryByTestId('session-dddddd')).toBeNull();

    fireEvent.click(screen.getByLabelText(/Back to the recordings/i));
    await screen.findByTestId('session-dddddd');
  });

  it('asks rather than accusing when main sends no readiness at all', async () => {
    // 🪤 `readiness` arriving undefined is neither null nor a readiness: every
    // `=== null` check reads false and the next line dereferences it. An older
    // main — or this file's own default mock — is enough to produce that shape.
    api().list.mockResolvedValue({
      success: true,
      data: {
        active: null,
        sessions: [{
          id: 'eeeeee', startedAt: '2026-09-16T10:00:00.000Z', endedAt: '2026-09-16T10:30:00.000Z',
          systemAudio: false, tracks: { me: { file: 'me.wav', bytes: 1_000_044, durationMs: 60_000 } },
          dir: 'C:/rec/e',
        }],
      },
    });
    render(<RecorderWidget {...props} />);
    fireEvent.click(await screen.findByTestId('open-eeeeee'));
    await screen.findByText(/Checking what this machine/i, {}, { timeout: 5000 });
  });

  it('shows a session whose manifest is unreadable rather than hiding it', async () => {
    api().list.mockResolvedValue({
      success: true,
      data: {
        active: null,
        sessions: [{ id: 'cccccc', startedAt: '', endedAt: null, systemAudio: false, tracks: {}, dir: 'C:/rec/z', broken: true }],
      },
    });
    render(<RecorderWidget {...props} />);
    const row = await screen.findByTestId('session-cccccc');
    expect(row.textContent).toMatch(/unreadable/i);
    // 🎭 No fabricated 0:00 / 0 KB for a row nobody could measure.
    expect(row.textContent).toContain('—');
  });
});

describe('a write that did not happen', () => {
  /**
   * Before this, nothing on either side of the channel read a chunk's reply:
   * main deliberately does not log one (a stale stream would fill the log) and
   * the renderer threw the result away. A disk that filled at minute three of
   * a meeting gave a running clock, live level meters and no bytes, for the
   * next fifty-seven minutes.
   */
  const chunksFrom = () => {
    const arg = startDualCapture.mock.calls[0]?.[0] as
      { onChunk: (t: 'me' | 'them', p: Int16Array) => void } | undefined;
    if (!arg) throw new Error('capture was never started');
    return arg.onChunk;
  };

  it('tells the human when the disk refuses a chunk', async () => {
    render(<RecorderWidget {...props} />);
    await clickRecord();
    api().chunk.mockResolvedValue({ success: false, error: 'ENOSPC: no space left on device' });
    await act(async () => { chunksFrom()('me', new Int16Array(8)); });
    await waitFor(() => {
      expect(screen.getByTestId('recorder-error').textContent).toContain('ENOSPC');
    });
  });

  it('stays quiet for a chunk that merely landed after stop', async () => {
    render(<RecorderWidget {...props} />);
    await clickRecord();
    api().chunk.mockResolvedValue({ success: false, error: 'NOT_RECORDING' });
    await act(async () => { chunksFrom()('me', new Int16Array(8)); });
    await act(async () => { chunksFrom()('me', new Int16Array(8)); });
    expect(screen.queryByTestId('recorder-error')).toBeNull();
  });

  it('says it once — the disk that refused this chunk refuses every one after it', async () => {
    render(<RecorderWidget {...props} />);
    await clickRecord();
    api().chunk.mockResolvedValue({ success: false, error: 'ENOSPC: no space left on device' });
    await act(async () => { chunksFrom()('me', new Int16Array(8)); });
    await waitFor(() => expect(screen.getByTestId('recorder-error')).toBeTruthy());
    // A different code arriving later must not overwrite the first news.
    api().chunk.mockResolvedValue({ success: false, error: 'EACCES' });
    await act(async () => { chunksFrom()('me', new Int16Array(8)); });
    expect(screen.getByTestId('recorder-error').textContent).toContain('ENOSPC');
    expect(screen.getByTestId('recorder-error').textContent).not.toContain('EACCES');
  });
});

describe('an open stream that carries nothing', () => {
  /**
   * `platformSupportsLoopback` answers `true` for EVERY Linux without asking
   * the machine anything (loopbackGate.ts:94, whose own comment says the flags
   * are "believed, not measured"). A Chromium whose Pulseaudio backend is not
   * there can hand back a stream with an audio track that never delivers a
   * sample. The window used to print "Recording both sides" off that handshake
   * for the whole meeting, while main's manifest — which waits for a real
   * sample — recorded `systemAudio: false` and no file. One fact, two rules,
   * and they disagree exactly where it costs a meeting.
   */
  const chunksFrom = () => {
    const arg = startDualCapture.mock.calls[0]?.[0] as
      { onChunk: (t: 'me' | 'them', p: Int16Array) => void } | undefined;
    if (!arg) throw new Error('capture was never started');
    return arg.onChunk;
  };
  const line = () => screen.getByTestId('system-audio-line').textContent ?? '';

  it('does not claim both sides are recorded before a single sample arrives', async () => {
    render(<RecorderWidget {...props} />);
    await clickRecord();
    expect(line()).toMatch(/no sound at all/i);
    expect(line()).not.toMatch(/Recording both sides/i);
    // And it does not blame the human for a choice they did not make.
    expect(line()).not.toMatch(/as asked/i);
  });

  it('says it the moment the other side actually lands', async () => {
    render(<RecorderWidget {...props} />);
    await clickRecord();
    await act(async () => { chunksFrom()('them', new Int16Array(8)); });
    await waitFor(() => expect(line()).toMatch(/Recording both sides/i));
  });

  it('a microphone chunk does not make the other side real', async () => {
    render(<RecorderWidget {...props} />);
    await clickRecord();
    await act(async () => { chunksFrom()('me', new Int16Array(8)); });
    expect(line()).toMatch(/no sound at all/i);
  });

  it('a refusal still gets its own sentence, not the silent one', async () => {
    startDualCapture.mockResolvedValue({
      systemAudio: false, systemAudioFailure: 'denied', stop: capture.stop,
    });
    render(<RecorderWidget {...props} />);
    await clickRecord();
    expect(line()).toMatch(/refused/i);
    expect(line()).not.toMatch(/no sound at all/i);
  });

  it('a widget that mounted mid-session reads main s MEASURED answer, not a handshake', async () => {
    api().list.mockResolvedValue({
      success: true,
      data: {
        sessions: [],
        active: { id: 'aaaaaa', startedAt: new Date().toISOString(), systemAudio: true },
      },
    });
    render(<RecorderWidget {...props} />);
    // main says a them.wav exists, so a sample really did land.
    await waitFor(() => expect(line()).toMatch(/Recording both sides/i));
  });
});

describe('naming a recording', () => {
  const FINISHED = {
    id: 'dddddd', startedAt: '2026-09-16T10:00:00.000Z', endedAt: '2026-09-16T10:30:00.000Z',
    systemAudio: false, tracks: { me: { file: 'me.wav', bytes: 1_000_044, durationMs: 60_000 } },
    dir: 'C:/rec/d',
  };

  function listing(over: Record<string, unknown> = {}) {
    api().list.mockResolvedValue({
      success: true,
      data: {
        active: null, transcribing: null, readiness: { engineReady: true, models: [] },
        sessions: [FINISHED], ...over,
      },
    });
  }

  it('writes the typed name through the bridge, and re-reads the list', async () => {
    listing();
    const rename = window.mnemo.recorder.rename as unknown as ReturnType<typeof vi.fn>;
    render(<RecorderWidget {...props} />);

    fireEvent.click(await screen.findByTestId('menu-dddddd'));
    fireEvent.click(screen.getByTestId('rename-dddddd'));
    const input = screen.getByTestId('rename-input-dddddd');
    fireEvent.change(input, { target: { value: 'Point équipe' } });
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }); });

    expect(rename).toHaveBeenCalledWith('dddddd', 'Point équipe');
    // 🚨 The list is re-read: main trims and caps, so the only true version of
    // the name is the one that came back from the file.
    await waitFor(() => expect(api().list.mock.calls.length).toBeGreaterThan(1));
  });

  it('shows the date as the placeholder and starts the field empty', async () => {
    listing();
    render(<RecorderWidget {...props} />);
    fireEvent.click(await screen.findByTestId('menu-dddddd'));
    fireEvent.click(screen.getByTestId('rename-dddddd'));
    const input = screen.getByTestId('rename-input-dddddd') as HTMLInputElement;
    expect(input.value).toBe('');
    expect(input.placeholder).toMatch(/16/);
  });

  it('writes nothing when the name was not changed', async () => {
    listing({ sessions: [{ ...FINISHED, label: 'Standup' }] });
    const rename = window.mnemo.recorder.rename as unknown as ReturnType<typeof vi.fn>;
    render(<RecorderWidget {...props} />);
    fireEvent.click(await screen.findByTestId('menu-dddddd'));
    fireEvent.click(screen.getByTestId('rename-dddddd'));
    await act(async () => { fireEvent.keyDown(screen.getByTestId('rename-input-dddddd'), { key: 'Enter' }); });
    expect(rename).not.toHaveBeenCalled();
  });

  it('keeps the date under a named recording, where the title no longer has it', async () => {
    // « si je renomme je perds la date ». It is also what tells two recordings
    // called the same thing apart.
    listing({ sessions: [{ ...FINISHED, label: 'Point équipe' }] });
    render(<RecorderWidget {...props} />);
    const row = await screen.findByTestId('session-dddddd');
    expect(row.textContent).toContain('Point équipe');
    // The short date, as `formatStartedAt` renders it in this locale.
    expect(row.textContent).toContain('Sep 16');
  });

  it('does not print the date twice when the title IS the date', async () => {
    listing();
    render(<RecorderWidget {...props} />);
    const row = await screen.findByTestId('session-dddddd');
    expect(row.textContent!.match(/Sep 16/g) ?? []).toHaveLength(1);
  });

  it('does not offer it on the recording in flight', async () => {
    // 🚨 Its manifest is rewritten from the live session when it stops: a name
    // typed now would vanish at the moment nobody was watching. Main refuses
    // it too; this is the same refusal, said before the click.
    listing({
      sessions: [{ ...FINISHED, endedAt: null }],
      active: { id: 'dddddd', dir: 'C:/rec/d', startedAt: FINISHED.startedAt, systemAudio: false },
    });
    render(<RecorderWidget {...props} />);
    await screen.findByTestId('session-dddddd');
    expect(screen.queryByTestId('rename-dddddd')).toBeNull();
  });

  it('does not offer it on a manifest nobody could read', async () => {
    listing({
      sessions: [{
        id: 'cccccc', startedAt: '', endedAt: null, systemAudio: false, tracks: {},
        dir: 'C:/rec/z', broken: true,
      }],
    });
    render(<RecorderWidget {...props} />);
    await screen.findByTestId('session-cccccc');
    expect(screen.queryByTestId('rename-cccccc')).toBeNull();
  });
});

describe('a meeting card asked for a recording (doc 154 lot 1)', () => {
  it('🚨 starts a recording LINKED to the card\'s appointment, declared by id', async () => {
    const { requestRecording } = await import('../../lib/recorderDeepLink');
    requestRecording({ eventId: 'ev-card', title: 'Point devis', sourceId: 'google:primary:x' });
    render(<RecorderWidget {...props} />);
    await waitFor(() => expect(api().start).toHaveBeenCalledTimes(1));
    expect(api().start.mock.calls[0]?.[1]).toEqual({ eventId: 'ev-card', title: 'Point devis', sourceId: 'google:primary:x' });
  });

  it('a window already open hears the request and records', async () => {
    render(<RecorderWidget {...props} />);
    await waitFor(() => expect(api().capabilities).toHaveBeenCalled());
    await act(async () => { await Promise.resolve(); });
    const { requestRecording } = await import('../../lib/recorderDeepLink');
    await act(async () => { requestRecording({ eventId: 'ev2', title: 'Comité' }); });
    await waitFor(() => expect(api().start).toHaveBeenCalledTimes(1));
    expect(api().start.mock.calls[0]?.[1]).toEqual({ eventId: 'ev2', title: 'Comité' });
  });
});

describe('« Enregistrer » while a recording runs (doc 154)', () => {
  it('keeps the running one and SAYS so on screen', async () => {
    render(<RecorderWidget {...props} />);
    await clickRecord();
    await waitFor(() => expect(api().start).toHaveBeenCalledTimes(1));
    const { requestRecording } = await import('../../lib/recorderDeepLink');
    await act(async () => { requestRecording({ eventId: 'ev3', title: 'Autre' }); });
    expect(await screen.findByTestId('recorder-already')).toBeTruthy();
    expect(api().start).toHaveBeenCalledTimes(1);
  });
});

/**
 * Batches (doc 112 §13) — the SEAM: the list main sends, drawn as batches,
 * with the line above it and the folder door next to the drop zone.
 */
describe('batches in the list', () => {
  const imported = (id: string, name: string, batch?: string) => ({
    id, startedAt: '2026-10-21T10:00:00.000Z', endedAt: '2026-10-21T10:00:00.000Z', systemAudio: false,
    tracks: { solo: { file: 'audio.wav', bytes: 1_920_044, durationMs: 60_000 } },
    dir: `C:/rec/${id}`, label: name, imported: { name: `${name}.mp3` }, ...(batch ? { batch } : {}),
  });

  it('draws a batch as one row holding its files, and a loose file on its own', async () => {
    api().list.mockResolvedValue({
      success: true,
      data: {
        active: null, transcribing: null, readiness: { engineReady: true, models: ['faster-whisper-large-v3-turbo'] }, live: null,
        sessions: [imported('aaaaaa', 'loose'), imported('bbbbbb', 'take 2', 'B1'), imported('cccccc', 'take 1', 'B1')],
        batches: [{ id: 'B1', createdAt: '2026-10-21T09:00:00.000Z', name: 'Interviews' }],
        batchesUnreadable: false, queue: null,
      },
    });
    render(<RecorderWidget {...props} />);
    const group = await screen.findByTestId('batch-B1');
    // The batch's files are drawn by the widget's own row, inside the batch.
    expect(group.querySelector('[data-testid="session-bbbbbb"]')).toBeTruthy();
    expect(group.querySelector('[data-testid="session-cccccc"]')).toBeTruthy();
    expect(group.querySelector('[data-testid="session-aaaaaa"]')).toBeNull();
    expect(screen.getByTestId('session-aaaaaa')).toBeTruthy();
    // 🪤 An import's length comes from its `solo` track, never « — ».
    expect(screen.getByTestId('session-aaaaaa').textContent).toMatch(/1:00/);
  });

  it('shows the line main is running, and says a batch file it could not read', async () => {
    api().list.mockResolvedValue({
      success: true,
      data: {
        active: null, transcribing: null, readiness: { engineReady: true, models: [] }, live: null,
        sessions: [imported('aaaaaa', 'one', 'B1')], batches: [], batchesUnreadable: true,
        queue: { items: [{ sessionId: 'aaaaaa', modelId: 'm', state: 'waiting', plannedMs: 60_000 }], startedAt: 'x', stopping: false },
      },
    });
    render(<RecorderWidget {...props} />);
    expect(await screen.findByTestId('queue-bar')).toBeTruthy();
    expect(screen.getByTestId('batches-unreadable')).toBeTruthy();
    // Its batch is unknown, so the file is listed on its own rather than hidden.
    expect(screen.getByTestId('session-aaaaaa')).toBeTruthy();
  });

  it('opens a FOLDER dialog from its own button', async () => {
    render(<RecorderWidget {...props} />);
    // The folder door is the second entry of the Import menu.
    fireEvent.click(await screen.findByTestId('import-open'));
    await act(async () => { fireEvent.click(screen.getByTestId('import-folder')); });
    await waitFor(() => expect(window.mnemo.recorder.pickAudio).toHaveBeenCalledWith({ folder: true }));
  });

  it('🚨 says what an import COSTS on disk, where the import is made', async () => {
    // The sentence lived in the locales and was drawn nowhere: a folder of
    // thirty interviews became gigabytes of WAV without a word (doc 112 §13).
    render(<RecorderWidget {...props} />);
    const note = await screen.findByTestId('import-note');
    expect(note.textContent).toMatch(/115/);
  });
});

describe('the library (doc 112 §14)', () => {
  const row = (id: string, name: string, over: Record<string, unknown> = {}) => ({
    id, startedAt: '2026-10-21T10:00:00.000Z', endedAt: '2026-10-21T10:01:00.000Z', systemAudio: false,
    tracks: { solo: { file: 'audio.wav', bytes: 1_048_576, durationMs: 60_000 } },
    dir: `C:/rec/${id}`, label: name, imported: { name: `${name}.mp3` }, ...over,
  });
  const listOf = (sessions: unknown[]) => ({
    success: true,
    data: {
      active: null, transcribing: null, readiness: { engineReady: true, models: ['faster-whisper-large-v3-turbo'] }, live: null,
      sessions, batches: [], batchesUnreadable: false, queue: null,
    },
  });
  const deleteAudio = () => window.mnemo.recorder.deleteAudio as unknown as ReturnType<typeof vi.fn>;

  it('🎭 says it is reading, never « nothing recorded », before the first answer', async () => {
    api().list.mockReturnValue(new Promise(() => { /* main has not answered */ }));
    render(<RecorderWidget {...props} />);
    expect(await screen.findByTestId('library-loading')).toBeTruthy();
    expect(screen.queryByTestId('library-empty')).toBeNull();
  });

  it('says the list could not be read, and reads it again on demand', async () => {
    api().list.mockRejectedValueOnce(new Error('boom'));
    render(<RecorderWidget {...props} />);
    const failed = await screen.findByTestId('library-failed');
    expect(screen.queryByTestId('library-empty')).toBeNull();
    api().list.mockResolvedValue(listOf([row('aaaaaa', 'Interview')]));
    await act(async () => { failed.querySelector('button')!.click(); });
    expect(await screen.findByTestId('session-aaaaaa')).toBeTruthy();
  });

  it('narrows the list as the person types, and says when nothing matches', async () => {
    api().list.mockResolvedValue(listOf([row('aaaaaa', 'Réunion budget'), row('bbbbbb', 'Interview')]));
    render(<RecorderWidget {...props} />);
    const search = await screen.findByTestId('library-search');
    fireEvent.change(search, { target: { value: 'reunion' } });
    expect(screen.getByTestId('session-aaaaaa')).toBeTruthy();
    expect(screen.queryByTestId('session-bbbbbb')).toBeNull();
    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(screen.getByTestId('library-no-match')).toBeTruthy();
  });

  it('🚨 deletes the audio of a transcribed row on the second press, then says what it freed', async () => {
    api().list.mockResolvedValue(listOf([row('aaaaaa', 'Interview', { transcript: true })]));
    deleteAudio().mockResolvedValue({ success: true, data: { results: [{ id: 'aaaaaa', ok: true, freedBytes: 1_048_576 }], freedBytes: 1_048_576 } });
    render(<RecorderWidget {...props} />);
    fireEvent.click(await screen.findByTestId('menu-aaaaaa'));
    fireEvent.click(screen.getByTestId('delete-audio-aaaaaa'));
    expect(deleteAudio()).not.toHaveBeenCalled();
    const before = api().list.mock.calls.length;
    await act(async () => { fireEvent.click(screen.getByTestId('delete-audio-aaaaaa')); });
    expect(deleteAudio()).toHaveBeenCalledWith(['aaaaaa']);
    expect((await screen.findByTestId('library-notice')).textContent).toMatch(/1\.0 MB/);
    // The list is read again: main's answer, not the click, decides what is shown.
    expect(api().list.mock.calls.length).toBeGreaterThan(before);
  });

  it('🎭 a removal that failed everywhere says so, and never « 0 freed »', async () => {
    api().list.mockResolvedValue(listOf([row('aaaaaa', 'Interview', { transcript: true })]));
    deleteAudio().mockResolvedValue({ success: true, data: { results: [{ id: 'aaaaaa', ok: false, error: 'PARTIAL' }], freedBytes: 0 } });
    render(<RecorderWidget {...props} />);
    fireEvent.click(await screen.findByTestId('menu-aaaaaa'));
    fireEvent.click(screen.getByTestId('delete-audio-aaaaaa'));
    await act(async () => { fireEvent.click(screen.getByTestId('delete-audio-aaaaaa')); });
    const notice = await screen.findByTestId('library-notice');
    expect(notice.textContent).toContain('PARTIAL');
    // The freed sentence is not said at all: not « — freed », not « 0 freed ».
    expect(notice.textContent).not.toMatch(/freed|libér/i);
  });

  it('🚨 the bulk removal only takes the TRANSCRIBED rows of a selection', async () => {
    api().list.mockResolvedValue(listOf([
      row('aaaaaa', 'one', { transcript: true }), row('bbbbbb', 'two'), row('cccccc', 'three', { transcript: true }),
    ]));
    deleteAudio().mockResolvedValue({ success: true, data: { results: [], freedBytes: 0 } });
    render(<RecorderWidget {...props} />);
    fireEvent.click(await screen.findByTestId('select-toggle'));
    for (const id of ['aaaaaa', 'bbbbbb', 'cccccc']) fireEvent.click(screen.getByTestId(`select-${id}`));
    fireEvent.click(screen.getByTestId('bulk-delete-audio'));
    expect(deleteAudio()).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByTestId('bulk-delete-audio')); });
    expect(deleteAudio()).toHaveBeenCalledWith(['aaaaaa', 'cccccc']);
  });
});

/**
 * « Ma voix » lives in Settings › Voice since 2026-10-23. The recorder keeps
 * its button, as a shortcut: a click opens Settings on that tab, and the count
 * the button shows follows what the panel changed over there.
 */
describe('the « My voice » button is a shortcut to Settings', () => {
  const status = () => window.mnemo.voiceprint.status as unknown as ReturnType<typeof vi.fn>;
  const calibration = (samples: number, measured: boolean) => ({
    success: true,
    data: {
      samples: [], nearMisses: [],
      calibration: { measured, gap: measured ? null : 'too-few-samples', floor: null, worstAgreement: null, samples, days: 1 },
      guardActive: false, recoveryLeft: 0, modelReady: true, modelBytes: 1, download: null,
    },
  });

  it('opens Settings › Voice › My voice, and draws no panel of its own', async () => {
    consumeSettingsDeepLink();
    const opened = vi.fn();
    window.addEventListener(OPEN_SETTINGS_EVENT, opened);
    try {
      render(<RecorderWidget {...props} />);
      fireEvent.click(await screen.findByTestId('open-voiceprint'));

      expect(opened).toHaveBeenCalledTimes(1);
      expect(peekSettingsDeepLink()).toEqual({ page: 'voice', tab: 'voiceprint' });
      // The capture card is still there: nothing replaced it.
      expect(screen.getByTestId('open-voiceprint')).toBeInTheDocument();
    } finally {
      window.removeEventListener(OPEN_SETTINGS_EVENT, opened);
      consumeSettingsDeepLink();
    }
  });

  it('asks main again when the panel changed the voice, so the count is not the old one', async () => {
    status().mockResolvedValueOnce(calibration(1, false));
    render(<RecorderWidget {...props} />);
    const btn = await screen.findByTestId('open-voiceprint');
    await waitFor(() => expect(btn).toHaveAttribute('aria-label', expect.stringContaining('1/3')));

    status().mockResolvedValueOnce(calibration(3, true));
    await act(async () => { window.dispatchEvent(new CustomEvent(VOICEPRINT_CHANGED_EVENT)); });
    await waitFor(() => expect(screen.getByTestId('open-voiceprint')).toHaveAttribute('aria-label', 'My voice'));
  });
});

describe('stopping a transcription from the list', () => {
  const session = (id: string) => ({
    id, startedAt: '2026-10-21T10:00:00.000Z', endedAt: '2026-10-21T10:01:00.000Z', systemAudio: false,
    tracks: { solo: { file: 'audio.wav', bytes: 1_048_576, durationMs: 60_000 } },
    dir: `C:/rec/${id}`, label: id, imported: { name: `${id}.mp3` },
  });

  it('the row main is transcribing carries a stop that reaches main; the others do not', async () => {
    api().list.mockResolvedValue({
      success: true,
      data: {
        active: null, readiness: { engineReady: true, models: ['faster-whisper-large-v3-turbo'] }, live: null,
        transcribing: { sessionId: 'aaaaaa', phase: 'transcribing', track: 'solo', doneMs: 10_000, totalMs: 60_000, startedAt: new Date().toISOString(), tail: [], device: 'cuda' },
        sessions: [session('aaaaaa'), session('bbbbbb')], batches: [], batchesUnreadable: false, queue: null,
      },
    });
    render(<RecorderWidget {...props} />);
    const stop = await screen.findByTestId('cancel-aaaaaa');
    expect(screen.queryByTestId('cancel-bbbbbb')).toBeNull();
    const cancel = window.mnemo.recorder.cancelTranscribe as unknown as ReturnType<typeof vi.fn>;
    cancel.mockClear();
    await act(async () => { fireEvent.click(stop); });
    expect(cancel).toHaveBeenCalledTimes(1);
  });
});

describe('folders (doc 112 §18)', () => {
  const rec = (id: string, name: string, batch?: string) => ({
    id, startedAt: '2026-10-21T10:00:00.000Z', endedAt: '2026-10-21T10:01:00.000Z', systemAudio: false,
    tracks: { solo: { file: 'audio.wav', bytes: 1_048_576, durationMs: 60_000 } },
    dir: `C:/rec/${id}`, label: name, imported: { name: `${name}.mp3` }, ...(batch ? { batch } : {}),
  });
  const FOLDER = { id: 'f1f1f1f1', createdAt: '2026-10-23T09:00:00.000Z', name: 'Série Cuisine' };
  const listWith = (sessions: unknown[], batches: unknown[] = [FOLDER]) => api().list.mockResolvedValue({
    success: true,
    data: {
      active: null, transcribing: null, readiness: { engineReady: true, models: ['faster-whisper-large-v3-turbo'] }, live: null,
      sessions, batches, batchesUnreadable: false, queue: null,
    },
  });
  const folders = () => window.mnemo.recorder.folders as unknown as ReturnType<typeof vi.fn>;
  const DT = () => ({ effectAllowed: '', dropEffect: '', setData: vi.fn(), getData: vi.fn() });
  /** A drag from a row to a target, completed there. jsdom builds plain events, hence createEvent. */
  const dragOnto = async (source: HTMLElement, target: HTMLElement) => {
    fireEvent.dragStart(source, { dataTransfer: DT() });
    for (const type of ['dragOver', 'drop'] as const) {
      const ev = createEvent[type](target, { dataTransfer: DT() } as unknown as EventInit);
      await act(async () => { fireEvent(target, ev); });
    }
  };
  const moves = () => folders().mock.calls.map(c => c[0]).filter((r: { op: string }) => r.op === 'move');

  it('🚨 shows a folder made by hand while it is still empty, and offers no transcription of nothing', async () => {
    listWith([rec('aaaaaa', 'one')]);
    render(<RecorderWidget {...props} />);
    expect(await screen.findByTestId(`batch-${FOLDER.id}`)).toBeTruthy();
    expect(screen.getByTestId(`batch-empty-${FOLDER.id}`)).toBeTruthy();
    expect(screen.queryByTestId(`batch-transcribe-${FOLDER.id}`)).toBeNull();
  });

  it('creates a folder from the name typed, and nothing when the field is left empty', async () => {
    listWith([rec('aaaaaa', 'one')], []);
    render(<RecorderWidget {...props} />);
    fireEvent.click(await screen.findByTestId('folder-create'));
    await act(async () => { fireEvent.keyDown(screen.getByTestId('folder-create-input'), { key: 'Enter' }); });
    expect(folders()).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('folder-create'));
    const input = screen.getByTestId('folder-create-input');
    fireEvent.change(input, { target: { value: 'Série' } });
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }); });
    expect(folders()).toHaveBeenCalledWith({ op: 'create', name: 'Série' });
  });

  it('🚨 a recording dragged onto a folder card moves into it', async () => {
    listWith([rec('aaaaaa', 'one'), rec('bbbbbb', 'two', FOLDER.id)]);
    render(<RecorderWidget {...props} />);
    const row = await screen.findByTestId('session-aaaaaa');
    expect(row).toHaveAttribute('draggable', 'true');
    await dragOnto(row, screen.getByTestId(`batch-${FOLDER.id}`));
    expect(moves()).toEqual([{ op: 'move', ids: ['aaaaaa'], folderId: FOLDER.id }]);
  });

  it('dropped on the library outside any folder, a recording leaves its folder', async () => {
    listWith([rec('aaaaaa', 'one'), rec('bbbbbb', 'two', FOLDER.id)]);
    render(<RecorderWidget {...props} />);
    await dragOnto(await screen.findByTestId('session-bbbbbb'), screen.getByTestId('library-list'));
    expect(moves()).toEqual([{ op: 'move', ids: ['bbbbbb'], folderId: null }]);
  });

  it('a drop on the folder it is already in asks nothing of main', async () => {
    listWith([rec('bbbbbb', 'two', FOLDER.id)]);
    render(<RecorderWidget {...props} />);
    await dragOnto(await screen.findByTestId('session-bbbbbb'), screen.getByTestId(`batch-${FOLDER.id}`));
    expect(moves()).toEqual([]);
  });

  it('🚨 a drop between two SEARCH results never takes a recording out of its folder', async () => {
    listWith([rec('aaaaaa', 'one', FOLDER.id), rec('cccccc', 'one more', FOLDER.id)]);
    render(<RecorderWidget {...props} />);
    fireEvent.change(await screen.findByTestId('library-search'), { target: { value: 'one' } });
    await dragOnto(screen.getByTestId('session-aaaaaa'), screen.getByTestId('session-cccccc'));
    expect(moves()).toEqual([]);
  });

  it('🚨 deletes a folder on the SECOND press only', async () => {
    listWith([rec('bbbbbb', 'two', FOLDER.id)]);
    render(<RecorderWidget {...props} />);
    const del = await screen.findByTestId(`batch-delete-${FOLDER.id}`);
    fireEvent.click(del);
    expect(folders()).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(del); });
    expect(folders()).toHaveBeenCalledWith({ op: 'delete', id: FOLDER.id });
  });

  it('moves a selection with « Move to ▾ », the route that needs no pointer', async () => {
    listWith([rec('aaaaaa', 'one'), rec('bbbbbb', 'two')]);
    render(<RecorderWidget {...props} />);
    fireEvent.click(await screen.findByTestId('select-toggle'));
    fireEvent.click(screen.getByTestId('select-aaaaaa'));
    fireEvent.click(screen.getByTestId('select-bbbbbb'));
    fireEvent.click(screen.getByTestId('bulk-move'));
    await act(async () => { fireEvent.click(screen.getByTestId(`move-to-${FOLDER.id}`)); });
    expect(moves()).toEqual([{ op: 'move', ids: ['aaaaaa', 'bbbbbb'], folderId: FOLDER.id }]);
  });

  it('says what the move did, and the first reason one recording could not', async () => {
    listWith([rec('aaaaaa', 'one'), rec('bbbbbb', 'two')]);
    folders().mockResolvedValueOnce({
      success: true,
      data: { results: [{ id: 'aaaaaa', ok: true }, { id: 'bbbbbb', ok: false, error: 'IS_RECORDING' }], filed: 0, fileFailed: [] },
    });
    render(<RecorderWidget {...props} />);
    fireEvent.click(await screen.findByTestId('select-toggle'));
    fireEvent.click(screen.getByTestId('select-aaaaaa'));
    fireEvent.click(screen.getByTestId('select-bbbbbb'));
    fireEvent.click(screen.getByTestId('bulk-move'));
    await act(async () => { fireEvent.click(screen.getByTestId(`move-to-${FOLDER.id}`)); });
    const notice = await screen.findByTestId('library-notice');
    expect(notice.textContent).toContain('Série Cuisine');
    expect(notice.textContent).toContain('IS_RECORDING');
  });

  describe('a wide window: tiles and a sidebar of folders', () => {
    let width: { mockRestore: () => void } | null = null;
    beforeEach(() => {
      width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1400);
    });
    afterEach(() => { width?.mockRestore(); width = null; });

    it('lays the library out as tiles, every folder in view in the sidebar', async () => {
      listWith([rec('aaaaaa', 'one'), rec('bbbbbb', 'two', FOLDER.id)]);
      render(<RecorderWidget {...props} />);
      expect(await screen.findByTestId('library-tiles')).toBeTruthy();
      expect(screen.getByTestId(`side-${FOLDER.id}`).textContent).toContain('Série Cuisine');
      expect(screen.getByTestId(`folder-tile-${FOLDER.id}`)).toBeTruthy();
      // The library shows what is outside every folder; the folder holds the rest.
      expect(screen.getByTestId('session-aaaaaa')).toHaveClass('rec-tile');
      expect(screen.queryByTestId('session-bbbbbb')).toBeNull();
    });

    it('🚨 a tile dropped on a folder of the sidebar moves into it', async () => {
      listWith([rec('aaaaaa', 'one')]);
      render(<RecorderWidget {...props} />);
      await dragOnto(await screen.findByTestId('session-aaaaaa'), screen.getByTestId(`side-${FOLDER.id}`));
      expect(moves()).toEqual([{ op: 'move', ids: ['aaaaaa'], folderId: FOLDER.id }]);
    });

    it('opens a folder: its header, its recordings, and nothing from outside it', async () => {
      listWith([rec('aaaaaa', 'one'), rec('bbbbbb', 'two', FOLDER.id)]);
      render(<RecorderWidget {...props} />);
      fireEvent.click(await screen.findByTestId(`folder-tile-${FOLDER.id}`));
      const pane = screen.getByTestId(`pane-${FOLDER.id}`);
      expect(pane.querySelector(`[data-testid="batch-${FOLDER.id}"]`)).toBeTruthy();
      expect(pane.querySelector('[data-testid="session-bbbbbb"]')).toBeTruthy();
      expect(screen.queryByTestId('session-aaaaaa')).toBeNull();
      // Back to the library from the sidebar, where a drop also means « out of the folder ».
      await dragOnto(screen.getByTestId('session-bbbbbb'), screen.getByTestId('side-__root__'));
      expect(moves()).toEqual([{ op: 'move', ids: ['bbbbbb'], folderId: null }]);
    });
  });
});
