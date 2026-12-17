// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * hubDeepLink — "take me to MnemoHub", raised from outside the canvas.
 *
 * Same shape as `mnemo:open-wallet` and `mnemo:open-settings`: the sender does
 * not know where the window is parked, or whether it is open at all, so the
 * canvas reveals and fronts it (`useCanvasOpenEvents`).
 *
 * It exists as a CONSTANT rather than a string typed twice because the failure
 * mode of a mistyped event name is a button that silently does nothing — the
 * exact reason `TodoArrivalCard` refused to grow an "open the list" button at
 * all. One export, two importers, no way to drift.
 *
 * @module lib/hubDeepLink
 */

export const OPEN_HUB_EVENT = 'mnemo:open-hub';

/** A Hub tab a sender may ask for. */
export type HubTab = 'packs' | 'widgets';

/**
 * The tab asked for, kept until the Hub reads it.
 *
 * Not carried in the event alone: the Hub may not be mounted when the event
 * fires (it is revealed by the same event), and a tab named in an event nobody
 * heard is a button that opens the wrong page. The Hub takes it on mount AND
 * on the event, whichever comes first, and taking it clears it.
 */
let pendingTab: HubTab | null = null;

/** Ask the canvas to reveal and front the MnemoHub window, on `tab` if given. */
export function openHub(tab?: HubTab): void {
  if (tab) pendingTab = tab;
  window.dispatchEvent(new CustomEvent(OPEN_HUB_EVENT));
}

/**
 * The app whose page a sender asked for (doc 142 §4.2: a cartridge's « open
 * the Hub » on its update line). Kept like the tab, for the same reason.
 */
let pendingApp: string | null = null;

/**
 * Ask the canvas to reveal the Hub on one app's page, and say whether a Hub
 * answered. The canvas writes `outcome` while handling the event (dispatch is
 * synchronous); nothing written = no Hub heard it (a cartridge in its own
 * window), and the sender says so instead of being a button with no effect.
 */
export function openHubAt(appId: string): 'opened' | 'unheard' {
  pendingApp = appId;
  const detail: { outcome?: 'opened' } = {};
  window.dispatchEvent(new CustomEvent(OPEN_HUB_EVENT, { detail }));
  if (detail.outcome !== 'opened') pendingApp = null;
  return detail.outcome ?? 'unheard';
}

/** The app page a sender asked for, once: reading it clears it. */
export function takePendingHubApp(): string | null {
  const app = pendingApp;
  pendingApp = null;
  return app;
}

/** The tab a sender asked for, once: reading it clears it. */
export function takePendingHubTab(): HubTab | null {
  const tab = pendingTab;
  pendingTab = null;
  return tab;
}

/**
 * The Hub's Dev section opens the Dev desktop (doc 131) and its windows. Both
 * live in SpatialCanvas, which the Hub cannot reach, so they travel as events.
 * Constants here because this module is already on the boot graph.
 */
export const OPEN_DEV_DESKTOP_EVENT = 'mnemo:open-dev-desktop';
export const OPEN_DEV_WINDOW_EVENT = 'mnemo:open-dev-window';

/** The only windows the Dev section (and the Chantier's pill, doc 158) may open: anything else is refused by the canvas. */
export const DEV_WINDOW_IDS = ['dev-station', 'dev-logs', 'dev-diagnostics', 'chantier', 'night-translate'] as const;
export type DevWindowId = typeof DEV_WINDOW_IDS[number];

/**
 * What the board did with a Dev request. The canvas writes it into the event's
 * detail while handling it (dispatch is synchronous), so the sender can SAY a
 * refusal instead of being a button with no effect. `license`: the free desktop
 * cap is reached, the license wall is up and says it (the sender adds nothing).
 * `unheard`: no board was listening, or it was not ready.
 */
export type DevDesktopOutcome = 'opened' | 'ambiguous' | 'full' | 'license' | 'unheard';
export interface DevOutcomeDetail<T extends string> { outcome?: T }

/** Ask the canvas to switch to (or create) the Dev desktop, and say what it did. */
export function openDevDesktop(): DevDesktopOutcome {
  const detail: DevOutcomeDetail<DevDesktopOutcome> = {};
  window.dispatchEvent(new CustomEvent(OPEN_DEV_DESKTOP_EVENT, { detail }));
  return detail.outcome ?? 'unheard';
}

/** Ask the canvas to open one dev window on the active desktop, and say what it did. */
export function openDevWindow(id: DevWindowId): 'opened' | 'refused' | 'unheard' {
  const detail: DevOutcomeDetail<'opened' | 'refused'> & { id: DevWindowId } = { id };
  window.dispatchEvent(new CustomEvent(OPEN_DEV_WINDOW_EVENT, { detail }));
  return detail.outcome ?? 'unheard';
}
