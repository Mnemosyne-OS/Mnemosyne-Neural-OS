// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * boardAgentHandlers — the board's agent actions (doc 149 §11), run with the
 * canvas' own calls. Out of BoardAgentActions.tsx so that file exports only a
 * component (Fast Refresh refuses a module that exports both).
 *
 * @module components/canvas/boardAgentHandlers
 */
import type { AgentCallResult } from '../widgets/cartridgeAgentClients';
import { launchAppById } from '../widgets/launchApp';
import { requestWidgetFocus } from './canvasPan';
import { requestWidgetMode } from '../../lib/keybindings';
import {
  addImageItem, addLinkItem, addTzClock, readOrnaments, removeOrnamentItem, ITEM_CAPS, type ItemKind,
  LINK_SPAWN_W, LINK_SPAWN_H, PHOTO_DEFAULT_W, STICKER_DEFAULT_W, TZ_CLOCK_SPAWN_W, TZ_CLOCK_SPAWN_H,
} from './ornaments/useOrnaments';
import { endCanvasNudge, getCanvasPan, getCanvasViewport, getCanvasZoom, nudgeCanvasBy, nudgeCanvasZoomBy, requestCanvasDesktopStep, ZOOM_MIN } from './canvasPan';
import { normalizeLinkUrl } from './ornaments/linkOrnamentModel';
import { isOpenableInNotes, PREVIEW_NOTE_EVENT, VIEW_MEDIA_EVENT, requestFileNoteWindow } from '../../lib/noteDeepLink';
import { openSettingsAt } from '../../lib/settingsDeepLink';
import { withDeadlineCode } from '../../lib/ipcTimeout';
import type { WidgetState } from './CanvasWidgets';
import { FREE_DESKTOP_CAP, type Desktop } from './desktops/desktopModel';
import {
  desktopNameTaken, findDesktop, findWindow, freeSpot, listDesktops, listWindows, openableWindows, windowLabel,
  type Rect,
} from './boardAgent';
// Already in the boot graph through BoardAgentActions.tsx; boardMediaListing is
// not, and stays behind a dynamic import (bootImportsDrift).
import { SHOW_MEDIA_EXTENSIONS } from '../../../../shared/plugins/boardAgentActions';

/** What the canvas hands its agent door: its state and the calls its own buttons make. */
export interface BoardAgentProps {
  widgets: WidgetState[];
  maximizedId: string | null;
  desktops: {
    desktops: Desktop[];
    activeId: string;
    switchTo: (id: string) => void;
    createNew: (name?: string) => string | null;
    rename: (id: string, name: string) => void;
    /** 'license' = the free cap is reached and no license is held. */
    addVerdict?: 'ok' | 'license' | 'full';
  };
  /** False while the canvas is locked: the view does not move then. */
  unlocked: boolean;
  openWidget: (id: string) => void;
  closeWidget: (id: string) => void;
  organizeGrid: () => void;
  fitAll: () => void;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** A step count from an agent: a whole number from 1 to 4, 1 when absent or unreadable. */
const stepsOf = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(4, Math.max(1, Math.round(v))) : 1);

/** One pan step: a quarter of the screen. */
export const PAN_STEP_SHARE = 0.25;
/** One zoom step: the factor the view bar's + and - apply. */
export const ZOOM_STEP_FACTOR = 1.2;

/** panBy: how long the moves must stop before the view is committed (one desktop write per gesture, not per move). */
export const PAN_BY_COMMIT_MS = 300;
let panByEndTimer: ReturnType<typeof setTimeout> | undefined;
/** zoomBy's bounds: one call never zooms more than twice in or out. */
const ZOOM_BY_MIN = 0.5;
const ZOOM_BY_MAX = 2;
/** A share of the screen for panBy, from -1 to 1 (0 when absent), or null when it is not a number in that range. */
const shareOf = (v: unknown): number | null => {
  if (v === undefined) return 0;
  return typeof v === 'number' && Number.isFinite(v) && v >= -1 && v <= 1 ? v : null;
};

/**
 * The zoom at a distance from 0 (1:1) to 100 (the canvas' farthest zoom), on a
 * log scale so each step of a slider changes the view by the same ratio.
 */
export function zoomAtDistance(distance: number): number {
  const d = Math.min(100, Math.max(0, distance)) / 100;
  return Math.exp(Math.log(ZOOM_MIN) * d);
}

