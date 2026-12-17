// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useEffect, type RefObject } from 'react';
import { getTargetOrigin } from '../../hooks/usePluginBridge';
import { FILE_WAITING_MESSAGE, OPENED_FILE_EVENT } from '../../lib/openedFiles';

/**
 * Tells this window's cartridge that a file dropped on the board waits for it (doc 251). Only a
 * nudge, no content: the cartridge TAKES the file through its bridge, so a window still loading,
 * which takes its files at start, never misses one.
 *
 * A child component, not a hook in the window: a hook added to the window would change its hook
 * order (doc 77 §8), as `CartridgeAgentRelay` explains. Renders nothing.
 */
export function CartridgeFileNudge({ pluginId, iframeRef, active }: {
  pluginId: string;
  iframeRef: RefObject<HTMLIFrameElement | null>;
  active: boolean;
}) {
  useEffect(() => {
    if (!active) return;
    const onFile = (e: Event) => {
      if ((e as CustomEvent<{ pluginId?: string }>).detail?.pluginId !== pluginId) return;
      const frame = iframeRef.current;
      frame?.contentWindow?.postMessage({ type: FILE_WAITING_MESSAGE }, getTargetOrigin(frame));
    };
    window.addEventListener(OPENED_FILE_EVENT, onFile);
    return () => window.removeEventListener(OPENED_FILE_EVENT, onFile);
  }, [active, pluginId, iframeRef]);
  return null;
}
