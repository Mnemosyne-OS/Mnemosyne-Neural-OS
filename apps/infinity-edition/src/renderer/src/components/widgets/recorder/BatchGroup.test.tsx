// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BatchGroup.test — one batch as one row: what it says about itself, and the
 * one gesture that matters for thirty files (doc 112 §13).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react';
import BatchGroup from './BatchGroup';
import { TRANSCRIBE_MODEL_KEY } from './recorderModel';
import type { UseRecorder } from './useRecorder';

const s = (id: string, over: Partial<RecordingSession> = {}): RecordingSession => ({
  id, startedAt: '2026-10-21T10:00:00.000Z', endedAt: '2026-10-21T10:00:00.000Z', systemAudio: false,
  tracks: { solo: { file: 'audio.wav', bytes: 1000, durationMs: 60_000 } }, dir: `/r/${id}`,
  imported: { name: `${id}.wav` }, label: id, batch: 'B', ...over,
});
const batch = (over: Partial<RecorderBatch> = {}): RecorderBatch => ({ id: 'B', createdAt: '2026-10-21T09:00:00.000Z', name: 'Interviews', ...over });

/** The slice of the recorder hook this row reads. */
function recorder(over: Partial<UseRecorder> = {}): UseRecorder {
  return {
    readiness: { engineReady: true, models: ['faster-whisper-large-v3-turbo', 'faster-whisper-medium'] },
    queue: null,
    refresh: vi.fn(async () => {}),
    ...over,
  } as unknown as UseRecorder;
}
const renderRow = (x: RecordingSession) => <div key={x.id} data-testid={`row-${x.id}`} />;
const onDeleteAudio = vi.fn();

beforeEach(() => {
  cleanup();
  vi.mocked(window.mnemo.recorder.queueStart).mockReset();
  vi.mocked(window.mnemo.recorder.queueStart).mockResolvedValue({ success: true, data: { queue: { items: [], startedAt: 'x', stopping: false } } });
  try { localStorage.removeItem(TRANSCRIBE_MODEL_KEY); } catch { /* jsdom always has it */ }
});

