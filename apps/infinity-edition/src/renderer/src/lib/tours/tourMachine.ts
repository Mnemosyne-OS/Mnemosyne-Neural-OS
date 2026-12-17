// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * tourMachine — what a tour is, and how it walks from step to step
 * (doc 247 §2-§3). Pure data and a reducer; `TourOverlay` measures and draws.
 *
 * @module lib/tours/tourMachine
 */

/** What the ghost cursor shows on a step. It never writes anything (doc 247 §3). */
export type GhostGesture = 'none' | 'point' | 'click' | 'right-click' | 'drag';

/** What a step asks of the rail when it starts. Each one changes nothing the person owns. */
export type RailAction = 'open-item-menu' | 'open-dock-menu' | 'close-menu';

/** One step of a tour. */
export interface TourStep {
  id: string;
  /**
   * CSS selectors of what the hole lights. The FIRST one that matches is where
   * the ghost aims; the hole is the union of everything that matches.
   */
  targets: readonly string[];
  titleKey: string;
  bodyKey: string;
  ghost: GhostGesture;
  /**
   * Where in the first target the ghost aims: its centre (default), or an
   * empty spot after its last button (`gap`), for a gesture that only works
   * on empty space.
   */
  aim?: 'center' | 'gap';
  /**
   * Where a `drag` ghost ends: the centre of the `nth` match (0-based) of
   * `selector`; no such match, the ghost stays where it pressed.
   */
  dragTo?: { selector: string; nth: number };
  rail?: RailAction;
  /**
   * « À toi » (doc 247 §2.5): the step ends by itself once this selector
   * matches, after it was seen NOT matching (see {@link awaitStep}).
   */
  awaitSelector?: string;
}

/** A tour: an ordered list of steps, and the tour offered at its end. */
export interface Tour {
  id: string;
  titleKey: string;
  steps: readonly TourStep[];
  nextTourId?: string;
}

/** Where a running tour is. */
export interface TourState {
  index: number;
  total: number;
  /** True once past the last step: the end card is shown. */
  finished: boolean;
}

export type TourAction =
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'restart' };

/** The state of a tour that just started. */
export function initialTourState(tour: Tour): TourState {
  return { index: 0, total: tour.steps.length, finished: tour.steps.length === 0 };
}

/** Walks a tour. `next` past the last step finishes it; `prev` never goes below 0. */
export function tourReducer(state: TourState, action: TourAction): TourState {
  switch (action.type) {
    case 'next':
      if (state.finished) return state;
      if (state.index >= state.total - 1) return { ...state, finished: true };
      return { ...state, index: state.index + 1 };
    case 'prev':
      if (state.finished) return { ...state, finished: false, index: Math.max(0, state.total - 1) };
      return { ...state, index: Math.max(0, state.index - 1) };
    case 'restart':
      return { index: 0, total: state.total, finished: state.total === 0 };
  }
}

/** The armed/met state of an « À toi » step. */
export interface AwaitState {
  /** The awaited element was seen absent at least once since the step began. */
  armed: boolean;
  met: boolean;
}

/**
 * One frame of an « À toi » step.
 *
 * 🪤 The step opens by closing the menu the ghost had opened, and that close
 * lands a render later: on the first frames the menu is still in the DOM. A
 * step met on "present" alone would end before the person did anything. It is
 * met only on present AFTER absent.
 */
export function awaitStep(prev: AwaitState, present: boolean): AwaitState {
  if (prev.met) return prev;
  if (!present) return { armed: true, met: false };
  return { armed: prev.armed, met: prev.armed };
}
