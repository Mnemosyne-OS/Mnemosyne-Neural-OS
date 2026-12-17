// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useEffect, useRef } from 'react';
import { BOARD_ACTION_IDS, BOARD_CARTRIDGE_ID } from '../../../../shared/plugins/boardAgentActions';
import { ORB_CARTRIDGE_ID } from '../../../../shared/plugins/orbAgentActions';
import { registerAgentClient } from '../widgets/cartridgeAgentClients';
import { isPrimaryShellWindow } from '../../lib/shellWindow';
import { closeOrbForAgent, openOrbForAgent } from '../shell/voice/orbSimState';
import { BOARD_HANDLERS, fail, type BoardAgentProps } from './boardAgentHandlers';

/** The canvas holds the orb's open state: its door opens and closes it from here (doc 149 §18). */
interface OrbDoorProps {
  orbOpen: boolean;
  setOrbOpen: (open: boolean) => void;
}

/**
 * Serves the board's actions from the primary window (a `?display=N` window
 * mounts a canvas too, and main would send a call to whichever announced
 * first). Mounted as a CHILD of SpatialCanvas so the canvas gains no hook.
 * Renders nothing.
 *
 * Also opens and closes the orb for an agent: its sentences are served by the
 * orb itself, only while it is open (OrbTurnSink).
 */
export function BoardAgentActions(props: BoardAgentProps & OrbDoorProps) {
  const latest = useRef(props);
  latest.current = props;
  useEffect(() => {
    if (!isPrimaryShellWindow()) return;
    // A main process older than this renderer has no door: nothing to serve.
    if (!window.mnemo.cartridgeAgent) return;
    const actions = BOARD_ACTION_IDS.filter(id => id in BOARD_HANDLERS);
    const offBoard = registerAgentClient({
      cartridgeId: BOARD_CARTRIDGE_ID,
      actions: new Set(actions),
      call: async (action, args) => {
        const handler = BOARD_HANDLERS[action];
        if (!handler) return fail(`NO_ACTION: the board has no action "${action}"`);
        return handler(args, latest.current, () => latest.current);
      },
    });
    const offOrb = registerAgentClient({
      cartridgeId: ORB_CARTRIDGE_ID,
      actions: new Set(['open', 'close']),
      call: async (action, args) => {
        const p = latest.current;
        if (action === 'open') return openOrbForAgent(args, { isOpen: p.orbOpen, setOpen: p.setOrbOpen });
        if (action === 'close') return closeOrbForAgent({ isOpen: p.orbOpen, setOpen: p.setOrbOpen });
        return fail(`NO_ACTION: the orb has no action "${action}" here`);
      },
    });
    return () => { offBoard(); offOrb(); };
  }, []);
  return null;
}