describe('BatchGroup', () => {
  it('says what the batch is: files, length, size, how many are transcribed', () => {
    render(<BatchGroup batch={batch()} sessions={[s('a', { transcript: true }), s('b')]} r={recorder()} renderRow={renderRow} onDeleteAudio={onDeleteAudio} />);
    expect(screen.getByText('Interviews')).toBeTruthy();
    const meta = screen.getByTestId('batch-meta-B').textContent!;
    expect(meta).toContain('2:00');
    expect(meta).toContain('1/2');
  });

  it('offers no transcribe button once everything is transcribed: the pill says it', () => {
    render(<BatchGroup batch={batch()} sessions={[s('a', { transcript: true })]} r={recorder()} renderRow={renderRow} onDeleteAudio={onDeleteAudio} />);
    expect(screen.queryByTestId('batch-transcribe-B')).toBeNull();
    // A count with an icon, never « 1 files ».
    expect(screen.getByTestId('batch-meta-B').textContent).not.toMatch(/files|fichiers/);
  });

  it('🎭 an unnamed batch shows its date, never an invented name', () => {
    render(<BatchGroup batch={batch({ name: undefined })} sessions={[s('a')]} r={recorder()} renderRow={renderRow} onDeleteAudio={onDeleteAudio} />);
    expect(screen.getByTestId('batch-B').textContent).toMatch(/21/);
  });

  it('puts the REMAINING files on the line with the remembered model', async () => {
    localStorage.setItem(TRANSCRIBE_MODEL_KEY, 'faster-whisper-medium');
    render(<BatchGroup batch={batch()} sessions={[s('a', { transcript: true }), s('b'), s('c')]} r={recorder()} renderRow={renderRow} onDeleteAudio={onDeleteAudio} />);
    await act(async () => { fireEvent.click(screen.getByTestId('batch-transcribe-B')); });
    expect(window.mnemo.recorder.queueStart).toHaveBeenCalledWith(['b', 'c'], 'faster-whisper-medium');
  });

  it('does not put on the line again what is already waiting there', async () => {
    const r = recorder({
      queue: { items: [{ sessionId: 'b', modelId: 'm', state: 'waiting', plannedMs: 1 }], startedAt: 'x', stopping: false },
    });
    render(<BatchGroup batch={batch()} sessions={[s('b'), s('c')]} r={r} renderRow={renderRow} onDeleteAudio={onDeleteAudio} />);
    await act(async () => { fireEvent.click(screen.getByTestId('batch-transcribe-B')); });
    expect(window.mnemo.recorder.queueStart).toHaveBeenCalledWith(['c'], 'faster-whisper-large-v3-turbo');
  });

  it('turns the button off, and says why, when this machine cannot transcribe', () => {
    render(<BatchGroup batch={batch()} sessions={[s('a')]} r={recorder({ readiness: { engineReady: true, models: [] } })} renderRow={renderRow} onDeleteAudio={onDeleteAudio} />);
    const btn = screen.getByTestId('batch-transcribe-B') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.title).not.toBe('');
  });

  it('🎭 « checking » is not « no engine » while main has not answered', () => {
    render(<BatchGroup batch={batch()} sessions={[s('a')]} r={recorder({ readiness: null })} renderRow={renderRow} onDeleteAudio={onDeleteAudio} />);
    const btn = screen.getByTestId('batch-transcribe-B') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    // The engine-missing sentence points to Settings; a check in flight must not.
    expect(screen.getByTestId('batch-B').textContent).not.toMatch(/Settings|Réglages/);
  });

  it('says a refusal from main next to the batch', async () => {
    vi.mocked(window.mnemo.recorder.queueStart).mockResolvedValue({ success: false, error: 'ALREADY_TRANSCRIBING' });
    render(<BatchGroup batch={batch()} sessions={[s('a')]} r={recorder()} renderRow={renderRow} onDeleteAudio={onDeleteAudio} />);
    await act(async () => { fireEvent.click(screen.getByTestId('batch-transcribe-B')); });
    await waitFor(() => expect(screen.getByTestId('batch-message-B')).toBeTruthy());
  });

  it('opens and folds the files, drawn by the widget\'s own row', () => {
    render(<BatchGroup batch={batch()} sessions={[s('a'), s('b')]} r={recorder()} renderRow={renderRow} onDeleteAudio={onDeleteAudio} />);
    expect(screen.getByTestId('row-a')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { expanded: true }));
    expect(screen.queryByTestId('row-a')).toBeNull();
  });

  it('shows the vault it files into', () => {
    render(<BatchGroup batch={batch({ vault: { workspaceId: 'w1', name: 'Notes' } })} sessions={[s('a')]} r={recorder()} renderRow={renderRow} onDeleteAudio={onDeleteAudio} />);
    expect(screen.getByTestId('batch-vault-B').textContent).toContain('Notes');
  });

  it('🚨 gives the disk back only for TRANSCRIBED files, and only on a second press', () => {
    onDeleteAudio.mockClear();
    render(<BatchGroup batch={batch()} sessions={[
      s('a', { transcript: true }), s('b'), s('c', { transcript: true, tracks: {} }),
    ]} r={recorder()} renderRow={renderRow} onDeleteAudio={onDeleteAudio} />);
    const free = screen.getByTestId('batch-free-B');
    // One transcribed file with its audio still there: a, never b (no words
    // yet) and never c (its audio is already gone).
    expect(free.textContent).toContain('1');
    fireEvent.click(free);
    expect(onDeleteAudio).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('batch-free-B'));
    expect(onDeleteAudio).toHaveBeenCalledWith(['a']);
  });

  it('offers nothing to free when no transcribed file still has its audio', () => {
    render(<BatchGroup batch={batch()} sessions={[s('a'), s('c', { transcript: true, tracks: {} })]}
      r={recorder()} renderRow={renderRow} onDeleteAudio={onDeleteAudio} />);
    expect(screen.queryByTestId('batch-free-B')).toBeNull();
  });
});
