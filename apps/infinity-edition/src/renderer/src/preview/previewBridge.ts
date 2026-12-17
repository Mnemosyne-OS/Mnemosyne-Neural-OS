// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The browser preview of the public interface: a fake window.mnemo for a page
 * opened in a plain browser, where no Electron preload gives the real one.
 *
 * The answers come from the same table as the renderer tests' mock
 * (mockBridgeTable.ts), so the preview shows what a fresh install shows:
 * empty vaults, no licence, nothing running. The bridge itself sends nothing anywhere.
 *
 * Inside Electron (the installed app loading this interface through
 * Settings › Developer › Personal interface) the real bridge is already there
 * and this module does nothing.
 */
import { buildMockMnemo, type MockFn } from './mockBridgeTable';
import { LICENSE_OFFER_KEY } from '../components/licenseOffer/licenseOfferModel';
import { DAILY_PREFS_KEY } from '../components/widgets/agenda/dailyPrefs';
import { ORB_HELP_HIDDEN_KEY } from '../components/shell/floatingOrb/orbHelpStore';

/** What an unconfigured function answers: the IPC envelope of a refusal. */
const PREVIEW_REFUSAL = { success: false, error: 'PREVIEW_NO_APP' } as const;

/** `onSomething(cb)` subscribes and must hand back an unsubscribe function. */
const SUBSCRIPTION_NAME = /^on[A-Z]/;

/**
 * A plain stand-in for `vi.fn`: callable, with the three setters the table uses.
 * Without a setter it answers PREVIEW_REFUSAL as a promise, which every IPC
 * caller already handles, since the real bridge answers that way on failure.
 */
function previewFn(impl?: (...args: any[]) => any): MockFn {
  let answer: ((...args: any[]) => any) | undefined = impl;
  const fn = ((...args: any[]) => (answer ? answer(...args) : Promise.resolve(PREVIEW_REFUSAL))) as MockFn;
  fn.mockResolvedValue = (value: unknown) => { answer = () => Promise.resolve(value); return fn; };
  fn.mockReturnValue = (value: unknown) => { answer = () => value; return fn; };
  fn.mockImplementation = (next: (...args: any[]) => any) => { answer = next; return fn; };
  /** Marks a function the table left unconfigured, for the subscription pass below. */
  (fn as MockFn & { unset?: () => boolean }).unset = () => answer === undefined;
  return fn;
}

/**
 * Unconfigured subscriptions get a no-op unsubscribe: a component calls what
 * `onX` returned in its cleanup, and a promise there throws.
 */
function fixSubscriptions(node: Record<string, any>, seen = new Set<object>()): void {
  if (seen.has(node)) return;
  seen.add(node);
  for (const [key, value] of Object.entries(node)) {
    if (typeof value === 'function') {
      if (SUBSCRIPTION_NAME.test(key) && value.unset?.()) value.mockReturnValue(() => {});
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      fixSubscriptions(value, seen);
    }
  }
}

/** Where the preview keeps the profile the visitor saved, in this browser only. */
export const PREVIEW_PROFILE_KEY = 'mnemo-preview:profile';

/**
 * The preview opens on the board, not on the first-run wizard: the table's
 * `profile.has` answers false, as a fresh install does. The profile the
 * visitor saves (« Redo the onboarding ») stays in this browser's storage,
 * and `reset` brings the wizard back.
 */
function previewProfile(profile: Record<string, any>, storage: Storage): void {
  const read = (): Record<string, unknown> | null => {
    try {
      return JSON.parse(storage.getItem(PREVIEW_PROFILE_KEY) ?? 'null') as Record<string, unknown> | null;
    } catch (err) {
      console.warn('[preview] the saved profile is unreadable, starting from none:', err);
      return null;
    }
  };
  let wizard = false;
  profile.has.mockImplementation(async () => !wizard);
  profile.get.mockImplementation(async () => read());
  profile.save.mockImplementation(async (patch: Record<string, unknown>) => {
    storage.setItem(PREVIEW_PROFILE_KEY, JSON.stringify({ ...read(), ...patch }));
    wizard = false;
    return true;
  });
  profile.reset.mockImplementation(async () => {
    storage.removeItem(PREVIEW_PROFILE_KEY);
    wizard = true;
    return true;
  });
}

/** True in a plain browser: no bridge, and not an Electron page waiting for one. */
export function needsPreviewBridge(win: { mnemo?: unknown; navigator: { userAgent: string } }): boolean {
  return win.mnemo === undefined && !/\bElectron\//.test(win.navigator.userAgent);
}

/**
 * The wallet of the preview. The board opens the Wallet window at launch while
 * no wallet exists (useCanvasOpenEvents), so the preview has one: the zero
 * address, which nobody holds and which reads as a placeholder.
 */
export const PREVIEW_WALLET_ADDRESS = `0x${'0'.repeat(40)}`;

/** The fake bridge, built fresh. `storage` keeps the visitor's profile. */
export function buildPreviewBridge(storage: Storage = window.localStorage): Record<string, any> {
  const bridge = buildMockMnemo(previewFn);
  fixSubscriptions(bridge);
  previewProfile(bridge.profile, storage);
  bridge.wallet.get.mockResolvedValue({ address: PREVIEW_WALLET_ADDRESS });
  return bridge;
}

/** BetaQuestHud's mark (« Your first steps » closed for good). A component file cannot export it. */
export const BETA_QUEST_RETIRED_KEY = 'mnemo:beta_quest_retired';

/**
 * A visitor of the preview lands on a bare board. A fresh install opens five
 * things over it. The Wallet window gets a wallet (buildPreviewBridge); the
 * other four are written down as already answered here, the way the
 * person's own answer would be:
 * - the free licence offer, whose request goes through the app;
 * - the « Your first steps » list, whose steps all need the engine;
 * - « My day », opened on the first launch of the day;
 * - the orb's welcome cards, about voice, gestures and the install, none of
 *   which the preview has (the « ? » on the orb's ring brings them back).
 * A value already stored is the visitor's own choice and stays.
 */
export function quietFirstRun(storage: Storage): void {
  const preset = (key: string, value: string): void => {
    try {
      if (storage.getItem(key) === null) storage.setItem(key, value);
    } catch (err) {
      console.warn(`[preview] could not preset ${key}:`, err);
    }
  };
  preset(LICENSE_OFFER_KEY, 'retired');
  preset(BETA_QUEST_RETIRED_KEY, '1');
  preset(DAILY_PREFS_KEY, JSON.stringify({ myDayAutoOpen: false }));
  preset(ORB_HELP_HIDDEN_KEY, 'true');
}

/** Installs the fake bridge when the page runs in a plain browser. Returns whether it did. */
export function installPreviewBridge(): boolean {
  if (!needsPreviewBridge(window as unknown as { mnemo?: unknown; navigator: Navigator })) return false;
  quietFirstRun(window.localStorage);
  Object.defineProperty(window, 'mnemo', { value: buildPreviewBridge(), writable: true, configurable: true });
  console.info('[preview] No Mnemosyne OS app here: window.mnemo is a fake bridge with empty data.');
  return true;
}