/** Why the view cannot move now, or null: a locked board, or a window full screen over the plane. */
const viewRefusal = (p: BoardAgentProps): AgentCallResult | null => {
  if (!p.unlocked) return fail('CANVAS_LOCKED: the board is locked, its view does not move');
  if (p.maximizedId) return fail('WINDOW_FULLSCREEN: a window is full screen; put it back with setWindowMode first');
  return null;
};
export const fail = (error: string): AgentCallResult => ({ ok: false, error });
const done = (result: unknown): AgentCallResult => ({ ok: true, result });

/**
 * A board action. `now` reads the board as it is at this moment: a handler
 * that waits (a window that is still opening) reads it again through it.
 */
export type Handler = (args: Record<string, unknown>, p: BoardAgentProps, now?: () => BoardAgentProps) => AgentCallResult | Promise<AgentCallResult>;

/** How long setWindowMode waits for the window of an app it just opened. */
export const OPEN_WINDOW_WAIT_MS = 10_000;
const OPEN_WINDOW_POLL_MS = 100;

/**
 * Waits until a window named `id` is on the board and drawn (its shell is the
 * one that hears a mode request), or the deadline passes.
 */
async function waitForWindow(id: string, now: () => BoardAgentProps): Promise<WidgetState | null> {
  const until = Date.now() + OPEN_WINDOW_WAIT_MS;
  while (Date.now() < until) {
    const w = findWindow(now().widgets, id);
    if (w.ok && document.querySelector(`[data-widget-id="${CSS.escape(w.value.id)}"]`)) {
      // one more beat: the shell listens from an effect, which runs after the window is drawn
      await new Promise(r => setTimeout(r, OPEN_WINDOW_POLL_MS));
      return w.value;
    }
    await new Promise(r => setTimeout(r, OPEN_WINDOW_POLL_MS));
  }
  return null;
}

/**
 * The board's actions (doc 149 §11), each the call its own control makes — the
 * dock's open, the window's ✕ and ⛶, the grid button, the pager — so the
 * person sees an agent do exactly what their hand would have done.
 */
