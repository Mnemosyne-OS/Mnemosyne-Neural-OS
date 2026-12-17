// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * lib/deskPrefs.ts — the desk settings kept on disk (doc 194).
 *
 * The dock, its side, the icon pack, the avatars, the background, the decor,
 * the theme, the window style and the one-time surfaces already closed live in
 * localStorage only, which Chromium may wipe (it recreates a leveldb it cannot
 * open: seen on 02/11 at a dev restart). The layout file on disk already has
 * backups, so it carries a copy: `deskPrefs`, the raw value of each key below.
 *
 * 🚨 One copy PER ORIGIN. localStorage belongs to an origin: the dev server
 * (`http://localhost:5175`) and a built app (`file://`) share the layout file
 * but not the storage. A single copy let the built app's defaults overwrite the
 * dev copy, and the next wipe restored those defaults. On disk:
 * `deskPrefs: { [origin]: { [key]: value } }`, and a window reads and writes
 * its own origin's entry only (main merges the entries, layoutBackup).
 *
 * 🚨 Absent ≠ empty. A key restored at boot is one that is ABSENT from
 * localStorage. A present key is never overwritten, even `[]` or a reset dock:
 * that is a choice the person made.
 *
 * 🚨 A copy that could not be read is never replaced by defaults. When the boot
 * read fails, the hooks write their defaults and this window sends no
 * `deskPrefs` at all; main keeps the one on disk (layoutBackup.carryDeskPrefs).
 *
 * @module lib/deskPrefs
 */

/** The localStorage keys the layout file carries a copy of. */
export const DESK_PREF_KEYS: readonly string[] = [
  'mnemo:dock-config',
  'mnemo_nav_side',
  // The dock lens: off, smooth or elastic, plus blur and halo (doc 59 §8.1).
  'mnemo:dock-lens',
  'mnemo_icon_pack',
  'mnemo_avatars',
  'mnemo_background',
  'mnemo_background_config',
  'mnemo_background_path',
  'mnemo_background_module_path',
  'mnemo_canvas_ornaments',
  'mnemo_theme',
  'mnemo_widget_style',
  // One-time surfaces the person already closed: lost, they come back as if
  // the install were new (02/11: the first-steps panel and the licence offer).
  'mnemo:beta_quest_retired',
  'mnemo:beta_journey_dismissed',
  'mnemo:license_offer_early_testers',
  'mnemo:license_offer_origin',
  // The cartridges opened (MnemoHub's « most launched » row and the
  // first-steps step « open a cartridge »).
  'mnemo:hub_launch_counts',
  // The wallet's last licence verdict, shown at once on the next boot while
  // main checks again (WalletWidget). Main stays the gate.
  'mnemo:wallet_license_status',
  // How a picture asked for in words is drawn: door and model (lib/imageDefault).
  'mnemo:image_default',
  // Which agent moment sends chubi onto the board, and how many (doc 265 §6).
  'mnemo_mascot_rights',
  // Which chubi come for the conversations (doc 265 §6, « My band »).
  'mnemo_chubi_band',
];

/** Longest value carried, in characters; a longer one is skipped both ways. */
export const MAX_DESK_PREF_CHARS = 256_000;

/**
 * How long the boot waits for the layout file before drawing with what it has.
 *
 * 🚨 Past it, nothing is restored, the hooks write their defaults, and those
 * defaults are PRESENT keys from then on: the next boot restores nothing over
 * them (absent ≠ empty). So a late read loses the copy for good. It was 1.5 s;
 * the boot of 02/11 measured main stalls up to 3.1 s, which would have lost it.
 * Waiting costs only on a saturated main, the one case where the board is not
 * usable yet anyway.
 */
export const DESK_PREFS_BOOT_TIMEOUT_MS = 6_000;

/** Key → raw localStorage value. */
export type DeskPrefs = Record<string, string>;

/** Origin → that origin's copy, as the layout file holds it. */
export type DeskPrefsByOrigin = Record<string, DeskPrefs>;

/** The storage surface used here, so tests can hand a plain one. */
type KeyStore = Pick<Storage, 'getItem' | 'setItem'>;

/** The origin this window's localStorage belongs to. */
function currentOrigin(): string {
  try {
    return window.location.origin;
  } catch (err) {
    console.warn('[deskPrefs] origin unreadable:', err);
    return 'unknown';
  }
}

/**
 * True once the boot read has run to its end (a copy, or no file). Until then
 * {@link deskPrefsForSave} answers undefined: what is on disk is unknown.
 */
let bootRead = false;

/**
 * The copy the file is known to hold for this origin, as JSON: read at boot,
 * then each write handed to main. Undefined = the file holds none (or a write
 * failed), so the next tick writes.
 */
let lastSent: string | undefined;

/**
 * The other origins' copies the file held at boot, sent back untouched with
 * every write. Main replaces the whole field with the incoming one
 * (layoutBackup.carryDeskPrefs), so a window that sent its own entry alone
 * would erase the others. Held from boot, not re-read: two apps of two
 * origins writing at the same moment is the one case where the later write
 * carries a stale copy of the other.
 */
let otherOrigins: DeskPrefsByOrigin = {};

/** Only the listed keys with string values within bounds; an oversized one is said. */
function cleanPrefs(raw: unknown): DeskPrefs {
  const out: DeskPrefs = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const key of DESK_PREF_KEYS) {
    const v = (raw as Record<string, unknown>)[key];
    if (typeof v !== 'string') continue;
    if (v.length > MAX_DESK_PREF_CHARS) {
      console.warn(`[deskPrefs] ${key} in the layout file is ${v.length} characters, over ${MAX_DESK_PREF_CHARS}: not restored`);
      continue;
    }
    out[key] = v;
  }
  return out;
}

