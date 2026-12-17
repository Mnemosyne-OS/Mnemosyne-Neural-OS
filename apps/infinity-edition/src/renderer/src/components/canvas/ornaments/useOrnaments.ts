// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useOrnaments.ts — state store for the canvas ornaments (clock, weather,
 * timezone clocks, photo frames, stickers).
 *
 * An ornament is a light, chromeless chip PINNED TO THE CANVAS PLANE: it has a
 * world position, pans with the canvas when unlocked, and is managed from
 * Settings → Appearance → Canvas. It is not a widget — no shell, no z-order,
 * no layout persistence: its whole state lives here, in localStorage under
 * 'mnemo_canvas_ornaments', synced across hook instances with the same
 * storage-event + custom-event pattern as usePerfMode.
 *
 * Two families:
 *  - fixed ornaments (clock, weather): one instance each, toggled on/off;
 *  - collections (tzClocks, photos, stickers, links): user-added items, presence
 *    in the list IS the toggle. Only the file PATH of an image is stored here —
 *    pixels are read at render time (localStorage quota is no place for JPEGs).
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import { ensureVisiblePosition } from '../canvasPan';
import {
  normalizeLinkUrl, normalizeLinkLabel, normalizeLinkTarget, normalizeLinkView,
  normalizeCadenceMs, normalizeStamp, type LinkTarget, type LinkView,
} from './linkOrnamentModel';

/**
 * Geometry every ornament carries, image or text chip: where it sits, how big
 * it is drawn, how it is tilted, and whether it is frozen. `scale` is a
 * multiplier rather than a width — a clock has no width to set, it has a size
 * it is drawn at.
 */
export interface ChipGeometry {
  scale: number;
  rot: number;
  locked: boolean;
}

export interface OrnamentState extends ChipGeometry {
  on: boolean;
  x: number;
  y: number;
}

export const CHIP_MIN_SCALE = 0.4;
export const CHIP_MAX_SCALE = 4;

export function clampScale(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 1;
  return Math.max(CHIP_MIN_SCALE, Math.min(CHIP_MAX_SCALE, v));
}

/** A user-added clock pinned to another IANA time zone. */
export interface TzClockItem extends ChipGeometry {
  id: string;
  tz: string;
  label: string;
  x: number;
  y: number;
}

/**
 * A user-added image (photo frame or sticker); `w` is the display width in
 * world px, `rot` its tilt in degrees, `locked` its freeze flag — a locked item
 * cannot be dragged, resized or rotated (every mutator below refuses it, so a
 * stale UI can never move it behind the user's back).
 *
 * `tint` is an optional flat colour painted THROUGH the image's alpha (a black
 * lettering sticker on a dark canvas is invisible otherwise). It is appearance,
 * not geometry: the freeze does not block it — it is only reachable from the
 * deliberate right-click menu, and null puts the real pixels back.
 *
 * `origPath` is set when a background removal repoints `path` at the cut PNG:
 * it remembers the file the item showed BEFORE, so "restore background" is one
 * click and the cut is never a one-way door (same contract as the tint's null).
 * The original file itself is never touched on disk.
 */
export interface ImageItem {
  id: string;
  path: string;
  x: number;
  y: number;
  w: number;
  rot: number;
  locked: boolean;
  tint: string | null;
  origPath: string | null;
  /**
   * Mirrored across the vertical / horizontal axis. Two booleans and not a
   * negative scale, because the flip has to survive a resize: `w` is the
   * DISPLAY width and a signed one would fight every clamp it goes through.
   *
   * Orientation is geometry, like `rot` — a frozen item refuses both, where it
   * still accepts the tint and the background cut (appearance).
   */
  flipX: boolean;
  flipY: boolean;
}

/**
 * A shortcut to somewhere outside the app, pinned to the plane (doc 119).
 *
 * `url` is always a normalized absolute address — `normalizeLinkUrl` is the only
 * door in, so no reader has to wonder whether the scheme is there. `label` MAY
 * be empty: the chip then shows the host, and never a fabricated name.
 *
 * `target` says which browser opens it, and it is a per-link choice rather than
 * a setting: the browser you are signed into and the one that can capture a
 * page into memory are two different answers, and the right one depends on the
 * site, not on the person.
 */
export interface LinkItem extends ChipGeometry {
  id: string;
  url: string;
  label: string;
  target: LinkTarget;
  /**
   * A picture for the badge. Only the PATH, like every other image ornament —
   * pixels are read at render time (localStorage quota is no place for PNGs).
   * null = the derived monogram, which is a complete answer and not a fallback.
   */
  iconPath: string | null;
  /**
   * The file the icon showed BEFORE a background cut repointed `iconPath` at the
   * cut PNG. It makes "put the background back" one click, so the cut is never a
   * one-way door — the same contract as ImageItem.origPath, and the original
   * file on disk is never touched.
   */
  iconOrigPath: string | null;
  /** How much of itself the chip shows. See LinkView. */
  view: LinkView;
  /**
   * A declared rhythm, in ms, or null. DECLARED — never deduced from the click
   * history: guessing someone's posting cadence and then reminding them of it
   * is the machine making up a rule and then enforcing it.
   */
  cadenceMs: number | null;
  /**
   * When the chip was last CLICKED, not when a page last opened. That is the
   * fact we can measure: the browser is another process and never reports back
   * (see linkOpen, where even a success can be an unknown). Calling it "last
   * opened" would be one word of invention.
   */
  lastClickAt: number | null;
  x: number;
  y: number;
}

