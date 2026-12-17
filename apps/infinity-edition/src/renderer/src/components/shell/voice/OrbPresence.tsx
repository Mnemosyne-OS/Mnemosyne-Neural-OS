// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useEffect } from 'react';
import { ORB_PRESENCE_EVERY_MS, orbVoiceOnCard, type OrbPresencePhase } from './orbPresencePhase';

/**
 * The orb holds the machine while a turn runs (doc 178, field 2026-11-23): main
 * parks vectorisation, DocWatch's bulk line and Theia for as long as it is told
 * the orb listens, thinks or speaks. Told at every phase change and renewed
 * every ORB_PRESENCE_EVERY_MS; when the turn ends main lets go on its own.
 *
 * A CHILD of VoiceAssistant so the orb gains no hook. Renders nothing.
 */
export function OrbPresence({ phase }: { phase: OrbPresencePhase | null }) {
  useEffect(() => {
    if (!phase || !window.mnemo.orb?.presence) return;
    const tell = () => {
      // Read at each report: the voice can change in Settings while the orb is open.
      window.mnemo.orb.presence(phase, orbVoiceOnCard()).catch((err: unknown) => {
        console.warn('[voice] the orb could not hold the machine:', err);
      });
    };
    tell();
    const timer = window.setInterval(tell, ORB_PRESENCE_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [phase]);
  return null;
}
