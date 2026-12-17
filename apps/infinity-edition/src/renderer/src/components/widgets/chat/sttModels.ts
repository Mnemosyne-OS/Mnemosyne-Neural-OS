// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Local speech-to-text models (transformers.js / Whisper family) offered in
 * Settings → Voice. The selection is persisted and passed to the main worker.
 *
 * Whisper is the practical local STT for transformers.js — Meta's wav2vec2/MMS
 * are weaker for general multilingual transcription, so we stick to Whisper +
 * Distil-Whisper across sizes.
 */
import { isSidecarModelId, NPU_STT_MODEL_ID } from './sttSidecarIds';

export interface SttModel {
  id: string;
  label: string;
  size: string;
  /** i18n key for the one-line description. */
  noteKey: string;
  /**
   * Where the model runs:
   *   'worker'      — in-process transformers.js/onnxruntime worker (safe ≤ small).
   *   'gpu-sidecar' — out-of-process faster-whisper sidecar (large tier). REQUIRED
   *                   for medium/large: they crash the in-process worker.
   *   'npu'         — Whisper on the Intel NPU through OpenVINO, its own process
   *                   (doc 295). Offered only where the machine has one.
   */
  engine?: 'worker' | 'gpu-sidecar' | 'npu';
  /**
   * Weights that have to become resident when this model runs, GB — a numeric
   * floor, declared for the memory gate that guards the orb.
   *
   * Its own field rather than a parse of `size`: that one is a display string
   * ("~1.6 GB") and someone will reword it one day, silently moving a gate.
   * Only the sidecar tiers carry it — a worker model is a few hundred MB inside
   * the process we are already running, which is not a reason to stop a human
   * from talking, and a floor invented for it would be exactly that.
   */
  weightsGb?: number;
}

// The in-process transformers.js worker is safe ONLY up to whisper-small. The
// large tier (medium / large-v3-turbo / large-v3) natively CRASHED onnxruntime
// in the worker thread, which shares the process → the whole app died (4af0452).
// Those models now run in the out-of-process GPU sidecar (faster-whisper), which
// does NOT crash on CPU — see whisperSidecar.ts / doc 40 §10. NEVER move a
// gpu-sidecar model back to the 'worker' engine.
export const STT_MODELS: SttModel[] = [
  { id: 'Xenova/whisper-tiny',     label: 'Whisper Tiny',          size: '~75 MB',  noteKey: 'voice.modelTiny',  engine: 'worker' },
  { id: 'Xenova/whisper-base',     label: 'Whisper Base',          size: '~150 MB', noteKey: 'voice.modelBase',  engine: 'worker' },
  { id: 'Xenova/whisper-small',    label: 'Whisper Small',         size: '~250 MB', noteKey: 'voice.modelSmall', engine: 'worker' },
  { id: 'onnx-community/distil-small.en', label: 'Distil-Whisper (EN)', size: '~180 MB', noteKey: 'voice.modelDistil', engine: 'worker' },
  { id: 'faster-whisper-medium',          label: 'Whisper Medium',        size: '~1.5 GB', noteKey: 'voice.modelMedium',  engine: 'gpu-sidecar', weightsGb: 1.5 },
  { id: 'faster-whisper-large-v3-turbo',  label: 'Whisper Large v3 Turbo', size: '~1.6 GB', noteKey: 'voice.modelTurbo', engine: 'gpu-sidecar', weightsGb: 1.6 },
  { id: 'faster-whisper-large-v3',        label: 'Whisper Large v3',      size: '~3 GB',   noteKey: 'voice.modelLargeV3', engine: 'gpu-sidecar', weightsGb: 3 },
  // No weightsGb: the NPU holds its compiled model outside the app's memory gate (doc 295).
  { id: NPU_STT_MODEL_ID,                 label: 'Whisper Large v3 Turbo (NPU)', size: '~1.6 GB', noteKey: 'voice.modelTurboNpu', engine: 'npu' },
];

/** The best large model: near large-v3 accuracy at a fraction of its time. */
export const STT_TURBO_ID = 'faster-whisper-large-v3-turbo';

/**
 * Order of the model list for THIS computer, best fit first.
 *
 * The one machine fact that decides it is an NVIDIA card: faster-whisper runs
 * the large tier on CUDA there, and Large v3 Turbo is then both the most
 * accurate and fast. Without one (Intel/AMD graphics, Apple Silicon) the large
 * tier runs on the CPU, several times slower than speech, so Small comes first.
 *
 * The NPU model (doc 295) is listed only when `npuOffered`. With NVIDIA it
 * comes right after Turbo (0.48 s an order on the RTX against 1.7 s, and the
 * RTX takes the name hotwords); without, it comes first (1.7 s for 0.03 CPU
 * core, where faster-whisper on the CPU took 8.6 s for 3.9 cores).
 *
 * `hasNvidia === null` means the machine was not read: no recommendation is
 * made, the list keeps its catalogue order.
 */