/** How every clock on the plane is drawn — one choice, all of them. */
export type ClockStyle = 'digital' | 'analog';

export interface OrnamentsPrefs {
  clock: OrnamentState;
  /** Applies to the local clock AND the world clocks: a plane with a dial and
   *  a digital readout side by side looks like a bug, not a choice. */
  clockStyle: ClockStyle;
  weather: OrnamentState & { city: string };
  tzClocks: TzClockItem[];
  photos: ImageItem[];
  stickers: ImageItem[];
  links: LinkItem[];
  /** Folders declared as sticker libraries — PATHS only, scanned by main. */
  stickerFolders: string[];
}

export type OrnamentId = 'clock' | 'weather';
export type ItemKind = 'tzClocks' | 'photos' | 'stickers' | 'links';
export type ImageKind = 'photos' | 'stickers';

const LS_KEY = 'mnemo_canvas_ornaments';
/**
 * Fired on every decor write.
 *
 * EXPORTED because the canvas has to hear it: the layout file is what a boot
 * restores the decor FROM, and it is only written when something marks it dirty
 * (doc 119 §13). A mirrored literal in the other file would be a silent
 * breakage — the cockpit's needed a test to pin it; this one needs no test
 * because there is only one copy.
 */
export const ORNAMENTS_CHANGE_EVENT = 'mnemo:ornaments-changed';
const CHANGE_EVENT = ORNAMENTS_CHANGE_EVENT;

/** Hard caps so a runaway loop can never flood the plane (and localStorage). */
export const ITEM_CAPS: Record<ItemKind, number> = { tzClocks: 12, photos: 30, stickers: 30, links: 24 };

/** How many folders may be declared as sticker libraries at once. */
export const STICKER_FOLDER_CAP = 4;

/** The box a NEW link chip is centered on. Not a stored size — a link chip is
 *  sized by `scale` like every text chip; these are only for the landing spot. */
export const LINK_SPAWN_W = 150;
export const LINK_SPAWN_H = 44;

export const PHOTO_DEFAULT_W = 220;
export const STICKER_DEFAULT_W = 120;
export const ITEM_MIN_W = 48;
export const ITEM_MAX_W = 800;

const FLAT: ChipGeometry = { scale: 1, rot: 0, locked: false };

const DEFAULTS: OrnamentsPrefs = {
  clock: { on: false, x: 24, y: 20, ...FLAT },
  clockStyle: 'digital',
  weather: { on: false, x: 24, y: 116, city: '', ...FLAT },
  tzClocks: [],
  photos: [],
  stickers: [],
  links: [],
  stickerFolders: [],
};

function num(v: unknown, fallback: number): number {
  // Strict: a corrupted "x" must fall back, never become NaN and park the
  // ornament nowhere.
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

export function clampItemWidth(w: number, fallback: number): number {
  if (typeof w !== 'number' || !Number.isFinite(w)) return fallback;
  return Math.max(ITEM_MIN_W, Math.min(ITEM_MAX_W, w));
}

/**
 * A stored tint lands in a CSS colour slot, so only a literal hex is accepted —
 * anything else (a `url(...)`, a var(), a half-typed string) is NO tint, never
 * a style fragment we hand to the DOM unchecked.
 */
export function normalizeTint(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const hex = v.trim();
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex) ? hex.toLowerCase() : null;
}

/**
 * Fold any angle into [0, 360). A corrupted value is 0 (upright) — never NaN,
 * which CSS drops silently and would leave the item at its previous tilt with
 * the store saying something else.
 */
export function normalizeRotation(deg: unknown): number {
  if (typeof deg !== 'number' || !Number.isFinite(deg)) return 0;
  const r = deg % 360;
  return r < 0 ? r + 360 : r;
}

/** Parse one stored collection; corrupted entries are dropped, never NaN'd. */
function parseItems<T>(v: unknown, cap: number, parse: (raw: Record<string, unknown>) => T | null): T[] {
  if (!Array.isArray(v)) return [];
  const out: T[] = [];
  for (const raw of v) {
    if (out.length >= cap) break;
    if (!raw || typeof raw !== 'object') continue;
    const item = parse(raw as Record<string, unknown>);
    if (item) out.push(item);
  }
  return out;
}

/** The three geometry fields, read defensively — a corrupted one is the flat
 *  default, never a NaN transform that CSS drops in silence. */
