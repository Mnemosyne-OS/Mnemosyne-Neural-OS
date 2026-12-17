// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PlayheadFollower.test — the line under the playhead lights up, the thread
 * follows it only while the recording plays, and nothing stays lit after.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import type { PlayerSnapshot } from './sessionPlayer';

let snap: PlayerSnapshot = { sessionId: null, state: 'idle', positionMs: 0, durationMs: null, error: null };
vi.mock('./sessionPlayer', () => ({
  subscribe: () => () => {},
  getSnapshot: () => snap,
}));

import PlayheadFollower from './PlayheadFollower';

function Thread() {
  return (
    <div>
      <PlayheadFollower sessionId="s1" />
      <div data-testid="t0" data-turn-start={0} data-turn-end={4000}>a</div>
      <div data-testid="t1" data-turn-start={5000} data-turn-end={9000}>b</div>
    </div>
  );
}

afterEach(() => {
  cleanup();
  snap = { sessionId: null, state: 'idle', positionMs: 0, durationMs: null, error: null };
});

describe('PlayheadFollower', () => {
  it('lights the line under the playhead and brings it into view while playing', () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    snap = { sessionId: 's1', state: 'playing', positionMs: 6_000, durationMs: 9_000, error: null };
    render(<Thread />);
    expect(screen.getByTestId('t1').classList.contains('rec-turn-live')).toBe(true);
    expect(screen.getByTestId('t0').classList.contains('rec-turn-live')).toBe(false);
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it('paused: lit, but the thread is not pulled to it', () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    snap = { sessionId: 's1', state: 'paused', positionMs: 1_000, durationMs: 9_000, error: null };
    render(<Thread />);
    expect(screen.getByTestId('t0').classList.contains('rec-turn-live')).toBe(true);
    expect(scroll).not.toHaveBeenCalled();
  });

  it('another recording playing lights nothing here, nor does a gap between lines', () => {
    snap = { sessionId: 'other', state: 'playing', positionMs: 6_000, durationMs: 9_000, error: null };
    const { unmount } = render(<Thread />);
    expect(document.querySelector('.rec-turn-live')).toBeNull();
    unmount();
    snap = { sessionId: 's1', state: 'playing', positionMs: 4_500, durationMs: 9_000, error: null };
    render(<Thread />);
    expect(document.querySelector('.rec-turn-live')).toBeNull();
  });

  it('nothing stays lit once the follower is gone', () => {
    snap = { sessionId: 's1', state: 'playing', positionMs: 1_000, durationMs: 9_000, error: null };
    const Host = ({ follow }: { follow: boolean }) => (
      <div>
        {follow && <PlayheadFollower sessionId="s1" />}
        <div data-testid="t0" data-turn-start={0} data-turn-end={4000}>a</div>
      </div>
    );
    const { rerender } = render(<Host follow />);
    expect(screen.getByTestId('t0').classList.contains('rec-turn-live')).toBe(true);
    rerender(<Host follow={false} />);
    expect(screen.getByTestId('t0').classList.contains('rec-turn-live')).toBe(false);
  });
});
