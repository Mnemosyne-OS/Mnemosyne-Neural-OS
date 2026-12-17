// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/phonebox/phoneboxOverview.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

/** One Mnemosyne call of a remote: where it sits, what it calls, and what is wrong with it if anything. */
export interface PhoneBoxCall {
  /** The widget's title or the button's label. */
  where: string;
  cartridgeId: string;
  action: string;
  problem: 'app-missing' | 'action-missing' | null;
}

/** A page of the phone that drives Mnemosyne apps. */
export interface PhoneBoxRemote {
  pageId: string;
  title: string;
  shown: boolean;
  /** False: the swipe skips it, a button opens it. */
  inSwipe: boolean;
  /** The apps it drives (cartridge id and name), the board and the orb aside. */
  apps: Array<{ cartridgeId: string; name: string }>;
  calls: number;
  broken: PhoneBoxCall[];
}

export type PhoneBoxOverview =
  | { reachable: false; port: number }
  | {
      reachable: true;
      port: number;
      version: string | null;
      phone: { connected: boolean; via: string | null; model: string | null };
      /** The agent's link to Mnemosyne OS: off, connecting, consent, ready, denied, offline. */
      link: string;
      followApp: boolean;
      homePage: string | null;
      /** False when Mnemosyne could not list its apps: the calls are then not checked. */
      checked: boolean;
      remotes: PhoneBoxRemote[];
    };
