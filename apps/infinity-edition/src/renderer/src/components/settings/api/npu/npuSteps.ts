// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * npuSteps — the order of the Intel NPU card's steps (doc 294 §6), pure.
 *
 * @module settings/api/npu/npuSteps
 */

/**
 * The step still to do, in order, or null when the engine is ready. An
 * OpenVINO the floor refuses stops the chain: installing it again would not help.
 */
export function nextNpuJob(s: NpuStatus): NpuJob | null {
  if (!s.installed) return 'install';
  if (s.versionOk === false) return null;
  if (!s.model.present) return 'download';
  return s.prepared?.sameAsCpu === true ? null : 'prepare';
}

/**
 * The local model whose OpenVINO twin the NPU runs. Mirrors the one key of
 * `NPU_TWINS` in main/models/npuOpenvino.ts (the renderer cannot import main).
 */
export const NPU_TWIN_ENTRY_ID = 'lfm3-1.7b-q4';
