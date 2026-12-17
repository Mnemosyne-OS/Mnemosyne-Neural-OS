// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * desktopModel — the pure half of the canvas desktops ("bureaux").
 *
 * A DESKTOP is a whole world: its own set of windows, its own camera, its own
 * decor. Switching to another one puts every window of the current world away
 * and brings the other's out — the windows of an inactive desktop are not
 * hidden, they are simply not in the render tree, which is what makes four
 * desktops cost what one costs.
 *
 * 🚨 Window ids are unique WITHIN a desktop, never across them. Two desktops
 * may each own a `notes`, because only one desktop is ever rendered. That is
 * where "opening a window already open elsewhere gives you a new one here"
 * comes from — it falls out of the model instead of being coded.
 *
 * 🪤 The corollary is that two desktops CANNOT be merged: a heir receiving a
 * `notes` it already owns would hold two records under one React key. So
 * deleting a desktop closes its windows (and the confirmation says so) rather
 * than moving them somewhere they cannot land.
 *
 * Everything here is pure: no React, no localStorage, no IPC — the switching
 * machinery lives in useDesktops, the file I/O in useLayoutPersistence.
 *
 * @module components/canvas/desktops/desktopModel
 */
import type { PersistedWidget } from '../../../hooks/useLayoutPersistence';
import type { OrnamentsPrefs } from '../ornaments/useOrnaments';

/**
 * How many worlds one screen may hold. Not a technical limit — a pager nobody
 * can count at a glance is a menu, and the switcher is meant to be read, not
 * browsed.
 */
export const DESKTOP_CAP = 9;

/**
 * How many desktops can be CREATED without a license. Above it the add
 * button stays and opens the license wall instead of a new world.
 *
 * 🚨 It limits creation, never what is already there: an install that held
 * five desktops before the cap keeps its five, and none is removed.
 *
 * ⚠️ A UI gate only. Desktops live in the layout file, which `layout:save`
 * takes as a free payload, so main has nothing to re-check. Accepted: a
 * desktop is not a billed resource.
 */
export const FREE_DESKTOP_CAP = 3;

/** Longest desktop name kept; the rest is dropped, never rendered clipped. */
export const NAME_MAX = 24;

/** Version stamped in the layout file when it carries desktops. */
export const DESKTOPS_VERSION = 2;

/** What a desktop looks like at a given moment — everything a switch swaps. */
export interface DesktopSnapshot {
  widgets: PersistedWidget[];
  pan: { x: number; y: number };
  zoom: number;
  /**
   * The canvas decor (clock, weather, photos, stickers).
   *
   * `null` means "this desktop has no decor of its own yet" — it adopts
   * whatever is currently on the plane instead of wiping it. That is what the
   * one migrated desktop carries, so upgrading never costs anybody their
   * stickers. A NEW desktop carries an empty decor, because a new desktop is
   * empty.
   */
  ornaments: OrnamentsPrefs | null;
}

export interface Desktop extends DesktopSnapshot {
  id: string;
  /** User label. Empty = never named; the UI shows its number instead. */
  name: string;
  /**
   * The project this desktop answers for, as a key from `desktopProject`.
   *
   * Tony, 2026-09-11: « un dashboard un projet ». An agent's card routes here
   * on this value and NEVER on `name` — a path and a label a human typed have
   * nothing in common as strings, and guessing between them is how a card lands
   * on the wrong project with nothing on screen to say why.
   *
   * 🎭 Absent means NEVER BOUND, which is a state of its own: such a desktop
   * routes nothing, and that is what makes a card ask instead of landing
   * somewhere arbitrary. It is learned from the first card put on the desktop.
   */
  project?: string | null;
  /**
   * Whether this desktop draws the agent cards no desktop answers for.
   *
   * 🎭 Absent = nobody decided, and the answer is then YES
   * (`showsUnroutedCards` in `desktopProject`): this is an opt-OUT, so only an
   * explicit `false` hides anything, and it outlives any later binding.
   *
   * Additive: a build that predates the field ignores it, and a file that
   * predates it reads back as absent — so no version bump.
   */
  showsUnrouted?: boolean | null;
}

/** The two fields the layout file gains. */
export interface DesktopsExtras {
  desktopsVersion: number;
  desktops: Desktop[];
  activeDesktopId: string;
}

