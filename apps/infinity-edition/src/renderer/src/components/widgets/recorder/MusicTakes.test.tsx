// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MusicTakes.test — the list of music takes (doc 249 §6): what a row says,
 * what it offers, and above all what it does NOT offer.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';
import type { UseRecorder } from './useRecorder';

// The player is exercised by its own suite; here it only has to be there or not.
vi.mock('./SessionPlayerBar', () => ({
  default: ({ session }: { session: { id: string } }) => <div data-testid={`row-player-${session.id}`} />,
}));

import MusicTakes from './MusicTakes';

const take = (over: Partial<RecordingSession> = {}): RecordingSession => ({
  id: 'beat01', kind: 'music', sampleRate: 48_000, channels: 2,
  startedAt: '2026-11-19T10:00:00.000Z', endedAt: '2026-11-19T10:01:30.000Z', systemAudio: true,
  tracks: { mix: { file: 'mix.wav', bytes: 17_280_044, durationMs: 90_000 } }, dir: 'C:/rec/beat',
  ...over,
});

function rec(over: Partial<UseRecorder> = {}): UseRecorder {
  return {
    musicTakes: [take()], listState: 'ready', active: null,
    reveal: vi.fn(async () => {}), remove: vi.fn(async () => {}), refresh: vi.fn(async () => {}),
    transcribe: vi.fn(), rename: vi.fn(),
    ...over,
  } as unknown as UseRecorder;
}

beforeEach(() => { cleanup(); });
afterEach(() => { vi.useRealTimers(); });

describe('a take\'s row', () => {
  it('says its length, its size and its format', () => {
    render(<MusicTakes r={rec()} />);
    expect(screen.getByTestId('take-duration-beat01').textContent).toBe('1:30');
    expect(screen.getByTestId('take-beat01').textContent).toContain('16.5 MB');
    expect(screen.getByTestId('take-format-beat01').textContent).toBe('48 kHz · stereo');
  });

  it('says the format that was measured, whatever it is', () => {
    render(<MusicTakes r={rec({ musicTakes: [take({ sampleRate: 44_100, channels: 1 })] })} />);
    expect(screen.getByTestId('take-format-beat01').textContent).toBe('44.1 kHz · mono');
  });

  it('🎭 says no format at all when none was measured', () => {
    render(<MusicTakes r={rec({ musicTakes: [take({ sampleRate: undefined, channels: undefined })] })} />);
    expect(screen.queryByTestId('take-format-beat01')).toBeNull();
    expect(screen.getByTestId('take-beat01').textContent).not.toMatch(/kHz/);
  });

  it('shows its name when it has one, with its date beside it', () => {
    render(<MusicTakes r={rec({ musicTakes: [take({ label: 'Bass loop' })] })} />);
    const row = screen.getByTestId('take-beat01');
    expect(row.querySelector('.rec-row-title')?.textContent).toBe('Bass loop');
    expect(row.querySelectorAll('.rec-row-meta span').length).toBeGreaterThanOrEqual(4);
  });

  it('plays with the Recorder\'s own player, and opens its folder', () => {
    const r = rec();
    render(<MusicTakes r={r} />);
    expect(screen.getByTestId('row-player-beat01')).toBeTruthy();
    fireEvent.click(screen.getByTestId('take-reveal-beat01'));
    expect(r.reveal).toHaveBeenCalledWith('beat01');
  });

  it('🚨 offers NO transcription, summary, tasks or export: there is no door to them here', () => {
    const r = rec();
    render(<MusicTakes r={r} />);
    const list = screen.getByTestId('music-takes');
    // Every control of the row, by what it says it does.
    const controls = Array.from(list.querySelectorAll('button')).map(b => b.getAttribute('aria-label') ?? b.textContent ?? '');
    expect(controls).toHaveLength(2);
    for (const label of controls) {
      expect(label).not.toMatch(/transcri|summar|résum|task|tâche|export|markdown/i);
    }
    // No ⋯ menu, no « open » that would lead to the transcript panel.
    expect(list.querySelector('[data-testid^="menu-"]')).toBeNull();
    expect(list.querySelector('[data-testid^="open-"]')).toBeNull();
    expect(list.querySelector('[data-testid^="transcribe-"]')).toBeNull();
    expect(list.querySelector('[data-testid^="tile-transcribe-"]')).toBeNull();
    // A press on the row itself does nothing: it is not a button.
    fireEvent.click(screen.getByTestId('take-beat01'));
    expect(r.transcribe).not.toHaveBeenCalled();
  });

  it('asks twice before deleting, and the arm lapses on its own', () => {
    vi.useFakeTimers();
    const r = rec();
    render(<MusicTakes r={r} />);
    const del = screen.getByTestId('take-delete-beat01');
    fireEvent.click(del);
    expect(r.remove).not.toHaveBeenCalled();
    expect(del.className).toContain('rec-danger');
    // Left armed: it lapses, and the next press arms again instead of deleting.
    act(() => { vi.advanceTimersByTime(5_100); });
    expect(del.className).not.toContain('rec-danger');
    fireEvent.click(del);
    expect(r.remove).not.toHaveBeenCalled();
    fireEvent.click(del);
    expect(r.remove).toHaveBeenCalledTimes(1);
    expect(r.remove).toHaveBeenCalledWith('beat01');
  });

  it('says an interrupted take is one', () => {
    render(<MusicTakes r={rec({ musicTakes: [take({ endedAt: null })] })} />);
    expect(screen.getByTestId('take-beat01').querySelector('.rec-pill-warn')).toBeTruthy();
  });
});

