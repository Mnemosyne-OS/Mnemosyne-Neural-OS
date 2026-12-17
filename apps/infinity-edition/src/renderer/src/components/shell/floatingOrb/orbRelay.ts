// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbRelay — the two ends of the bridge between the floating orb and the board
 * (doc 156).
 *
 * A voice session acts on the board by dispatching events on ITS OWN window
 * (« ouvre mes notes » is a `mnemo:voice-action`, a cartridge is a
 * `mnemo:launch-cartridge`, a finished task's files are a `mnemo:capture-items`).
 * In the floating orb nobody listens to those: the board lives in another
 * window. So the orb's end forwards them through main, and the board's end
 * dispatches them again on the main window, where the canvas already listens.
 *
 * One list on both ends (ORB_RELAY_EVENTS, shared with main): an event outside
 * it is neither sent nor replayed.
 *
 * @module shell/floatingOrb/orbRelay
 */
import { ORB_RELAY_EVENTS, isOrbRelayEvent } from '../../../../../shared/windows/floatingOrbModel';
import { withDeadlineCode } from '../../../lib/ipcTimeout';

type RelayFn = (type: string, detail: unknown) => Promise<{ success: boolean; error?: string }>;

/**
 * The orb's end: forwards every relayable event dispatched on `target`.
 * @returns The cleanup that stops forwarding.
 */
export function startOrbRelay(target: Window = window, relay: RelayFn = (t, d) => window.mnemo.orbFloat.relay(t, d)): () => void {
  const listeners = ORB_RELAY_EVENTS.map(type => {
    const listener = (e: Event) => {
      const detail = (e as CustomEvent<unknown>).detail;
      withDeadlineCode(relay(type, detail), 'RELAY_TIMEOUT')
        .then(r => { if (!r.success) console.warn(`[orb] « ${type} » did not reach the board:`, r.error); })
        .catch((err: unknown) => console.warn(`[orb] « ${type} » did not reach the board:`, err instanceof Error ? err.message : err));
    };
    target.addEventListener(type, listener);
    return [type, listener] as const;
  });
  return () => { for (const [type, listener] of listeners) target.removeEventListener(type, listener); };
}

type OnRelay = (cb: (r: { type: string; detail: unknown }) => void) => () => void;

/**
 * The board's end: replays on `target` what the floating orb relayed.
 * @returns The unsubscribe.
 */
export function startRelayReceiver(target: Window = window, onRelay: OnRelay = cb => window.mnemo.orbFloat.onRelay(cb)): () => void {
  return onRelay(({ type, detail }) => {
    if (!isOrbRelayEvent(type)) {
      console.warn('[orb] refused a relayed event outside the list:', type);
      return;
    }
    target.dispatchEvent(new CustomEvent(type, { detail }));
  });
}
