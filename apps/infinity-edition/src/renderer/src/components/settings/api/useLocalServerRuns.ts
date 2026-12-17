// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useLocalServerRuns — could llama-server run a server entry on this machine?
 * The same decision main makes before a load (`chooseLocalEngine`, imported as
 * is so the two cannot drift), fed with the platform and the detected card:
 * Windows and a CUDA card (doc 76 §11).
 *
 * The GPU CHOICE is not read here: `model:getConfig` belongs to the pages that
 * show it, and a second reader would take their answer. A person who set an
 * NVIDIA machine to CPU or Vulkan still sees the rows, and main refuses the
 * download by name (`ERR_LLM_SERVER_ONLY`, translated). So does main's
 * `MNEMO_LOCAL_ENGINE=node` override, invisible here too.
 *
 * The detected card does not change while the app runs, so `model:getGpu` is
 * asked once per session (CLAUDE rule 15); a FAILED read is not cached.
 *
 * Returns `undefined` while asking, then true or false. A card nobody could
 * read is `false`: the rows stay hidden rather than offered and then refused.
 *
 * @module settings/api/useLocalServerRuns
 */
import { useEffect, useState } from 'react';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { chooseLocalEngine } from '../../../../../shared/models/localEngineChoice';

let cachedGpu: Promise<string | null> | null = null;

function readGpuBackend(): Promise<string | null> {
  if (cachedGpu) return cachedGpu;
  const attempt = (async (): Promise<string | null> => {
    const probe = window.mnemo?.model?.getGpu;
    if (!probe) return null;
    try {
      const r = await withIpcTimeout(probe(), 'model:getGpu') as { backend?: unknown } | null | undefined;
      return typeof r?.backend === 'string' ? r.backend : null;
    } catch (err) {
      console.warn('[useLocalServerRuns] could not read the GPU — server-only models stay hidden', err);
      return null;
    }
  })();
  cachedGpu = attempt;
  void attempt.then(v => { if (v === null && cachedGpu === attempt) cachedGpu = null; });
  return attempt;
}

/** Test seam: forget the cached GPU reading. */
export function resetLocalServerRunsCache(): void {
  cachedGpu = null;
}

/** The decision itself, for the hook and its tests. */
export async function readLocalServerRuns(): Promise<boolean> {
  const gpuDetected = await readGpuBackend();
  if (gpuDetected === null) return false;
  const platform = (window.mnemo?.window?.platform ?? '') as NodeJS.Platform;
  return chooseLocalEngine({ platform, gpuDetected, gpuBackend: 'auto', entryEngine: 'server' }) === 'server';
}

export function useLocalServerRuns(): boolean | undefined {
  const [runs, setRuns] = useState<boolean | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    void readLocalServerRuns().then(v => { if (alive) setRuns(v); });
    return () => { alive = false; };
  }, []);
  return runs;
}
