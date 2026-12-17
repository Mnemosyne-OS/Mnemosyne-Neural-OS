// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CoreBar — a process's CPU as a bar, where a full bar is one whole core.
 *
 * One component for the map's processes and the process panel's rows, so the
 * same reading never draws two lengths.
 *
 * @module components/widgets/dev/logTower/CoreBar
 */

/** `share` is cores in use (1 = one whole core); `null` is a reading nobody took, and draws no bar. */
export default function CoreBar({ share }: { share: number | null }) {
  return (
    <span className="lt-bar" data-kind="cpu" aria-hidden="true">
      {/* No bar for a reading nobody took: an empty track is "unknown". */}
      {share !== null && (
        <span className="lt-bar-fill" data-hot={share >= 1 || undefined} style={{ width: `${Math.min(100, share * 100)}%` }} />
      )}
    </span>
  );
}
