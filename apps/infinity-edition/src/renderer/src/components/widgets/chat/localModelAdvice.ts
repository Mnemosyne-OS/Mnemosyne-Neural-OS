// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * localModelAdvice — which local chat model to propose to THIS machine when a
 * cloud turn was refused for want of credit (field 2026-12-10).
 *
 * Two readings decide it, each taken from the app's own probes:
 *  - free memory (`model:getSystemRam`), the figure the loading ritual checks
 *    before it loads a GGUF, as the first-run door does (intelligenceReadiness);
 *  - the card the local engine found (`model:getGpu`: cuda, vulkan, metal or
 *    cpu, with the VRAM nvidia-smi reported).
 *
 * The rule, written here because no fit rule for chat models existed:
 *  1. a candidate is a row Settings shows: not superseded, runnable by the
 *     engine (a server-only row only where llama-server runs), and asking for
 *     no more memory than is free;
 *  2. the card caps the download weight, because a model too big for it runs
 *     on the processor: a CUDA card takes up to 85 % of its VRAM (the rest is
 *     the context), Metal shares the memory and adds no cap, Vulkan (VRAM not
 *     reported) takes the standard band (< 8 GB), and the processor alone the
 *     light band (< 3 GB): LFM3 1.7B on a Core Ultra 7 already took 40-50 s
 *     for an 8k turn (benchq 71f7, localFitLadder);
 *  3. a CUDA card too small for every candidate falls back to the processor's cap;
 *  4. the heaviest candidate under the cap wins, catalogue order breaking ties.
 *
 * 🎭 Memory unread = no claim at all (null): telling an 8 GB laptop it can host
 * a 9B because a probe failed is the lie the first-run door already refuses. A
 * card unread is treated like no card, the pessimistic side: a smaller model
 * than the machine could take costs speed, a bigger one costs the answer. The
 * sentence then says nothing about a card.
 *
 * @module chat/localModelAdvice
 */
import { tierOf } from '../../settings/api/localModelFilter';

/** A catalogue row, narrowed to what the advice reads (LocalLlmOption). */
export interface AdvisableRow {
  value: string | number;
  label: string;
  sizeGb?: number;
  minRamGb?: number;
  legacy?: true;
  serverOnly?: true;
}

/** The card as `model:getGpu` reports it, or null when it could not be read. */
export interface GpuReading {
  backend: string;
  vramGb?: number;
}

/** Share of a CUDA card's VRAM the weights may take; the rest holds the context. */
export const VRAM_WEIGHT_SHARE = 0.85;

export type AdviceBasis = 'cuda' | 'gpu' | 'cpu' | 'unread';

export type LocalAdvice =
  | { model: { id: string; label: string }; ramGb: number; basis: AdviceBasis; vramGb?: number }
  | { model: null; ramGb: number };

/** Reads the untyped `model:getGpu` answer. Anything else is « unread ». */
export function readGpu(raw: unknown): GpuReading | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { backend?: unknown; vramMb?: unknown };
  if (typeof r.backend !== 'string') return null;
  const vram = typeof r.vramMb === 'number' && Number.isFinite(r.vramMb) && r.vramMb > 0 ? r.vramMb / 1024 : undefined;
  return vram === undefined ? { backend: r.backend } : { backend: r.backend, vramGb: vram };
}

function fitsBand(sizeGb: number, band: 'light' | 'standard'): boolean {
  const tier = tierOf(sizeGb);
  return band === 'standard' ? tier !== 'large' : tier === 'light';
}

function heaviest<R extends AdvisableRow>(rows: R[]): R | null {
  return rows.reduce<R | null>((best, r) => (best === null || (r.sizeGb as number) > (best.sizeGb as number) ? r : best), null);
}

/**
 * The local chat model to propose, or null when free memory is unknown.
 *
 * @param rows - the catalogue rows (LLM_LOCAL_OPTIONS)
 * @param freeRamGb - free physical memory in GB, null when unread
 * @param gpu - the engine's card reading, null when unread
 * @param serverRuns - whether llama-server runs here (useLocalServerRuns); undefined = unknown
 */
export function adviseLocalChatModel<R extends AdvisableRow>(
  rows: readonly R[],
  freeRamGb: number | null,
  gpu: GpuReading | null,
  serverRuns: boolean | undefined,
): LocalAdvice | null {
  if (freeRamGb === null || !Number.isFinite(freeRamGb) || freeRamGb <= 0) return null;
  const candidates = rows.filter(r =>
    typeof r.sizeGb === 'number' && typeof r.minRamGb === 'number'
    && !r.legacy
    && (!r.serverOnly || serverRuns === true)
    && r.minRamGb <= freeRamGb);
  if (candidates.length === 0) return { model: null, ramGb: freeRamGb };

  const onCpu = candidates.filter(r => fitsBand(r.sizeGb as number, 'light'));
  let pick: R | null;
  let basis: AdviceBasis;
  if (gpu === null) {
    pick = heaviest(onCpu); basis = 'unread';
  } else if (gpu.backend === 'metal') {
    pick = heaviest(candidates); basis = 'gpu';
  } else if (gpu.backend === 'cuda' && gpu.vramGb !== undefined) {
    const vramGb = gpu.vramGb;
    const onCard = heaviest(candidates.filter(r => (r.sizeGb as number) <= vramGb * VRAM_WEIGHT_SHARE));
    if (onCard) {
      return { model: { id: String(onCard.value), label: onCard.label }, ramGb: freeRamGb, basis: 'cuda', vramGb };
    }
    pick = heaviest(onCpu); basis = 'cpu';
  } else if (gpu.backend === 'cuda' || gpu.backend === 'vulkan') {
    pick = heaviest(candidates.filter(r => fitsBand(r.sizeGb as number, 'standard'))); basis = 'gpu';
  } else {
    pick = heaviest(onCpu); basis = 'cpu';
  }
  // Every candidate is above the cap: the lightest one still runs, slowly.
  if (!pick) pick = candidates.reduce((a, b) => ((b.sizeGb as number) < (a.sizeGb as number) ? b : a));
  return { model: { id: String(pick.value), label: pick.label }, ramGb: freeRamGb, basis };
}
