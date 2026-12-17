// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/** The orb's phase as main hears it (doc 178): pure, kept apart from the component for Fast Refresh. */
import { readVoiceEngine } from '../../widgets/chat/localTtsEngines';
import { readTtsEngine } from '../../widgets/chat/ttsPreferences';

/**
 * Whether the orb's voice runs on the graphics card (doc 178 §14.7): a local
 * engine other than Piper. The same rule main applies to `tts:localSpeak`.
 * Piper, ElevenLabs and the system voice leave the card free, so the image
 * recall keeps working during their turns (Tony, 2026-11-24).
 */
export function orbVoiceOnCard(
  kind: string = readTtsEngine(),
  localEngine: string = readVoiceEngine(),
): boolean {
  return kind === 'local' && localEngine !== 'piper';
}

/** How often a running turn renews the orb's hold on the machine (main lets go 60 s after the last renewal). */
export const ORB_PRESENCE_EVERY_MS = 15_000;

/** A phase main is told about; null when the orb is not in a turn. */
export type OrbPresencePhase = 'listening' | 'thinking' | 'speaking';

/**
 * What the orb's phase means for the machine. Warming the mic counts as
 * listening, the greeting as speaking; idle is no turn at all.
 */
export function presencePhaseOf(phase: string, listening: boolean): OrbPresencePhase | null {
  if (listening || phase === 'listening' || phase === 'loading') return 'listening';
  if (phase === 'thinking') return 'thinking';
  if (phase === 'speaking' || phase === 'greeting') return 'speaking';
  return null;
}
