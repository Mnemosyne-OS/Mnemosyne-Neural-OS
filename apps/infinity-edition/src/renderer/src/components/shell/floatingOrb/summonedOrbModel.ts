// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * summonedOrbModel — the pure half of the orb the rail's button calls (doc 159).
 *
 * Which form she takes, and where she sits. Kept out of SummonedOrb.tsx so the
 * component file exports a component and nothing else (Fast Refresh).
 *
 * @module shell/floatingOrb/summonedOrbModel
 */
import { ORB_REST_SIZE } from '../../../../../shared/windows/floatingOrbModel';

/**
 * - `hidden`: nothing to draw.
 * - `rest`: an empty desktop, the orb waits in the middle with the microphone
 *   CLOSED until someone presses her (Tony, 2026-10-15).
 * - `live`: a conversation, opened by the rail's button or a press on her.
 * - `handOff`: an orb is already fixed on this screen; it is that one that
 *   starts talking, and this one draws nothing.
 */
export type SummonedOrbPlan = 'hidden' | 'rest' | 'live' | 'handOff';

export interface SummonedOrbState {
  /** The conversation is asked for (the button, or a press on the resting orb). */
  summoned: boolean;
  /** The desktop is empty and nothing else holds its middle. */
  atRest: boolean;
  /** The orb fixed on Mnemosyne's screen is out (doc 156 lot 3). */
  screenPinned: boolean;
  /** The orb taken out of Mnemosyne, over every app (doc 156 lot 1). */
  floatingPinned: boolean;
  /**
   * A scenario's panel holds the middle of the board (doc 164 §4): she steps
   * aside until it closes. A call still opens her conversation.
   */
  displaced: boolean;
}

/**
 * What the summoned orb draws.
 *
 * A pinned orb already waits somewhere the person put it: a second one resting
 * in the middle would be two orbs for one microphone. Asked to talk while one is
 * fixed on this screen, the call goes to that one. The floating orb lives in
 * another window with its own session (doc 156 §1.3), so a call from here still
 * opens a conversation here.
 */
export function summonedOrbPlan(s: SummonedOrbState): SummonedOrbPlan {
  if (s.summoned) return s.screenPinned ? 'handOff' : 'live';
  if (!s.atRest || s.displaced || s.screenPinned || s.floatingPinned) return 'hidden';
  return 'rest';
}

/**
 * « Keep the called orb on the board »: the pinned orb's « ramener » sends it
 * once unpinned (doc 31 §14.9), so she comes back resting where the board puts
 * her instead of vanishing from a board that has windows. Four senders (doc 31
 * §14.14): the pinned orb's « Ramener » (ScreenOrb), the called orb once she is
 * SHOWN with a listen (stopping that listen must not put her away, §14.5), the
 * floating orb's « Rentrer » (FloatingOrbApp, through the relay: she lives in
 * another window) and the chat's far-view « Rentrer » (OrbPinMenu).
 */
export const ORB_KEEP_EVENT = 'mnemo:orb-keep';

/** What the board knows when it decides whether the called orb is on screen. */
export interface SummonedOrbMountState {
  /** The full-screen assistant is open: it unmounts the called orb. */
  assistantOpen: boolean;
  /** Her conversation is on. */
  summoned: boolean;
  /** Her continuous listen is on, or stopped with an error to read (doc 31 §14). */
  listening: boolean;
  /** A listen kept her on screen and nobody has put her away since. */
  kept: boolean;
  deskEmpty: boolean;
  buildMode: boolean;
  maximized: boolean;
  /**
   * Her ring's « Fermer l'orbe » was pressed and nothing has called her since:
   * an empty desktop no longer keeps her resting. Optional so older callers
   * read « not closed ».
   */
  closed?: boolean;
}

/**
 * Whether the board mounts the called orb, whether she rests, and whether her
 * menu offers « Ranger l'orbe ».
 *
 * Tony, 2026-10-16: « un clic sur l'arrêt de l'écoute a fermé l'orbe ». The
 * listen's note is a window, so the board was no longer empty, and the end of
 * the listen put her away with it. Stopping the listen stops the listen: she
 * stays (`kept`) until her conversation ends or the person puts her away, and
 * « Ranger » is offered only where it changes something (an empty desktop
 * keeps her resting anyway; a running listen keeps her for its icon).
 *
 * Tony, 2026-11-25: « quand l'orbe est ouverte on ne peut plus la fermer ».
 * Resting on an empty desktop had no « Fermer l'orbe »: the only way out was
 * to open a window. Now every orb on screen can be closed; closed at rest, she
 * stays away (`closed`) until something calls her again.
 */
export function summonedOrbMount(s: SummonedOrbMountState): { mounted: boolean; atRest: boolean; canPutAway: boolean; canClose: boolean } {
  const emptyRest = s.deskEmpty && !s.buildMode && !s.maximized && !s.closed;
  const held = s.listening || s.kept;
  const mounted = !s.assistantOpen && (s.summoned || held || emptyRest);
  return {
    mounted,
    atRest: emptyRest || held,
    // Not during her conversation either: its end puts her away already.
    canPutAway: s.kept && !s.listening && !s.summoned && !emptyRest,
    // [DOC-31 §14.9] « Fermer l'orbe » on every orb on screen: a conversation
    // ends, a listen stops, a kept orb leaves, a resting one goes away.
    canClose: mounted,
  };
}

/**
 * Room left under the orb's resting disc when windows are on the board: the
 * rail, docked at the bottom, is about 64 px tall, and the orb must not sit on it.
 */
export const SUMMONED_ORB_BOTTOM_GAP = 96;

/** The text field's height and its gap under the orb (doc 159 C): she rises by it at the bottom. */
export const SUMMONED_ORB_FIELD_ROOM = 48;

/**
 * Where her centre sits in the window.
 *
 * An empty desktop has nothing to cover: the middle. Once windows are there,
 * the middle belongs to what is being built (doc 113 §11 learned it with the
 * line): bottom centre. The move happens on the person's own command (« ouvre
 * mes notes » opens the first window), never on its own.
 *
 * @param view - The window's inner size
 * @param centred - True while the desktop is empty
 * @param withField - The text field sits under her: at the bottom she rises by
 *   its room, or the field would land on the rail
 */
export function summonedOrbCentre(view: { w: number; h: number }, centred: boolean, withField = false): { cx: number; cy: number } {
  const cx = Math.round(view.w / 2);
  if (centred) return { cx, cy: Math.round(view.h / 2) };
  const field = withField ? SUMMONED_ORB_FIELD_ROOM : 0;
  return { cx, cy: Math.round(view.h - SUMMONED_ORB_BOTTOM_GAP - field - ORB_REST_SIZE / 2) };
}
