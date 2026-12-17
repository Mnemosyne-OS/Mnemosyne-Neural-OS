// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useAgentPortStatus — who is answering the agents on the SDK port.
 *
 * Every agent session's MCP server talks to this app over ws://127.0.0.1:7799.
 * When the app is closed it spawns a headless daemon instead, and that daemon
 * can still hold the port when the app comes back: the app then looks
 * perfectly healthy while every SDK and MCP call is answered by that other
 * process, from its own handles on the same vault files.
 *
 * 🎭 Three states, and the third is the reason this is a hook and not an
 * inline fetch: a status nobody could read is UNKNOWN. Rendering it as "not
 * serving" accuses the app of a fault on no evidence; rendering it as
 * "serving" vouches for something nobody measured.
 *
 * Two surfaces read it — Settings › About and the Diagnostics widget — so the
 * polling and those rules live once.
 *
 * @module hooks/useAgentPortStatus
 */
import { useEffect, useState } from 'react';

/** How often it re-reads while the surface is mounted. */
export const AGENT_PORT_POLL_MS = 5_000;

export type AgentPortReading =
  | { kind: 'loading' }
  | { kind: 'unknown' }
  | { kind: 'read'; status: AgentPortStatus };

export function useAgentPortStatus(): AgentPortReading {
  const [reading, setReading] = useState<AgentPortReading>({ kind: 'loading' });

  useEffect(() => {
    let alive = true;
    const read = async () => {
      try {
        const res = await window.mnemo?.system?.agentPort?.();
        if (!alive) return;
        if (res?.success && res.status) setReading({ kind: 'read', status: res.status });
        else setReading({ kind: 'unknown' });
      } catch (err) {
        console.warn('[agentPort] status unreadable:', err);
        if (alive) setReading({ kind: 'unknown' });
      }
    };
    void read();
    const timer = setInterval(read, AGENT_PORT_POLL_MS);
    // Rule 10/13: an interval a closed surface leaves behind polls main for
    // the rest of the session.
    return () => { alive = false; clearInterval(timer); };
  }, []);

  return reading;
}
