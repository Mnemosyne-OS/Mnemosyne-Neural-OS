// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * transcribeFile — a sound or a film of the explorer, handed to the Recorder
 * to be transcribed.
 *
 * The Recorder already owns the whole chain: it decodes audio AND video into
 * its own session (`recorder:import`), runs Whisper on its line
 * (`recorder:queueStart`), shows the progress, the text, the export and the
 * filing into a vault. The explorer asks it, never a second engine beside it.
 *
 * 🚨 The readiness is read BEFORE importing: an import decodes the whole file
 * (an hour of film is a minute of work and 115 MB of WAV), and doing it for a
 * machine with no engine would leave a session nobody asked for.
 *
 * @module components/widgets/explorer/transcribeFile
 */
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { pickTranscribeModel, readTranscribeModelPref } from '../recorder/recorderModel';

/** Decoding a long film takes minutes, not the 15 s of an ordinary call. */
export const IMPORT_TIMEOUT_MS = 10 * 60_000;

export type TranscribeOutcome =
  | { ok: true }
  | { ok: false; reason: 'noEngine' | 'noModel' }
  | { ok: false; reason: 'failed'; error: string };

/** Import the file into the Recorder and put it on the transcription line. */
export async function transcribeFile(path: string): Promise<TranscribeOutcome> {
  try {
    const listed = await withIpcTimeout(window.mnemo.recorder.list(), 'recorder.list');
    if (!listed?.success || !listed.data) return { ok: false, reason: 'failed', error: listed?.error ?? 'LIST_FAILED' };
    const { readiness } = listed.data;
    if (!readiness.engineReady) return { ok: false, reason: 'noEngine' };
    const modelId = pickTranscribeModel(readiness.models, readTranscribeModelPref());
    if (!modelId) return { ok: false, reason: 'noModel' };

    const imported = await withIpcTimeout(window.mnemo.recorder.import([path]), 'recorder.import', IMPORT_TIMEOUT_MS);
    if (!imported?.success || !imported.data) return { ok: false, reason: 'failed', error: imported?.error ?? 'IMPORT_FAILED' };
    const id = imported.data.imported[0];
    if (!id) return { ok: false, reason: 'failed', error: imported.data.failed[0]?.error ?? 'IMPORT_FAILED' };

    const queued = await withIpcTimeout(window.mnemo.recorder.queueStart([id], modelId), 'recorder.queueStart');
    if (!queued?.success) return { ok: false, reason: 'failed', error: queued?.error ?? 'QUEUE_FAILED' };
    return { ok: true };
  } catch (err) {
    console.error('[Explorer] transcription not started:', err);
    return { ok: false, reason: 'failed', error: err instanceof Error ? err.message : String(err) };
  }
}