function parseGeometry(raw: Record<string, unknown>): ChipGeometry {
  return {
    scale: clampScale(raw.scale),
    rot: normalizeRotation(raw.rot),
    locked: raw.locked === true,
  };
}

/** Stored folder list: strings only, trimmed, de-duplicated, capped. */
function parseFolders(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const raw of v) {
    if (out.length >= STICKER_FOLDER_CAP) break;
    const path = str(raw).trim();
    if (path && !out.includes(path)) out.push(path);
  }
  return out;
}

/**
 * A fresh copy of the module's DEFAULTS — never the object itself.
 *
 * 🚨 `DEFAULTS` is module state. Handing it out means every caller holds the
 * SAME clock, the SAME weather and the SAME arrays, so one mutation anywhere
 * rewrites the defaults for the rest of the session and for every desktop
 * created after it. `emptyOrnamentsPrefs` below has said exactly that in its
 * own comment since it was written — while `readOrnaments` returned the shared
 * object anyway, on both its no-value and its unreadable path, which are
 * precisely the two a fresh install takes.
 *
 * 🪴 A separate function on purpose, not an accident of layering:
 * `emptyOrnamentsPrefs` reads `readOrnaments()` for the sticker folders, so
 * making `readOrnaments` return IT would recurse forever the first time the app
 * runs with nothing stored.
 */
function freshDefaults(): OrnamentsPrefs {
  return {
    ...DEFAULTS,
    clock: { ...DEFAULTS.clock },
    weather: { ...DEFAULTS.weather },
    tzClocks: [],
    photos: [],
    stickers: [],
    links: [],
    stickerFolders: [],
  };
}

/**
 * A bare plane: no clock, no weather, no photo, no sticker.
 *
 * A fresh copy every call — see {@link freshDefaults} for why that matters.
 */
export function emptyOrnamentsPrefs(): OrnamentsPrefs {
  return {
    ...freshDefaults(),
    // Declared sticker libraries are a MACHINE setting, not decor: they are
    // folders the user pointed at once, and re-picking them on every new
    // desktop would be a chore, not a fresh start.
    stickerFolders: readOrnaments().stickerFolders,
  };
}

/**
 * Swaps the whole decor at once — what a desktop switch does to the plane.
 *
 * Goes through the same parse as a read from disk, so a desktop record written
 * by an older build (or hand-edited) cannot install a malformed ornament: the
 * caps, the clamps and the tint guard all still apply.
 */
export function replaceOrnaments(prefs: OrnamentsPrefs): void {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(prefs));
  } catch (err) {
    // A private window or a full quota: the read-back below still applies the
    // decor to this session, only its memory across a restart is lost.
    console.warn('[ornaments] could not persist a replaced decor:', err);
  }
  // Re-read through the parser, then write the CLEANED result back, so the
  // store never holds something the readers would have to defend against.
  write(readOrnaments());
}

/**
 * Whether a decor shows NOTHING on the plane: no clock, no weather, no photo,
 * no sticker, no world clock, no shortcut. `stickerFolders` does not count — a declared
 * library is a setting, not something drawn (see {@link emptyOrnamentsPrefs}).
 *
 * Exists for the one caller that must never let a bare decor overwrite a
 * populated one on its own say-so: a boot that captured this shape before
 * localStorage had a real answer — or a shared layout file inherited from a
 * profile that never had any decor — would otherwise erase a clock, a photo,
 * a sticker the person can see on screen right now (see useDesktops'
 * `restoreFromSaved`). A DELIBERATE switch to an empty desktop is not this
 * caller and must keep working exactly as before.
 *
 * Defensive on every field, deliberately: its one caller reads a `Desktop`
 * record straight out of `desktopModel`'s `parseDesktops`, which only checks
 * `ornaments` is AN object before casting it to this type — a hand-edited
 * file, or one written by an older shape of this feature, can hand this a
 * value that is missing fields entirely. A crash here would take the whole
 * restore down with it, which is the exact failure this function exists to
 * prevent one step earlier.
 */
export function isBareOrnaments(prefs: OrnamentsPrefs): boolean {
  return prefs?.clock?.on !== true && prefs?.weather?.on !== true
    && !prefs?.tzClocks?.length && !prefs?.photos?.length && !prefs?.stickers?.length
    && !prefs?.links?.length;
}