export function rankSttModels(hasNvidia: boolean | null, npuOffered = false): { recommended: SttModel[]; others: SttModel[] } {
  const offered = STT_MODELS.filter(m => npuOffered || m.engine !== 'npu');
  if (hasNvidia === null) return { recommended: [], others: offered };
  const order = hasNvidia
    ? [STT_TURBO_ID, NPU_STT_MODEL_ID, 'faster-whisper-large-v3', 'faster-whisper-medium', 'Xenova/whisper-small', 'Xenova/whisper-base', 'onnx-community/distil-small.en', 'Xenova/whisper-tiny']
    : [NPU_STT_MODEL_ID, 'Xenova/whisper-small', 'Xenova/whisper-base', 'onnx-community/distil-small.en', 'Xenova/whisper-tiny', STT_TURBO_ID, 'faster-whisper-medium', 'faster-whisper-large-v3'];
  const rank = (id: string) => { const i = order.indexOf(id); return i === -1 ? order.length : i; };
  const sorted = [...offered].sort((a, b) => rank(a.id) - rank(b.id));
  return { recommended: sorted.slice(0, 1), others: sorted.slice(1) };
}

/**
 * Whether to offer the NPU model: OpenVINO saw an NPU, or, before OpenVINO is
 * installed, the processor name hints one. A runtime that saw none hides it.
 */
export function sttNpuOffered(npu: { hint: boolean; seen: boolean | null } | null | undefined): boolean {
  if (!npu) return false;
  return npu.seen === true || (npu.seen === null && npu.hint);
}

/** The declared weights floor for a model id, or null when it declares none. */
export function sttWeightsGb(id: string): number | null {
  return STT_MODELS.find(m => m.id === id)?.weightsGb ?? null;
}

/** True for large-tier models that require the out-of-process GPU engine.
 *  Derives from the shared source of truth so routing can't drift from the map. */
export function isGpuSidecarModel(id: string): boolean {
  return isSidecarModelId(id);
}

/** True for a model whose engine is a process worth starting before the first word: the GPU sidecar, the NPU (doc 295). */
export function sttHasWarmProcess(id: string): boolean {
  return isSidecarModelId(id) || id === NPU_STT_MODEL_ID;
}

/** Availability of the two STT backends, as reported by `stt:status`. */
export interface SttAvailability { localReady: boolean; cloudReady: boolean }

/**
 * Which STT path to run RIGHT NOW, from availability + the user's engine choice.
 *   'stream' — live GPU sidecar (local + chosen/forced + a gpu-sidecar model)
 *   'local'  — batch worker/sidecar transcription
 *   'cloud'  — cloud transcription
 *   null     — nothing available
 * Local wins when it's the chosen engine OR no cloud key is configured, so a GPU
 * model still runs even if the toggle says "cloud" but cloud isn't set up. This is
 * the SINGLE source of truth shared by chat voice input and the ∞ conversation
 * listener — both used to inline this rule, which risked drift.
 */
export type SttEngineChoice = 'stream' | 'local' | 'cloud' | null;
export function resolveSttEngine(
  status: SttAvailability | null | undefined,
  opts: { chosenLocal: boolean; isGpuModel: boolean },
): SttEngineChoice {
  if (!status) return null;
  const useLocal = status.localReady && (opts.chosenLocal || !status.cloudReady);
  if (useLocal) return opts.isGpuModel ? 'stream' : 'local';
  if (status.cloudReady) return 'cloud';
  return status.localReady ? 'local' : null;
}

// Small is the best in-process model — the default a stuck/invalid selection
// (e.g. a removed large model) falls back to.
export const DEFAULT_STT_MODEL = 'Xenova/whisper-small';

const LS_KEY = 'mnemo:stt_model';

export function readSttModel(): string {
  try {
    const v = localStorage.getItem(LS_KEY);
    if (v && STT_MODELS.some(m => m.id === v)) return v;
  } catch { /* ignore */ }
  return DEFAULT_STT_MODEL;
}

export function writeSttModel(id: string): void {
  try { localStorage.setItem(LS_KEY, id); } catch { /* ignore */ }
}
