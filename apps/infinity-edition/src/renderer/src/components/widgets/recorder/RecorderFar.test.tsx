// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RecorderFar.test — what the Recorder says from across the board: one state
 * at a time, the most urgent first, and nothing it did not measure.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import type { PlayerSnapshot } from './sessionPlayer';
import type { UseRecorder } from './useRecorder';

const hoisted = vi.hoisted(() => ({ far: true, focus: vi.fn(), open: vi.fn() }));
vi.mock('../../../hooks/useFarView', () => ({ useFarView: () => hoisted.far }));
vi.mock('../../canvas/canvasPan', () => ({ requestWidgetFocus: hoisted.focus }));

let snap: PlayerSnapshot = { sessionId: null, state: 'idle', positionMs: 0, durationMs: null, error: null };
vi.mock('./sessionPlayer', () => ({
  subscribe: () => () => {},
  getSnapshot: () => snap,
  getLevel: () => 0,
}));

import RecorderFar from './RecorderFar';

const S1: RecordingSession = {
  id: 's1', startedAt: '2026-09-17T15:40:00.000Z', endedAt: '2026-09-17T16:10:00.000Z', systemAudio: true,
  tracks: { me: { file: 'me.wav', bytes: 1, durationMs: 1_790_000 } }, dir: '/r/s1', label: 'Réunion', transcript: true,
};
const S2: RecordingSession = { ...S1, id: 's2', label: 'Appel', transcript: false };

function rec(over: Partial<UseRecorder> = {}): UseRecorder {
  return {
    sessions: [S1, S2], active: null, transcribing: null, levels: { me: 0, them: 0 }, systemAudioLive: false,
    listState: 'ready',
    ...over,
  } as UseRecorder;
}

afterEach(() => {
  cleanup();
  hoisted.far = true;
  hoisted.focus.mockClear();
  hoisted.open.mockClear();
  vi.useRealTimers();
  snap = { sessionId: null, state: 'idle', positionMs: 0, durationMs: null, error: null };
});

describe('RecorderFar', () => {
  it('draws nothing while the window is looked at closely', () => {
    hoisted.far = false;
    render(<RecorderFar id="recorder" onOpen={hoisted.open} r={rec()} />);
    expect(screen.queryByTestId('recorder-far')).toBeNull();
  });

  it('at rest: how many recordings, and how many wait', () => {
    render(<RecorderFar id="recorder" onOpen={hoisted.open} r={rec()} />);
    expect(screen.getByTestId('recorder-far').dataset.state).toBe('idle');
    expect(screen.getByTestId('recorder-far-count').textContent).toBe('2');
    expect(screen.getByTestId('recorder-far').textContent).toContain('1 to transcribe');
  });

  it('a recording running wins over everything, with its clock', () => {
    const job = { sessionId: 's1', phase: 'transcribing', track: 'me', doneMs: 1, totalMs: 10, startedAt: new Date().toISOString(), tail: [] } as unknown as TranscribeJob;
    render(<RecorderFar id="recorder" onOpen={hoisted.open} r={rec({ active: { id: 's3', startedAt: new Date(Date.now() - 65_000).toISOString() }, transcribing: job })} />);
    expect(screen.getByTestId('recorder-far').dataset.state).toBe('recording');
    expect(screen.getByTestId('recorder-far-clock').textContent).toMatch(/1:0[45]/);
  });

  it('a transcription shows its measured share, and the recording it works on', () => {
    const job = { sessionId: 's1', phase: 'transcribing', track: 'me', doneMs: 30_000, totalMs: 120_000, startedAt: new Date().toISOString(), tail: [] } as unknown as TranscribeJob;
    render(<RecorderFar id="recorder" onOpen={hoisted.open} r={rec({ transcribing: job })} />);
    expect(screen.getByTestId('recorder-far').dataset.state).toBe('transcribing');
    expect(screen.getByTestId('recorder-far-pct').textContent).toBe('25%');
    expect(screen.getByTestId('recorder-far').textContent).toContain('Réunion');
  });

  it('🎭 no measured total: no percentage, never a 0 % somebody made up', () => {
    const job = { sessionId: 's1', phase: 'loading', track: null, doneMs: 0, totalMs: null, startedAt: new Date().toISOString(), tail: [] } as unknown as TranscribeJob;
    render(<RecorderFar id="recorder" onOpen={hoisted.open} r={rec({ transcribing: job })} />);
    expect(screen.queryByTestId('recorder-far-pct')).toBeNull();
  });

  it('a recording playing shows its name and where it is', () => {
    snap = { sessionId: 's2', state: 'playing', positionMs: 65_000, durationMs: 1_790_000, error: null };
    render(<RecorderFar id="recorder" onOpen={hoisted.open} r={rec()} />);
    expect(screen.getByTestId('recorder-far').dataset.state).toBe('listening');
    expect(screen.getByTestId('recorder-far').textContent).toContain('Appel');
    expect(screen.getByTestId('recorder-far').textContent).toContain('1:05 / 29:50');
  });

  it('a press from afar brings the camera to the window', () => {
    render(<RecorderFar id="recorder" onOpen={hoisted.open} r={rec()} />);
    fireEvent.click(screen.getByTestId('recorder-far-open'));
    expect(hoisted.focus).toHaveBeenCalledWith('recorder');
  });

  it('a transcription can be stopped from afar, and the stop does not move the camera', () => {
    const cancelTranscribe = vi.fn(async () => undefined);
    const job = { sessionId: 's1', phase: 'transcribing', track: 'me', doneMs: 30_000, totalMs: 120_000, startedAt: new Date().toISOString(), tail: [] } as unknown as TranscribeJob;
    render(<RecorderFar id="recorder" onOpen={hoisted.open} r={rec({ transcribing: job, cancelTranscribe })} />);
    fireEvent.click(screen.getByTestId('recorder-far-stop'));
    expect(cancelTranscribe).toHaveBeenCalledTimes(1);
    expect(hoisted.focus).not.toHaveBeenCalled();
  });

  it('⛔ no stop button when nothing is being transcribed, nor over a recording', () => {
    const job = { sessionId: 's1', phase: 'transcribing', track: 'me', doneMs: 1, totalMs: 10, startedAt: new Date().toISOString(), tail: [] } as unknown as TranscribeJob;
    const { unmount } = render(<RecorderFar id="recorder" onOpen={hoisted.open} r={rec()} />);
    expect(screen.queryByTestId('recorder-far-stop')).toBeNull();
    unmount();
    render(<RecorderFar id="recorder" onOpen={hoisted.open} r={rec({ active: { id: 's3', startedAt: new Date().toISOString() }, transcribing: job })} />);
    expect(screen.queryByTestId('recorder-far-stop')).toBeNull();
  });
});

