// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * gestureDescriptions — which sentence describes each gesture, for the pose
 * CURRENTLY assigned to it.
 *
 * 🚨 A description moves with the behaviour it describes (doc 106 §14, §21).
 * The walkthrough already picked its instruction by pose (gestureTutorialSteps)
 * while the corner cheat-sheet and the Settings list kept fixed sentences, so
 * after remapping recentre and desktop to one hand the remap card said "two
 * open hands no longer do anything" while 30 cm lower both said "2 open hands
 * → recenter". Every surface that names a remappable gesture reads it here.
 *
 * Pure, out of the components for the Fast Refresh rule and so it is tested
 * without rendering.
 *
 * @module components/canvas/gesture/gestureDescriptions
 */
import { appActionKey, type GestureAssignments, type LearnedGestures } from '../../../../../shared/gesture/gestureSettingsModel';
import { actionLabel, pickLang } from '../../../../../shared/plugins/cartridgeGestures';
import type { GestureClient } from './gestureClients';

/** The gestures the cheat-sheet lists, in its order. */
export type HudRowId = 'window' | 'full' | 'pan' | 'zoom' | 'recenter' | 'desktop' | 'select' | 'scroll' | 'pad' | 'close';

export interface HudRowDescription {
  id: HudRowId;
  icon: string;
  labelKey: string;
}

/** The corner cheat-sheet's rows, worded for the poses in force. */
export function hudRows(a: GestureAssignments): HudRowDescription[] {
  const oneRecenter = a.recenter === 'oneHand';
  const oneDesktop = a.desktopSwitch === 'oneHand';
  const openSelect = a.select === 'openHand';
  return [
    { id: 'window', icon: '🪟', labelKey: 'gestures.hud.window' },
    { id: 'full', icon: '🖐️', labelKey: 'gestures.hud.full' },
    { id: 'pan', icon: '🤏', labelKey: 'gestures.hud.pan' },
    { id: 'zoom', icon: '🤏🤏', labelKey: 'gestures.hud.zoom' },
    { id: 'recenter', icon: oneRecenter ? '✋' : '✋✋', labelKey: oneRecenter ? 'gestures.hud.recenterOne' : 'gestures.hud.recenter' },
    { id: 'desktop', icon: '↔️', labelKey: oneDesktop ? 'gestures.hud.desktopOne' : 'gestures.hud.desktop' },
    { id: 'select', icon: openSelect ? '✋' : '👉', labelKey: openSelect ? 'gestures.hud.selectOpen' : 'gestures.hud.select' },
    { id: 'scroll', icon: '✌️', labelKey: 'gestures.hud.scroll' },
    { id: 'pad', icon: '3️⃣', labelKey: 'gestures.hud.pad' },
    { id: 'close', icon: '✊', labelKey: 'gestures.hud.close' },
  ];
}

/**
 * Why the plane cannot move right now, or null when it can.
 *
 * 🚨 Pan and zoom only move the ENDLESS canvas, and a board can be locked
 * from Settings › Appearance › Board (useCanvasUnlock; the endless board is
 * the standard since 2026-10-16). On a locked board two of the five gestures
 * did nothing, while the cheat-sheet lit « pinch → move » in bold over a
 * plane that stayed put. A fullscreen window neutralises the plane the same
 * way.
 * Locked wins when both hold: unlocking is the step that has to come first.
 * Neither applies while the neural map is the fullscreen window: it owns the
 * gestures then.
 */
export type PlaneBlock = 'locked' | 'fullscreen';

export function planeBlock(unlocked: boolean, neutralized: boolean, mapOwnsGestures = false): PlaneBlock | null {
  // The fullscreen neural map takes pan, zoom and recentre on its own camera
  // (§29.5): neither the plane's lock nor the fullscreen window blocks them.
  if (mapOwnsGestures) return null;
  if (!unlocked) return 'locked';
  if (neutralized) return 'fullscreen';
  return null;
}

/**
 * Whether a cheat-sheet row can do nothing right now.
 *
 * Pan and zoom move nothing on a locked canvas nor under a fullscreen window.
 * Recentre frames nothing on a locked canvas (SpatialCanvas refuses it there),
 * but is not dimmed under a fullscreen window: nobody measured that it fails
 * there, and it now SAYS when it did not move (§28.7).
 */
export function rowBlocked(id: HudRowId, block: PlaneBlock | null): boolean {
  if (block === null) return false;
  if (id === 'pan' || id === 'zoom') return true;
  return id === 'recenter' && block === 'locked';
}

/** The cheat-sheet's « how many hands do I see » words, or null when no
 *  camera runs (an unknown count says nothing rather than « no hand »). */
export function handsKey(n: 0 | 1 | 2 | null): string | null {
  if (n === null) return null;
  return n === 0 ? 'gestures.hud.hands0' : n === 1 ? 'gestures.hud.hands1' : 'gestures.hud.hands2';
}

/** One line of the front app's section of the cheat-sheet. */
export interface AppHudRow {
  key: string;
  icon: string;
  labelKey: string;
  params?: Record<string, string>;
  /** The app's own words for the EFFECT (manifest `gestures.labels`): the
   *  line keeps the host's pose and replaces what follows the arrow. */
  effect?: string;
}

/**
 * The host's line with its effect replaced by the app's words: « Pincer à
 * deux mains → zoomer » + « éclater le corps » = « Pincer à deux mains →
 * éclater le corps ». A line with no arrow is replaced whole.
 */
export function withEffect(line: string, effect: string): string {
  const at = line.indexOf('→');
  return at < 0 ? effect : `${line.slice(0, at + 1)} ${effect}`;
}

/** The standard gestures, in the cheat-sheet's order. */
const APP_GESTURE_ROWS: Array<{ id: 'orbit' | 'pan' | 'depth' | 'zoom' | 'recenter' | 'point' | 'select' | 'next'; icon: string }> = [
  { id: 'orbit', icon: '🔄' },
  { id: 'pan', icon: '🤏' },
  { id: 'depth', icon: '↕️' },
  { id: 'zoom', icon: '🤏🤏' },
  { id: 'recenter', icon: '✋✋' },
  { id: 'point', icon: '👉' },
  { id: 'select', icon: '👌' },
  // One row for the pair: the swipe goes both ways.
  { id: 'next', icon: '↔️' },
];

/**
 * The front app's own lines (doc 106 §32.5 rule 7): the standard gestures it
 * takes, then each of its actions with whether the person taught its pose.
 * Null for a window that is not an app with a description (the neural map
 * keeps its own line).
 */
export function appHudRows(client: GestureClient | null, learned: LearnedGestures, lang: string): { name: string; rows: AppHudRow[] } | null {
  if (!client?.describe || !client.appId) return null;
  const rows: AppHudRow[] = APP_GESTURE_ROWS
    .filter(r => client.takes.includes(r.id) || (r.id === 'next' && client.takes.includes('prev')))
    .map(r => {
      const own = client.describe?.labels?.[r.id];
      const effect = own ? pickLang(own, lang) : undefined;
      return { key: r.id, icon: r.icon, labelKey: `gestures.hud.app.${r.id}`, ...(effect ? { effect } : {}) };
    });
  for (const a of client.describe.actions) {
    const taught = learned[appActionKey(client.appId, a.id)] !== undefined;
    rows.push({
      key: `action:${a.id}`,
      icon: '✋',
      labelKey: taught ? 'gestures.hud.app.actionTaught' : 'gestures.hud.app.actionUntaught',
      params: { label: actionLabel(a, lang) },
    });
  }
  return { name: client.describe.name, rows };
}
