// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cartridgeBoard.ts — a cartridge lays ITS OWN windows out on ITS OWN desktop
 * (doc 137, the exploded view: MnemoClio's map, timeline and panel as separate
 * windows, synced, on a blank board).
 *
 * The bridge action reads the request, the canvas acts on it. Everything that
 * can be decided without a canvas lives here, so it is tested without one.
 *
 * Three limits make the action safe to leave ungated (no permission dialog):
 * - a cartridge only ever opens windows ITS manifest declares, never another
 *   cartridge's and never a built-in one;
 * - the desktop is named after the cartridge, never by the payload, so no
 *   cartridge can open « Dev » or a board the person named;
 * - the request must come from a frame the person is using (the bridge checks
 *   focus) and at most once per BOARD_REQUEST_GAP_MS, because a board that
 *   switches on its own is the movement nobody asked for (doc 59 §6.10).
 */

import { withIpcTimeout } from './ipcTimeout';

/** The canvas listens for this; the detail carries the outcome back (dispatch is synchronous). */
export const CARTRIDGE_BOARD_EVENT = 'mnemo:open-cartridge-board';
/** « Back to the single view »: the desktop that was active before the board opened. */
export const CARTRIDGE_BOARD_LEAVE_EVENT = 'mnemo:leave-cartridge-board';

/** At most this many windows in one request: a layout, not a flood. */
export const BOARD_MAX_WINDOWS = 12;
/** Two board requests from one cartridge closer than this: the second is refused. */
export const BOARD_REQUEST_GAP_MS = 2000;

/** World-unit bounds of a placed window. A size outside them is clamped, never refused. */
const MIN_SIDE = 200;
const MAX_SIDE = 4000;
const MAX_OFFSET = 20000;

/** One window of the request, in world units on the target desktop. */
export interface BoardWindow { id: string; x: number; y: number; w: number; h: number }

/** The declared widget fields this module reads. */
export interface BoardWidgetDecl { id: string; openOnLaunch?: boolean }

export type BoardRequestError = 'NO_WINDOWS' | 'TOO_MANY_WINDOWS' | 'UNKNOWN_WIDGET' | 'BAD_WINDOW';
/** A layout in shares of the view, laid out by the host at this zoom (« force the % », field 08/10). */
export interface BoardFill { zoom: number }
export const FILL_ZOOM = { min: 0.4, max: 1.5, fallback: 1 } as const;
/** Screen px left around each window of a fill layout (so two neighbours stand 2× apart). */
export const FILL_GAP_PX = 8;

export type BoardRequest =
  | { ok: true; windows: BoardWindow[]; fill?: BoardFill }
  | { ok: false; error: BoardRequestError; detail?: string };

/**
 * What the board did. `opened`; `ambiguous` = two desktops already carry the
 * cartridge's name (opening one would be a coin toss, doc 95 §14); `full` = the
 * pager cannot take one more desktop; `license` = the free desktop cap is
 * reached and the license wall is up (doc 95 §12); `unheard` = no canvas
 * listened (a standalone window, or the board not ready).
 */
export type CartridgeBoardOutcome = 'opened' | 'ambiguous' | 'full' | 'license' | 'unheard';

export interface CartridgeBoardDetail {
  pluginId: string;
  /** The installed manifest, as `mnemo:launch-cartridge` receives it. */
  manifest: Record<string, unknown>;
  desktopName: string;
  windows: BoardWindow[];
  /** The windows are shares of the view (0..1): the host sizes them to fill it at this zoom. */
  fill?: BoardFill;
  /** The cartridge's other windows on the active desktop close while the board is open (« here » only). */
  replace?: boolean;
  /**
   * On the ACTIVE desktop, the group centred on what the person is looking at, instead of the
   * cartridge's own desktop. The way out when the pager is full (field, 08/10: nine desktops,
   * every press refused).
   */
  here?: boolean;
  /** Written by the canvas while handling the event. */
  outcome?: CartridgeBoardOutcome;
}

/**
 * What leaving did. `returned`; `nowhere` = no desktop to go back to (the board was opened in
 * an earlier session, or that desktop was deleted since); `unheard` = no canvas listened.
 */
export type CartridgeLeaveOutcome = 'returned' | 'nowhere' | 'unheard';
export interface CartridgeLeaveDetail { pluginId: string; outcome?: CartridgeLeaveOutcome }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Reads a board request against the cartridge's declared widgets.
 *
 * 🚨 An undeclared id refuses the WHOLE request rather than dropping that
 * window: a layout missing one of its pieces is a layout nobody asked for, and
 * the cartridge would never learn its id was wrong.
 * A number that is not finite refuses too (`NaN` placed a window nowhere,
 * doc 96 lesson); a finite one out of range is clamped.
 */
