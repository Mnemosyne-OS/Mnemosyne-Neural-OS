// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PluginLoadingClock — the chrono under a cartridge's loading screen.
 *
 * A cold `pnpm run dev:cartridge` can take up to the host's 30 s ceiling, and
 * a label that never changes reads as "it is stuck" long before that. A clock
 * proves the wait is alive and says how long it has lasted.
 *
 * Its own component on purpose: the timer's hooks live here, so the cartridge
 * window that mounts it keeps the same hook order (a window already open when
 * this code reloads must not crash).
 *
 * @module components/widgets/PluginLoadingClock
 */
import React, { useEffect, useState } from 'react';
import { formatClock } from '../../lib/formatClock';

/** Counts from its own mount; unmounting stops the timer. */
export default function PluginLoadingClock(): React.ReactElement {
  const [startedAt] = useState(() => Date.now());
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setElapsed((Date.now() - startedAt) / 1000);
    }, 1000);
    return () => window.clearInterval(id);
  }, [startedAt]);

  return (
    <span
      data-testid="plugin-loading-clock"
      style={{ marginTop: 6, fontSize: '0.8rem', fontVariantNumeric: 'tabular-nums', color: 'var(--text-muted)' }}
    >
      {formatClock(elapsed)}
    </span>
  );
}
