// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * QueueBar.test — the line in one sentence: which file, how much audio is
 * left, and what happened once it ended (doc 112 §13).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import QueueBar from './QueueBar';

const item = (sessionId: string, state: RecorderQueueItem['state'], over: Partial<RecorderQueueItem> = {}): RecorderQueueItem =>
  ({ sessionId, modelId: 'm', state, plannedMs: 60_000, ...over });
const queue = (items: RecorderQueueItem[], over: Partial<RecorderQueueState> = {}): RecorderQueueState =>
  ({ items, startedAt: '2026-10-21T12:00:00.000Z', stopping: false, ...over });
const nameOf = (id: string) => `file-${id}`;

beforeEach(() => cleanup());

describe('QueueBar', () => {
  it('names the file running, its position, and the AUDIO left', () => {
    render(<QueueBar
      queue={queue([item('a', 'done'), item('b', 'running'), item('c', 'waiting')])}
      job={{ sessionId: 'b', doneMs: 30_000 } as TranscribeJob}
      nameOf={nameOf} onStop={() => undefined}
    />);
    const bar = screen.getByTestId('queue-bar');
    expect(bar.textContent).toContain('2/3');
    expect(bar.textContent).toContain('file-b');
    // 30 s left of b + 60 s of c.
    expect(screen.getByTestId('queue-remaining').textContent).toContain('1:30');
  });

  it('🎭 shows no remainder when a length is unknown, never a partial one', () => {
    render(<QueueBar
      queue={queue([item('a', 'running'), item('b', 'waiting', { plannedMs: null })])}
      job={null} nameOf={nameOf} onStop={() => undefined}
    />);
    expect(screen.queryByTestId('queue-remaining')).toBeNull();
  });

  it('stops on demand, and says it is stopping instead of offering stop twice', () => {
    const onStop = vi.fn();
    const { rerender } = render(<QueueBar queue={queue([item('a', 'running')])} job={null} nameOf={nameOf} onStop={onStop} />);
    fireEvent.click(screen.getByTestId('queue-stop'));
    expect(onStop).toHaveBeenCalledTimes(1);
    rerender(<QueueBar queue={queue([item('a', 'running')], { stopping: true })} job={null} nameOf={nameOf} onStop={onStop} />);
    expect((screen.getByTestId('queue-stop') as HTMLButtonElement).disabled).toBe(true);
  });

  it('says how a finished line ended, with its failures counted, and closes on demand', () => {
    const ended = queue([item('a', 'done'), item('b', 'failed', { error: 'NO_AUDIO' })],
      { ended: { at: '2026-10-21T13:00:00.000Z', reason: 'done' } });
    const { rerender } = render(<QueueBar queue={ended} job={null} nameOf={nameOf} onStop={() => undefined} />);
    expect(screen.getByTestId('queue-bar').textContent).toMatch(/1.*1/);
    expect(screen.queryByTestId('queue-stop')).toBeNull();
    fireEvent.click(screen.getByRole('button'));
    expect(screen.queryByTestId('queue-bar')).toBeNull();
    // A NEW run shows again: the bar was closed for that run, not forever.
    rerender(<QueueBar queue={{ ...ended, startedAt: '2026-10-21T14:00:00.000Z' }} job={null} nameOf={nameOf} onStop={() => undefined} />);
    expect(screen.getByTestId('queue-bar')).toBeTruthy();
  });

  it('gives a fatal end its sentence AND its raw code', () => {
    render(<QueueBar
      queue={queue([item('a', 'failed', { error: 'MODEL_NOT_INSTALLED' })],
        { ended: { at: 'x', reason: 'fatal', error: 'MODEL_NOT_INSTALLED' } })}
      job={null} nameOf={nameOf} onStop={() => undefined}
    />);
    expect(screen.getByTestId('queue-bar').textContent).toContain('MODEL_NOT_INSTALLED');
  });

  it('says how many transcripts did not reach the vault', () => {
    render(<QueueBar
      queue={queue([item('a', 'done', { fileError: 'NO_TARGET' })], { ended: { at: 'x', reason: 'done' } })}
      job={null} nameOf={nameOf} onStop={() => undefined}
    />);
    expect(screen.getByTestId('queue-bar').textContent).toMatch(/1/);
  });
});
