// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbRingTools — the pure half of the icons along the bottom of the orb's ring
 * (doc 31 §14): where each one sits, and which place « détacher » remembers.
 *
 * Tony, 2026-10-15: a row of icons laid along the bottom of the ring, shown
 * only while the pointer is on the ring (the zone she is dragged by). The row
 * is computed for N icons, centred on the bottom of the ring: a fourth one
 * (« vision », not built) takes its place in the same arc, and the others move
 * by half a step. No empty slot is drawn for it: a greyed icon is a promise.
 *
 * Kept out of the components (Fast Refresh: a component file exports a
 * component and nothing else).
 *
 * @module shell/floatingOrb/orbRingToolsModel
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ORB_REST_SIZE } from '../../../../../shared/windows/floatingOrbModel';

/** One of the choices a held icon offers; `disabled` shows it greyed, its label saying why. */
export interface OrbRingToolVariant {
  key: string; label: string; icon: ReactNode; disabled?: boolean;
  /** A heading drawn over the first choice of each run of the same group (« Cloud », « Local »). */
  group?: string;
  /** Its tooltip: what a choice costs or is for, read before the click (a model's rate and balance). */
  title?: string;
}

/** One icon of the row, as a host hands it to PinnedOrbView. */
export interface OrbRingTool {
  key: string;
  /** Its name, said by the tooltip and to a screen reader. */
  label: string;
  icon: ReactNode;
  onPress: () => void;
  /** Shown but not pressable, with `label` saying why. */
  disabled?: boolean;
  /** The thing it switches is on (an open microphone): drawn pressed. */
  active?: boolean;
  /**
   * Stays on screen without the pointer. Only for what must be SEEN while it
   * runs: a microphone left open with nothing on screen is a microphone nobody
   * knows is open.
   */
  sticky?: boolean;
  /** A sentence under the row (why it stopped, what is missing). */
  note?: string;
  /** Drawn as an error. */
  failed?: boolean;
  /**
   * A short press opens the choices too: for a tool whose only action is a
   * choice (the model, doc 31 §14.16), a press that ran a default would guess.
   */
  pressOpens?: boolean;
  /** Held, it offers these; the chosen one is its face (the studio rail's rule). */
  variants?: {
    items: OrbRingToolVariant[];
    chosen: string;
    onChoose: (key: string) => void;
    /** A last entry that opens a small form in place of the menu (« + ajouter »); `done` closes it. */
    add?: { label: string; icon: ReactNode; render: (done: () => void) => ReactNode };
  };
}

/** One icon's diameter. */
export const RING_TOOL_PX = 26;
/** From the ring's outer edge to an icon's centre: the icons sit just outside the ring. */
export const RING_TOOL_GAP = 16;
/** Between two neighbours, in degrees along the arc (a chord of ~43 px at this radius). */
export const RING_TOOL_STEP_DEG = 25;
/**
 * How long the row stays once the pointer has left the ring (Tony, 2026-10-16:
 * « pas le temps d'arriver à elles pour cliquer, elles disparaissent, faudrait
 * un timing d'une seconde et demie »). The icons sit just outside the ring's
 * disc, so the way from the ring to an icon crosses a few pixels that are not
 * the ring; back on the ring or on an icon (a child of the ring) before it
 * runs out, the row stays.
 */
export const RING_TOOLS_LINGER_MS = 1500;

/**
 * Room the row and its sentence take over the ring's top edge: the icons
 * (gap + a whole icon) and a note of up to three lines over them. A host
 * keeps a resting orb this far from the top of its free area, and the help
 * card off it, so neither the title bar nor the card ever covers the row.
 */
export const RING_TOOLS_ROOM_ABOVE = RING_TOOL_GAP + RING_TOOL_PX + 6 + 52;

/** A box on the screen. */
export interface AreaBox { x: number; y: number; width: number; height: number }

/** Where a resting orb's box may sit: the area, minus the row's room at its top. */
/**
 * [DOC-31 §14.14] The orb's own disc inside a box that is bigger than her (the
 * « orb only » box, the size of her light): what her help card is placed beside.
 */
export function restBoxWithin(box: AreaBox): AreaBox {
  return { x: box.x + (box.width - ORB_REST_SIZE) / 2, y: box.y + (box.height - ORB_REST_SIZE) / 2, width: ORB_REST_SIZE, height: ORB_REST_SIZE };
}

export function ringRowArea(area: AreaBox): AreaBox {
  return { x: area.x, y: area.y + RING_TOOLS_ROOM_ABOVE, width: area.width, height: Math.max(0, area.height - RING_TOOLS_ROOM_ABOVE) };
}

