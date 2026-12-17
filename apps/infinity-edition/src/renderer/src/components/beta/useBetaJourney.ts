// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useBetaJourney — gathers the quest signals from existing read-only bridges and
 * computes the milestone state.
 *
 * Zero new IPC, zero writes on the hot path: every signal is a bridge the app
 * already exposes. Lives in its own hook because two surfaces read it (the quest
 * HUD and the wallet's BYOK line) and neither should own the gathering.
 *
 * Three states, never skipped: `loading` until the first gather settles, `error`
 * when it threw (the HUD says so instead of showing a silent 0/5 — a failed read
 * is not a beginner), and the journey itself.
 *
 * @module components/beta/useBetaJourney
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { cartridgeWindowsInLayout, computeBetaJourney, type BetaJourney } from './betaJourney';
import { resolveRouteFromConfig } from './routeCheck';
import { useCreditOptOut } from '../../lib/creditPreference';
import { LAUNCH_COUNTS_EVENT, launchedAppCount } from '../widgets/launchApp';
import { withIpcTimeout } from '../../lib/ipcTimeout';

/** Slow-moving signals; a 60s refresh is plenty and keeps the IPC load invisible. */
const REFRESH_MS = 60_000;

export interface BetaJourneyState {
  journey: BetaJourney | null;
  loading: boolean;
  error: string | null;
  /** True when a own-provider key (or Vertex service account) is configured. */
  ownModelConfigured: boolean;
  refresh: () => void;
}

export interface BetaJourneyOptions {
  /**
   * False = no gather and no poll at all. The HUD retires itself at 5/5 and
   * renders nothing after that, but the hook kept firing six IPC calls a
   * minute (the full conversation list among them) on every machine that had
   * finished the quest months ago — a poll for a panel nobody would see
   * again. Defaults to true.
   */
  enabled?: boolean;
}

export function useBetaJourney({ enabled = true }: BetaJourneyOptions = {}): BetaJourneyState {
  const [journey, setJourney] = useState<BetaJourney | null>(null);
  // A disabled hook has nothing to load, so it must not report "loading":
  // that would be a spinner for a fetch that will never start.
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const [ownModelConfigured, setOwnModelConfigured] = useState(false);
  const [byokDeclared] = useCreditOptOut();

  // The gather reads the live declaration through a ref so the polling effect
  // stays mount-only: re-arming the interval on every preference flip would
  // restart the clock and, worse, tear down a fetch already in flight.
  const byokRef = useRef(byokDeclared);
  byokRef.current = byokDeclared;

  const gather = useCallback(async () => {
    try {
      const [cfg, hasWs, mem, convos, keys] = await Promise.all([
        window.mnemo.model.getConfig().catch(() => null),
        window.mnemo.vault.hasWorkspace().catch(() => false),
        window.mnemo.vault.memoryStats().catch(() => null),
        window.mnemo.conversation.list().catch(() => [] as unknown[]),
        window.mnemo.model.getCloudKeyStatus().catch(() => null),
      ]);
      const memoryCount = mem && mem.success
        ? mem.stats.reduce((n, s) => n + (s.chronicleCount || 0), 0)
        : 0;

      // "Has their own route" without probing anyone: an active local model IS one,
      // and so is a stored key or a Vertex service account. The real CONFIRMATION
      // (does the provider serve that key?) is a deliberate, human-triggered act —
      // see routeCheck, used by the wallet line and the "don't show again" box.
      // Polling providers every minute from a HUD would be neither free nor polite.
      // A null status means the read failed, which is NOT the same as "no key":
      // stay false, but never present it as a measured absence.
      const resolved = resolveRouteFromConfig(cfg);
      const ownRoute = 'state' in resolved
        ? resolved.state === 'local'
        : !!keys && ((keys.providers?.length ?? 0) > 0 || !!keys.serviceAccountJsonPath);

      // The launch counts live in localStorage only: wiped, the step stayed
      // undone under cartridge windows open on the board. The layout file is
      // read only then, so a counted launch costs no extra IPC.
      let openedCartridges = launchedAppCount();
      if (openedCartridges === 0) {
        // Display 0: the primary window, the one that keeps the copy (doc 194 §3.6).
        const layout = await withIpcTimeout(window.mnemo.layout.get(0), 'layout.get').catch((err: unknown) => {
          console.warn('[useBetaJourney] layout unreadable, cartridge windows not counted:', err);
          return null;
        });
        openedCartridges = cartridgeWindowsInLayout(layout);
      }

      setOwnModelConfigured(ownRoute);
      setJourney(computeBetaJourney({
        sponsoredModelChosen: 'state' in resolved && resolved.state === 'sponsored',
        hasWorkspace: hasWs === true,
        memoryCount,
        openedCartridges,
        conversationCount: Array.isArray(convos) ? convos.length : 0,
        byokDeclared: byokRef.current,
        ownModelConfigured: ownRoute,
      }));
      setError(null);
    } catch (err) {
      console.error('[useBetaJourney] signal gather failed:', err);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    gather();
    const interval = setInterval(gather, REFRESH_MS);
    // Opening a cartridge ticks its step on the spot, not up to a minute later.
    window.addEventListener(LAUNCH_COUNTS_EVENT, gather);
    return () => {
      clearInterval(interval);
      window.removeEventListener(LAUNCH_COUNTS_EVENT, gather);
    };
  }, [gather, enabled]);

  // Ticking the BYOK box can complete the first milestone on the spot — recompute
  // immediately instead of leaving the tester staring at a stale count for a minute.
  // Skips the mount pass: the effect above already gathered, and firing both would
  // double every boot's IPC burst.
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) { mounted.current = true; return; }
    if (!enabled) return;
    gather();
  }, [byokDeclared, gather, enabled]);

  return { journey, loading, error, ownModelConfigured, refresh: gather };
}
