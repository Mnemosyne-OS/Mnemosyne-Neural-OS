// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * floatingOrbModel — the orb taken OUT of Mnemosyne, above every app (doc 156).
 *
 * The pure half of main/windows/floatingOrbWindow: where the small window sits,
 * how big it is at rest and while a conversation runs, and which board events
 * it may relay to the main window.
 *
 * 🚨 NO IMPORTS. The renderer bundles this file too (the query it routes on and
 * the relay list must be ONE list on both sides of the IPC, or the orb sends an
 * event main refuses, and a spoken « ouvre mes notes » does nothing at all).
 *
 * @module shared/windows/floatingOrbModel
 */

/** The query that makes the renderer draw the floating orb instead of the shell. */
export const FLOATING_ORB_QUERY = 'orb';
export const FLOATING_ORB_QUERY_VALUE = 'float';

/** The orb's diameter in the floating window, at rest and in a conversation. */
export const FLOATING_ORB_PX = 120;

/** Window side at rest: the orb and a ring to grab it by. */
export const ORB_REST_SIZE = 168;

/** Window while a conversation runs: room for the light behind her and her words. */
export const ORB_LIVE_SIZE = { width: 440, height: 560 } as const;

/**
 * Where the orb's centre sits inside the live window. The inline session draws
 * it at the top of its column: 12 px of padding, then a button 8 px wider than
 * the orb. Keeping the centre at this offset is what keeps the orb still on
 * screen when the window grows around it.
 */
export const ORB_LIVE_CENTRE_Y = 12 + (FLOATING_ORB_PX + 8) / 2;

/**
 * Window side for « orb only » (doc 156 §6), at rest and while she talks
 * without words. Field 2026-10-14 (Tony): in the 168 px window the light behind
 * her was cut square. Its reach is measured, not chosen: the sphere's radius is
 * 0.43 of the 128 px button (OrbAura's SPHERE_SHARE), ≈ 55 px, and the neural
 * net reaches 3.1 of it (auraNeural.ts), ≈ 171 px at rest, ≈ 207 px when she
 * speaks loud. 480 holds the net; what reaches further (the glow, up to 6.8 radii
 * when she speaks) fades out in ORB_BARE_FADE_FROM before the edge, so no size
 * ever draws a square. Its transparent part lets the clicks through
 * (`orb:float:passThrough`): a window this big must not eat the app behind it.
 */
export const ORB_BARE_SIZE = 480;

/** Share of the bare window's half-side where the light starts to fade (0.75 × 240 = 180 px, past the net at rest). */
export const ORB_BARE_FADE_FROM = 0.75;

/**
 * What the orb's window holds: the orb and her ring (`rest`), the orb and her
 * whole light without a word (`bare`), or a conversation with its words
 * (`live`). `true`/`false` still read as live/rest (the channel's first form).
 */
export type OrbShape = 'rest' | 'bare' | 'live';

/** Is this one of the three shapes? */
export function isOrbShape(v: unknown): v is OrbShape {
  return v === 'rest' || v === 'bare' || v === 'live';
}

/** A shape, from a shape or from the boolean the first channel sent (true = live). */
export function toOrbShape(v: OrbShape | boolean): OrbShape {
  return v === true ? 'live' : v === false ? 'rest' : v;
}

/** The window's size for a shape. */
export function orbShapeSize(shape: OrbShape | boolean): { width: number; height: number } {
  const s = toOrbShape(shape);
  if (s === 'live') return ORB_LIVE_SIZE;
  const side = s === 'bare' ? ORB_BARE_SIZE : ORB_REST_SIZE;
  return { width: side, height: side };
}

/** Gap kept between the orb window and the edge of the work area by default. */
const EDGE_MARGIN = 28;

/**
 * The board events the floating orb may hand to the main window, and only
 * these. They are what the voice session dispatches on its own window to act
 * on the board: open a window, launch a cartridge, start a capture.
 *
 * ⚠️ Not here: window operations (« ferme la fenêtre »). Those are answered
 * SYNCHRONOUSLY inside the event by the canvas that receives it, and an answer
 * cannot travel back across the IPC in the same tick. From the floating orb they
 * get the refusal line, said, never a silent « done ».
 *
 * `mnemo:orb-keep` (doc 31 §14.14, the renderer's ORB_KEEP_EVENT): her
 * « Rentrer l'orbe dans Mnemosyne » asks the board to keep the called orb
 * resting there, as the pinned orb's « Ramener » does in the same window.
 *
 * `mnemo:orb-studio-open` and `mnemo:orb-model-load` (doc 31 §14.17): her ring's
 * gear and a local model picked on her ring open over the board, the orb
 * studio and the model's loading ritual. Both bring Mnemosyne to the front.
 */
export const ORB_RELAY_EVENTS = ['mnemo:voice-action', 'mnemo:launch-cartridge', 'mnemo:capture-items', 'mnemo:orb-keep', 'mnemo:orb-studio-open', 'mnemo:orb-model-load'] as const;
export type OrbRelayEvent = typeof ORB_RELAY_EVENTS[number];

/**
 * The relays that bring Mnemosyne to the front: the person asked, out loud, to
 * SEE something there. A capture opens a review inside Mnemosyne as well, but it
 * comes from a task finishing, not from a request, so it never steals the focus.
 */
