// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FloatingOrbRelayReceiver — the board's end of the floating orb's bridge
 * (doc 156). Replays on this window what the orb taken out of Mnemosyne asked
 * of the board; the canvas already listens to those events. Renders nothing.
 */
import { useEffect } from 'react';
import { startRelayReceiver } from './orbRelay';

export default function FloatingOrbRelayReceiver() {
  useEffect(() => startRelayReceiver(), []);
  return null;
}