describe('while a recording runs', () => {
  it('nothing plays: what is heard now would be recorded', () => {
    render(<MusicTakes r={rec({ active: { id: 'other', startedAt: new Date().toISOString() } })} />);
    expect(screen.queryByTestId('row-player-beat01')).toBeNull();
    // The folder still opens, and the take can still be deleted.
    expect(screen.getByTestId('take-reveal-beat01')).toBeTruthy();
    expect(screen.getByTestId('take-delete-beat01')).toBeTruthy();
  });

  it('the take being recorded can be neither played nor deleted', () => {
    const live = take({ id: 'live01', endedAt: null, tracks: {}, sampleRate: undefined, channels: undefined });
    render(<MusicTakes r={rec({ musicTakes: [live], active: { id: 'live01', startedAt: live.startedAt } })} />);
    expect(screen.queryByTestId('row-player-live01')).toBeNull();
    expect(screen.queryByTestId('take-delete-live01')).toBeNull();
    // 🎭 Its length is not known yet: « — », never 0:00.
    expect(screen.getByTestId('take-duration-live01').textContent).toBe('—');
  });
});

describe('the four states of the list (rule 11)', () => {
  it('loading is not « no take »', () => {
    render(<MusicTakes r={rec({ listState: 'loading', musicTakes: [] })} />);
    expect(screen.getByTestId('music-takes-loading')).toBeTruthy();
    expect(screen.queryByTestId('music-takes-empty')).toBeNull();
  });

  it('a list that could not be read says so and offers to try again', () => {
    const r = rec({ listState: 'failed', musicTakes: [] });
    render(<MusicTakes r={r} />);
    fireEvent.click(screen.getByTestId('music-takes-failed').querySelector('button')!);
    expect(r.refresh).toHaveBeenCalled();
    expect(screen.queryByTestId('music-takes-empty')).toBeNull();
  });

  it('no take yet', () => {
    render(<MusicTakes r={rec({ musicTakes: [] })} />);
    expect(screen.getByTestId('music-takes-empty')).toBeTruthy();
  });

  it('the takes, in the order the hook gives them', () => {
    render(<MusicTakes r={rec({ musicTakes: [take({ id: 'b' }), take({ id: 'a' })] })} />);
    const ids = Array.from(screen.getByTestId('music-takes-list').children).map(el => el.getAttribute('data-testid'));
    expect(ids).toEqual(['take-b', 'take-a']);
  });

  it('survives a hook that has no list of takes at all (an older fake)', () => {
    render(<MusicTakes r={rec({ musicTakes: undefined as never })} />);
    expect(screen.getByTestId('music-takes-empty')).toBeTruthy();
  });
});
