// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * gpuVendorModel — which graphics card Settings › Video › GPU talks about, and
 * what the local model's last load measured.
 *
 * 2026-10-23: the tab only knew NVIDIA. An AMD or Intel owner read « No NVIDIA
 * GPU detected » although the installer ships the Vulkan backend and the
 * automatic mode already runs local models on those cards
 * (models/localGpuSetup). The card is now named whatever its vendor, and the
 * backend shown is the one the worker REPORTED at load time, never a guess.
 *
 * Values only, no component (Fast Refresh, [[fast-refresh-mixed-exports]]).
 *
 * @module settings/pages/gpuVendorModel
 */

export type GpuVendor = 'nvidia' | 'amd' | 'intel';

export interface GpuController {
  model?: string;
  vendor?: string;
  vramTotal?: number;
}

/** The vendor a controller belongs to, from the names the system reports; null for anything else. */
export function vendorOf(c: GpuController): GpuVendor | null {
  const s = `${c.model ?? ''} ${c.vendor ?? ''}`.toLowerCase();
  if (/nvidia|geforce|\brtx\b|\bgtx\b|quadro/.test(s)) return 'nvidia';
  if (/\bamd\b|radeon|advanced micro devices|\bati\b/.test(s)) return 'amd';
  if (/intel|\barc\b|iris|\buhd\b/.test(s)) return 'intel';
  return null;
}

/**
 * The card the tab names: an NVIDIA card first (CUDA only exists there), then
 * AMD, then Intel. A laptop with an RTX and an Intel iGPU names the RTX.
 */
export function pickCard(controllers: readonly GpuController[]): { card: GpuController; vendor: GpuVendor } | null {
  for (const want of ['nvidia', 'amd', 'intel'] as const) {
    const card = controllers.find(c => vendorOf(c) === want);
    if (card) return { card, vendor: want };
  }
  return null;
}

/** What the local model's load says, as the tab shows it. */
export type LoadView =
  | { kind: 'none' }
  | { kind: 'cpu' }
  | { kind: 'gpu'; backend: string; gpuLayers: number | null; totalLayers: number | null; partial: boolean };

const isCount = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;

/**
 * Reads `localLoad` from `model:getStatus`. `null` there means no local model
 * is loaded. Anything that is not an object with a backend string means the
 * status could not be read, and returns null: the tab says so instead of
 * claiming a backend.
 */
export function loadView(status: unknown): LoadView | null {
  if (!status || typeof status !== 'object' || !('localLoad' in status)) return null;
  const load = (status as { localLoad: unknown }).localLoad;
  if (load === null) return { kind: 'none' };
  if (!load || typeof load !== 'object') return null;
  const r = load as { backend?: unknown; gpuLayers?: unknown; totalLayers?: unknown };
  if (typeof r.backend !== 'string' || r.backend === '') return null;
  // The worker writes `false` (as a string) when no GPU build loaded.
  if (r.backend === 'false' || r.backend === 'cpu') return { kind: 'cpu' };
  const gpuLayers = isCount(r.gpuLayers) ? r.gpuLayers : null;
  const totalLayers = isCount(r.totalLayers) ? r.totalLayers : null;
  return {
    kind: 'gpu',
    backend: r.backend,
    gpuLayers,
    totalLayers,
    partial: gpuLayers !== null && totalLayers !== null && gpuLayers < totalLayers,
  };
}

/** How a backend is written on screen; an unknown name is shown as it came. */
export function backendLabel(backend: string): string {
  const known: Record<string, string> = { cuda: 'CUDA', vulkan: 'Vulkan', metal: 'Metal' };
  return known[backend.toLowerCase()] ?? backend;
}