export const BOARD_HANDLERS: Record<string, Handler> = {
  windows: (_a, p) => done({ windows: listWindows(p.widgets, p.maximizedId), openable: openableWindows() }),

  desktops: (_a, p) => done({ desktops: listDesktops(p.desktops.desktops, p.desktops.activeId, p.widgets.filter(w => w.visible).length) }),

  openWindow: async (a, p) => {
    const id = str(a.id).trim();
    const open = findWindow(p.widgets, id);
    if (open.ok) {
      // Already here: brought to the front and into view, never opened twice.
      p.openWidget(open.value.id);
      requestWidgetFocus(open.value.id);
      return done({ id: open.value.id, label: windowLabel(open.value), already: true });
    }
    if (openableWindows().some(w => w.id === id)) {
      p.openWidget(id);
      requestWidgetFocus(id);
      return done({ id, label: windowLabel({ id }), opened: true });
    }
    // Not a built-in window: an installed cartridge, opened as the dock opens it.
    const appId = id.replace(/^cartridge:/, '');
    const r = await launchAppById(appId, { byAgent: true });
    if (!r.success) {
      return fail(r.error === 'NOT_INSTALLED'
        ? `NO_WINDOW: "${id}" is neither a built-in window nor an installed cartridge. Built-in: ${openableWindows().map(w => w.id).join(', ')}`
        : `OPEN_REFUSED: ${r.error ?? 'the app could not be opened'}${r.detail ? ` (${r.detail})` : ''}`);
    }
    return done({ cartridgeId: appId, opened: true });
  },

  closeWindow: (a, p) => {
    const w = findWindow(p.widgets, str(a.id));
    if (!w.ok) return fail(w.error);
    p.closeWidget(w.value.id);
    return done({ id: w.value.id, label: windowLabel(w.value), closed: true });
  },

  // A note in its own read-only window (Tony, 2026-10-13: « la note dans une widget isolée qui s'affiche »).
  showNote: (a) => {
    const path = str(a.path);
    if (!/^(?:[a-zA-Z]:[\\/]|\/)/.test(path)) return fail('BAD_ARG: path is the full path of the note file');
    if (!isOpenableInNotes(path)) return fail('NOT_A_NOTE: only .md, .mdx, .txt, .rst and .adoc files open as a note');
    const title = str(a.title) || path.split(/[\\/]/).pop() || path;
    window.dispatchEvent(new CustomEvent(PREVIEW_NOTE_EVENT, { detail: { path, title } }));
    return done({ path, title, shown: true });
  },

  // « Sort for me » on a vault (doc 213 lot 4): the agent or the orb proposes,
  // the person ticks and confirms in the studio. Nothing is filed from here.
  sortByProperties: async (a) => {
    const wanted = str(a.vault).trim();
    if (!wanted) return fail('BAD_ARG: vault is the vault name or id');
    try {
      const res = await withDeadlineCode(window.mnemo.conversation.listVaults(), 'TOPIC_TIMEOUT');
      if (!res?.success) return fail(`NO_VAULT: the vault list could not be read (${res?.error ?? 'no reason'})`);
      const active = (res.vaults ?? []).filter(v => v.state === 'ACTIVE');
      const low = wanted.toLowerCase();
      const byId = active.filter(v => v.id === wanted);
      const byName = byId.length > 0 ? byId : active.filter(v => v.name.toLowerCase() === low);
      const found = byName.length > 0 ? byName : active.filter(v => v.name.toLowerCase().includes(low));
      if (found.length === 0) return fail(`NO_VAULT: ${active.map(v => v.name).join(', ')}`);
      if (found.length > 1) return fail(`AMBIGUOUS: ${found.map(v => `${v.name} (${v.id})`).join(', ')}`);
      const v = found[0];
      if (!v) return fail('NO_VAULT: no active vault matched');
      openSettingsAt({ page: 'spineStudio', vaultId: v.id });
      return done({ vaultId: v.id, vault: v.name, opened: true });
    } catch (err) {
      return fail(`NO_VAULT: ${err instanceof Error ? err.message : String(err)}`);
    }
  },

  // What a remote may pick for showMedia (doc 258): the places, then a folder's media.
  // Loaded on the first call: a remote browsing media is not a reason to grow the boot graph.
  media: async (a) => {
    try {
      const { listBoardMedia } = await import('./boardMediaListing');
      return await listBoardMedia(a);
    } catch (err) {
      return fail(`LIST_FAILED: ${err instanceof Error ? err.message : String(err)}`);
    }
  },

  // A picture, a video or a PDF in a read-only window. Main fenced and granted
  // this exact file before the call reached here (main/board/agentMedia.ts).
  showMedia: (a) => {
    const path = str(a.path);
    if (!/^(?:[a-zA-Z]:[\\/]|\/)/.test(path)) return fail('BAD_ARG: path is the full path of the file');
    const name = path.split(/[\\/]/).pop() || path;
    const title = str(a.title) || name;
    const ext = (name.split('.').pop() ?? '').toLowerCase();
    if (ext === 'pdf') {
      requestFileNoteWindow(path, title);
      return done({ path, title, shown: true, viewer: 'pdf' });
    }
    // A name without a dot is no media (the same rule as boardMediaListing's listedKindOf).
    const hasExt = name.includes('.');
    const kind = !hasExt ? null
      : (SHOW_MEDIA_EXTENSIONS.image as readonly string[]).includes(ext) ? 'image' as const
        : (SHOW_MEDIA_EXTENSIONS.video as readonly string[]).includes(ext) ? 'video' as const
          : null;
    if (kind !== 'image' && kind !== 'video') return fail('NOT_MEDIA: only pictures, videos and PDF files are shown');
    window.dispatchEvent(new CustomEvent(VIEW_MEDIA_EVENT, { detail: { path, title } }));
    return done({ path, title, shown: true, viewer: kind });
  },

  focusWindow: (a, p) => {
    const w = findWindow(p.widgets, str(a.id));
    if (!w.ok) return fail(w.error);
    requestWidgetFocus(w.value.id);
    return done({ id: w.value.id, label: windowLabel(w.value) });
  },

  setWindowMode: async (a, p, now = () => p) => {
    const id = str(a.id);
    const w = findWindow(p.widgets, id);
    if (w.ok) {
      requestWidgetMode(w.value.id, a.mode === 'fullscreen' ? 'max' : 'normal');
      return done({ id: w.value.id, label: windowLabel(w.value), mode: a.mode });
    }
    // Back to its size: a window that is not open has nothing to shrink.
    if (a.mode !== 'fullscreen' || !w.error.startsWith('NOT_OPEN')) return fail(w.error);
    const openWindow = BOARD_HANDLERS.openWindow;
    if (!openWindow) return fail('NOT_AVAILABLE: openWindow is not registered on the board');
    const opened = await openWindow({ id }, p, now);
    if (!opened.ok) return opened;
    const win = await waitForWindow(id, now);
    if (!win) return fail(`NOT_READY: "${id}" was opened but its window did not reach the board within ${OPEN_WINDOW_WAIT_MS / 1000} s; call again`);
    requestWidgetMode(win.id, 'max');
    return done({ id: win.id, label: windowLabel(win), mode: 'fullscreen', opened: true });
  },

  arrange: (_a, p) => {
    const n = p.widgets.filter(w => w.visible).length;
    if (!n) return fail('EMPTY: no window is open on this desktop');
    p.organizeGrid();
    return done({ arranged: n });
  },

  fitAll: (_a, p) => {
    if (!p.unlocked) return fail('CANVAS_LOCKED: the board is locked, its view does not move');
    p.fitAll();
    return done({ framed: p.widgets.filter(w => w.visible).length });
  },

  pan: (a, p) => {
    const dir = str(a.direction);
    if (!['up', 'down', 'left', 'right'].includes(dir)) return fail('BAD_DIRECTION: direction is up, down, left or right');
    const refused = viewRefusal(p);
    if (refused) return refused;
    const { w, h } = getCanvasViewport();
    const n = stepsOf(a.steps);
    // the plane moves the other way: to show what is right of the screen, the windows slide left
    const dx = dir === 'left' ? w * PAN_STEP_SHARE * n : dir === 'right' ? -w * PAN_STEP_SHARE * n : 0;
    const dy = dir === 'up' ? h * PAN_STEP_SHARE * n : dir === 'down' ? -h * PAN_STEP_SHARE * n : 0;
    // move then end, as a drag does: the end commits the view once
    nudgeCanvasBy(dx, dy);
    endCanvasNudge();
    return done({ direction: dir, steps: n });
  },

  zoom: (a, p) => {
    const dir = str(a.direction);
    if (dir !== 'in' && dir !== 'out') return fail('BAD_DIRECTION: direction is in or out');
    const refused = viewRefusal(p);
    if (refused) return refused;
    const n = stepsOf(a.steps);
    nudgeCanvasZoomBy((dir === 'in' ? ZOOM_STEP_FACTOR : 1 / ZOOM_STEP_FACTOR) ** n);
    return done({ direction: dir, steps: n });
  },

  panBy: (a, p) => {
    const x = shareOf(a.x), y = shareOf(a.y);
    if (x === null || y === null) return fail('BAD_SHARE: x and y are numbers from -1 to 1 (a share of the screen)');
    const refused = viewRefusal(p);
    if (refused) return refused;
    const { w, h } = getCanvasViewport();
    if (!w || !h) return fail('NOT_READY: the board has no view yet');
    // nothing to move: no move, so no commit and no desktop write for it
    if (!x && !y) return done({ x, y });
    // the plane moves with the finger: x 0.1 slides the windows right by a tenth of the screen. The view is committed
    // once the moves stop, as a drag commits once on release, not on every move.
    nudgeCanvasBy(x * w, y * h);
    clearTimeout(panByEndTimer);
    panByEndTimer = setTimeout(endCanvasNudge, PAN_BY_COMMIT_MS);
    return done({ x, y });
  },

  zoomBy: (a, p) => {
    const f = typeof a.factor === 'number' && Number.isFinite(a.factor) ? a.factor : NaN;
    if (!(f >= ZOOM_BY_MIN && f <= ZOOM_BY_MAX)) return fail(`BAD_FACTOR: factor is a number from ${ZOOM_BY_MIN} to ${ZOOM_BY_MAX}`);
    const refused = viewRefusal(p);
    if (refused) return refused;
    nudgeCanvasZoomBy(f);
    return done({ factor: f });
  },

  distance: (a, p) => {
    if (typeof a.distance !== 'number' || !Number.isFinite(a.distance)) return fail('BAD_DISTANCE: distance is a number from 0 to 100');
    const refused = viewRefusal(p);
    if (refused) return refused;
    const target = zoomAtDistance(a.distance);
    const current = getCanvasZoom();
    if (!(current > 0)) return fail('NOT_READY: the board has no view yet');
    nudgeCanvasZoomBy(target / current);
    return done({ distance: Math.min(100, Math.max(0, a.distance)), zoom: target });
  },

  stepDesktop: (a) => {
    const dir = str(a.direction);
    if (dir !== 'next' && dir !== 'previous') return fail('BAD_DIRECTION: direction is next or previous');
    if (!requestCanvasDesktopStep(dir === 'next' ? 1 : -1)) return fail('NO_DESKTOP: there is no other desktop to show');
    return done({ direction: dir });
  },

  switchDesktop: (a, p) => {
    const d = findDesktop(p.desktops.desktops, str(a.desktop));
    if (!d.ok) return fail(d.error);
    if (d.value.id === p.desktops.activeId) return done({ id: d.value.id, already: true });
    p.desktops.switchTo(d.value.id);
    return done({ id: d.value.id, switched: true });
  },

  createDesktop: (a, p) => {
    const name = str(a.name).trim();
    if (!name) return fail('BAD_NAME: a desktop needs a name');
    if (desktopNameTaken(p.desktops.desktops, name)) return fail(`NAME_TAKEN: a desktop is already named "${name}"; switch to it with switchDesktop`);
    // Checked before createNew: an agent's call must not raise the license wall on the person's screen.
    if (p.desktops.addVerdict === 'license') return fail(`LICENSE_REQUIRED: more than ${FREE_DESKTOP_CAP} desktops takes a license; the person can buy one in the Wallet`);
    const id = p.desktops.createNew(name);
    if (!id) return fail('DESKTOP_LIMIT: every desktop is used; the person removes one first');
    return done({ id, name, switched: true });
  },

  renameDesktop: (a, p) => {
    const d = findDesktop(p.desktops.desktops, str(a.desktop));
    if (!d.ok) return fail(d.error);
    const name = str(a.name).trim();
    if (!name) return fail('BAD_NAME: a desktop needs a name');
    if (fold(d.value.name) !== fold(name) && desktopNameTaken(p.desktops.desktops, name)) return fail(`NAME_TAKEN: a desktop is already named "${name}"`);
    p.desktops.rename(d.value.id, name);
    return done({ id: d.value.id, name });
  },
};

