// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * « Suivre en direct » (doc 154 lot 9): a gesture starts the live view, the
 * line under it says what main says, and a refusal is said with its code.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import LiveToggle from './LiveToggle';

function state(over: Partial<MeetingLiveState> = {}): MeetingLiveState {
  return {
    sessionId: 'rec1', phase: 'live', pause: null, reason: null, error: null, modelId: 'm', device: 'cpu',
    startedAt: '2026-10-14T10:00:00.000Z', lines: [], pending: [], lagMs: 0, behind: false, skippedMs: 0, topics: [],
    ...over,
  };
}

let push: ((s: MeetingLiveState | null) => void) | null = null;
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(window.mnemo.recorder.onLive).mockImplementation((cb) => { push = cb; return () => undefined; });
});

describe('LiveToggle', () => {
  it('starts nothing on its own: the view starts on the click', async () => {
    vi.mocked(window.mnemo.recorder.liveStart).mockResolvedValueOnce({ success: true, data: state() });
    render(<LiveToggle sessionId="rec1" />);
    await new Promise((r) => setTimeout(r, 20));
    expect(window.mnemo.recorder.liveStart).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('recorder-live-toggle'));
    await waitFor(() => expect(window.mnemo.recorder.liveStart).toHaveBeenCalledTimes(1));
    expect((await screen.findByTestId('recorder-live-status')).textContent).toBeTruthy();
    expect(screen.getByTestId('recorder-live-toggle').getAttribute('aria-pressed')).toBe('true');
  });

  it('says « no engine » as main says it, and ONE click starts it again', async () => {
    // The default mock answers a view with no engine, for recording aaaaaa.
    render(<LiveToggle sessionId="aaaaaa" />);
    fireEvent.click(screen.getByTestId('recorder-live-toggle'));
    const status = await screen.findByTestId('recorder-live-status');
    expect(status.textContent).toMatch(/moteur|engine/i);
    // Stopped on its own: the button offers to start, not to stop.
    expect(screen.getByTestId('recorder-live-toggle').getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByTestId('recorder-live-toggle'));
    await waitFor(() => expect(window.mnemo.recorder.liveStart).toHaveBeenCalledTimes(2));
    expect(window.mnemo.recorder.liveStop).not.toHaveBeenCalled();
  });

  it('a running view stops on the second click', async () => {
    vi.mocked(window.mnemo.recorder.liveStart).mockResolvedValueOnce({ success: true, data: state() });
    render(<LiveToggle sessionId="rec1" />);
    fireEvent.click(screen.getByTestId('recorder-live-toggle'));
    await screen.findByTestId('recorder-live-status');
    fireEvent.click(screen.getByTestId('recorder-live-toggle'));
    await waitFor(() => expect(window.mnemo.recorder.liveStop).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByTestId('recorder-live-status')).toBeNull());
  });

  it('asks for the model the orb listens with, and the app language', async () => {
    localStorage.setItem('mnemo:stt_model', 'faster-whisper-large-v3');
    render(<LiveToggle sessionId="rec1" />);
    fireEvent.click(screen.getByTestId('recorder-live-toggle'));
    await waitFor(() => expect(window.mnemo.recorder.liveStart).toHaveBeenCalledTimes(1));
    const req = vi.mocked(window.mnemo.recorder.liveStart).mock.calls[0]![0];
    expect(req?.modelId).toBe('faster-whisper-large-v3');
    expect(typeof req?.lang).toBe('string');
    localStorage.removeItem('mnemo:stt_model');
  });

  it('never sends a model the sidecar does not run (the in-browser Whisper)', async () => {
    localStorage.setItem('mnemo:stt_model', 'Xenova/whisper-small');
    render(<LiveToggle sessionId="rec1" />);
    fireEvent.click(screen.getByTestId('recorder-live-toggle'));
    await waitFor(() => expect(window.mnemo.recorder.liveStart).toHaveBeenCalledTimes(1));
    expect(vi.mocked(window.mnemo.recorder.liveStart).mock.calls[0]![0]?.modelId).toBeUndefined();
    localStorage.removeItem('mnemo:stt_model');
  });

  it('follows the pushes, and ignores a view about another recording', async () => {
    render(<LiveToggle sessionId="rec1" />);
    push!(state({ behind: true, lagMs: 45_000 }));
    expect((await screen.findByTestId('recorder-live-status')).textContent).toContain('45');
    push!(state({ sessionId: 'other' }));
    await waitFor(() => expect(screen.queryByTestId('recorder-live-status')).toBeNull());
  });

  it('a refusal is said with its code', async () => {
    vi.mocked(window.mnemo.recorder.liveStart).mockResolvedValueOnce({ success: false, error: 'NOT_RECORDING' });
    render(<LiveToggle sessionId="rec1" />);
    fireEvent.click(screen.getByTestId('recorder-live-toggle'));
    expect((await screen.findByRole('alert')).textContent).toContain('NOT_RECORDING');
  });
});