describe('RecorderFar — the newest recordings at rest (doc 112 §17.2)', () => {
  const day = (id: string, d: string, over: Partial<RecordingSession> = {}): RecordingSession =>
    ({ ...S1, id, label: `Rec ${id}`, startedAt: `2026-11-${d}T10:00:00.000Z`, ...over });

  it('the five newest, newest first, whatever order the list came in', () => {
    const sessions = ['03', '01', '06', '02', '05', '04'].map(d => day(`d${d}`, d));
    render(<RecorderFar id="recorder" onOpen={hoisted.open} r={rec({ sessions })} />);
    const rows = screen.getByTestId('recorder-far-recent').querySelectorAll('li');
    expect([...rows].map(li => li.dataset.testid)).toEqual(
      ['recorder-far-row-d06', 'recorder-far-row-d05', 'recorder-far-row-d04', 'recorder-far-row-d03', 'recorder-far-row-d02']);
  });

  it.each([['summary'], ['tasks'], ['thread']] as const)('the %s door opens that recording there AND brings the camera', (where) => {
    render(<RecorderFar id="recorder" onOpen={hoisted.open} r={rec()} />);
    fireEvent.click(screen.getByTestId(`recorder-far-${where}-s1`));
    expect(hoisted.open).toHaveBeenCalledTimes(1);
    expect(hoisted.open).toHaveBeenCalledWith('s1', where);
    expect(hoisted.focus).toHaveBeenCalledTimes(1);
    expect(hoisted.focus).toHaveBeenCalledWith('recorder');
  });

  it('a press on the row itself opens its transcript', () => {
    render(<RecorderFar id="recorder" onOpen={hoisted.open} r={rec()} />);
    fireEvent.click(screen.getByTestId('recorder-far-row-s2'));
    expect(hoisted.open).toHaveBeenCalledWith('s2', 'thread');
    expect(hoisted.focus).toHaveBeenCalledWith('recorder');
  });

  it('a press in the gaps around the rows brings the camera and opens nothing', () => {
    render(<RecorderFar id="recorder" onOpen={hoisted.open} r={rec()} />);
    fireEvent.click(screen.getByTestId('recorder-far-recent'));
    expect(hoisted.focus).toHaveBeenCalledWith('recorder');
    expect(hoisted.open).not.toHaveBeenCalled();
  });

  it('⛔ a press on a row reaches the camera once, not twice', () => {
    render(<RecorderFar id="recorder" onOpen={hoisted.open} r={rec()} />);
    fireEvent.click(screen.getByTestId('recorder-far-row-s2'));
    expect(hoisted.focus).toHaveBeenCalledTimes(1);
  });

  it('⛔ a recording not transcribed offers no door, and says so', () => {
    render(<RecorderFar id="recorder" onOpen={hoisted.open} r={rec()} />);
    expect(screen.queryByTestId('recorder-far-summary-s2')).toBeNull();
    expect(screen.queryByTestId('recorder-far-tasks-s2')).toBeNull();
    expect(screen.getByTestId('recorder-far-row-s2').textContent).toContain('to transcribe');
    expect(screen.getByTestId('recorder-far-summary-s1')).toBeTruthy();
  });

  it('⛔ no rows over a recording, a transcription or a playback: the urgent thing says itself alone', () => {
    const job = { sessionId: 's1', phase: 'transcribing', track: 'me', doneMs: 1, totalMs: 10, startedAt: new Date().toISOString(), tail: [] } as unknown as TranscribeJob;
    const { unmount } = render(<RecorderFar id="recorder" onOpen={hoisted.open} r={rec({ transcribing: job })} />);
    expect(screen.queryByTestId('recorder-far-recent')).toBeNull();
    unmount();
    snap = { sessionId: 's2', state: 'playing', positionMs: 0, durationMs: null, error: null };
    render(<RecorderFar id="recorder" onOpen={hoisted.open} r={rec()} />);
    expect(screen.queryByTestId('recorder-far-recent')).toBeNull();
  });

  it('🎭 a list that could not be read says so from afar, not « loading » forever', () => {
    render(<RecorderFar id="recorder" onOpen={hoisted.open} r={rec({ sessions: [], listState: 'failed' })} />);
    expect(screen.getByTestId('recorder-far-count').textContent).toBe('—');
    expect(screen.getByTestId('recorder-far-unreadable').textContent).toBe('Could not read the recordings.');
    expect(screen.queryByTestId('recorder-far-recent')).toBeNull();
  });

  it('🎭 a list not read yet: « — » and no rows, never a confident 0', () => {
    render(<RecorderFar id="recorder" onOpen={hoisted.open} r={rec({ sessions: [], listState: 'loading' })} />);
    expect(screen.getByTestId('recorder-far-count').textContent).toBe('—');
    expect(screen.queryByTestId('recorder-far-unreadable')).toBeNull();
    expect(screen.queryByTestId('recorder-far-recent')).toBeNull();
    expect(screen.queryByTestId('recorder-far-year')).toBeNull();
  });

  it("the year's transcribed length, rounded to the minute", () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-10T12:00:00.000Z'));
    render(<RecorderFar id="recorder" onOpen={hoisted.open} r={rec()} />);
    // S1 lasts 29:50 and is transcribed; S2 is not.
    expect(screen.getByTestId('recorder-far-year').textContent).toBe('30 min transcribed in 2026');
  });

  it('the year line is a baseline: under the rows, out of the face, and a press on it brings the camera', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-10T12:00:00.000Z'));
    render(<RecorderFar id="recorder" onOpen={hoisted.open} r={rec()} />);
    const year = screen.getByTestId('recorder-far-year');
    expect(screen.getByTestId('recorder-far-open').contains(year)).toBe(false);
    expect(screen.getByTestId('recorder-far-recent').compareDocumentPosition(year) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(year.className).toBe('rec-far-foot');
    fireEvent.click(year);
    expect(hoisted.focus).toHaveBeenCalledWith('recorder');
    expect(hoisted.open).not.toHaveBeenCalled();
  });

  it('🎭 a transcribed recording of unknown length makes it a floor (≥); nothing transcribed this year draws nothing', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-10T12:00:00.000Z'));
    const unknown = { ...S1, id: 's9', tracks: {} };
    const { unmount } = render(<RecorderFar id="recorder" onOpen={hoisted.open} r={rec({ sessions: [S1, unknown] })} />);
    expect(screen.getByTestId('recorder-far-year').textContent).toBe('≥ 30 min transcribed in 2026');
    unmount();
    vi.setSystemTime(new Date('2027-01-02T12:00:00.000Z'));
    render(<RecorderFar id="recorder" onOpen={hoisted.open} r={rec()} />);
    expect(screen.queryByTestId('recorder-far-year')).toBeNull();
  });
});