// ── Guards ───────────────────────────────────────────────────────────────────

/** A finite number, or the fallback. `Number(null)` is 0 — never that. */
function num(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

/** Trim, cap, and keep the empty string meaningful ("no name", not "unnamed"). */
export function normalizeName(v: unknown): string {
  return str(v).trim().slice(0, NAME_MAX);
}

/** A fresh id. Time-based like the chat windows', so ordering is readable. */
export function newDesktopId(): string {
  return `desk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

// ── Building ─────────────────────────────────────────────────────────────────

/**
 * The window rows a BRAND NEW desktop starts with: the catalogue's default
 * geometry, every one of them closed.
 *
 * 🚨 Not `INITIAL_WIDGETS` verbatim — a row there may ship open (the to-do
 * window did until 2026-10-29), and a new desktop that opens with a window in
 * it is not a new desktop. The rows
 * are kept (closed) so that opening one from the dock later lands at the size
 * the widget was designed for instead of a 340×440 default it fights.
 */
export function emptyDesktopWidgets(initial: readonly PersistedWidget[]): PersistedWidget[] {
  return initial.map(w => ({ ...w, visible: false }));
}

/** A new, empty world: nothing open, camera at the origin, bare plane. */
export function createDesktop(
  name: string,
  initial: readonly PersistedWidget[],
  emptyOrnaments: OrnamentsPrefs,
  id: string = newDesktopId(),
): Desktop {
  return {
    id,
    name: normalizeName(name),
    widgets: emptyDesktopWidgets(initial),
    pan: { x: 0, y: 0 },
    zoom: 1,
    ornaments: emptyOrnaments,
  };
}

// ── Reading what was saved ───────────────────────────────────────────────────

/** One stored desktop, read defensively. Returns null if it has no identity. */
function parseDesktop(raw: unknown): Desktop | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = str(r.id).trim();
  if (!id) return null;
  const pan = (r.pan ?? {}) as Record<string, unknown>;
  const ornaments = r.ornaments && typeof r.ornaments === 'object'
    ? (r.ornaments as OrnamentsPrefs)
    : null;
  // 🎭 Read back as ABSENT when it is not a usable string. A file written
  // before this field existed and a file whose binding was cleared must BOTH
  // come back as "never bound", never as an empty-string project that nothing
  // can match and nothing can explain.
  const project = typeof r.project === 'string' && r.project.trim() ? r.project.trim() : null;
  // 🎭 Same three states, and the same reason: only a real boolean is an answer.
  // `Boolean(undefined)` is false, and false here MEANS "the human hid them" —
  // so coercing would silently put every desktop written before this field
  // existed into a decision nobody made.
  const showsUnrouted = typeof r.showsUnrouted === 'boolean' ? r.showsUnrouted : null;
  return {
    id,
    name: normalizeName(r.name),
    project,
    showsUnrouted,
    widgets: Array.isArray(r.widgets) ? (r.widgets as PersistedWidget[]) : [],
    pan: { x: num(pan.x, 0), y: num(pan.y, 0) },
    zoom: num(r.zoom, 1),
    ornaments,
  };
}

/**
 * Reads the desktops out of a saved layout file.
 *
 * Three shapes reach this function:
 *   - v2, the file this feature writes: a `desktops` array + an active id;
 *   - v1, every file written before it: a flat `widgets`/`pan`/`zoom`, which
 *     becomes ONE desktop carrying exactly what the user had — the upgrade is
 *     invisible, nobody loses a layout;
 *   - anything else (absent, corrupted, empty): null, and the caller keeps the
 *     canvas it already has rather than replacing it with a fabricated world.
 */
export function parseDesktops(saved: unknown): { desktops: Desktop[]; activeId: string } | null {
  if (!saved || typeof saved !== 'object') return null;
  const s = saved as Record<string, unknown>;

  if (Array.isArray(s.desktops) && s.desktops.length > 0) {
    const seen = new Set<string>();
    const desktops: Desktop[] = [];
    for (const raw of s.desktops) {
      if (desktops.length >= DESKTOP_CAP) break;
      const d = parseDesktop(raw);
      // A duplicated id would give the switcher two chips that are the same
      // world; the first one wins and the second is dropped.
      if (!d || seen.has(d.id)) continue;
      seen.add(d.id);
      desktops.push(d);
    }
    const first = desktops[0];
    if (!first) return null;
    const wanted = str(s.activeDesktopId);
    const activeId = desktops.some(d => d.id === wanted) ? wanted : first.id;
    return { desktops, activeId };
  }

  // v1 — one world, the one that was there before desktops existed.
  if (Array.isArray(s.widgets) && s.widgets.length > 0) {
    const pan = (s.pan ?? {}) as Record<string, unknown>;
    return {
      desktops: [{
        id: 'main',
        name: '',
        widgets: s.widgets as PersistedWidget[],
        pan: { x: num(pan.x, 0), y: num(pan.y, 0) },
        zoom: num(s.zoom, 1),
        // null on purpose: the decor on the plane right now is this desktop's.
        ornaments: null,
      }],
      activeId: 'main',
    };
  }

  return null;
}

/**
 * The fields the layout file gains, with the active desktop refreshed from what
 * is live on the canvas.
 *
 * 🪤 The active desktop's widgets are ALSO written at the top level of the file
 * by useLayoutPersistence (that is its job, and it predates this feature). The
 * duplication is deliberate: a build that does not know about desktops reads
 * the top level and opens the desktop the user was on, instead of booting to an
 * empty canvas. A downgrade costs the other desktops, never the current one.
 */
export function serializeDesktops(desktops: Desktop[], activeId: string): DesktopsExtras {
  return { desktopsVersion: DESKTOPS_VERSION, desktops, activeDesktopId: activeId };
}

// ── Editing the list ─────────────────────────────────────────────────────────

/** Writes a snapshot over the active desktop, leaving the others alone. */
export function replaceActive(
  desktops: Desktop[],
  activeId: string,
  snapshot: DesktopSnapshot,
): Desktop[] {
  return desktops.map(d => (d.id === activeId ? { ...d, ...snapshot } : d));
}

/** What a press on « new desktop » gets (addDesktopVerdict). */
export type AddVerdict = 'ok' | 'license' | 'full';

/**
 * What a press on « new desktop » gets: a new world, the license wall, or
 * nothing (the pager is full whatever the license).
 *
 * `licensed` is useLicensed's answer: `null` (not known yet, or a wallet
 * nobody could check) never locks, the same reading as every other padlock.
 */
export function addDesktopVerdict(desktops: Desktop[], licensed: boolean | null = true): AddVerdict {
  if (desktops.length >= DESKTOP_CAP) return 'full';
  if (licensed === false && desktops.length >= FREE_DESKTOP_CAP) return 'license';
  return 'ok';
}

/**
 * Why a create refused, for the callers that report it (the Hub's Dev tile, the
 * dock's board menu). `license` = the wall is up and speaks; anything else the
 * caller says as « full ». Never `full` under the wall: two messages that
 * contradict each other (doc 95 §12).
 */
export function createRefusal(verdict: AddVerdict): 'license' | 'full' {
  return verdict === 'license' ? 'license' : 'full';
}

/**
 * Removes a desktop.
 *
 * The last one cannot go: a canvas with no desktop has nowhere to put a window,
 * and an empty switcher is a dead control. Returns the list unchanged, and the
 * caller's `removed` flag says nothing happened.
 */
export function removeDesktop(
  desktops: Desktop[],
  id: string,
): { desktops: Desktop[]; removed: boolean; nextActiveId: string } {
  const index = desktops.findIndex(d => d.id === id);
  if (index < 0 || desktops.length <= 1) {
    return { desktops, removed: false, nextActiveId: id };
  }
  const next = desktops.filter(d => d.id !== id);
  // The neighbour on the left, or the first one — where the eye already is.
  // `next` cannot be empty: the guard above kept the last desktop.
  const heir = next[Math.max(0, index - 1)] ?? next[0];
  return { desktops: next, removed: true, nextActiveId: heir?.id ?? id };
}

/** How many windows a desktop currently has OPEN — what deleting it closes. */
export function openWindowCount(desktop: Desktop): number {
  return desktop.widgets.filter(w => w.visible).length;
}

/** True for a window that belongs to this cartridge. */
function isCartridgeWindow(w: PersistedWidget, pluginId: string): boolean {
  return !!w.isPlugin && w.pluginId === pluginId;
}

/**
 * Close a cartridge's windows on every desktop the human is NOT looking at.
 *
 * A cartridge that was uninstalled must not come back when its desktop is
 * entered: its window would open on files that are gone and ask the bridge
 * for an id main no longer knows. The window on the ACTIVE desktop is the
 * canvas's to close (it is live there, and this record is only refreshed from
 * it on the next capture), so that one is left alone here.
 *
 * Closed = `visible: false`, the same as the close button: the record stays,
 * and launching the cartridge again after a reinstall reopens it in place with
 * a fresh entrypoint. The SAME array comes back when nothing was open, so the
 * caller can skip the write and the dirty flag.
 */
export function closeCartridgeElsewhere(
  desktops: Desktop[],
  activeId: string,
  pluginId: string,
): { desktops: Desktop[]; closed: number } {
  const out = takeCartridgeElsewhere(desktops, activeId, pluginId);
  return { desktops: out.desktops, closed: out.taken.length };
}

/**
 * Bring a cartridge to the desktop the human is looking at: its windows open
 * on every OTHER desktop close there, and their records come back so the
 * launch here can keep their sizes.
 *
 * Field, 2026-10-26: MnemoBudget relaunched from the Hub on one desktop
 * reopened on the desktop that held its closed record, where nothing is
 * rendered — the Hub's button read as dead, and the agent door said the app
 * was closed. A launch means « here, where I am »: one app, one place.
 *
 * Same contract as `closeCartridgeElsewhere` (which is this with the count):
 * closed = `visible: false`, the active desktop untouched, the SAME array
 * back when nothing was open elsewhere.
 */
export function takeCartridgeElsewhere(
  desktops: Desktop[],
  activeId: string,
  pluginId: string,
): { desktops: Desktop[]; taken: PersistedWidget[] } {
  const taken: PersistedWidget[] = [];
  const next = desktops.map((d) => {
    if (d.id === activeId) return d;
    if (!d.widgets.some((w) => w.visible && isCartridgeWindow(w, pluginId))) return d;
    return {
      ...d,
      widgets: d.widgets.map((w) => {
        if (!w.visible || !isCartridgeWindow(w, pluginId)) return w;
        taken.push(w);
        return { ...w, visible: false };
      }),
    };
  });
  return taken.length > 0 ? { desktops: next, taken } : { desktops, taken };
}

export function renameDesktop(desktops: Desktop[], id: string, name: string): Desktop[] {
  return desktops.map(d => (d.id === id ? { ...d, name: normalizeName(name) } : d));
}

/**
 * The desktop one step away, wrapping around — the pager keys never dead-end.
 * Returns the current id when there is nowhere else to go.
 */
export function neighbourDesktopId(desktops: Desktop[], activeId: string, step: 1 | -1): string {
  if (desktops.length < 2) return activeId;
  const i = desktops.findIndex(d => d.id === activeId);
  const n = desktops.length;
  // A ghost active id (a desktop deleted in another window) lands on the first
  // rather than nowhere — the pager must never be a key that does nothing.
  const target = i < 0 ? desktops[0] : desktops[(i + step + n) % n];
  return target?.id ?? activeId;
}

/**
 * A desktop's windows, plus any catalogue row it does not know about yet —
 * added CLOSED.
 *
 * The rows matter: a widget that shipped after this desktop was last saved has
 * no geometry here, and opening it from the dock would land it at a default
 * size it fights. But a switch must never OPEN a window: the catalogue's
 * to-do row is visible by default, and inheriting that would make every switch
 * pop a window nobody asked for.
 */
export function mergeCatalogueRows(
  widgets: readonly PersistedWidget[],
  initial: readonly PersistedWidget[],
): PersistedWidget[] {
  const known = new Set(widgets.map(w => w.id));
  const missing = initial.filter(w => !known.has(w.id)).map(w => ({ ...w, visible: false }));
  return [...widgets, ...missing];
}

/**
 * The highest z-index in a desktop — what the shared z counter must be reseeded
 * to when that desktop takes over.
 *
 * 🪤 The counter is module state in canvasZOrder, shared by every world. Left
 * alone across a switch it keeps climbing from the OTHER desktop's top, and
 * enough switches walk it into the shell's ceiling.
 */
export function topZ(widgets: readonly PersistedWidget[]): number {
  return widgets.reduce((max, w) => (w.zIndex > max ? w.zIndex : max), 0);
}
