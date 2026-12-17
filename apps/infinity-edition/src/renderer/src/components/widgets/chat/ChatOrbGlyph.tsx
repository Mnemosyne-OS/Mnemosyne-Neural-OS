// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatOrbGlyph — her orb, at whatever size the caller has room for.
 *
 * Which orb it is depends on what the user chose in Settings: a skin or a
 * drawn face. That choice lived inside ChatFar, where it was written for the
 * distance view. The rolled-up window needs the SAME orb — the one you press
 * to talk to her is the one you recognise on the board — so the selection
 * moved here and ChatFar reads it from the same place. Two copies would drift
 * the day a new skin appears.
 *
 * Draws the orb and nothing else: no glow, no button, no label. Whoever places
 * it decides what surrounds it.
 */
import { OrbFace } from '../../shell/voice/OrbFace';
import { OrbSkin } from '../../shell/voice/OrbSkin';
import { useOrbFace } from '../../shell/voice/orbFaceConfig';
import { useThemeHex } from '../../../theme/useThemeHex';

/** The idle orb's colour when the theme's accent cannot be read. At rest the
 *  orb wears the theme's accent; a live session drives its own from the phase. */
export const IDLE_ORB_COLOR = '#8b7bff';

export default function ChatOrbGlyph({ size }: { size: number }) {
  const { face } = useOrbFace();
  const { '--accent': color } = useThemeHex({ '--accent': IDLE_ORB_COLOR });
  if (face.skin !== 'face') {
    return <OrbSkin skin={face.skin} size={size} phase="idle" color={color} />;
  }
  return (
    <OrbFace
      size={size}
      phase="idle"
      color={color}
      listening={false}
      error={false}
      impatient={false}
      mood="neutral"
      config={face}
    />
  );
}
