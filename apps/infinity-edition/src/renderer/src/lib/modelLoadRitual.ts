// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * modelLoadRitual.ts — a cartridge asks for the chat's local-model loading
 * ritual and waits for the person's answer (doc 214 D1, D4).
 *
 * The ritual is `LocalLoadModal` (memory check, what holds the memory and the
 * levers to free it, « load anyway »), drawn by `OrbModelLoadHost`, which
 * listens for MODEL_LOAD_RITUAL_EVENT. Unlike the orb's and the chat's own
 * loads it runs with `persist={false}`: the model is loaded for the caller,
 * the app's model config is not touched, the chat keeps its choice.
 *
 * One ritual at a time: a second request while one is open is refused
 * (`RITUAL_BUSY`), never queued behind a dialog the person has not answered.
 *
 * @module lib/modelLoadRitual
 */
import type { ModelOption } from '../components/widgets/chat/chatModelOptions';

export const MODEL_LOAD_RITUAL_EVENT = 'mnemo:model-load-ritual';

export interface LoadRitualResult {
  loaded: boolean;
  /** Closed by the person without a load attempt or after reading the memory figures. */
  cancelled: boolean;
  /** The load was tried and failed: the sentence the dialog showed. */
  error: string | null;
}

export interface LoadRitualDetail {
  option: ModelOption;
  /** Called exactly once by the host. */
  settle: (result: LoadRitualResult) => void;
  /** Set by the host that took the request; false = no host mounted. */
  heard: boolean;
}

/**
 * Builds the dialog's option for an installed local model. `sizeBytes` is the
 * registry's weight, a floor (memory `registry-size-is-a-floor`): an undeclared
 * weight lets the load through, unknown is not a refusal.
 */
export function localOption(m: { id: string; label?: string; sizeBytes?: number }): ModelOption {
  return {
    id: m.id,
    label: m.label || m.id,
    group: 'local',
    ...(typeof m.sizeBytes === 'number' && m.sizeBytes > 0 ? { weightsGb: m.sizeBytes / 1024 ** 3 } : {}),
  };
}

/** Opens the ritual for `option`; resolves when the person is done with it. */
export function requestLoadRitual(option: ModelOption): Promise<LoadRitualResult> {
  return new Promise((resolve) => {
    let settled = false;
    const detail: LoadRitualDetail = {
      option,
      heard: false,
      settle: (r) => {
        if (settled) return;
        settled = true;
        resolve(r);
      },
    };
    window.dispatchEvent(new CustomEvent<LoadRitualDetail>(MODEL_LOAD_RITUAL_EVENT, { detail }));
    if (!detail.heard) detail.settle({ loaded: false, cancelled: false, error: 'NO_RITUAL_HOST' });
  });
}