export function parseBoardRequest(payload: unknown, declared: readonly BoardWidgetDecl[]): BoardRequest {
  const raw = (payload as { windows?: unknown } | null)?.windows;
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, error: 'NO_WINDOWS' };
  if (raw.length > BOARD_MAX_WINDOWS) return { ok: false, error: 'TOO_MANY_WINDOWS', detail: String(raw.length) };
  const fill = (payload as { fill?: unknown } | null)?.fill === true;
  const known = new Set(declared.map(d => d.id));
  const seen = new Set<string>();
  const windows: BoardWindow[] = [];
  for (const item of raw) {
    const r = item as Partial<Record<keyof BoardWindow, unknown>> | null;
    const id = typeof r?.id === 'string' ? r.id : '';
    if (!known.has(id)) return { ok: false, error: 'UNKNOWN_WIDGET', detail: id || '(no id)' };
    if (seen.has(id)) return { ok: false, error: 'BAD_WINDOW', detail: `${id} twice` };
    const nums = [r?.x, r?.y, r?.w, r?.h];
    if (!nums.every((n): n is number => typeof n === 'number' && Number.isFinite(n))) return { ok: false, error: 'BAD_WINDOW', detail: id };
    const [x, y, w, h] = nums as [number, number, number, number];
    seen.add(id);
    if (fill) {
      // shares of the view: a window outside it, or a sliver, is refused, never stretched
      const eps = 1e-6;
      if (x < 0 || y < 0 || w < 0.1 || h < 0.1 || x + w > 1 + eps || y + h > 1 + eps) return { ok: false, error: 'BAD_WINDOW', detail: id };
      windows.push({ id, x, y, w, h });
      continue;
    }
    windows.push({
      id,
      x: clamp(x, -MAX_OFFSET, MAX_OFFSET),
      y: clamp(y, -MAX_OFFSET, MAX_OFFSET),
      w: clamp(w, MIN_SIDE, MAX_SIDE),
      h: clamp(h, MIN_SIDE, MAX_SIDE),
    });
  }
  if (!fill) return { ok: true, windows };
  const z = (payload as { zoom?: unknown }).zoom;
  const zoom = typeof z === 'number' && Number.isFinite(z) ? clamp(z, FILL_ZOOM.min, FILL_ZOOM.max) : FILL_ZOOM.fallback;
  return { ok: true, windows, fill: { zoom } };
}

/**
 * Shares of the view → world rects and the camera that shows them filling it: the view centred
 * on (cx, cy) at `zoom`, `gap` screen px around each window. world = (screen − pan) / zoom.
 */
export function fillLayout(
  shares: readonly BoardWindow[], viewW: number, viewH: number, cx: number, cy: number, zoom: number, gap: number = FILL_GAP_PX,
): { windows: BoardWindow[]; camera: { x: number; y: number; zoom: number } } {
  const left = cx - viewW / zoom / 2, top = cy - viewH / zoom / 2;
  const windows = shares.map(s => ({
    id: s.id,
    x: Math.round(left + (s.x * viewW + gap) / zoom),
    y: Math.round(top + (s.y * viewH + gap) / zoom),
    w: Math.round((s.w * viewW - 2 * gap) / zoom),
    h: Math.round((s.h * viewH - 2 * gap) / zoom),
  }));
  return { windows, camera: { x: viewW / 2 - cx * zoom, y: viewH / 2 - cy * zoom, zoom } };
}

/**
 * The widgets a plain launch opens: every one not declared `openOnLaunch: false`.
 *
 * 🎭 A manifest that marks EVERY widget secondary still opens them all: a
 * launch that opens nothing reads as a dead button, and the flag means « not
 * on its own », never « never ».
 */
export function widgetsOpenedOnLaunch<T extends BoardWidgetDecl>(widgets: readonly T[]): T[] {
  const primary = widgets.filter(w => w.openOnLaunch !== false);
  return primary.length ? primary : [...widgets];
}

/** The desktop a cartridge's board lives on: its display name, else its name, else its id. */
export function boardDesktopName(manifest: { displayName?: unknown; name?: unknown }, pluginId: string): string {
  for (const v of [manifest.displayName, manifest.name]) {
    if (typeof v === 'string' && v.trim()) return v.trim().slice(0, 60);
  }
  return pluginId.slice(0, 60);
}

/** Moves a group of windows so its centre is at (cx, cy), keeping their places between them. */
export function centreGroup(windows: readonly BoardWindow[], cx: number, cy: number): BoardWindow[] {
  if (!windows.length || !Number.isFinite(cx) || !Number.isFinite(cy)) return [...windows];
  const x0 = Math.min(...windows.map(w => w.x)), y0 = Math.min(...windows.map(w => w.y));
  const x1 = Math.max(...windows.map(w => w.x + w.w)), y1 = Math.max(...windows.map(w => w.y + w.h));
  const dx = Math.round(cx - (x0 + x1) / 2), dy = Math.round(cy - (y0 + y1) / 2);
  return windows.map(w => ({ ...w, x: w.x + dx, y: w.y + dy }));
}

/**
 * Remembers when each cartridge last asked, and says whether this ask is too soon.
 * A clock is passed in so the rule is tested without waiting.
 */
