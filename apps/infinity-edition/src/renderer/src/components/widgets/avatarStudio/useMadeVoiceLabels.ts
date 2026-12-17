// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useMadeVoiceLabels — the label of each voice made in the studio, by its clone
 * name (doc 181 §10.7): what the catalogue and the Voice node show instead of
 * the file name an avatar wears (« Voilé Chaleureux Doux 9 », not its slug).
 *
 * Read once per `version` (a voice kept or removed). While it loads, or if main
 * refuses, the map is empty and the caller shows the clone name: a label is a
 * comfort, the clone name is still the right voice.
 *
 * @module widgets/avatarStudio/useMadeVoiceLabels
 */
import { useEffect, useState } from 'react';
import { withIpcTimeout } from '../../../lib/ipcTimeout';

const IO_TIMEOUT_MS = 15_000;

/** Clone name → label, empty until main answers. */
export function useMadeVoiceLabels(version: number): Record<string, string> {
  const [labels, setLabels] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    withIpcTimeout(window.mnemo.tts.designList(), 'tts:designList', IO_TIMEOUT_MS).then(res => {
      if (cancelled) return;
      if (!res.success || !res.data) { console.warn('[useMadeVoiceLabels] list unreadable:', res.error); return; }
      setLabels(Object.fromEntries(res.data.map(v => [v.name, v.label || v.name])));
    }).catch((err: unknown) => {
      console.warn('[useMadeVoiceLabels] list unreadable:', err);
    });
    return () => { cancelled = true; };
  }, [version]);
  return labels;
}
