// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * gestureClients — the contract between the gesture engine and the apps that
 * take gestures in their own space (doc 106 §32, lot 0).
 *
 * An app declares which STANDARD gestures it takes (`takes`) and receives
 * them as messages. The engine never asks « did you take it? » before
 * deciding: the declaration decides where a gesture goes (§32.5 rule 6). A
 * declared gesture goes to the app; any other goes to the board. Never both.
 *
 * Only the app in front receives (rule 2). In lot 0 « in front » is the
 * fullscreen window, which is what the neural map has always needed; the
 * front window on the board comes with the cartridges (lot 1).
 *
 * The OS gestures (move by the corner, full screen, close, the pad) are not
 * in the list: an app can never take them (rule 3).
 *
 * The neural map is the first client (§32.6). Cartridges will register
 * through the host bridge (lot 1), with the same declaration checked by
 * {@link validateTakes} at install.
 *
 * @module components/canvas/gesture/gestureClients
 */
import { getFullscreenWidgetId } from '../canvasPan';
import type { GestureLabels, ManifestGestureAction } from '../../../../../shared/plugins/cartridgeGestures';

// The list and its check live in main's import-free module: the install
// check reads the same one (cartridgeGestures.ts).
import { STANDARD_GESTURES, validateTakes, type StandardGesture } from '../../../../../shared/plugins/cartridgeGestures';
export { STANDARD_GESTURES, validateTakes, type StandardGesture };

/** What an app receives, one message per gesture step. */
export type GestureMessage =
  /** A pinch drag, turning the app's view. px of the app. */
  | { kind: 'orbit'; dx: number; dy: number }
  /** A pinch drag, moving the app's view. px of the app. */
  | { kind: 'pan'; dx: number; dy: number }
  /** The holding hand came closer to the camera (> 1) or went away (< 1). */
  | { kind: 'depth'; factor: number }
  /** Two hands spread (> 1) or brought together (< 1). */
  | { kind: 'zoom'; factor: number }
  /** Open hands held still: the app frames its whole content. */
  | { kind: 'recenter' }
  /** The aimed point in the app, in its own px; null when the aim left it. */
  | { kind: 'point'; x: number | null; y: number | null }
  | { kind: 'select'; x: number; y: number }
  | { kind: 'next' }
  | { kind: 'prev' }
  /** A pose the person taught for one of the app's own actions, held. */
  | { kind: 'action'; id: string };

export interface GestureClient {
  /** The gestures this client takes. Anything else goes to the board. */
  takes: readonly StandardGesture[];
  /** The app's id (a cartridge's plugin id): its taught poses are keyed on
   *  it. Absent for the host's own windows. */
  appId?: string;
  /** The app's own actions, declared in its manifest (doc 106 §32.2). */
  actions?: readonly string[];
  /** What the cheat-sheet shows for this app (doc 106 §32.5 rule 7): its
   *  name and its actions with their labels. Absent for the host's windows. */
  describe?: { name: string; actions: readonly ManifestGestureAction[]; labels?: GestureLabels };
  /** Where a screen point lands in the app, in its own px, or null when the
   *  point is outside it. Needed for `point` and `select`. */
  locate?: (screenX: number, screenY: number) => { x: number; y: number } | null;
  /** One step. Returns true when the app acted on it (the engine says
   *  « done » only then). */
  receive: (msg: GestureMessage) => boolean;
  /** The pinch that fired a `select` opened. Host-only: the physics
   *  background lets go of the body it was holding. */
  onSelectEnd?: () => void;
  /**
   * A pinch just closed at this point (own px). Return true to take hold of
   * what is there at once, without the select's 500 ms still hold; the pinch
   * then ends with `onSelectEnd`. Host-only: the physics background.
   */
  grabStart?: (x: number, y: number) => boolean;
}

const clients = new Map<string, GestureClient>();
const listeners = new Set<() => void>();

/** Called whenever a client registers or leaves. Returns an unsubscribe. */
export function subscribeGestureClients(cb: () => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}
function changed(): void {
  for (const cb of [...listeners]) {
    try { cb(); } catch (err) { console.error('[GESTURE CLIENTS] a listener threw:', err); }
  }
}

/**
 * Register the client of a window. The last registration wins (a view that
 * remounts, the 3D view swapped for the atlas); the returned function removes
 * this client only, never one registered after it.
 */
export function registerGestureClient(widgetId: string, client: GestureClient): () => void {
  clients.set(widgetId, client);
  changed();
  return () => {
    if (clients.get(widgetId) === client) {
      clients.delete(widgetId);
      changed();
    }
  };
}

export function gestureClientFor(widgetId: string): GestureClient | null {
  return clients.get(widgetId) ?? null;
}

/**
 * A surface that takes the gestures while no window is fullscreen: the
 * physics background in play mode (EXPERIMENTAL). A fullscreen window still
 * wins, it is in front of everything. Host-only, never a cartridge.
 */
let backgroundSurfaceId: string | null = null;

/** Name the background surface in front, or null to give the board back. */
export function setBackgroundGestureSurface(widgetId: string | null): void {
  if (backgroundSurfaceId === widgetId) return;
  backgroundSurfaceId = widgetId;
  changed();
}

/** The client of the app in front, or null: the board takes the gestures. */
export function frontGestureClient(): GestureClient | null {
  const id = getFullscreenWidgetId() ?? backgroundSurfaceId;
  return id ? gestureClientFor(id) : null;
}

/** True when the app in front takes this gesture. */
export function frontTakes(kind: StandardGesture): boolean {
  return frontGestureClient()?.takes.includes(kind) ?? false;
}

/**
 * Send one step to the app in front, if it declared this gesture.
 * @returns `null` when it did not (the caller gives the step to the board),
 *   otherwise whether the app acted.
 */
export function sendGesture(msg: GestureMessage): boolean | null {
  const client = frontGestureClient();
  if (!client) return null;
  // An action goes only to the app that declared THAT action.
  if (msg.kind === 'action') return client.actions?.includes(msg.id) ? client.receive(msg) : null;
  if (!client.takes.includes(msg.kind)) return null;
  return client.receive(msg);
}

/**
 * A pinch drag: `orbit` to an app that turns, `pan` to one that moves.
 * @returns as {@link sendGesture}.
 */
export function sendDrag(dx: number, dy: number): boolean | null {
  const client = frontGestureClient();
  if (!client) return null;
  if (client.takes.includes('orbit')) return client.receive({ kind: 'orbit', dx, dy });
  if (client.takes.includes('pan')) return client.receive({ kind: 'pan', dx, dy });
  return null;
}
