// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * transcribeFile — the explorer hands a file to the Recorder, never decodes it
 * for a machine that cannot transcribe.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { transcribeFile } from './transcribeFile';

const ready = (models: string[], engineReady = true) => ({
  success: true,
  data: {
    sessions: [], active: null, transcribing: null, readiness: { engineReady, models }, live: null,
    batches: [], batchesUnreadable: false, queue: null,
  },
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

describe('transcribeFile', () => {
  it('imports the file and puts its session on the line with an installed model', async () => {
    vi.mocked(window.mnemo.recorder.list).mockResolvedValue(ready(['faster-whisper-large-v3']) as never);
    vi.mocked(window.mnemo.recorder.import).mockResolvedValue({ success: true, data: { imported: ['s1'], failed: [], truncated: [], batchError: null } });
    vi.mocked(window.mnemo.recorder.queueStart).mockResolvedValue({ success: true, data: { queue: {} as never } });
    expect(await transcribeFile('C:\\V\\film.mp4')).toEqual({ ok: true });
    expect(window.mnemo.recorder.import).toHaveBeenCalledWith(['C:\\V\\film.mp4']);
    expect(window.mnemo.recorder.queueStart).toHaveBeenCalledWith(['s1'], 'faster-whisper-large-v3');
  });

  it('uses the model the Recorder remembered when it is still installed', async () => {
    localStorage.setItem('mnemo:recorder_transcribe_model', 'faster-whisper-small');
    vi.mocked(window.mnemo.recorder.list).mockResolvedValue(ready(['faster-whisper-large-v3', 'faster-whisper-small']) as never);
    vi.mocked(window.mnemo.recorder.import).mockResolvedValue({ success: true, data: { imported: ['s1'], failed: [], truncated: [], batchError: null } });
    vi.mocked(window.mnemo.recorder.queueStart).mockResolvedValue({ success: true, data: { queue: {} as never } });
    await transcribeFile('C:\\V\\a.mp3');
    expect(window.mnemo.recorder.queueStart).toHaveBeenCalledWith(['s1'], 'faster-whisper-small');
  });

  it('no engine: says so and decodes nothing', async () => {
    vi.mocked(window.mnemo.recorder.list).mockResolvedValue(ready([], false) as never);
    expect(await transcribeFile('C:\\V\\a.mp3')).toEqual({ ok: false, reason: 'noEngine' });
    expect(window.mnemo.recorder.import).not.toHaveBeenCalled();
  });

  it('an engine without a model: says so and decodes nothing', async () => {
    vi.mocked(window.mnemo.recorder.list).mockResolvedValue(ready([]) as never);
    expect(await transcribeFile('C:\\V\\a.mp3')).toEqual({ ok: false, reason: 'noModel' });
    expect(window.mnemo.recorder.import).not.toHaveBeenCalled();
  });

  it('a file the Recorder could not decode says why, and nothing is queued', async () => {
    vi.mocked(window.mnemo.recorder.list).mockResolvedValue(ready(['faster-whisper-large-v3']) as never);
    vi.mocked(window.mnemo.recorder.import).mockResolvedValue({
      success: true, data: { imported: [], failed: [{ name: 'a.mp4', error: 'NO_AUDIO_STREAM' }], truncated: [], batchError: null },
    });
    expect(await transcribeFile('C:\\V\\a.mp4')).toEqual({ ok: false, reason: 'failed', error: 'NO_AUDIO_STREAM' });
    expect(window.mnemo.recorder.queueStart).not.toHaveBeenCalled();
  });

  it('a line that refuses says its code', async () => {
    vi.mocked(window.mnemo.recorder.list).mockResolvedValue(ready(['faster-whisper-large-v3']) as never);
    vi.mocked(window.mnemo.recorder.import).mockResolvedValue({ success: true, data: { imported: ['s1'], failed: [], truncated: [], batchError: null } });
    vi.mocked(window.mnemo.recorder.queueStart).mockResolvedValue({ success: false, error: 'ALREADY_TRANSCRIBING' });
    expect(await transcribeFile('C:\\V\\a.mp3')).toEqual({ ok: false, reason: 'failed', error: 'ALREADY_TRANSCRIBING' });
  });
});
