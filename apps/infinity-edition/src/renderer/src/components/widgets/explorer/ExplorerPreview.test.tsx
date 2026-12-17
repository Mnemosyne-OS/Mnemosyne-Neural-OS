// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ExplorerPreview — a film starts at once only when it was clicked, and says it plays.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { OPEN_RECORDER_EVENT } from '../../../lib/recorderDeepLink';
import { describe, expect, it, vi } from 'vitest';
import ExplorerPreview from './ExplorerPreview';
import type { ExplorerFileRow } from './explorerView';

const film = { name: 'v.mp4', path: 'C:\\P\\v.mp4', kind: 'video', size: 1, mtime: 0, memory: 'mem' } as ExplorerFileRow;

const renderPreview = (over: Partial<React.ComponentProps<typeof ExplorerPreview>> = {}) => render(
  <ExplorerPreview
    file={film} chosenCount={1} chosenImages={0} canSendToChat={false} mediaKey="k" lang="en"
    t={(k) => k} onFullscreen={vi.fn()} onSendToChat={vi.fn()} playing={false} onPlay={vi.fn()}
    {...over}
  />,
);

describe('ExplorerPreview film', () => {
  it('a clicked film starts at once', () => {
    const { container } = renderPreview({ autoPlay: true });
    expect((container.querySelector('video') as HTMLVideoElement).autoplay).toBe(true);
  });

  it('a film reached any other way waits for play', () => {
    const { container } = renderPreview();
    expect((container.querySelector('video') as HTMLVideoElement).autoplay).toBe(false);
  });

  it('tells the window it plays, with its element', () => {
    const link = { onPlay: vi.fn(), onState: vi.fn() };
    const { container } = renderPreview({ film: link });
    const v = container.querySelector('video') as HTMLVideoElement;
    fireEvent.play(v);
    expect(link.onPlay).toHaveBeenCalledWith(film.path, v);
  });
});

describe('ExplorerPreview transcription', () => {
  it('a sound and a film offer it, a picture does not', () => {
    const sound = { ...film, name: 'a.mp3', path: 'C:\\P\\a.mp3', kind: 'audio' } as ExplorerFileRow;
    const picture = { ...film, name: 'p.jpg', path: 'C:\\P\\p.jpg', kind: 'image' } as ExplorerFileRow;
    const { unmount } = renderPreview();
    expect(screen.getByRole('button', { name: 'explorer.transcribe.button' })).toBeInTheDocument();
    unmount();
    const second = renderPreview({ file: sound });
    expect(screen.getByRole('button', { name: 'explorer.transcribe.button' })).toBeInTheDocument();
    second.unmount();
    renderPreview({ file: picture });
    expect(screen.queryByRole('button', { name: 'explorer.transcribe.button' })).toBeNull();
  });

  it('sends the film to the Recorder and opens it', async () => {
    vi.mocked(window.mnemo.recorder.list).mockResolvedValue({
      success: true,
      data: { sessions: [], active: null, transcribing: null, readiness: { engineReady: true, models: ['faster-whisper-large-v3'] }, live: null, batches: [], batchesUnreadable: false, queue: null },
    } as never);
    vi.mocked(window.mnemo.recorder.import).mockResolvedValue({ success: true, data: { imported: ['s1'], failed: [], truncated: [], batchError: null } });
    vi.mocked(window.mnemo.recorder.queueStart).mockResolvedValue({ success: true, data: { queue: {} as never } });
    const opened = vi.fn();
    window.addEventListener(OPEN_RECORDER_EVENT, opened);
    renderPreview();
    fireEvent.click(screen.getByRole('button', { name: 'explorer.transcribe.button' }));
    expect(await screen.findByText('explorer.transcribe.sent')).toBeInTheDocument();
    expect(window.mnemo.recorder.import).toHaveBeenCalledWith([film.path]);
    expect(opened).toHaveBeenCalledTimes(1);
    window.removeEventListener(OPEN_RECORDER_EVENT, opened);
  });
});
