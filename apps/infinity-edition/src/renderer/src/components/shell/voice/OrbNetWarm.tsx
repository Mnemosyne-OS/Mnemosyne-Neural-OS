// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useEffect } from 'react';

/** While the orb listens, how often main is asked to keep the connection warm (it idles out after ~4 s). */
export const ORB_WARM_EVERY_MS = 2_000;

/**
 * Keeps the cloud model's connection warm while the orb listens (doc 149
 * §19.2): a cold connection cost ~2.2 s more per request on Tony's line
 * (measured 2026-10-13), and the request that follows a sentence is the one
 * the person waits for. One more warm-up when the listening ends, so the
 * connection is still open when the transcription hands the sentence over.
 *
 * A CHILD of VoiceAssistant so the orb gains no hook. Renders nothing.
 */
export function OrbNetWarm({ active }: { active: boolean }) {
  useEffect(() => {
    if (!active || !window.mnemo.orb?.warm) return;
    const warm = () => {
      window.mnemo.orb.warm().catch((err: unknown) => {
        console.warn('[voice] connection warm-up refused:', err);
      });
    };
    warm();
    const timer = window.setInterval(warm, ORB_WARM_EVERY_MS);
    return () => {
      window.clearInterval(timer);
      warm(); // the listening ended: the sentence is about to need the connection
    };
  }, [active]);
  return null;
}