export function readOrnaments(): OrnamentsPrefs {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return freshDefaults();
    const p = JSON.parse(raw) as Partial<Record<keyof OrnamentsPrefs, unknown>>;
    const clock = (p.clock ?? {}) as Record<string, unknown>;
    const weather = (p.weather ?? {}) as Record<string, unknown>;
    return {
      clock: {
        on: clock.on === true,
        x: num(clock.x, DEFAULTS.clock.x),
        y: num(clock.y, DEFAULTS.clock.y),
        ...parseGeometry(clock),
      },
      clockStyle: p.clockStyle === 'analog' ? 'analog' : 'digital',
      weather: {
        on: weather.on === true,
        x: num(weather.x, DEFAULTS.weather.x),
        y: num(weather.y, DEFAULTS.weather.y),
        city: str(weather.city),
        ...parseGeometry(weather),
      },
      tzClocks: parseItems(p.tzClocks, ITEM_CAPS.tzClocks, raw => {
        const id = str(raw.id);
        const tz = str(raw.tz);
        if (!id || !tz) return null;
        return {
          id, tz, label: str(raw.label), x: num(raw.x, 24), y: num(raw.y, 220),
          ...parseGeometry(raw),
        };
      }),
      photos: parseItems(p.photos, ITEM_CAPS.photos, raw => {
        const id = str(raw.id);
        const path = str(raw.path);
        if (!id || !path) return null;
        return {
          id, path, x: num(raw.x, 24), y: num(raw.y, 220),
          w: clampItemWidth(raw.w as number, PHOTO_DEFAULT_W),
          rot: normalizeRotation(raw.rot), locked: raw.locked === true,
          tint: normalizeTint(raw.tint),
          origPath: str(raw.origPath) || null,
          flipX: raw.flipX === true, flipY: raw.flipY === true,
        };
      }),
      stickerFolders: parseFolders(p.stickerFolders),
      // Re-normalized on every read, not trusted: a hand-edited store (or one
      // written by a build whose allowlist was wider) must not be able to park
      // a `file:` or a `javascript:` URL on the plane behind a friendly label.
      // An entry that does not survive normalization is DROPPED, never repaired.
      links: parseItems(p.links, ITEM_CAPS.links, raw => {
        const id = str(raw.id);
        const url = normalizeLinkUrl(raw.url);
        if (!id || !url) return null;
        return {
          id,
          url,
          label: normalizeLinkLabel(raw.label),
          target: normalizeLinkTarget(raw.target),
          iconPath: normalizeIconPath(raw.iconPath),
          iconOrigPath: normalizeIconPath(raw.iconOrigPath),
          view: normalizeLinkView(raw.view),
          cadenceMs: normalizeCadenceMs(raw.cadenceMs),
          lastClickAt: normalizeStamp(raw.lastClickAt),
          x: num(raw.x, 24), y: num(raw.y, 220),
          ...parseGeometry(raw),
        };
      }),
      stickers: parseItems(p.stickers, ITEM_CAPS.stickers, raw => {
        const id = str(raw.id);
        const path = str(raw.path);
        if (!id || !path) return null;
        return {
          id, path, x: num(raw.x, 24), y: num(raw.y, 220),
          w: clampItemWidth(raw.w as number, STICKER_DEFAULT_W),
          rot: normalizeRotation(raw.rot), locked: raw.locked === true,
          tint: normalizeTint(raw.tint),
          origPath: str(raw.origPath) || null,
          flipX: raw.flipX === true, flipY: raw.flipY === true,
        };
      }),
    };
  } catch (err) {
    // A corrupt value or a blocked store: the plane starts bare rather than
    // throwing out of a render.
    console.warn('[ornaments] could not read the decor from localStorage:', err);
    return freshDefaults();
  }
}

function write(prefs: OrnamentsPrefs): void {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(prefs));
  } catch (err) {
    // A private window or a full quota: the change still applies to this
    // session, only its memory across a restart is lost.
    console.warn('[ornaments] could not persist the decor:', err);
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function newId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return Math.random().toString(36).slice(2) + Date.now().toString(36);
  }
}

/**
 * Landing spot for a NEW item: near the top-left of the CURRENT view (the
 * unlocked canvas may be panned far from the world origin — a raw world
 * default would spawn the item off-screen). Staggered by index so stacked
 * additions stay individually grabbable.
 */
function spawnPosition(index: number, w: number, h: number): { x: number; y: number } {
  const base = ensureVisiblePosition({ x: 24, y: 220, w, h });
  const k = index % 6;
  return { x: base.x + k * 26, y: base.y + k * 26 };
}

/** A world clock's footprint when it lands, in world px. */
export const TZ_CLOCK_SPAWN_W = 170;
export const TZ_CLOCK_SPAWN_H = 70;

/**
 * Adds a timezone clock. Returns false at the cap or on empty tz. `at` (world
 * px, the clock's centre) is a chosen spot, staggered like the other items.
 */
export function addTzClock(tz: string, label: string, at?: { x: number; y: number }): boolean {
  const cur = readOrnaments();
  const cleanTz = tz.trim();
  if (!cleanTz || cur.tzClocks.length >= ITEM_CAPS.tzClocks) return false;
  const k = cur.tzClocks.length % 6;
  const pos = at
    ? { x: at.x - TZ_CLOCK_SPAWN_W / 2 + k * 26, y: at.y - TZ_CLOCK_SPAWN_H / 2 + k * 26 }
    : spawnPosition(cur.tzClocks.length, TZ_CLOCK_SPAWN_W, TZ_CLOCK_SPAWN_H);
  write({
    ...cur,
    tzClocks: [
      ...cur.tzClocks,
      { id: newId(), tz: cleanTz, label: label.trim().slice(0, 40), ...pos, scale: 1, rot: 0, locked: false },
    ],
  });
  return true;
}

