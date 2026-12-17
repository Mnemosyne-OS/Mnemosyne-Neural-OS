// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * importNames — which files the recorder will take, named once.
 *
 * Dependency-free ON PURPOSE (the `sttSidecarIds` pattern): the drop zone in
 * the renderer has to refuse a file before sending it, the importer in main has
 * to refuse it again, and the OS picker builds its filter from the same list.
 * Three copies of that list would drift, and the failure would be silent in the
 * worst direction — a format the picker offers that the importer then rejects,
 * which reads as the button being broken.
 *
 * ⚠️ The renderer's check is an ERGONOMIC one: it exists so a dropped file gets
 * an answer immediately. `importAudioFile` in main refuses again, and that one
 * is the authority.
 *
 * @module widgets/recorder/importNames
 */

/**
 * Extensions the sidecar's decoder (PyAV) opens.
 *
 * Video containers are here because the audio of a meeting recording is the
 * obvious thing somebody wants transcribed; only the audio stream is read.
 */
export const IMPORTABLE_EXTENSIONS = [
  '.wav', '.mp3', '.m4a', '.aac', '.ogg', '.oga', '.opus', '.flac', '.wma',
  '.webm', '.mp4', '.mov', '.mkv', '.avi',
] as const;

/** True when a name or path ends in something the decoder can open. */
export function isImportableName(nameOrPath: string): boolean {
  const lower = nameOrPath.toLowerCase();
  return IMPORTABLE_EXTENSIONS.some(ext => lower.endsWith(ext));
}