export function makeBoardThrottle(gapMs: number = BOARD_REQUEST_GAP_MS) {
  const last = new Map<string, number>();
  return (pluginId: string, now: number): boolean => {
    const prev = last.get(pluginId);
    if (prev !== undefined && now - prev < gapMs) return false;
    last.set(pluginId, now);
    return true;
  };
}

/**
 * One window of a board was just closed (seen open before, closed now): the board's windows
 * still open, which close with it (field, 08/10: « if I close one window, the three close »).
 * Null when nothing of the board was closed. 🎭 A window absent from either list is another
 * desktop's (a switch swaps the list), never a close.
 */
export function boardClosedWith(
  ids: readonly string[], before: ReadonlyMap<string, boolean>, now: ReadonlyMap<string, boolean>,
): string[] | null {
  const closed = ids.some(id => before.get(id) === true && now.get(id) === false);
  return closed ? ids.filter(id => now.get(id) === true) : null;
}

// ── Boards a cartridge DECLARES (doc 143 §7.1): opened by the shell, without the cartridge ──

/** A board as the manifest declares it: windows in shares of the view, at a zoom. */
export interface DeclaredBoard {
  id: string;
  name: string;
  /** The name per locale (`fr`, `es`, …); `name` otherwise. */
  nameI18n?: Record<string, string>;
  zoom: number;
  windows: BoardWindow[];
}

/**
 * The boards a manifest declares, each one read against its declared widgets. 🚨 A board that
 * does not read (an undeclared window, a share outside the view) is LEFT OUT, never half-offered:
 * a menu entry that opens two windows of three is a layout nobody declared.
 */
export function readBoards(manifest: { boards?: unknown; widgets?: unknown }): DeclaredBoard[] {
  if (!Array.isArray(manifest.boards)) return [];
  const declared = Array.isArray(manifest.widgets) ? (manifest.widgets as BoardWidgetDecl[]) : [];
  const out: DeclaredBoard[] = [];
  for (const raw of manifest.boards.slice(0, 8)) {
    const b = raw as Record<string, unknown> | null;
    const id = typeof b?.id === 'string' && /^[a-z0-9-]{1,32}$/i.test(b.id) ? b.id : '';
    const name = typeof b?.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 60) : '';
    if (!id || !name || out.some(o => o.id === id)) continue;
    const req = parseBoardRequest({ fill: true, zoom: b?.zoom, windows: b?.windows }, declared);
    if (!req.ok || !req.fill) {
      console.warn(`[cartridgeBoard] board "${id}" left out: ${req.ok ? 'no fill' : req.error}${!req.ok && req.detail ? ` (${req.detail})` : ''}`);
      continue;
    }
    const i18n = b?.nameI18n && typeof b.nameI18n === 'object' ? Object.fromEntries(
      Object.entries(b.nameI18n as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string' && !!e[1].trim()).map(([k, v]) => [k, v.trim().slice(0, 60)]),
    ) : undefined;
    out.push({ id, name, ...(i18n && Object.keys(i18n).length ? { nameI18n: i18n } : {}), zoom: req.fill.zoom, windows: req.windows });
  }
  return out;
}

/** A declared board's name in `locale` (its language part), else the name it was declared with. */
export function boardName(b: DeclaredBoard, locale: string): string {
  return b.nameI18n?.[locale] ?? b.nameI18n?.[locale.split('-')[0] ?? ''] ?? b.name;
}

/**
 * Opens a declared board from the SHELL (the dock, later the Hub): the person's gesture is in
 * the shell, so neither the frame-focus rule nor the throttle of the bridge action apply. `here`
 * lays it out on the active desktop and closes the cartridge's other windows meanwhile.
 * Returns what the board did, or why it could not be asked.
 */
export async function openDeclaredBoard(
  pluginId: string, boardId: string, here = false,
): Promise<CartridgeBoardOutcome | 'NOT_INSTALLED' | 'NO_BOARD' | 'UNREADABLE'> {
  let res: Awaited<ReturnType<typeof window.mnemo.plugins.getInstalled>>;
  try {
    res = await withIpcTimeout(window.mnemo.plugins.getInstalled(), 'plugins.getInstalled');
  } catch (err) { console.error('[cartridgeBoard] installed cartridges unreadable:', err); return 'UNREADABLE'; }
  if (!res?.success) { console.error('[cartridgeBoard] installed cartridges unreadable:', res?.error); return 'UNREADABLE'; }
  const plugin = ((res.plugins ?? []) as Array<{ id: string; manifest?: Record<string, unknown> }>).find(p => p.id === pluginId);
  if (!plugin?.manifest) return 'NOT_INSTALLED';
  const board = readBoards(plugin.manifest).find(b => b.id === boardId);
  if (!board) return 'NO_BOARD';
  const detail: CartridgeBoardDetail = {
    pluginId, manifest: plugin.manifest, desktopName: boardDesktopName(plugin.manifest, pluginId),
    windows: board.windows, fill: { zoom: board.zoom }, ...(here ? { here: true, replace: true } : {}),
  };
  window.dispatchEvent(new CustomEvent(CARTRIDGE_BOARD_EVENT, { detail }));
  return detail.outcome ?? 'unheard';
}