/**
 * Adds a shortcut. Returns its ID, or null at the cap and when the address is
 * not one we would ever hand to the OS — the caller says which, so a refused
 * entry is never a button that silently did nothing.
 *
 * 🚨 It answers with the ID rather than a boolean because the caller needs to
 * reach the chip it just made (to record a background cut), and the only other
 * way to find it is to read the store back and take the last one — which is
 * true only for as long as this function happens to append. An identity that is
 * DERIVED from an ordering assumption is the kind that is silently wrong later.
 *
 * `at` (world px) is the human's POINTED spot: the right-click that opened the
 * menu already answered "where", so a link chip never needs the placement
 * crosshair (doc 87 §6.4b) — the question was asked before any bytes existed.
 */
export function addLinkItem(
  url: string, label: string, target: LinkTarget, at?: { x: number; y: number },
  extra?: { iconPath?: string | null; view?: LinkView; cadenceMs?: number | null },
): string | null {
  const cur = readOrnaments();
  const clean = normalizeLinkUrl(url);
  if (!clean || cur.links.length >= ITEM_CAPS.links) return null;
  const id = newId();
  const k = cur.links.length % 6;
  const pos = at
    ? { x: at.x - LINK_SPAWN_W / 2 + k * 26, y: at.y - LINK_SPAWN_H / 2 + k * 26 }
    : spawnPosition(cur.links.length, LINK_SPAWN_W, LINK_SPAWN_H);
  write({
    ...cur,
    links: [...cur.links, {
      id,
      url: clean,
      label: normalizeLinkLabel(label),
      target: normalizeLinkTarget(target),
      iconPath: normalizeIconPath(extra?.iconPath),
      iconOrigPath: null,
      view: normalizeLinkView(extra?.view),
      cadenceMs: normalizeCadenceMs(extra?.cadenceMs),
      // A brand-new shortcut has never been clicked, and null is how that is
      // said. Stamping it with "now" would open the details line on a click
      // nobody made.
      lastClickAt: null,
      scale: 1, rot: 0, locked: false,
      ...pos,
    }],
  });
  return id;
}

/**
 * Edits a shortcut in place — the address, the name, or which browser opens it.
 *
 * Returns false when the new address is not an address, and changes NOTHING in
 * that case: a half-applied edit would leave a chip whose label no longer
 * matches where it goes, which is the one failure a shortcut must not have.
 *
 * A frozen link accepts this. The freeze pins WHERE the chip sits and how big it
 * is drawn (geometry); what it points at is reached only from the deliberate
 * right-click menu — same split as an image's tint.
 */
export function updateLinkItem(
  id: string,
  patch: {
    url?: string; label?: string; target?: LinkTarget;
    /** null CLEARS the icon back to the monogram — a removal, not an absence. */
    iconPath?: string | null;
    /** What the icon showed before a cut; null forgets it (see LinkItem). */
    iconOrigPath?: string | null;
    view?: LinkView;
    /** null CLEARS the cadence. */
    cadenceMs?: number | null;
  },
): boolean {
  const cur = readOrnaments();
  const nextUrl = patch.url === undefined ? undefined : normalizeLinkUrl(patch.url);
  if (patch.url !== undefined && !nextUrl) return false;
  if (!cur.links.some(it => it.id === id)) return false;
  write({
    ...cur,
    links: cur.links.map(it => (it.id === id ? {
      ...it,
      ...(nextUrl ? { url: nextUrl } : {}),
      ...(patch.label !== undefined ? { label: normalizeLinkLabel(patch.label) } : {}),
      ...(patch.target !== undefined ? { target: normalizeLinkTarget(patch.target) } : {}),
      ...(patch.iconPath !== undefined ? { iconPath: normalizeIconPath(patch.iconPath) } : {}),
      ...(patch.iconOrigPath !== undefined ? { iconOrigPath: normalizeIconPath(patch.iconOrigPath) } : {}),
      ...(patch.view !== undefined ? { view: normalizeLinkView(patch.view) } : {}),
      ...(patch.cadenceMs !== undefined ? { cadenceMs: normalizeCadenceMs(patch.cadenceMs) } : {}),
    } : it)),
  });
  return true;
}

/** A stored icon path: trimmed, or null. Empty is NO icon, never an empty path
 *  handed to the image reader, which would fail once per render. */
