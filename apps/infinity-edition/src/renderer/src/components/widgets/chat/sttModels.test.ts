// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * sttModels catalogue ↔ shared-source-of-truth consistency. The models tagged
 * `engine:'gpu-sidecar'` in the catalogue MUST be exactly SIDECAR_MODEL_IDS —
 * otherwise a model would show in the wrong UI group or bypass the GPU gate.
 */
import { describe, it, expect } from 'vitest';
import { STT_MODELS, STT_TURBO_ID, isGpuSidecarModel, rankSttModels, resolveSttEngine, sttNpuOffered, sttHasWarmProcess } from './sttModels';
import { SIDECAR_MODEL_IDS, NPU_STT_MODEL_ID } from './sttSidecarIds';

const WITHOUT_NPU = STT_MODELS.filter(m => m.engine !== 'npu');

describe('sttModels catalogue', () => {
  it('tags exactly the shared sidecar ids as gpu-sidecar', () => {
    const tagged = STT_MODELS.filter(m => m.engine === 'gpu-sidecar').map(m => m.id).sort();
    expect(tagged).toEqual([...SIDECAR_MODEL_IDS].sort());
  });

  it('isGpuSidecarModel agrees with the engine tag for every catalogue model', () => {
    for (const m of STT_MODELS) {
      expect(isGpuSidecarModel(m.id)).toBe(m.engine === 'gpu-sidecar');
    }
  });
});

describe('rankSttModels', () => {
  it('NVIDIA: Turbo recommended, every model still listed once', () => {
    const { recommended, others } = rankSttModels(true);
    expect(recommended.map(m => m.id)).toEqual([STT_TURBO_ID]);
    expect([...recommended, ...others].map(m => m.id).sort()).toEqual(WITHOUT_NPU.map(m => m.id).sort());
  });

  it('no NVIDIA: Small recommended, the large tier at the end', () => {
    const { recommended, others } = rankSttModels(false);
    expect(recommended.map(m => m.id)).toEqual(['Xenova/whisper-small']);
    expect(others.slice(-3).every(m => m.engine === 'gpu-sidecar')).toBe(true);
  });

  it('unread machine: no recommendation, catalogue order', () => {
    expect(rankSttModels(null)).toEqual({ recommended: [], others: WITHOUT_NPU });
  });
});

// Doc 295: the NPU model shows only where the machine has one, and ranks by the
// whisper-orders benches (RTX 0.48 s > NPU 1.7 s > Small 2.0 s on 3.9 cores).
describe('rankSttModels with the NPU', () => {
  it('a machine without an NPU never sees the NPU model', () => {
    for (const nv of [true, false, null]) {
      const { recommended, others } = rankSttModels(nv);
      expect([...recommended, ...others].some(m => m.id === NPU_STT_MODEL_ID)).toBe(false);
    }
  });

  it('NVIDIA and an NPU: Turbo on the RTX first, the NPU right after', () => {
    const { recommended, others } = rankSttModels(true, true);
    expect(recommended.map(m => m.id)).toEqual([STT_TURBO_ID]);
    expect(others[0]?.id).toBe(NPU_STT_MODEL_ID);
    expect([...recommended, ...others]).toHaveLength(STT_MODELS.length);
  });

  it('an NPU without NVIDIA: the NPU first, ahead of Small', () => {
    const { recommended, others } = rankSttModels(false, true);
    expect(recommended.map(m => m.id)).toEqual([NPU_STT_MODEL_ID]);
    expect(others[0]?.id).toBe('Xenova/whisper-small');
  });
});

describe('sttNpuOffered', () => {
  it('trusts OpenVINO once it has spoken, the processor hint before', () => {
    expect(sttNpuOffered({ hint: false, seen: true })).toBe(true);
    expect(sttNpuOffered({ hint: true, seen: false })).toBe(false);
    expect(sttNpuOffered({ hint: true, seen: null })).toBe(true);
    expect(sttNpuOffered({ hint: false, seen: null })).toBe(false);
    expect(sttNpuOffered(null)).toBe(false);
  });
});

describe('sttHasWarmProcess', () => {
  it('is the sidecar ids and the NPU, never a worker model', () => {
    expect(sttHasWarmProcess(STT_TURBO_ID)).toBe(true);
    expect(sttHasWarmProcess(NPU_STT_MODEL_ID)).toBe(true);
    expect(sttHasWarmProcess('Xenova/whisper-small')).toBe(false);
  });

  it('the NPU model is never a GPU sidecar model (it is transcribed in one batch, not streamed)', () => {
    expect(isGpuSidecarModel(NPU_STT_MODEL_ID)).toBe(false);
  });
});

// The single routing rule shared by chat voice input and the ∞ conversation
// listener. A drift here routes audio to the wrong backend — or, worst case,
// sends a large model into the in-process worker (which crashes the whole app),
// so this table is the guard that keeps both call sites honest.
describe('resolveSttEngine', () => {
  const gpu = { isGpuModel: true };
  const worker = { isGpuModel: false };

  it('returns null when status is missing (status not yet loaded)', () => {
    expect(resolveSttEngine(null, { chosenLocal: true, ...gpu })).toBeNull();
    expect(resolveSttEngine(undefined, { chosenLocal: false, ...worker })).toBeNull();
  });

  it('returns null when neither backend is ready', () => {
    expect(resolveSttEngine({ localReady: false, cloudReady: false }, { chosenLocal: true, ...gpu })).toBeNull();
    expect(resolveSttEngine({ localReady: false, cloudReady: false }, { chosenLocal: false, ...worker })).toBeNull();
  });

  it('streams when a GPU model is chosen-local and ready', () => {
    expect(resolveSttEngine({ localReady: true, cloudReady: true }, { chosenLocal: true, ...gpu })).toBe('stream');
  });

  it('uses batch local for a chosen-local worker model (never streams a worker model)', () => {
    expect(resolveSttEngine({ localReady: true, cloudReady: true }, { chosenLocal: true, ...worker })).toBe('local');
  });

  it('prefers cloud when it is chosen (not local) and configured', () => {
    expect(resolveSttEngine({ localReady: true, cloudReady: true }, { chosenLocal: false, ...gpu })).toBe('cloud');
    expect(resolveSttEngine({ localReady: true, cloudReady: true }, { chosenLocal: false, ...worker })).toBe('cloud');
  });

  it('falls back to local when cloud is unconfigured, even if the toggle says cloud', () => {
    // The key "GPU model streams even though the toggle still says cloud" case.
    expect(resolveSttEngine({ localReady: true, cloudReady: false }, { chosenLocal: false, ...gpu })).toBe('stream');
    expect(resolveSttEngine({ localReady: true, cloudReady: false }, { chosenLocal: false, ...worker })).toBe('local');
  });

  it('uses cloud when only cloud is ready, regardless of the local preference', () => {
    expect(resolveSttEngine({ localReady: false, cloudReady: true }, { chosenLocal: true, ...gpu })).toBe('cloud');
    expect(resolveSttEngine({ localReady: false, cloudReady: true }, { chosenLocal: false, ...worker })).toBe('cloud');
  });
});
