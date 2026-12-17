// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useEffect, useState } from 'react';

/** The holder name main gives the voice's lease (VOICE_ACTIVITY, main/runtime/engineArbiter). */
export const VOICE_HOLDER = 'voice';
/** Rule 9: the first read of the pause never waits longer than this. */
const READ_TIMEOUT_MS = 15_000;

/**
 * Whether the voice holds the machine right now (doc 178 §14): background
 * work waits until a minute after the conversation. Main pushes the pause on
 * `model:embedStateChanged`; the voice's lease is listed under `holders`.
 * False while the bridge is absent, and while `enabled` is false (the work
 * readout and the work card each subscribe only when they are the one shown).
 */
export function useVoiceHold(enabled = true): boolean {
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (!enabled) { setHeld(false); return; }
    const model = window.mnemo?.model;
    if (!model?.onEmbedState) return;
    let alive = true;
    const read = (s: { holders?: string[] }) => { if (alive) setHeld(!!s.holders?.includes(VOICE_HOLDER)); };
    const off = model.onEmbedState(read);
    let timer: ReturnType<typeof setTimeout> | undefined;
    Promise.race([
      Promise.resolve().then(() => model.embedState?.()),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('embedState timed out')), READ_TIMEOUT_MS); }),
    ])
      .then((r) => { if (r?.success) read(r.data); })
      .catch((err: unknown) => console.warn('[voice] could not read the vectorisation pause:', err))
      .finally(() => clearTimeout(timer));
    return () => { alive = false; clearTimeout(timer); off?.(); };
  }, [enabled]);

  return held;
}