function normalizeIconPath(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

/**
 * Switches how much of itself a chip shows.
 *
 * A FROZEN chip accepts it: the freeze pins where it sits and how big it is
 * drawn, and this is neither — the same split as an image's tint, and the entry
 * is only reachable from the deliberate right-click menu.
 */
export function setLinkView(id: string, view: LinkView): void {
  const cur = readOrnaments();
  write({
    ...cur,
    links: cur.links.map(it => (it.id === id ? { ...it, view: normalizeLinkView(view) } : it)),
  });
}

/**
 * Records that the chip was clicked, now.
 *
 * The CLICK, and the click alone. The browser is another process and never
 * reports the page opening (linkOpen's own success can be an unknown), so this
 * is the only instant we actually observe — and the details line says "clicked"
 * rather than "opened" for exactly that reason.
 *
 * A frozen chip records it too: refusing would mean a frozen shortcut quietly
 * stops keeping its own history, which is not what a lock icon promises.
 *
 * Silent on an unknown id (a chip removed in another window mid-click): there is
 * nothing to record and nobody to tell.
 */
export function noteLinkClick(id: string, at: number = Date.now()): void {
  const stamp = normalizeStamp(at);
  if (stamp === null) return;
  const cur = readOrnaments();
  if (!cur.links.some(it => it.id === id)) return;
  write({
    ...cur,
    links: cur.links.map(it => (it.id === id ? { ...it, lastClickAt: stamp } : it)),
  });
}

/** Geometry of one shortcut chip. Same contract as setTzClockGeometry: a frozen
 *  chip refuses everything but its own unfreeze. */
export function setLinkGeometry(id: string, patch: Partial<ChipGeometry>): void {
  const cur = readOrnaments();
  write({
    ...cur,
    links: cur.links.map(it => {
      if (it.id !== id) return it;
      if (it.locked && patch.locked === undefined) return it;
      return {
        ...it,
        ...(patch.scale !== undefined ? { scale: clampScale(patch.scale) } : {}),
        ...(patch.rot !== undefined ? { rot: normalizeRotation(patch.rot) } : {}),
        ...(patch.locked !== undefined ? { locked: patch.locked } : {}),
      };
    }),
  });
}

/**
 * Adds a photo frame or sticker by file path. Returns false at the cap or on
 * empty path. `at` (world px) is the human's POINTED spot — a capture dropped
 * on the canvas must appear under the cursor, never at a default corner where
 * a widget hides it (field 2026-08-27: « on passe dix minutes à trouver »).
 * The item is centered on the point; multiples stagger so they stay grabbable.
 */
export function addImageItem(kind: ImageKind, path: string, at?: { x: number; y: number }): boolean {
  const cur = readOrnaments();
  const cleanPath = path.trim();
  if (!cleanPath || cur[kind].length >= ITEM_CAPS[kind]) return false;
  const w = kind === 'photos' ? PHOTO_DEFAULT_W : STICKER_DEFAULT_W;
  const k = cur[kind].length % 6;
  const pos = at
    ? { x: at.x - w / 2 + k * 26, y: at.y - w / 2 + k * 26 }
    : spawnPosition(cur[kind].length, w, w);
  write({
    ...cur,
    [kind]: [...cur[kind], { id: newId(), path: cleanPath, w, rot: 0, locked: false, tint: null, origPath: null, flipX: false, flipY: false, ...pos }],
  });
  return true;
}

/**
 * Declares a folder as a sticker library. Returns false at the cap, on an empty
 * path, or when it is already declared — the caller shows why, nothing is
 * silently dropped.
 */
export function addStickerFolder(path: string): boolean {
  const cur = readOrnaments();
  const clean = path.trim();
  if (!clean || cur.stickerFolders.length >= STICKER_FOLDER_CAP) return false;
  if (cur.stickerFolders.includes(clean)) return false;
  write({ ...cur, stickerFolders: [...cur.stickerFolders, clean] });
  return true;
}

/** Undeclares a folder. The stickers already pinned to the canvas stay — they
 *  live by their own path, not by the library that showed them. */
export function removeStickerFolder(path: string): void {
  const cur = readOrnaments();
  write({ ...cur, stickerFolders: cur.stickerFolders.filter(f => f !== path) });
}

export function removeOrnamentItem(kind: ItemKind, id: string): void {
  const cur = readOrnaments();
  write({ ...cur, [kind]: (cur[kind] as { id: string }[]).filter(it => it.id !== id) });
}

/** A frozen item refuses every edit — the freeze IS the guarantee. */
function isFrozen(it: TzClockItem | ImageItem): boolean {
  return (it as ImageItem).locked === true;
}

export function setOrnamentItemPosition(kind: ItemKind, id: string, x: number, y: number): void {
  const cur = readOrnaments();
  write({
    ...cur,
    [kind]: (cur[kind] as (TzClockItem | ImageItem)[]).map(
      it => (it.id === id && !isFrozen(it) ? { ...it, x, y } : it)),
  });
}

export function setOrnamentItemSize(kind: ImageKind, id: string, w: number): void {
  const cur = readOrnaments();
  const fallback = kind === 'photos' ? PHOTO_DEFAULT_W : STICKER_DEFAULT_W;
  write({
    ...cur,
    [kind]: cur[kind].map(
      it => (it.id === id && !isFrozen(it) ? { ...it, w: clampItemWidth(w, fallback) } : it)),
  });
}

/** Geometry of a FIXED ornament (clock, weather). A frozen one refuses
 *  everything but its own unfreeze — same contract as an image. */
export function setOrnamentGeometry(id: OrnamentId, patch: Partial<ChipGeometry>): void {
  const cur = readOrnaments();
  const it = cur[id];
  if (it.locked && patch.locked === undefined) return;
  write({
    ...cur,
    [id]: {
      ...it,
      ...(patch.scale !== undefined ? { scale: clampScale(patch.scale) } : {}),
      ...(patch.rot !== undefined ? { rot: normalizeRotation(patch.rot) } : {}),
      ...(patch.locked !== undefined ? { locked: patch.locked } : {}),
    },
  });
}

/** Same, for one world clock. */
export function setTzClockGeometry(id: string, patch: Partial<ChipGeometry>): void {
  const cur = readOrnaments();
  write({
    ...cur,
    tzClocks: cur.tzClocks.map(it => {
      if (it.id !== id) return it;
      if (it.locked && patch.locked === undefined) return it;
      return {
        ...it,
        ...(patch.scale !== undefined ? { scale: clampScale(patch.scale) } : {}),
        ...(patch.rot !== undefined ? { rot: normalizeRotation(patch.rot) } : {}),
        ...(patch.locked !== undefined ? { locked: patch.locked } : {}),
      };
    }),
  });
}

export function setOrnamentItemRotation(kind: ImageKind, id: string, rot: number): void {
  const cur = readOrnaments();
  write({
    ...cur,
    [kind]: cur[kind].map(
      it => (it.id === id && !isFrozen(it) ? { ...it, rot: normalizeRotation(rot) } : it)),
  });
}

/**
 * Mirrors the item across one axis.
 *
 * GEOMETRY, so a frozen item refuses it — same rule as the rotation, and the
 * opposite of the tint and the background cut, which are appearance and go
 * through a freeze. Toggling, not setting: the menu entry is the same gesture
 * both ways, and a "flip" that only ever flips one way is a trap.
 */
export function flipOrnamentItem(kind: ImageKind, id: string, axis: 'x' | 'y'): void {
  const cur = readOrnaments();
  write({
    ...cur,
    [kind]: cur[kind].map(it => (it.id === id && !isFrozen(it)
      ? { ...it, ...(axis === 'x' ? { flipX: !it.flipX } : { flipY: !it.flipY }) }
      : it)),
  });
}

/**
 * Paints (or clears, with null) the flat tint. Appearance, not geometry: a
 * frozen item accepts it — the freeze pins where and how big, and this menu
 * action is deliberate. A malformed colour clears the tint rather than
 * smuggling a string into a style.
 */
export function setOrnamentItemTint(kind: ImageKind, id: string, tint: string | null): void {
  const cur = readOrnaments();
  write({
    ...cur,
    [kind]: cur[kind].map(it => (it.id === id ? { ...it, tint: normalizeTint(tint) } : it)),
  });
}

/**
 * Repoints the item at its background-removed PNG and remembers the file it
 * showed before. Appearance, not geometry — a frozen item accepts it, same
 * rationale as the tint: only reachable from the deliberate right-click menu,
 * and restoreOriginalImage puts the previous file back. A second removal on an
 * already-cut item keeps the FIRST original (origPath never chains onto a cut).
 */
export function applyBackgroundRemoval(kind: ImageKind, id: string, newPath: string): void {
  const clean = newPath.trim();
  if (!clean) return;
  const cur = readOrnaments();
  write({
    ...cur,
    [kind]: cur[kind].map(
      it => (it.id === id ? { ...it, path: clean, origPath: it.origPath ?? it.path } : it)),
  });
}

/** Puts the pre-removal file back. The cut PNG stays on disk (stickersDir is
 *  user content) — removing the background again reuses it instantly. */
export function restoreOriginalImage(kind: ImageKind, id: string): void {
  const cur = readOrnaments();
  write({
    ...cur,
    [kind]: cur[kind].map(
      it => (it.id === id && it.origPath ? { ...it, path: it.origPath, origPath: null } : it)),
  });
}

/** Freeze/unfreeze an item. The one GEOMETRY mutator a frozen item still
 *  accepts — otherwise a freeze would be irreversible. */
export function setOrnamentItemLocked(kind: ImageKind, id: string, locked: boolean): void {
  const cur = readOrnaments();
  write({
    ...cur,
    [kind]: cur[kind].map(it => (it.id === id ? { ...it, locked } : it)),
  });
}

/**
 * Pull every ornament back into the (locked) viewport. Called by the canvas
 * when the endless mode is switched off — same reclaim as for widgets: a chip
 * parked at x=3000 would otherwise be stranded with no pan left to reach it.
 *
 * Frozen items are reclaimed TOO. The freeze protects against edits (drag,
 * resize, rotate); this is a rescue at a mode transition, and a frozen sticker
 * left outside a viewport that no longer pans would be unreachable — including
 * its own unfreeze button.
 */
export function reclaimOrnaments(viewW: number, viewH: number): void {
  if (!viewW || !viewH) return;
  const prefs = readOrnaments();
  const clampX = (x: number) => Math.max(8, Math.min(viewW - 170, x));
  const clampY = (y: number) => Math.max(8, Math.min(viewH - 80, y));
  const reclaimList = <T extends { x: number; y: number }>(items: T[]): T[] =>
    items.map(it => ({ ...it, x: clampX(it.x), y: clampY(it.y) }));
  const next: OrnamentsPrefs = {
    clock: { ...prefs.clock, x: clampX(prefs.clock.x), y: clampY(prefs.clock.y) },
    clockStyle: prefs.clockStyle,
    weather: { ...prefs.weather, x: clampX(prefs.weather.x), y: clampY(prefs.weather.y) },
    tzClocks: reclaimList(prefs.tzClocks),
    photos: reclaimList(prefs.photos),
    stickers: reclaimList(prefs.stickers),
    links: reclaimList(prefs.links),
    stickerFolders: prefs.stickerFolders,
  };
  const movedItem = (a: { x: number; y: number }[], b: { x: number; y: number }[]) =>
    a.some((it, i) => it.x !== b[i]?.x || it.y !== b[i]?.y);
  const moved =
    next.clock.x !== prefs.clock.x || next.clock.y !== prefs.clock.y ||
    next.weather.x !== prefs.weather.x || next.weather.y !== prefs.weather.y ||
    movedItem(next.tzClocks, prefs.tzClocks) ||
    movedItem(next.photos, prefs.photos) ||
    movedItem(next.stickers, prefs.stickers) ||
    movedItem(next.links, prefs.links);
  if (moved) write(next);
}

/**
 * Runs `onChange` whenever the decor changes — the canvas uses it to mark the
 * layout dirty (doc 119 §13).
 *
 * It lives HERE, next to the event it listens for, rather than as four lines
 * inside SpatialCanvas: nothing mounts that component in a test, so the line
 * that actually fixes « les boutons disparaissent apres reboot » would have been
 * the one thing in the fix that no test could hold. No new module either — this
 * file is already in the boot graph, so pinning it costs nothing.
 *
 * `onChange` is read through a ref, so a caller may hand over a closure that
 * changes on every render without the listener being torn down and rebuilt.
 */
export function useDecorDirty(onChange: () => void): void {
  const ref = useRef(onChange);
  ref.current = onChange;
  useEffect(() => {
    const listener = () => ref.current();
    window.addEventListener(CHANGE_EVENT, listener);
    return () => window.removeEventListener(CHANGE_EVENT, listener);
  }, []);
}

export function useOrnaments() {
  const [prefs, setPrefs] = useState<OrnamentsPrefs>(readOrnaments);

  useEffect(() => {
    const sync = () => setPrefs(readOrnaments());
    const onStorage = (e: StorageEvent) => {
      if (e.key === LS_KEY) sync();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener(CHANGE_EVENT, sync);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(CHANGE_EVENT, sync);
    };
  }, []);

  const setOn = useCallback((id: OrnamentId, on: boolean) => {
    const cur = readOrnaments();
    write({ ...cur, [id]: { ...cur[id], on } });
  }, []);

  const setPosition = useCallback((id: OrnamentId, x: number, y: number) => {
    const cur = readOrnaments();
    write({ ...cur, [id]: { ...cur[id], x, y } });
  }, []);

  const setClockStyle = useCallback((style: ClockStyle) => {
    const cur = readOrnaments();
    write({ ...cur, clockStyle: style === 'analog' ? 'analog' : 'digital' });
  }, []);

  const setWeatherCity = useCallback((city: string) => {
    const cur = readOrnaments();
    write({ ...cur, weather: { ...cur.weather, city: city.trim().slice(0, 80) } });
  }, []);

  return {
    prefs, setOn, setPosition, setWeatherCity, setClockStyle,
    // Collection APIs are module-level (stable references) — the hook re-exports
    // them so every consumer goes through one surface.
    addTzClock, addImageItem, removeOrnamentItem, setOrnamentItemPosition, setOrnamentItemSize,
    setOrnamentItemRotation, setOrnamentItemLocked, setOrnamentItemTint,
    applyBackgroundRemoval, restoreOriginalImage,
    setOrnamentGeometry, setTzClockGeometry,
    addStickerFolder, removeStickerFolder,
    addLinkItem, updateLinkItem, setLinkGeometry, setLinkView, noteLinkClick,
  };
}
