// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The « is a motor missing? » probe behind EngineSetupPanel (doc 87).
 *
 * Lives outside the .tsx on purpose: a module that exports both a component
 * and a plain function is refused by React Fast Refresh, and every screen
 * importing it then reloads whole on each save.
 */
import { withIpcTimeout } from '../../lib/ipcTimeout';

/** What a set of captured items still lacks — the caller's « offer at all? »
 *  gate. Probe failures report nothing missing: a broken probe must never
 *  nag, and the panel's own error state covers the case once opened. */
export async function missingEnginesFor(need: { images: boolean; pdf: boolean }): Promise<{ images: boolean; pdf: boolean }> {
  const out = { images: false, pdf: false };
  if (need.images) {
    try {
      const r = await withIpcTimeout(window.mnemo.theia.status(), 'theia.status');
      if (r?.success && r.data) {
        out.images = !(r.data.engineReady && r.data.modelReady && r.data.config.enabled);
      }
    } catch (err) {
      console.warn('[EngineSetup] theia probe failed:', err);
    }
  }
  if (need.pdf) {
    try {
      const r = await withIpcTimeout(window.mnemo.ocr.engines(), 'ocr.engines');
      if (r?.success && r.data && r.data.engines.length > 0) {
        const s = await withIpcTimeout(window.mnemo.ocr.status(r.data.active), 'ocr.status');
        out.pdf = !(s?.success && s.data?.ready);
      }
    } catch (err) {
      console.warn('[EngineSetup] ocr probe failed:', err);
    }
  }
  return out;
}