/** Every origin's copy a layout holds, each within bounds; an empty copy is dropped. */
export function readAllDeskPrefs(layout: unknown): DeskPrefsByOrigin {
  const byOrigin = (layout as { deskPrefs?: unknown } | null)?.deskPrefs;
  const out: DeskPrefsByOrigin = {};
  if (!byOrigin || typeof byOrigin !== 'object' || Array.isArray(byOrigin)) return out;
  for (const [origin, raw] of Object.entries(byOrigin as Record<string, unknown>)) {
    const prefs = cleanPrefs(raw);
    if (Object.keys(prefs).length) out[origin] = prefs;
  }
  return out;
}

/**
 * The copy a layout holds for `origin`, within bounds; empty when it has none.
 * Never another origin's: the dev server and a built app share the file, and a
 * built app's defaults restored into the dev storage were the loss §3.7 stops.
 */
export function readDeskPrefs(layout: unknown, origin: string = currentOrigin()): DeskPrefs {
  return readAllDeskPrefs(layout)[origin] ?? {};
}

/** The present keys of {@link DESK_PREF_KEYS}, as stored. */
export function snapshotDeskPrefs(storage: KeyStore = localStorage): DeskPrefs {
  const out: DeskPrefs = {};
  for (const key of DESK_PREF_KEYS) {
    try {
      const v = storage.getItem(key);
      if (v === null) continue;
      if (v.length > MAX_DESK_PREF_CHARS) {
        console.warn(`[deskPrefs] ${key} is ${v.length} characters, over ${MAX_DESK_PREF_CHARS}: left out of the copy`);
        continue;
      }
      out[key] = v;
    } catch (err) {
      console.warn(`[deskPrefs] ${key} not readable, left out of the copy:`, err);
    }
  }
  return out;
}

/**
 * Writes back each saved key that is ABSENT from storage. Returns the keys
 * written. A present key, whatever its value, is left alone.
 */
export function restoreDeskPrefs(saved: DeskPrefs, storage: KeyStore = localStorage): string[] {
  const restored: string[] = [];
  for (const key of DESK_PREF_KEYS) {
    const v = saved[key];
    if (typeof v !== 'string') continue;
    try {
      if (storage.getItem(key) !== null) continue;
      storage.setItem(key, v);
      restored.push(key);
    } catch (err) {
      console.warn(`[deskPrefs] ${key} not restored:`, err);
    }
  }
  return restored;
}

/**
 * Reads the layout file and restores what localStorage lost. Runs before the
 * first render of the primary window (main.tsx), so every hook reads the
 * restored values. Never throws: a failed or late read draws the board with
 * what storage has, and leaves {@link deskPrefsForSave} silent for the session.
 */
export async function restoreDeskPrefsAtBoot(
  getLayout: () => Promise<unknown>,
  storage: KeyStore = localStorage,
  timeoutMs = DESK_PREFS_BOOT_TIMEOUT_MS,
  origin: string = currentOrigin(),
): Promise<string[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const late = new Promise<'late'>((resolve) => { timer = setTimeout(() => resolve('late'), timeoutMs); });
    const layout = await Promise.race([getLayout(), late]);
    if (layout === 'late') {
      console.warn(`[deskPrefs] layout file not read within ${timeoutMs} ms: nothing restored, the copy on disk is kept`);
      return [];
    }
    const all = readAllDeskPrefs(layout);
    const onDisk = all[origin] ?? {};
    delete all[origin];
    otherOrigins = all;
    const restored = restoreDeskPrefs(onDisk, storage);
    bootRead = true;
    lastSent = Object.keys(onDisk).length ? JSON.stringify(onDisk) : undefined;
    if (restored.length) console.info(`[deskPrefs] restored from the layout file: ${restored.join(', ')}`);
    return restored;
  } catch (err) {
    console.warn('[deskPrefs] layout file not read: nothing restored, the copy on disk is kept:', err);
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The `deskPrefs` field for a layout write: this origin's fresh copy plus the
 * other origins' as read at boot, or undefined when the boot read did not
 * complete (main then keeps the copy on disk). Records what was handed over,
 * for {@link deskPrefsChanged}.
 */
export function deskPrefsForSave(storage: KeyStore = localStorage, origin: string = currentOrigin()): DeskPrefsByOrigin | undefined {
  if (!bootRead) return undefined;
  const prefs = snapshotDeskPrefs(storage);
  lastSent = JSON.stringify(prefs);
  return { ...otherOrigins, [origin]: prefs };
}

/**
 * True when storage differs from the copy the file holds. A dock edit or a
 * background switch moves no window, so nothing else would mark the layout
 * dirty and the copy on disk would lag until a window moved.
 */
export function deskPrefsChanged(storage: KeyStore = localStorage): boolean {
  return bootRead && JSON.stringify(snapshotDeskPrefs(storage)) !== lastSent;
}

/** A write failed: the file's copy is unknown again, the next tick writes. */
export function deskPrefsWriteFailed(): void {
  lastSent = undefined;
}

/** Tests only: forget the boot read. */
export function resetDeskPrefsForTests(): void {
  bootRead = false;
  lastSent = undefined;
  otherOrigins = {};
}
