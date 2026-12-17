// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useMachineRam — the machine's physical memory in GB, read once per session.
 *
 * Reads `model:getSystemRam` (os.totalmem, a syscall that cannot invent a
 * number) and NOT `metrics:get`, whose `memTotal` falls back to a hardcoded 16
 * when its probe fails — see the note on the handler in main/ipc/modelHandlers.
 *
 * Physical memory does not change while the app runs, so the answer is cached
 * at module level (CLAUDE rule 15): the list renders in up to three places in
 * Settings and asks once. A FAILED read is not cached, so the next mount asks
 * again instead of carrying « unknown » for the whole session.
 *
 * Returns `undefined` while asking, `null` when the machine could not say.
 *
 * @module settings/api/useMachineRam
 */
import { useEffect, useState } from 'react';
import { withIpcTimeout } from '../../../lib/ipcTimeout';

let cached: Promise<number | null> | null = null;

function readMachineRam(): Promise<number | null> {
  if (cached) return cached;
  const attempt = (async (): Promise<number | null> => {
    const probe = window.mnemo?.model?.getSystemRam;
    if (!probe) return null;
    try {
      const r = await withIpcTimeout(probe(), 'model:getSystemRam');
      return typeof r?.totalGb === 'number' && Number.isFinite(r.totalGb) && r.totalGb > 0 ? r.totalGb : null;
    } catch (err) {
      console.warn('[useMachineRam] could not read the machine memory — no model is hidden', err);
      return null;
    }
  })();
  cached = attempt;
  void attempt.then(v => { if (v === null && cached === attempt) cached = null; });
  return attempt;
}

/** Test seam: forget the cached reading. */
export function resetMachineRamCache(): void {
  cached = null;
}

export function useMachineRam(): number | null | undefined {
  const [gb, setGb] = useState<number | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    void readMachineRam().then(v => { if (alive) setGb(v); });
    return () => { alive = false; };
  }, []);
  return gb;
}