const fold = (s: string) => s.trim().toLowerCase();

/** The pictures a photo or a sticker may be: what the plane can draw. */
const IMAGE_FILE = /\.(png|jpe?g|webp|gif|avif)$/i;
const ABSOLUTE = /^([a-zA-Z]:[\/]|\/)/;

function validTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    // An unknown zone throws RangeError: that IS the answer, nothing to log.
    return false;
  }
}

/** What the screen shows, in world px; null when the canvas is not measured. */
function viewRect(): Rect | null {
  const view = getCanvasViewport();
  const zoom = getCanvasZoom();
  const pan = getCanvasPan();
  if (!view.w || !view.h || !(zoom > 0)) return null;
  return { x: -pan.x / zoom, y: -pan.y / zoom, w: view.w / zoom, h: view.h / zoom };
}

/** Everything a new item must not land on: the open windows and the decor already there. */
function obstacles(p: BoardAgentProps): Rect[] {
  const o = readOrnaments();
  return [
    ...p.widgets.filter(w => w.visible).map(w => ({ x: w.x, y: w.y, w: w.w, h: w.h })),
    ...o.links.map(l => ({ x: l.x, y: l.y, w: LINK_SPAWN_W * l.scale, h: LINK_SPAWN_H * l.scale })),
    ...o.tzClocks.map(c => ({ x: c.x, y: c.y, w: TZ_CLOCK_SPAWN_W * c.scale, h: TZ_CLOCK_SPAWN_H * c.scale })),
    ...[...o.photos, ...o.stickers].map(i => ({ x: i.x, y: i.y, w: i.w, h: i.w })),
  ];
}

