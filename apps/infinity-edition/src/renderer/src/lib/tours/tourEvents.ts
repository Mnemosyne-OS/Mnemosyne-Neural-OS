// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * tourEvents — the two window events an interactive tour rides (doc 247 §3).
 *
 * - `TOUR_START_EVENT`: a door (the palette, later the orb) asks for a tour by id;
 *   `TourHost` answers it.
 * - `TOUR_RAIL_EVENT`: the tour asks the rail to do something that changes
 *   nothing the person owns: stay out while folded, open or close the
 *   right-click menu. The rail runs it through its own handlers, the way the
 *   gesture cursor's launch does (doc 106 §11), never through a synthetic
 *   pointer event.
 *
 * 🪤 NavBar and SpatialCanvas write these two names as LITERALS, like
 * `'mnemo:ask-expand'`: importing this module would add a file to the boot
 * graph for two strings. `menuTours.test.ts` keeps the literals and the
 * constants equal.
 *
 * @module lib/tours/tourEvents
 */

/** Asks for a tour; detail: {@link TourStartDetail}. */
export const TOUR_START_EVENT = 'mnemo:tour-start';

/** Asks the rail for a harmless action; detail: {@link TourRailCommand}. */
export const TOUR_RAIL_EVENT = 'mnemo:tour-rail';

/** What rides `TOUR_START_EVENT`. */
export interface TourStartDetail {
  tourId: string;
}

/**
 * What a tour may ask of the rail. Nothing here writes the dock config: the
 * ghost never pins, unpins or moves anything (doc 247 §3).
 */
export type TourRailCommand =
  | { type: 'hold'; on: boolean }
  | { type: 'open-menu'; kind: 'item' | 'dock'; itemId?: string; x: number; y: number }
  | { type: 'close-menu' };

/** Starts a tour by id. */
export function startTour(tourId: string): void {
  window.dispatchEvent(new CustomEvent<TourStartDetail>(TOUR_START_EVENT, { detail: { tourId } }));
}

/** Sends one command to the rail. */
export function sendRailCommand(cmd: TourRailCommand): void {
  window.dispatchEvent(new CustomEvent<TourRailCommand>(TOUR_RAIL_EVENT, { detail: cmd }));
}
