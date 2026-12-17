// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * launchApp — open an installed cartridge by its appId, the same two ways
 * MnemoHub does (canvas cartridge, or standalone window).
 *
 * Callers hold an appId and nothing else: a vault manifest's `appSandbox.appId`
 * IS the plugin id (the sandbox is provisioned from it at launch, doc 58 §5), so
 * a vault tile can launch its owner app without knowing anything about plugins.
 */

/** Why a launch could not happen. The caller maps these to its own copy. */
export type LaunchError = 'NOT_INSTALLED' | 'FOUNDERS_REQUIRED' | 'LICENSE_REQUIRED' | 'FAILED';

export interface LaunchResult {
  success: boolean;
  error?: LaunchError;
  /** Raw message behind a 'FAILED', for the console — never the whole story for the user. */
  detail?: string;
}

// ── How often each app is launched (the store's « most launched » row) ──────
// Per-viewer convenience, so localStorage and not the app's state: losing it
// only empties a shortcut row. Every read and write is guarded — storage can
// be absent or refuse, and a launch must never fail because a counter did.

const LAUNCH_COUNTS_KEY = 'mnemo:hub_launch_counts';
/** Fired after a launch is counted, so an open store refreshes its row. */
export const LAUNCH_COUNTS_EVENT = 'mnemo:hub-launch-counts';

interface LaunchCount { n: number; at: number }

function readLaunchCounts(): Record<string, LaunchCount> {
  try {
    const raw = localStorage.getItem(LAUNCH_COUNTS_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, LaunchCount> = {};
    for (const [id, v] of Object.entries(parsed as Record<string, unknown>)) {
      const c = v as Partial<LaunchCount> | null;
      // An unreadable entry is dropped, never repaired into a made-up count.
      if (c && Number.isFinite(c.n) && (c.n as number) > 0 && Number.isFinite(c.at)) out[id] = { n: c.n as number, at: c.at as number };
    }
    return out;
  } catch (err) {
    console.warn('[launchApp] launch counts unreadable:', err instanceof Error ? err.message : String(err));
    return {};
  }
}

/** Counts one human launch of `appId`. */
export function recordLaunch(appId: string, now: number = Date.now()): void {
  if (!appId) return;
  const counts = readLaunchCounts();
  counts[appId] = { n: (counts[appId]?.n ?? 0) + 1, at: now };
  try {
    localStorage.setItem(LAUNCH_COUNTS_KEY, JSON.stringify(counts));
  } catch (err) {
    console.warn('[launchApp] launch count not saved:', err instanceof Error ? err.message : String(err));
    return;
  }
  window.dispatchEvent(new CustomEvent(LAUNCH_COUNTS_EVENT));
}

/** How many distinct apps the person has launched at least once. */
export function launchedAppCount(): number {
  return Object.keys(readLaunchCounts()).length;
}

/** The `limit` most launched app ids, most first; ties go to the latest. */
export function topLaunchedIds(limit: number): string[] {
  return Object.entries(readLaunchCounts())
    .sort(([, a], [, b]) => b.n - a.n || b.at - a.at)
    .slice(0, limit)
    .map(([id]) => id);
}

interface InstalledPlugin {
  id: string;
  manifest?: Record<string, unknown>;
}

/**
 * Launches the cartridge owning `appId`.
 *
 * CANVAS IS THE DEFAULT. A standalone window is the fallback for a cartridge that
 * cannot be a canvas widget at all, never a preference. (A per-vault choice is
 * planned for the slide-over panel; until it exists there is nothing to read, so
 * this function takes no mode.)
 *
 * "Can be a canvas widget" is read off the INSTALLED manifest, not the store
 * catalog's `target`: the catalog is remote and a vault tile has no access to it,
 * while the manifest is the thing the canvas actually consumes. A cartridge that
 * declares `widgets` is exactly what SpatialCanvas iterates; one that declares
 * none would mount zero widgets, i.e. the canvas path would silently do nothing.
 *
 * Refuses an uninstalled app rather than launching it. `plugins:launchWindow`
 * itself does NOT check installation — it would open an empty window that only
 * fails later, inside the host. A sandbox vault outlives its app by design
 * (doc 58 §4), so a tile pointing at an uninstalled app is an ordinary state
 * here, not an edge case.
 *
 * `quiet`: an already-open window is not flown to (a board opening its own apps).
 * `byAgent`: an agent opened it (doc 149): flown to, so the person sees it, but
 * not counted as the person's own launch.
 * `besideOrb`: an orb asked: it lands and is framed beside her (doc 159 §7).
 */
export async function launchAppById(appId: string, opts: { quiet?: boolean; byAgent?: boolean; besideOrb?: boolean } = {}): Promise<LaunchResult> {
  if (!appId) return { success: false, error: 'NOT_INSTALLED' };

  let installed: InstalledPlugin | undefined;
  try {
    const res = await window.mnemo.plugins.getInstalled();
    // 🎭 A REFUSED read is not an empty list. This used to fall through to the
    // `NOT_INSTALLED` below, so a call that merely failed told the person their
    // app is not installed — a statement about their machine, made without
    // having been able to look. `FAILED` already exists for exactly this and
    // already carries the reason.
    if (!res?.success) {
      const reason = res?.error ?? 'the installed-plugin list could not be read';
      console.error('[launchApp] could not read installed plugins:', reason);
      return { success: false, error: 'FAILED', detail: String(reason) };
    }
    installed = ((res.plugins ?? []) as InstalledPlugin[]).find(p => p.id === appId);
  } catch (err) {
    console.error('[launchApp] could not read installed plugins:', err);
    return { success: false, error: 'FAILED', detail: String(err) };
  }

  if (!installed) return { success: false, error: 'NOT_INSTALLED' };

  const manifest = installed.manifest;
  const widgets = manifest?.widgets;
  if (Array.isArray(widgets) && widgets.length > 0) {
    // The default. SpatialCanvas re-focuses an already-open widget instead of
    // duplicating it, so a second launch is harmless.
    window.dispatchEvent(new CustomEvent('mnemo:launch-cartridge', {
      detail: { id: installed.id, manifest, ...(opts.quiet ? { quiet: true } : {}), ...(opts.besideOrb ? { besideOrb: true } : {}) },
    }));
    // A board opening its own apps is not a person choosing one.
    if (!opts.quiet && !opts.byAgent) recordLaunch(appId);
    return { success: true };
  }

  try {
    const res = await window.mnemo.plugins.launchWindow(appId);
    if (res?.success) {
      if (!opts.quiet && !opts.byAgent) recordLaunch(appId);
      return { success: true };
    }
    const err = res?.error;
    if (err === 'FOUNDERS_REQUIRED' || err === 'LICENSE_REQUIRED') {
      return { success: false, error: err };
    }
    return { success: false, error: 'FAILED', detail: err };
  } catch (err) {
    console.error('[launchApp] launchWindow threw:', err);
    return { success: false, error: 'FAILED', detail: String(err) };
  }
}