/**
 * The CENTRE to hand the store for a new item so it lands on a free spot of
 * the view. 🪤 The store staggers each new item by (count % 6) × 26 px from the
 * point it is given; that offset is taken back here, or the item would slide
 * off its free spot onto a window. A test reads the stored position back.
 */
function landing(p: BoardAgentProps, w: number, h: number, count: number): { x: number; y: number } | undefined {
  const view = viewRect();
  if (!view) return undefined;
  const spot = freeSpot(view, obstacles(p), w, h);
  if (!spot) return undefined;
  const k = (count % 6) * 26;
  return { x: spot.x + w / 2 - k, y: spot.y + h / 2 - k };
}

/** The decor of the desktop on screen, one line per item, with its id. */
function decorList() {
  const o = readOrnaments();
  return {
    links: o.links.map(l => ({ id: l.id, label: l.label, url: l.url, locked: l.locked })),
    photos: o.photos.map(p => ({ id: p.id, path: p.path, locked: p.locked })),
    stickers: o.stickers.map(p => ({ id: p.id, path: p.path, locked: p.locked })),
    clocks: o.tzClocks.map(c => ({ id: c.id, timezone: c.tz, label: c.label, locked: c.locked })),
    caps: ITEM_CAPS,
  };
}

/**
 * The decor of the plane (doc 119): the same store calls as the right-click
 * menu and the decor panel, on the desktop on screen. A frozen item is never
 * removed: the freeze IS the guarantee (useOrnaments).
 */
