// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useEffect } from 'react';
import { launchAppById } from './launchApp';

/**
 * Opens a cartridge an agent calls while it is closed (doc 149): main asks the
 * primary window, which launches it exactly as the dock does — license checks
 * included — and says whether it could. The person sees the window arrive.
 * Mounted once, in the primary window only. Renders nothing.
 */
export function CartridgeAgentOpener() {
  useEffect(() => {
    const door = window.mnemo.cartridgeAgent;
    // A main process older than this renderer has no open door: nothing to listen to.
    if (!door?.onOpen) return;
    return door.onOpen(({ requestId, cartridgeId }) => {
      launchAppById(cartridgeId, { byAgent: true }).then(
        (r) => door.openDone({ requestId, ok: r.success, ...(r.error ? { error: r.error } : {}), ...(r.detail ? { detail: r.detail } : {}) }),
        (err: unknown) => door.openDone({ requestId, ok: false, error: 'FAILED', detail: err instanceof Error ? err.message : String(err) }),
      );
    });
  }, []);
  return null;
}
