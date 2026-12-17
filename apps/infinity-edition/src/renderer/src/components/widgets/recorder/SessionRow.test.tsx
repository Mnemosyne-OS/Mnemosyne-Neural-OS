// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SessionRow.test — one row: its pill, its facts, and destructive actions that
 * ask twice (doc 112 §14).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';
import SessionRow, { type SessionRowProps } from './SessionRow';

const s = (over: Partial<RecordingSession> = {}): RecordingSession => ({
  id: 'abc', startedAt: '2026-10-21T10:00:00.000Z', endedAt: '2026-10-21T10:01:00.000Z', systemAudio: false,
  tracks: { solo: { file: 'audio.wav', bytes: 2 * 1024 * 1024, durationMs: 90_000 } }, dir: '/r/abc',
  label: 'Interview 3', imported: { name: 'interview 3.mp3' }, transcript: true, ...over,
});

function props(over: Partial<SessionRowProps> = {}): SessionRowProps {
  return {
    session: s(), status: 'transcribed', queueItem: null, job: null,
    selecting: false, selected: false, onToggleSelect: vi.fn(),
    renaming: false, onRenameStart: vi.fn(), onRenameDone: vi.fn(),
    onOpen: vi.fn(), onTranscribe: vi.fn(), onExport: vi.fn(), onReveal: vi.fn(),
    onDelete: vi.fn(), onDeleteAudio: vi.fn(),
    ...over,
  };
}

beforeEach(() => { cleanup(); vi.useRealTimers(); });

describe('SessionRow', () => {
  it('says its facts on one line, and its status in one pill', () => {
    render(<SessionRow {...props()} />);
    const row = screen.getByTestId('session-abc');
    expect(row.textContent).toContain('Interview 3');
    expect(row.textContent).toContain('1:30');
    expect(row.textContent).toContain('2.0 MB');
    expect(screen.getByTestId('status-abc').className).toContain('rec-pill-ok');
  });

  it('a session without audio says so instead of a size, and keeps its length', () => {
    render(<SessionRow {...props({ session: s({ tracks: {}, audioRemoved: { at: 'x', bytes: 1, durationMs: 90_000 } }) })} />);
    expect(screen.getByTestId('no-audio-abc')).toBeTruthy();
    expect(screen.getByTestId('session-abc').textContent).toContain('1:30');
    expect(screen.getByTestId('session-abc').textContent).not.toContain('MB');
  });

  it('shows the job\'s progress when this row is the one transcribing', () => {
    render(<SessionRow {...props({
      status: 'transcribing',
      job: { sessionId: 'abc', doneMs: 45_000, totalMs: 90_000 } as TranscribeJob,
    })} />);
    expect(screen.getByTestId('status-abc').textContent).toContain('50 %');
  });

  it('opens on a click, toggles instead while selecting', () => {
    const p = props();
    const { rerender } = render(<SessionRow {...p} />);
    fireEvent.click(screen.getByTestId('open-abc'));
    expect(p.onOpen).toHaveBeenCalled();
    rerender(<SessionRow {...p} selecting />);
    fireEvent.click(screen.getByTestId('open-abc'));
    expect(p.onToggleSelect).toHaveBeenCalledWith('abc');
  });

  it('🚨 deleting the audio asks twice, and says what it frees on the second', () => {
    const p = props();
    render(<SessionRow {...p} />);
    fireEvent.click(screen.getByTestId('menu-abc'));
    fireEvent.click(screen.getByTestId('delete-audio-abc'));
    expect(p.onDeleteAudio).not.toHaveBeenCalled();
    expect(screen.getByTestId('delete-audio-abc').textContent).toContain('2.0 MB');
    fireEvent.click(screen.getByTestId('delete-audio-abc'));
    expect(p.onDeleteAudio).toHaveBeenCalledTimes(1);
  });

  it('🚨 an armed deletion lapses on its own', () => {
    vi.useFakeTimers();
    const p = props();
    render(<SessionRow {...p} />);
    fireEvent.click(screen.getByTestId('menu-abc'));
    fireEvent.click(screen.getByTestId('delete-abc'));
    act(() => { vi.advanceTimersByTime(6_000); });
    fireEvent.click(screen.getByTestId('delete-abc'));
    // The second press after the lapse only arms again.
    expect(p.onDelete).not.toHaveBeenCalled();
  });

  it('offers « delete the audio » only for a transcribed row with its audio', () => {
    render(<SessionRow {...props({ session: s({ transcript: false }), status: 'pending' })} />);
    fireEvent.click(screen.getByTestId('menu-abc'));
    expect(screen.queryByTestId('delete-audio-abc')).toBeNull();
    expect(screen.queryByTestId('export-abc')).toBeTruthy();
  });

  it('hides what cannot be done: no transcribe, no export', () => {
    render(<SessionRow {...props({ onTranscribe: null, onExport: null })} />);
    fireEvent.click(screen.getByTestId('menu-abc'));
    expect(screen.queryByTestId('transcribe-abc')).toBeNull();
    expect(screen.queryByTestId('export-abc')).toBeNull();
  });

  it('the recording in flight offers neither rename nor delete', () => {
    render(<SessionRow {...props({ status: 'recording', session: s({ transcript: false }) })} />);
    fireEvent.click(screen.getByTestId('menu-abc'));
    expect(screen.queryByTestId('rename-abc')).toBeNull();
    expect(screen.queryByTestId('delete-abc')).toBeNull();
  });
});