export const DECOR_HANDLERS: Record<string, Handler> = {
  decor: () => done(decorList()),

  addLink: (a, p) => {
    const url = normalizeLinkUrl(str(a.url));
    if (!url) return fail(`BAD_URL: "${str(a.url)}" is not a web address`);
    const id = addLinkItem(url, str(a.label), a.browser === 'capture' ? 'capture' : 'os', landing(p, LINK_SPAWN_W, LINK_SPAWN_H, readOrnaments().links.length));
    if (!id) return fail(`DECOR_FULL: the desktop already holds ${ITEM_CAPS.links} shortcuts`);
    return done({ id, url });
  },

  addImage: (a, p) => {
    const path = str(a.path).trim();
    const kind = a.kind === 'photo' ? 'photos' : 'stickers';
    if (!ABSOLUTE.test(path) || !IMAGE_FILE.test(path)) return fail('BAD_PATH: path must be the absolute path of a .png, .jpg, .webp, .gif or .avif file');
    const before = new Set(readOrnaments()[kind].map(it => it.id));
    const side = kind === 'photos' ? PHOTO_DEFAULT_W : STICKER_DEFAULT_W;
    if (!addImageItem(kind, path, landing(p, side, side, before.size))) return fail(`DECOR_FULL: the desktop already holds ${ITEM_CAPS[kind]} ${kind}`);
    // The new item is the one that was not there: never « the last one », an ordering assumption.
    const added = readOrnaments()[kind].find(it => !before.has(it.id));
    return done({ id: added?.id ?? null, kind: a.kind === 'photo' ? 'photo' : 'sticker', path });
  },

  addClock: (a, p) => {
    const tz = str(a.timezone).trim();
    if (!validTimeZone(tz)) return fail(`BAD_TIMEZONE: "${tz}" is not a time zone (e.g. Europe/Paris, America/New_York)`);
    const at = landing(p, TZ_CLOCK_SPAWN_W, TZ_CLOCK_SPAWN_H, readOrnaments().tzClocks.length);
    if (!addTzClock(tz, str(a.label) || tz.slice(tz.lastIndexOf('/') + 1).replace(/_/g, ' '), at)) return fail(`DECOR_FULL: the desktop already holds ${ITEM_CAPS.tzClocks} clocks`);
    return done({ timezone: tz });
  },

  removeDecor: (a) => {
    const id = str(a.id);
    const o = readOrnaments();
    const kinds: ItemKind[] = ['links', 'photos', 'stickers', 'tzClocks'];
    for (const kind of kinds) {
      const item = (o[kind] as Array<{ id: string; locked?: boolean }>).find(it => it.id === id);
      if (!item) continue;
      if (item.locked) return fail('LOCKED: the person froze this item; it stays until they unfreeze it');
      removeOrnamentItem(kind, id);
      return done({ id, removed: true });
    }
    return fail(`NOT_FOUND: no decor item "${id}" on this desktop; call decor for the ids`);
  },
};


// The decor rides the same door as the windows and desktops.
Object.assign(BOARD_HANDLERS, DECOR_HANDLERS);
