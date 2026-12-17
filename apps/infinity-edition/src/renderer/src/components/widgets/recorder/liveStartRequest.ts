// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * liveStartRequest — what « Suivre en direct » asks main for (doc 154 §9.1):
 * the Whisper model the orb listens with, when it is one the sidecar runs,
 * and the app's language. Same two as the orb, so the live view and the orb
 * share one loaded model instead of reloading each other.
 *
 * @module widgets/recorder/liveStartRequest
 */
import { isGpuSidecarModel, readSttModel } from '../chat/sttModels';

/** The model chosen in Settings › Voice (sidecar models only) and the language, both optional. */
export function liveStartRequest(lang: string | undefined): { modelId?: string; lang?: string } {
  const model = readSttModel();
  return {
    ...(isGpuSidecarModel(model) ? { modelId: model } : {}),
    ...(lang ? { lang: lang.slice(0, 2) } : {}),
  };
}
