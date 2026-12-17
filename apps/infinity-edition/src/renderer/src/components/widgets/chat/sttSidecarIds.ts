// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * sttSidecarIds.ts — the SINGLE source of truth for which STT model IDs run on
 * the out-of-process GPU sidecar (faster-whisper) rather than the in-process
 * worker. Dependency-free (no localStorage, no node) ON PURPOSE so BOTH the
 * renderer catalogue (`sttModels.ts`) and the main sidecar (`whisperSidecar.ts`)
 * can import it without dragging DOM/Node type deps across the process boundary.
 *
 * A large-tier model missing from this list would be routed to the in-process
 * worker, which crashes the whole app on load — so this list is load-bearing.
 */
export const SIDECAR_MODEL_IDS = [
  'faster-whisper-medium',
  'faster-whisper-large-v3-turbo',
  'faster-whisper-large-v3',
] as const;

export type SidecarModelId = typeof SIDECAR_MODEL_IDS[number];

export function isSidecarModelId(id: string): id is SidecarModelId {
  return (SIDECAR_MODEL_IDS as readonly string[]).includes(id);
}

/**
 * Whisper Large v3 Turbo on the Intel NPU (doc 295): its own engine, neither
 * the sidecar nor the worker. Here for the same reason as the list above: main
 * and the renderer must route this id the same way.
 */
export const NPU_STT_MODEL_ID = 'openvino-whisper-large-v3-turbo-npu';

export type SttEngineKind = 'sidecar' | 'npu' | 'worker';

/** Which engine runs a transcription model. An unknown id is the worker's (its default model). */
export function sttEngineOfId(id: string | undefined): SttEngineKind {
  if (!id) return 'worker';
  if (id === NPU_STT_MODEL_ID) return 'npu';
  return isSidecarModelId(id) ? 'sidecar' : 'worker';
}