describe('SessionRow — listen without opening (doc 112 §15)', () => {
  it('a row with audio has its own play button, and pressing it does not open the row', () => {
    const p = props();
    render(<SessionRow {...p} />);
    fireEvent.click(screen.getByTestId('row-play-abc'));
    expect(p.onOpen).not.toHaveBeenCalled();
  });

  it('⛔ no play button while selecting, while recording, once the audio is gone, on a broken row, or while any recording runs', () => {
    const cases: Partial<SessionRowProps>[] = [
      { selecting: true },
      { status: 'recording' },
      { session: s({ tracks: {}, audioRemoved: { at: 'x', bytes: 1, durationMs: 90_000 } }) },
      { session: s({ broken: true }), status: 'broken' },
      // A recording runs elsewhere: what plays would be recorded as the other side.
      { listenBlocked: true },
    ];
    for (const over of cases) {
      cleanup();
      render(<SessionRow {...props(over)} />);
      expect(screen.queryByTestId('row-play-abc'), JSON.stringify(over)).toBeNull();
    }
  });
  it('the row being transcribed can be stopped from the list, without opening it', () => {
    const stop = vi.fn();
    const onOpen = vi.fn();
    render(<SessionRow {...props({
      status: 'transcribing', onOpen, onCancelTranscribe: stop,
      job: { sessionId: 'abc', doneMs: 45_000, totalMs: 90_000 } as TranscribeJob,
    })} />);
    fireEvent.click(screen.getByTestId('cancel-abc'));
    expect(stop).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('⛔ no stop button on a row that is not transcribing, or while selecting', () => {
    for (const over of [
      { status: 'queued' as const, onCancelTranscribe: vi.fn() },
      { status: 'transcribed' as const, onCancelTranscribe: vi.fn() },
      { status: 'transcribing' as const, onCancelTranscribe: null },
      { status: 'transcribing' as const, onCancelTranscribe: vi.fn(), selecting: true },
    ]) {
      const { unmount } = render(<SessionRow {...props(over)} />);
      expect(screen.queryByTestId('cancel-abc'), JSON.stringify(over)).toBeNull();
      unmount();
    }
  });
});

describe('SessionRow — right-click and the tile (doc 112 §18.1)', () => {
  it('a right-click opens the same menu as ⋯, and keeps the native menu away', () => {
    render(<SessionRow {...props()} />);
    const row = screen.getByTestId('session-abc');
    const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    act(() => { row.dispatchEvent(ev); });
    expect(ev.defaultPrevented).toBe(true);
    expect(screen.getByTestId('menu-panel-abc')).toBeTruthy();
    expect(row.className).toContain('rec-row-menu-open');
  });

  it('⛔ no menu on right-click while a name is typed (paste lives there) or while selecting', () => {
    for (const over of [{ renaming: true }, { selecting: true }]) {
      const { unmount } = render(<SessionRow {...props(over)} />);
      const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      act(() => { screen.getByTestId('session-abc').dispatchEvent(ev); });
      expect(ev.defaultPrevented, JSON.stringify(over)).toBe(false);
      expect(screen.queryByTestId('menu-panel-abc'), JSON.stringify(over)).toBeNull();
      unmount();
    }
  });

  it('a tile still to transcribe carries its own Transcribe button', () => {
    const p = props({ variant: 'tile', status: 'pending', session: s({ transcript: false }) });
    render(<SessionRow {...p} />);
    fireEvent.click(screen.getByTestId('tile-transcribe-abc'));
    expect(p.onTranscribe).toHaveBeenCalledTimes(1);
    expect(p.onOpen).not.toHaveBeenCalled();
  });

  it('⛔ no Transcribe button on a transcribed tile, on a row, or when this machine cannot transcribe', () => {
    for (const over of [
      { variant: 'tile' as const },
      { variant: 'row' as const, status: 'pending' as const, session: s({ transcript: false }) },
      { variant: 'tile' as const, status: 'pending' as const, session: s({ transcript: false }), onTranscribe: null },
    ]) {
      const { unmount } = render(<SessionRow {...props(over)} />);
      expect(screen.queryByTestId('tile-transcribe-abc'), JSON.stringify(over)).toBeNull();
      unmount();
    }
  });

  it('a tile says what it is on one line and what state it is in on the next', () => {
    render(<SessionRow {...props({ variant: 'tile' })} />);
    const facts = screen.getByTestId('session-abc').querySelector('.rec-tile-facts')!;
    expect(facts.textContent).toContain('1:30');
    expect(facts.textContent).toContain('2.0 MB');
    expect(facts.contains(screen.getByTestId('status-abc'))).toBe(false);
  });
});
