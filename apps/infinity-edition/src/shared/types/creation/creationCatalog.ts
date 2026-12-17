// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Public types of `src/main/creation/creationCatalog.ts`, which re-exports them for its own callers.
 *
 * They live here so the interface (renderer and preload) types its bridge
 * without importing src/main (docs/OPEN_INTERFACE_PREP.md, lot 3).
 */

/** An option as the plan writes it. */
export interface PlanOption { name: string; value: string }

/** The allures a person picks: shapes, shadows and motion. Colours come from the palette. */
export const ALLURES = ['soft', 'crisp', 'glass', 'neon'] as const;

export type Allure = (typeof ALLURES)[number];

/**
 * The look of a created app, set by the person, never by a model. `host`:
 * the colours of Mnemosyne's theme, live (the default, rule of 2026-11-11);
 * `plan`: the palette in the plan's style, for an app that leaves the machine.
 */
export interface CreationLook {
  palette: 'host' | 'plan';
  allure: Allure;
  /**
   * True when the writer of the app ships the avatar engine (vendor/avatar-face.js): only then does
   * a page load it (creationEnvelope.pageVendorExtras). Without it, the face in particles falls back
   * to the light orb, and no slide asks for a file that is not there.
   */
  avatarEngine?: boolean;
  /**
   * How much the page moves, the person's choice (doc 270 §13.9). Absent or `full`: the allure's
   * motion. `calm`: the same moves, slower. `still`: every move ends at once (creationEnvelope).
   */
  motion?: Motion;
  /**
   * A Mascot Studio character on every slide (creationDeckMascots), its engine id. Set by code when
   * the person asked for it and the cartridge is installed; an id the engine does not draw shows nothing.
   */
  mascot?: string;
  /**
   * A Pixel FX effect played once when each slide appears (creationDeckPixelFx). Set by code when the
   * person asked for it and the cartridge is installed.
   */
  pixelFx?: boolean;
}

/** The motions a person picks for a created page. */
export const MOTIONS = ['full', 'calm', 'still'] as const;

export type Motion = (typeof MOTIONS)[number];
