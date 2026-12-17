// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/ipc/metricsCollect.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

/** System metrics returned by metrics:get */
export interface SystemMetrics {
  /** Percent, or null when `systeminformation` could not read the load (D6) — never a 0 nobody measured. */
  cpuLoad: number | null;
  memUsed: number;
  memTotal: number;
  memUsedBytes: number;
  memFreeBytes: number;
  tempCpu: number | null;

  // Extended fields
  cpuCores?: number[];
  cpuSpeed?: number;
  cpuModel?: string;
  gpuInfo?: {
    controllers: Array<{
      model: string;
      /** The maker as the system names it; absent when it names none. Read by the GPU tab when the model name carries no maker (doc 175). */
      vendor?: string;
      utilizationGpu?: number;
      temperatureGpu?: number;
      vramTotal?: number;
      vramUsed?: number;
    }>;
  };
  diskStats?: {
    readSpeedBytes: number;
    writeSpeedBytes: number;
  };
  netStats?: {
    rxSpeedBytes: number;
    txSpeedBytes: number;
  };
  processList?: Array<{
    pid: number;
    name: string;
    cpu: number;
    ram: number; // MB
    threads: number;
    state: 'Running' | 'Sleeping' | 'Zombie' | 'Suspended';
  }>;
  /**
   * The heaviest processes BY MEMORY, raw (percent of RAM + executable path),
   * for `runtime:otherApps`. Taken from the SAME `si.processes()` scan as
   * `processList`, in the metrics worker — a second scan on the main thread
   * is the 34 s spawn stall this worker exists to avoid (cold verification
   * T2). Main strips it before `metrics:get` answers: the renderer never
   * receives it. Absent when the scan was not available.
   */
  memoryProcesses?: Array<{ pid: number; name: string; mem: number; path?: string }>;
  /**
   * Bytes MNEMOSYNE ITSELF put on the wire, cumulative since launch — attached
   * by the IPC handler, never sampled by the worker (the meter lives in main).
   * Not comparable to netStats: those are machine-wide rates, this is our own
   * total, and it excludes spawned sidecars which own their sockets.
   */
  appNetwork?: {
    sentBytes: number;
    receivedBytes: number;
    byBucket: Record<'cloud' | 'gate' | 'models' | 'other', { sentBytes: number; receivedBytes: number }>;
    requests: number;
    since: string;
  };
  /**
   * Mnemosyne's own processes, named — attached by the IPC handler like
   * `appNetwork` above, never sampled by the worker (`app.getAppMetrics()`
   * exists only in main). See ipc/processMetrics.
   */
  appProcesses?: import('./processMetrics').AppProcesses;
}
