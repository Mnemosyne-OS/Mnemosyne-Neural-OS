// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * towerView — how the Log viewer divides its space, and what it remembers.
 *
 * Four panels (the map, the problems, the stream, the processes), a fifth on
 * request (the network journal), and one rule:
 * the window shows as many side by side as its width holds, the ones the person
 * asked for last. A 500 px window shows one, a maximized one all four, and the
 * person turns any of them off. The same component at every size: the full
 * screen is the window with more columns, not a second screen to keep in step.
 *
 * Pure, except `loadTowerPrefs` / `saveTowerPrefs`, which touch localStorage.
 *
 * @module lib/logTower/towerView
 */

export type PanelId = 'map' | 'problems' | 'stream' | 'processes' | 'egress';

/** Left to right on screen. */
export const PANEL_ORDER: readonly PanelId[] = ['map', 'problems', 'stream', 'processes', 'egress'];

/**
 * Panels shown only once the person asked for them. The network journal
 * (`egress`, doc 284 §12.4) is one: the log journal does not feed it, so it
 * never takes a column another panel freed, and a window that never asked for
 * it reads nothing of it.
 */
const ON_REQUEST: readonly PanelId[] = ['egress'];

export type TowerCapacity = 1 | 2 | 3 | 4;
export type TowerFont = 0 | 1 | 2;

export interface TowerPrefs {
  /**
   * The panels by how recently each was asked for, the most recent LAST.
   * `null` until the person touches a panel: the default then follows the
   * journal (problems first when there are some).
   */
  order: PanelId[] | null;
  /** Panels turned off. */
  off: PanelId[];
  /** One column per app in the stream panel. */
  lanes: boolean;
  /** Text size step of the stream and the problem cards. */
  font: TowerFont;
}

export const DEFAULT_PREFS: TowerPrefs = { order: null, off: [], lanes: false, font: 1 };

/** Below this a panel is too narrow to read a log line in. */
const PANEL_MIN_PX = 380;
/** The app rail, once it stands as a column beside the panels. */
const RAIL_COLUMN_PX = 232;

/**
 * How many panels fit side by side.
 *
 * `0` is a box that has not been measured yet (first render, or a test with no
 * layout): one panel, which is what a narrow window shows and is never wrong.
 */
export function capacityFor(widthPx: number): TowerCapacity {
  if (!Number.isFinite(widthPx) || widthPx < PANEL_MIN_PX * 2) return 1;
  if (widthPx < RAIL_COLUMN_PX + PANEL_MIN_PX * 3) return 2;
  if (widthPx < RAIL_COLUMN_PX + PANEL_MIN_PX * 4) return 3;
  return 4;
}

/** From three panels up the rail is a column of its own; under that, a strip. */
export function railIsColumn(capacity: TowerCapacity): boolean {
  return capacity >= 3;
}

function defaultOrder(hasProblems: boolean): PanelId[] {
  // The last one is what a one-panel window opens on: the problems when there
  // are some, the stream when the journal is calm. Two panels are those two;
  // the third to appear is the map, the processes come with the fourth.
  return hasProblems
    ? ['processes', 'map', 'stream', 'problems']
    : ['processes', 'map', 'problems', 'stream'];
}

function isPanel(value: unknown): value is PanelId {
  return typeof value === 'string' && (PANEL_ORDER as readonly string[]).includes(value);
}

/** The recency list, completed: a stored list that predates a panel still shows it. */
function fullOrder(prefs: TowerPrefs, hasProblems: boolean): PanelId[] {
  const base = defaultOrder(hasProblems);
  if (!prefs.order) return base;
  // A panel on request is in the list only when the stored list names it: `base` never holds one.
  const kept = prefs.order.filter((p, i, all) => isPanel(p) && all.indexOf(p) === i);
  return [...base.filter(p => !kept.includes(p) && !ON_REQUEST.includes(p)), ...kept];
}

/** The panels on screen, left to right. Never empty. */
export function visiblePanels(prefs: TowerPrefs, capacity: TowerCapacity, hasProblems: boolean): PanelId[] {
  const order = fullOrder(prefs, hasProblems);
  const on = order.filter(p => !prefs.off.includes(p));
  const pool = on.length > 0 ? on : order;
  const shown = pool.slice(-capacity);
  return PANEL_ORDER.filter(p => shown.includes(p));
}

/**
 * What a click on a panel's button does.
 *
 * One panel wide, the buttons are tabs. Wider, they are switches: a panel on
 * screen is turned off (the last one stays, an empty window answers nothing),
 * a hidden one comes back as the most recent.
 */
export function togglePanel(
  prefs: TowerPrefs, id: PanelId, capacity: TowerCapacity, hasProblems: boolean,
): TowerPrefs {
  const order = fullOrder(prefs, hasProblems);
  const shown = visiblePanels(prefs, capacity, hasProblems);
  const toFront = [...order.filter(p => p !== id), id];
  if (capacity === 1) return { ...prefs, order: toFront, off: prefs.off.filter(p => p !== id) };
  if (shown.includes(id)) {
    if (shown.length <= 1) return prefs;
    return { ...prefs, order, off: [...prefs.off.filter(p => p !== id), id] };
  }
  return { ...prefs, order: toFront, off: prefs.off.filter(p => p !== id) };
}

/**
 * When a problem happened, as bar heights between 0 and 1.
 *
 * The span runs from its first kept occurrence to `until`, so a problem that
 * stopped an hour ago shows its silence on the right instead of a full chart.
 * One occurrence is one bar at the start: a histogram of one event has no shape.
 */
export function whenBuckets(stamps: readonly number[], until: number, buckets = 24): number[] {
  const out = new Array<number>(buckets).fill(0);
  const first = stamps[0];
  if (first === undefined) return out;
  const span = Math.max(1, until - first);
  let peak = 0;
  for (const ts of stamps) {
    const i = Math.min(buckets - 1, Math.max(0, Math.floor(((ts - first) / span) * buckets)));
    const n = (out[i] ?? 0) + 1;
    out[i] = n;
    if (n > peak) peak = n;
  }
  return peak > 0 ? out.map(n => n / peak) : out;
}

// ── What is remembered ───────────────────────────────────────────────────────

const LS_KEY = 'mnemo:log-tower:prefs';

/**
 * The stored layout. A comfort and nothing more: unreadable storage gives the
 * defaults and says why in the CONSOLE. Not in the journal this window shows:
 * the renderer forwards `console.error` there and nothing else, and a lost
 * comfort is not an error.
 */
export function loadTowerPrefs(): TowerPrefs {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<TowerPrefs> | null;
    if (!parsed || typeof parsed !== 'object') return DEFAULT_PREFS;
    const order = Array.isArray(parsed.order) ? parsed.order.filter(isPanel) : null;
    const off = Array.isArray(parsed.off) ? parsed.off.filter(isPanel) : [];
    const font: TowerFont = parsed.font === 0 || parsed.font === 2 ? parsed.font : 1;
    return { order: order && order.length > 0 ? order : null, off, lanes: parsed.lanes === true, font };
  } catch (err) {
    console.warn('[DevLogs] stored layout unreadable, using the default:', err);
    return DEFAULT_PREFS;
  }
}

export function saveTowerPrefs(prefs: TowerPrefs): void {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(prefs));
  } catch (err) {
    console.warn('[DevLogs] layout not saved:', err);
  }
}
