// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useChatModelState — what the ACTIVE model can do, and what that costs the
 * retrieval budget.
 *
 * Re-read on every `mnemo:modelChanged` event, because switching model from the
 * chat pill has to move the capability gates (vision, video) and the K limits
 * with it — a stale gate would offer an image to a route that refuses images.
 *
 * The clamp is the load-bearing part: a local worker may DEGRADE its context
 * window to fit memory, and a RAG budget sized for 32k then kills the engine at
 * infer time with "Failed to compress chat history…". topK is capped to what
 * the real window holds, the same way the web-active turn clamps it further.
 */
import { useState, useEffect } from 'react';
import { NO_CAPABILITIES, capabilitiesOf, type ModelCapabilities } from './modelCapabilities';

export interface UseChatModelStateParams {
  /** Current retrieval K, clamped in place when the real window is smaller. */
  topK: number;
  setTopK: (k: number) => void;
}

export function useChatModelState({ topK, setTopK }: UseChatModelStateParams) {
  const [profile, setProfile] = useState<Record<string, unknown> | null>(null);
  const [modelMode, setModelMode] = useState<'local' | 'cloud' | 'hybrid'>('cloud');
  /** Real context window of the loaded LOCAL model — the worker may have
   *  degraded it to fit memory; the RAG budget must follow. */
  const [localCtx, setLocalCtx] = useState<number | null>(null);
  const [sysMem, setSysMem] = useState<number>(16);
  /** What the active "intelligence" model can actually interpret. The HOST
   *  decides: `model:infer` refuses images a route cannot read, so a rule
   *  computed here could only disagree with it. */
  const [caps, setCaps] = useState<ModelCapabilities>(NO_CAPABILITIES);

  // Load profile + force reload of model config from disk
  useEffect(() => {
    window.mnemo.profile.get().then((p: unknown) => setProfile(p as Record<string, unknown> | null)).catch(() => {});
    // Hot-reload: force ModelManager to re-read model-config.json
    (window.mnemo.model as unknown as { reloadConfig?: () => void }).reloadConfig?.();

    // Fetch metrics and mode for K limits
    window.mnemo.model.getConfig().then((cfg) => {
      const c = cfg as { mode?: 'local' | 'cloud' | 'hybrid' };
      setModelMode(c.mode ?? 'cloud');
    }).catch(() => {});
    window.mnemo.metrics.get().then((m) => {
      const met = m as { memTotal?: number };
      setSysMem(met.memTotal ?? 16);
    }).catch(() => {});
  }, []);

  // On-the-fly model switch (ChatModelPill): re-read the live config so the
  // capability gates (vision/video) and K limits follow the new model — and
  // the REAL local context window (possibly degraded to fit memory).
  useEffect(() => {
    const readModelState = () => {
      window.mnemo.model.getConfig().then((cfg) => {
        const c = cfg as { mode?: 'local' | 'cloud' | 'hybrid' };
        setModelMode(c.mode ?? 'cloud');
      }).catch(() => {});
      window.mnemo.model.getStatus().then((st) => {
        const s = st as { localContextSize?: number | null };
        setLocalCtx(typeof s.localContextSize === 'number' ? s.localContextSize : null);
        setCaps(capabilitiesOf(st));
      }).catch(() => {});
    };
    readModelState();
    window.addEventListener('mnemo:modelChanged', readModelState);
    // 🚨 The route can now be switched from OUTSIDE this window: the capture
    // browser's Ask panel offers the routes this machine can run and applies
    // the choice from main. Without this the pill would go on naming the model
    // the other window just replaced, until a reload — the same « two surfaces
    // disagreeing about one stored fact » the attention needed a bridge for.
    //
    // Armed here rather than at boot on purpose: this is the only surface that
    // shows the model live, and it re-reads the config on mount anyway, so a
    // change that lands while the chat is closed is not lost.
    const offMain = window.mnemo?.model?.onConfigChanged?.(readModelState);
    return () => {
      window.removeEventListener('mnemo:modelChanged', readModelState);
      offMain?.();
    };
  }, []);

  // A degraded window cannot take the RAG budget sized for 32k: the local
  // engine then dies with "Failed to compress chat history…" at infer time.
  // Cap topK to what the real window can hold (same pattern as the web clamp).
  const localMaxK = modelMode === 'local' && localCtx != null && localCtx > 0
    ? (localCtx <= 4096 ? 2 : localCtx <= 8192 ? 4 : null)
    : null;
  useEffect(() => {
    if (localMaxK != null && topK > localMaxK) setTopK(localMaxK);
    // setTopK is a raw useState setter from useChatSettings — React guarantees
    // it stable, so listing it satisfies the rule without adding a re-run.
  }, [localMaxK, topK, setTopK]);

  return { profile, modelMode, sysMem, localCtx, caps, localMaxK };
}
