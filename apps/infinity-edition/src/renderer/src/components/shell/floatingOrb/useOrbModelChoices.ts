// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useOrbModelChoices — the models the orb's ring offers (doc 31 §14.16): the
 * same list as the chat's model pill (widgets/chat/chatModelOptions), read once
 * and again whenever the app's model changes (`mnemo:modelChanged`, sent by the
 * pill, the orb's menu and the local loading ritual).
 *
 * `null` while the first read runs; `error` when it failed.
 *
 * @module shell/floatingOrb/useOrbModelChoices
 */
import { useCallback, useEffect, useState } from 'react';
import { loadModelOptions, type ModelConfigShape, type ModelOption } from '../../widgets/chat/chatModelOptions';

export type OrbModelChoices =
  | null
  | { error: true }
  | { error?: false; options: ModelOption[]; activeId: string | null; cfg: ModelConfigShape };

/**
 * The models the ring lists, re-read on every `mnemo:modelChanged` and on
 * every config change main announces (Settings › Models included).
 *
 * @param t - The translator (the rows' labels)
 * @param enabled - Read at all: a host that does not offer the icon reads nothing
 */
export function useOrbModelChoices(t: (key: string) => string, enabled: boolean): OrbModelChoices {
  const [choices, setChoices] = useState<OrbModelChoices>(null);

  const read = useCallback((alive: () => boolean) => {
    loadModelOptions(t)
      .then((r) => { if (alive()) setChoices({ options: r.options, activeId: r.activeId, cfg: r.cfg }); })
      .catch((err: unknown) => {
        console.warn('[orb] could not read the models for the ring:', err);
        if (alive()) setChoices({ error: true });
      });
  }, [t]);

  useEffect(() => {
    if (!enabled) return;
    let on = true;
    const alive = () => on;
    read(alive);
    const onChanged = () => read(alive);
    window.addEventListener('mnemo:modelChanged', onChanged);
    // A change made elsewhere (Settings › Models, a key saved): main says so.
    const offConfig = window.mnemo.model.onConfigChanged?.(() => read(alive));
    return () => { on = false; window.removeEventListener('mnemo:modelChanged', onChanged); offConfig?.(); };
  }, [enabled, read]);

  return choices;
}
