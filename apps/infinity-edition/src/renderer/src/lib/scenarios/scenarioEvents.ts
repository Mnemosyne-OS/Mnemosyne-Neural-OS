// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * scenarioEvents — « start this scenario », raised from anywhere in the shell.
 *
 * A CONSTANT, never a string typed twice: a mistyped event name is a button
 * that silently does nothing (doc 39 §8, `mnemo:open-hub`). The canvas's
 * scenario host listens; the empty desktop's chip, and later the palette and
 * the orb, send.
 *
 * @module lib/scenarios/scenarioEvents
 */

export const SCENARIO_START_EVENT = 'mnemo:scenario-start';

export interface ScenarioStartDetail {
  id: string;
  /** Written by the host while handling the event (dispatch is synchronous): absent = nobody heard. */
  outcome?: 'started' | 'unknown-scenario' | 'busy';
}

/**
 * Whether a scenario's panel is on the board. The host writes it, the resting
 * orb reads it: the panel takes her place in the middle while it runs (doc 164
 * §4). A store and not an event, so an orb mounted DURING the run reads it too.
 */
let running = false;
const runningListeners = new Set<() => void>();

/** Written by the scenario host only: on start, on close, and when it unmounts. */
export function setScenarioRunning(on: boolean): void {
  if (running === on) return;
  running = on;
  for (const fn of runningListeners) fn();
}

export function isScenarioRunning(): boolean {
  return running;
}

/** `useSyncExternalStore`'s subscribe: returns its own unsubscribe. */
export function subscribeScenarioRunning(fn: () => void): () => void {
  runningListeners.add(fn);
  return () => { runningListeners.delete(fn); };
}

/** Asks the host to start a scenario, and says what the host answered. */
export function startScenario(id: string): ScenarioStartDetail['outcome'] | 'unheard' {
  const detail: ScenarioStartDetail = { id };
  window.dispatchEvent(new CustomEvent<ScenarioStartDetail>(SCENARIO_START_EVENT, { detail }));
  return detail.outcome ?? 'unheard';
}
