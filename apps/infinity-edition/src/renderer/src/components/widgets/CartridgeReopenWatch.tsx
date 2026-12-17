// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useEffect, useRef } from 'react';
import { useIsPresent } from 'framer-motion';

/**
 * Tells a cartridge window that it came back while it was still closing, so
 * it loads its frame again.
 *
 * The canvas draws its windows under framer-motion's AnimatePresence
 * (CanvasWidgets), which keeps a closed window mounted for its exit (0.22 s,
 * WidgetShell). A window opened again inside that time is not a new window:
 * AnimatePresence hands back the SAME instance, and its iframe keeps the
 * document it loaded first. Field, 2026-11-24: a cartridge linked from its
 * own folder was rebuilt, an agent ran `closeWindow` then `openWindow` 9 ms
 * apart, and the window kept running the build before until the app
 * restarted (doc 39 §9).
 *
 * `onReopened` runs once per return, after the window is present again.
 * Nothing runs on the way out: a window that stays closed loads nothing.
 * Outside AnimatePresence a window is always present, and this never fires.
 * (A detached window, PluginStandaloneHost, draws its own frame and does not
 * use this: closing it destroys its BrowserWindow.)
 *
 * A child, not a hook in the window: the window is mounted while the app runs,
 * and a hook added to it would change its hook order (doc 77 §8). Renders
 * nothing.
 */
export function CartridgeReopenWatch({ onReopened }: { onReopened: () => void }) {
  const present = useIsPresent();
  const closing = useRef(false);
  const onReopenedRef = useRef(onReopened);
  onReopenedRef.current = onReopened;

  useEffect(() => {
    if (!present) {
      closing.current = true;
      return;
    }
    if (!closing.current) return;
    closing.current = false;
    onReopenedRef.current();
  }, [present]);

  return null;
}
