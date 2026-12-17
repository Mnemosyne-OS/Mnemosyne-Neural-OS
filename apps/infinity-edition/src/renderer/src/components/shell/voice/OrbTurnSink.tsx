// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useEffect, useRef } from 'react';
import { ORB_CARTRIDGE_ID } from '../../../../../shared/plugins/orbAgentActions';
import { registerAgentClient } from '../../widgets/cartridgeAgentClients';
import { isPrimaryShellWindow } from '../../../lib/shellWindow';
import { endOrbSim, setOrbSinkReady } from './orbSimState';
import { serveOrbTurn, type OrbTurnDeps } from './orbTurnServe';

/**
 * Serves the orb's sentences on the agent door (doc 149 §18) while the
 * fullscreen orb is open, from the primary window only. A CHILD of
 * VoiceAssistant so the orb gains no hook. Renders nothing.
 *
 * The inline orb of the chat never mounts it: two servers in one window
 * would answer for each other.
 */
export function OrbTurnSink(props: OrbTurnDeps) {
  const latest = useRef(props);
  latest.current = props;
  useEffect(() => {
    if (!isPrimaryShellWindow()) return;
    // A main process older than this renderer has no door: nothing to serve.
    if (!window.mnemo.cartridgeAgent) return;
    const off = registerAgentClient({
      cartridgeId: ORB_CARTRIDGE_ID,
      actions: new Set(['interpret', 'say']),
      call: (action, args) => serveOrbTurn(action, args, latest.current),
    });
    setOrbSinkReady(true);
    return () => {
      off();
      setOrbSinkReady(false);
      endOrbSim();
    };
  }, []);
  return null;
}
