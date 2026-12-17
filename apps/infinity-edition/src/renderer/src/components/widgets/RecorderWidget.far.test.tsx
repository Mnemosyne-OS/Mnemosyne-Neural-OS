// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RecorderWidget.far.test — a press from afar on one of the newest recordings,
 * through the whole widget (doc 112 §17.2): the far view hands the recording
 * and the view to the widget, the widget opens the panel there.
 *
 * The pieces are pinned on their own (RecorderFar.test, TranscriptPanel.test);
 * what only this file can see is the wiring between them, including the key
 * that makes a second press land on the view pressed.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

const hoisted = vi.hoisted(() => ({ far: true, focus: vi.fn() }));
vi.mock('./WidgetShell', () => ({
  default: ({ children, title }: { children: ReactNode; title: string }) => (
    <div data-testid="shell" data-title={title}>{children}</div>
  ),
}));
vi.mock('./recorder/dualCapture', () => ({ startDualCapture: vi.fn() }));
vi.mock('../../hooks/useFarView', () => ({ useFarView: () => hoisted.far }));
// The camera arriving is what wakes the window up: the mock does both.
vi.mock('../canvas/canvasPan', () => ({
  requestWidgetFocus: (id: string) => { hoisted.focus(id); hoisted.far = false; },
}));

import RecorderWidget from './RecorderWidget';

const props = {
  id: 'recorder' as never, initialX: 0, initialY: 0, zIndex: 1,
  canvasRef: { current: null }, others: [],
  onFocus: vi.fn(), onClose: vi.fn(), onDragEnd: vi.fn(), onResizeEnd: vi.fn(), onGuide: vi.fn(),
};
type Channel = 'capabilities' | 'list' | 'transcript';
const api = () => window.mnemo.recorder as unknown as Record<Channel, ReturnType<typeof vi.fn>>;

const SESSIONS = [
  {
    id: 'older', startedAt: '2026-11-02T09:00:00.000Z', endedAt: '2026-11-02T09:30:00.000Z', systemAudio: true,
    tracks: { me: { file: 'me.wav', bytes: 10, durationMs: 1_800_000 } }, dir: 'C:/rec/older', label: 'Point équipe', transcript: true,
  },
  {
    id: 'newer', startedAt: '2026-11-09T09:00:00.000Z', endedAt: '2026-11-09T09:20:00.000Z', systemAudio: true,
    tracks: { me: { file: 'me.wav', bytes: 10, durationMs: 1_200_000 } }, dir: 'C:/rec/newer', label: 'Appel client', transcript: true,
  },
];
const TRANSCRIPT = {
  version: 1, createdAt: '2026-11-09T09:21:00.000Z', model: 'faster-whisper-large-v3-turbo', device: 'cuda', language: 'fr',
  tracks: { me: { lines: 2, durationMs: 1_200_000 } },
  lines: [
    { track: 'me', startMs: 1_000, endMs: 3_000, text: 'On fait le point' },
    { track: 'me', startMs: 5_000, endMs: 8_000, text: 'Je rappelle jeudi' },
  ],
};

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  hoisted.far = true;
  api().capabilities.mockResolvedValue({ success: true, data: { systemAudio: true, platform: 'win32', dir: 'C:/rec' } });
  api().list.mockResolvedValue({
    success: true,
    data: {
      active: null, transcribing: null, readiness: { engineReady: true, models: ['faster-whisper-large-v3-turbo'] }, live: null,
      sessions: SESSIONS, batches: [], batchesUnreadable: false, queue: null,
    },
  });
  api().transcript.mockResolvedValue({ success: true, data: { state: 'ok', transcript: TRANSCRIPT } });
  window.mnemo.model.infer = vi.fn().mockResolvedValue({ success: false, error: 'NOT_IN_TEST' });
});

describe('a press from afar opens the recording where it was pressed', () => {
  it('« summary » on the newest: the camera comes, and the summary page of THAT recording opens', async () => {
    render(<RecorderWidget {...props} />);
    fireEvent.click(await screen.findByTestId('recorder-far-summary-newer'));
    expect(hoisted.focus).toHaveBeenCalledWith('recorder');
    expect(await screen.findByTestId('summary-run')).toBeTruthy();
    expect(api().transcript).toHaveBeenLastCalledWith('newer');
    expect(window.mnemo.model.infer).not.toHaveBeenCalled();
  });

  it('« tasks »: the tasks button is lit, not pressed', async () => {
    render(<RecorderWidget {...props} />);
    fireEvent.click(await screen.findByTestId('recorder-far-tasks-older'));
    const button = await screen.findByTestId('open-follow-up');
    await waitFor(() => expect(button.dataset.lit).toBe('yes'));
    expect(api().transcript).toHaveBeenLastCalledWith('older');
    expect(window.mnemo.model.infer).not.toHaveBeenCalled();
  });

  it('a second press from afar, on the recording already open, lands on the view pressed', async () => {
    const { rerender } = render(<RecorderWidget {...props} />);
    fireEvent.click(await screen.findByTestId('recorder-far-thread-newer'));
    expect(await screen.findByTestId('open-summary')).toBeTruthy();
    expect(screen.queryByTestId('summary-run')).toBeNull();
    // The person steps back: the far view is drawn again over the open panel.
    hoisted.far = true;
    rerender(<RecorderWidget {...props} />);
    fireEvent.click(await screen.findByTestId('recorder-far-summary-newer'));
    expect(await screen.findByTestId('summary-run')).toBeTruthy();
  });
});