export const ORB_RELAY_RAISES: readonly OrbRelayEvent[] = ['mnemo:voice-action', 'mnemo:launch-cartridge', 'mnemo:orb-studio-open', 'mnemo:orb-model-load'];

/** Is this one of the board events the floating orb may relay? (checked on BOTH sides) */
export function isOrbRelayEvent(v: unknown): v is OrbRelayEvent {
  return typeof v === 'string' && (ORB_RELAY_EVENTS as readonly string[]).includes(v);
}

/** What `floating-orb.json` holds. A centre never read is ABSENT, never (0, 0). */
export interface OrbPlace {
  open: boolean;
  cx: number | null;
  cy: number | null;
}

/** Total coercion of the stored place: garbage reads as « closed, no place ». */
export function coerceOrbPlace(raw: unknown): OrbPlace {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const cx = num(o.cx), cy = num(o.cy);
  // Half a centre is no centre: a window placed on one known axis is placed nowhere.
  const both = cx !== null && cy !== null;
  return { open: o.open === true, cx: both ? cx : null, cy: both ? cy : null };
}

/**
 * One step of moving the orb's window with the pointer. `move` carries the
 * pointer's travel since `start`, in screen pixels, never a step since the last
 * move: a lost or late message then costs one frame, not a drift.
 */
export type OrbDragStep = { phase: 'start' } | { phase: 'move'; dx: number; dy: number } | { phase: 'end' };

/** A drag step from the renderer, or null when it is not one (unknown phase, a travel that is not a finite number). */
export function coerceOrbDrag(raw: unknown): OrbDragStep | null {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  if (o.phase === 'start' || o.phase === 'end') return { phase: o.phase };
  if (o.phase !== 'move') return null;
  const { dx, dy } = o;
  if (typeof dx !== 'number' || typeof dy !== 'number' || !Number.isFinite(dx) || !Number.isFinite(dy)) return null;
  return { phase: 'move', dx, dy };
}

export interface Rect { x: number; y: number; width: number; height: number }

/** The orb's centre's offset inside its window, for each shape (rest and bare: the middle). */
export function orbCentreOffset(shape: OrbShape | boolean): { dx: number; dy: number } {
  const s = toOrbShape(shape);
  if (s === 'live') return { dx: ORB_LIVE_SIZE.width / 2, dy: ORB_LIVE_CENTRE_Y };
  const half = (s === 'bare' ? ORB_BARE_SIZE : ORB_REST_SIZE) / 2;
  return { dx: half, dy: half };
}

/**
 * Window bounds that keep the orb's centre at (cx, cy), pushed back inside the
 * work area when the window would leave it (the orb then moves, the window
 * never hangs off the screen or under the taskbar).
 *
 * Bare is the exception, on purpose: what must stay inside is the orb and her
 * ring, a rest-sized disc, so the centre is held like at rest and only the
 * invisible margin of light may hang over the edge. Otherwise switching to
 * « orb only » near a corner would push her 156 px inwards.
 */
export function orbWindowBounds(cx: number, cy: number, shape: OrbShape | boolean, work: Rect): Rect {
  const s = toOrbShape(shape);
  const clamp = (v: number, lo: number, hi: number) => (hi < lo ? lo : Math.min(hi, Math.max(lo, v)));
  if (s === 'bare') {
    const rest = orbWindowBounds(cx, cy, 'rest', work);
    const held = orbCentreOf(rest, 'rest');
    const half = ORB_BARE_SIZE / 2;
    return { x: Math.round(held.cx - half), y: Math.round(held.cy - half), width: ORB_BARE_SIZE, height: ORB_BARE_SIZE };
  }
  const { width, height } = orbShapeSize(s);
  const { dx, dy } = orbCentreOffset(s);
  return {
    x: Math.round(clamp(cx - dx, work.x, work.x + work.width - width)),
    y: Math.round(clamp(cy - dy, work.y, work.y + work.height - height)),
    width,
    height,
  };
}

/** The orb's centre for a window at `bounds`. */
export function orbCentreOf(bounds: Rect, shape: OrbShape | boolean): { cx: number; cy: number } {
  const { dx, dy } = orbCentreOffset(shape);
  return { cx: bounds.x + dx, cy: bounds.y + dy };
}

/**
 * Does a pointer at (x, y) in the bare window land on the orb or her ring? Out
 * of that disc the window lets the clicks through to the app behind it.
 * A button held down is always « on »: a drag in flight must keep its window,
 * or its release would go to the app below and the drag would never end.
 */
export function orbHitsAt(x: number, y: number, width: number, height: number, buttons = 0): boolean {
  if (buttons !== 0) return true;
  const r = ORB_REST_SIZE / 2;
  const dx = x - width / 2, dy = y - height / 2;
  return dx * dx + dy * dy <= r * r;
}

/** First place: the bottom-right corner of the work area, a margin in. */
export function defaultOrbCentre(work: Rect): { cx: number; cy: number } {
  return {
    cx: work.x + work.width - EDGE_MARGIN - ORB_REST_SIZE / 2,
    cy: work.y + work.height - EDGE_MARGIN - ORB_REST_SIZE / 2,
  };
}
