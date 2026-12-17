// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SessionPlayerBar.test — what the bar shows for the player's state, and what
 * a press asks of it. The engine itself is pinned in sessionPlayer.test.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import type { PlayerSnapshot } from './sessionPlayer';

let snap: PlayerSnapshot = { sessionId: null, state: 'idle', positionMs: 0, durationMs: null, error: null };
const player = vi.hoisted(() => ({
  play: vi.fn(), pause: vi.fn(), seek: vi.fn(), retain: vi.fn(() => () => {}),
}));
vi.mock('./sessionPlayer', () => ({
  subscribe: () => () => {},
  getSnapshot: () => snap,
  getLevel: () => 0,
  play: player.play,
  pause: player.pause,
  seek: player.seek,
  retain: player.retain,
}));

import SessionPlayerBar from './SessionPlayerBar';

const SESSION = { id: 's1', tracks: { me: { durationMs: 90_000 }, them: { durationMs: 80_000 } } };

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  snap = { sessionId: null, state: 'idle', positionMs: 0, durationMs: null, error: null };
});

describe('SessionPlayerBar', () => {
  it('shows the length of the longest track and a scrub bar over it', () => {
    render(<SessionPlayerBar session={SESSION} />);
    expect(screen.getByTestId('session-time').textContent).toBe('0:00 / 1:30');
    expect(screen.getByTestId('session-seek').getAttribute('max')).toBe('90000');
  });

  it('🎭 no measured length: no scrub bar and no total, the button still plays', () => {
    render(<SessionPlayerBar session={{ id: 's1', tracks: { me: { durationMs: 0 } } }} />);
    expect(screen.queryByTestId('session-seek')).toBeNull();
    expect(screen.getByTestId('session-time').textContent).toBe('0:00');
    fireEvent.click(screen.getByTestId('session-play'));
    expect(player.play).toHaveBeenCalled();
  });

  it('a press stops the line excerpt first, then plays this recording', () => {
    const order: string[] = [];
    player.play.mockImplementation(() => order.push('play'));
    render(<SessionPlayerBar session={SESSION} onBeforePlay={() => order.push('stopExcerpt')} />);
    fireEvent.click(screen.getByTestId('session-play'));
    expect(order).toEqual(['stopExcerpt', 'play']);
  });

  it('while this recording plays, the button pauses and the clock runs', () => {
    snap = { sessionId: 's1', state: 'playing', positionMs: 65_000, durationMs: 90_000, error: null };
    render(<SessionPlayerBar session={SESSION} />);
    expect(screen.getByTestId('session-time').textContent).toBe('1:05 / 1:30');
    fireEvent.click(screen.getByTestId('session-play'));
    expect(player.pause).toHaveBeenCalled();
    expect(player.play).not.toHaveBeenCalled();
  });

  it('another recording playing leaves this bar at rest', () => {
    snap = { sessionId: 'other', state: 'playing', positionMs: 65_000, durationMs: 90_000, error: null };
    render(<SessionPlayerBar session={SESSION} />);
    expect(screen.getByTestId('session-time').textContent).toBe('0:00 / 1:30');
    expect(screen.getByTestId('session-play').getAttribute('aria-label')).toBe('Play the recording');
  });

  it('🚨 a drag is committed on release, never per pixel', () => {
    render(<SessionPlayerBar session={SESSION} />);
    const seek = screen.getByTestId('session-seek');
    fireEvent.change(seek, { target: { value: '30000' } });
    fireEvent.change(seek, { target: { value: '45000' } });
    expect(player.seek).not.toHaveBeenCalled();
    expect(screen.getByTestId('session-time').textContent).toBe('0:45 / 1:30');
    fireEvent.pointerUp(seek);
    expect(player.seek).toHaveBeenCalledTimes(1);
    expect(player.seek).toHaveBeenCalledWith(SESSION, 45_000);
  });

  it('a failure is said with its code, on this recording only', () => {
    snap = { sessionId: 's1', state: 'error', positionMs: 0, durationMs: 90_000, error: 'SLICE_TIMEOUT' };
    render(<SessionPlayerBar session={SESSION} />);
    expect(screen.getByTestId('session-player-error').textContent).toContain('SLICE_TIMEOUT');
  });

  it('keeps the player alive while shown', () => {
    render(<SessionPlayerBar session={SESSION} />);
    expect(player.retain).toHaveBeenCalledTimes(1);
  });
});

describe('SessionPlayerBar in a row', () => {
  it('stays one round button at rest: a list of waves would be a wall', () => {
    render(<SessionPlayerBar session={SESSION} compact />);
    expect(screen.getByTestId('row-play-s1')).toBeTruthy();
    expect(screen.queryByTestId('row-wave-s1')).toBeNull();
    expect(screen.queryByTestId('row-time-s1')).toBeNull();
  });

  it('opens its wave and clock once it is the one being heard', () => {
    snap = { sessionId: 's1', state: 'playing', positionMs: 5_000, durationMs: 90_000, error: null };
    render(<SessionPlayerBar session={SESSION} compact />);
    expect(screen.getByTestId('row-wave-s1')).toBeTruthy();
    expect(screen.getByTestId('row-time-s1').textContent).toBe('0:05');
    expect(screen.queryByTestId('session-seek')).toBeNull();
  });

  it('a row in error says it in its button, never in a line squeezed into the pill', () => {
    snap = { sessionId: 's1', state: 'error', positionMs: 0, durationMs: 90_000, error: 'SLICE_TIMEOUT' };
    render(<SessionPlayerBar session={SESSION} compact />);
    expect(screen.queryByTestId('session-player-error')).toBeNull();
    expect(screen.getByTestId('row-play-s1').getAttribute('title')).toContain('SLICE_TIMEOUT');
  });
});