/** An icon's centre, from the ring's centre, in pixels (y grows downwards). */
export interface RingSlot { dx: number; dy: number }

/**
 * The centres of `n` icons on an arc OVER the ring, left to right, centred on
 * its highest point (Tony, 2026-10-16: « je les veux au-dessus »; they sat
 * under it before, doc 31 §14.10).
 *
 * @param n - How many icons the row holds
 * @param ringSize - The ring's diameter (the rest disc, ORB_REST_SIZE)
 */
export function ringToolSlots(n: number, ringSize: number = ORB_REST_SIZE): RingSlot[] {
  const r = ringSize / 2 + RING_TOOL_GAP;
  const slots: RingSlot[] = [];
  for (let i = 0; i < n; i++) {
    // 270° is straight up on a screen (y grows downwards), and under 270° the
    // cosine is negative: the first icon, at the smallest angle, is on the left.
    const deg = 270 - ((n - 1) / 2 - i) * RING_TOOL_STEP_DEG;
    const rad = (deg * Math.PI) / 180;
    slots.push({ dx: Math.round(r * Math.cos(rad) * 100) / 100, dy: Math.round(r * Math.sin(rad) * 100) / 100 });
  }
  return slots;
}

// ── « Détacher »: the place it remembers ─────────────────────────────────────
//
// The two places an orb of her own can be pinned (useOrbPin): Mnemosyne's
// screen, or out of Mnemosyne above every app. A short press goes to the last
// one chosen, a long press offers both, and the one picked becomes the icon
// (the studio rail's rule, doc 92). Absent, unreadable or a value no longer
// offered reads as the first: above every app, the literal « détacher ».

export type OrbDetachTarget = 'desktop' | 'screen';
/** The first place, and the one an absent or unknown choice reads as: above every app. */
const FIRST_TARGET: OrbDetachTarget = 'desktop';
export const ORB_DETACH_TARGETS: readonly OrbDetachTarget[] = [FIRST_TARGET, 'screen'];

const DETACH_KEY = 'mnemo:orb_detach_target';
/** Fired on every write, so every orb of this window shows the same face. */
export const ORB_DETACH_EVENT = 'mnemo:orb-detach-target';

/**
 * [DOC-31 §14.14] An orb's gear asks for the orb studio. One host listens on the
 * board (OrbStudioHost), so the studio opens over the orb without a trip to Settings.
 */
export const ORB_STUDIO_OPEN_EVENT = 'mnemo:orb-studio-open';

/**
 * A local model picked on the orb's ring (doc 31 §14.16): its loading ritual is
 * drawn by OrbModelLoadHost over the board, the detail is the ModelOption.
 */
export const ORB_MODEL_LOAD_EVENT = 'mnemo:orb-model-load';

/** A stored value read back defensively: anything not offered is the first target. */
export function coerceDetachTarget(raw: unknown): OrbDetachTarget {
  return ORB_DETACH_TARGETS.includes(raw as OrbDetachTarget) ? (raw as OrbDetachTarget) : FIRST_TARGET;
}

/** The last place chosen, or the first. */
export function readOrbDetachTarget(): OrbDetachTarget {
  try {
    return coerceDetachTarget(localStorage.getItem(DETACH_KEY));
  } catch (err) {
    console.warn('[orb] detach choice unreadable, the first place is used:', err instanceof Error ? err.message : err);
    return FIRST_TARGET;
  }
}

/** @returns false when it could not be saved (it still applies to this session). */
export function writeOrbDetachTarget(target: OrbDetachTarget): boolean {
  let saved = true;
  try {
    localStorage.setItem(DETACH_KEY, target);
  } catch (err) {
    saved = false;
    console.warn('[orb] detach choice not saved, it lasts until the app restarts:', err instanceof Error ? err.message : err);
  }
  window.dispatchEvent(new CustomEvent<OrbDetachTarget>(ORB_DETACH_EVENT, { detail: target }));
  return saved;
}

/** The remembered place, followed live by every orb of this window. */
export function useOrbDetachTarget(): { target: OrbDetachTarget; setTarget: (target: OrbDetachTarget) => void } {
  const [target, setState] = useState<OrbDetachTarget>(readOrbDetachTarget);
  useEffect(() => {
    const on = (e: Event) => setState(coerceDetachTarget((e as CustomEvent<unknown>).detail));
    window.addEventListener(ORB_DETACH_EVENT, on);
    return () => window.removeEventListener(ORB_DETACH_EVENT, on);
  }, []);
  const setTarget = useCallback((next: OrbDetachTarget) => { setState(next); writeOrbDetachTarget(next); }, []);
  return { target, setTarget };
}
