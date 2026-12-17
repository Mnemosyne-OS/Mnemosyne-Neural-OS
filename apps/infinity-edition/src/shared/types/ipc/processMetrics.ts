// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/ipc/processMetrics.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

/** One of our processes, named. */
export interface AppProcessRow {
  pid: number;
  /** What this process IS. The renderer resolves its own label from this. */
  role: 'main' | 'window' | 'gpu' | 'utility' | 'other';
  /**
   * Display indexes of the canvas windows this process serves, when it serves
   * any. Several same-origin windows can share ONE renderer process, so this is
   * a list — and it is the number that names the layout file (`display-N.json`),
   * so it is also the number that names which desktops that window can show.
   */
  displays?: number[];
  /** Windows on this process that are NOT canvas windows (cartridge windows, the capture browser). */
  otherWindows?: string[];
  /** Chromium's own name for a utility process ("Network Service", …). */
  service?: string;
  /**
   * 🚨 `null`, never 0, on the first sample a pid appears in.
   * `percentCPUUsage` is documented as "since the last call to getCPUUsage.
   * First call returns 0" — so a fresh process's first reading is not a
   * measurement of idleness, it is the absence of one, and a panel built to
   * answer "who is heavy" must not open by claiming everything is at zero.
   */
  cpuPercent: number | null;
  /**
   * Bytes currently pinned to physical RAM. Electron reports KB; converted once,
   * here. `null` when Chromium did not report it — a process whose memory we
   * could not read is an unknown, and rendering it as 0 would put the lightest
   * row in the panel on the one process nobody measured.
   */
  memBytes: number | null;
  /** The most this process has ever held, in bytes, or null. */
  peakMemBytes: number | null;
}

export interface AppProcesses {
  rows: AppProcessRow[];
  /**
   * Sum of the `memBytes` that WERE readable. Never called a total: it leaves
   * out every sidecar (see the module note), and `partial` says whether it also
   * leaves out a row Chromium would not report — the panel writes `≥` then.
   */
  chromiumMemBytes: number;
  partial: boolean;
  sampledAt: string;
}
