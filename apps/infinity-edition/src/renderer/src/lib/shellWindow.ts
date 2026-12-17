// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * shellWindow — which renderer window owns the app-wide singletons.
 *
 * The same `index.html` is loaded by three kinds of window: the main shell, a
 * copy on a second display (`?display=N`, from the display picker), and a
 * cartridge running standalone (`?pluginId=…`). They all mount `App`, so
 * anything App renders unconditionally exists once PER WINDOW.
 *
 * That is fine for a canvas and wrong for everything that watches, asks or
 * announces:
 *
 *  - two watchers polling the gate is twice the network for one answer, and two
 *    celebrations for one gift, one on each screen;
 *  - two feedback nudges means closing one leaves the other, because the
 *    retirement is read at mount.
 *
 * Same shape as the "one scribe per note" rule (doc 59): the work is not
 * duplicated, it is ASSIGNED. Pure so the assignment is held by a test rather
 * than by whoever next adds a panel to App.
 *
 * @module lib/shellWindow
 */
import { FLOATING_ORB_QUERY, FLOATING_ORB_QUERY_VALUE } from '../../../shared/windows/floatingOrbModel';

/**
 * Is this the orb taken out of Mnemosyne (doc 156)? That window draws the orb
 * and nothing else: main.tsx routes it before App ever mounts.
 */
export function isFloatingOrbWindow(search: string = typeof window === 'undefined' ? '' : window.location.search): boolean {
  try {
    return new URLSearchParams(search).get(FLOATING_ORB_QUERY) === FLOATING_ORB_QUERY_VALUE;
  } catch {
    // An unreadable URL is the main window's ordinary state, never the orb.
    return false;
  }
}

/**
 * Is this a light Sentinel window, opened by main on a display that has no
 * board window while Sentinel watches (doc 152 §21.7)? It draws the Sentinel
 * screen and nothing else: main.tsx routes it before App ever mounts.
 */
export function isSentinelWindow(search: string = typeof window === 'undefined' ? '' : window.location.search): boolean {
  try {
    return new URLSearchParams(search).get('sentinel') === '1';
  } catch {
    // An unreadable URL is the main window's ordinary state, never a Sentinel window.
    return false;
  }
}

/**
 * Is this the veil of a screen capture (doc 220 §4)? Main opens it over a
 * whole display after photographing it: main.tsx routes it before App mounts.
 */
export function isCaptureVeilWindow(search: string = typeof window === 'undefined' ? '' : window.location.search): boolean {
  try {
    return (new URLSearchParams(search).get('captureVeil') ?? '') !== '';
  } catch {
    // An unreadable URL is the main window's ordinary state, never a veil.
    return false;
  }
}

/** Is this the hidden recorder of the capture rewind (doc 220 §9)? main.tsx routes it before App mounts. */
export function isCaptureRewindWindow(search: string = typeof window === 'undefined' ? '' : window.location.search): boolean {
  try {
    return new URLSearchParams(search).get('captureRewind') === '1';
  } catch {
    // An unreadable URL is the main window's ordinary state, never the recorder.
    return false;
  }
}

/**
 * Is this the one window that runs app-wide singletons?
 *
 * ⚠️ The PRESENCE of `display` is what makes a window secondary, not its value.
 * The picker can duplicate the main screen, which opens `?display=0`, and a
 * rule keyed on `> 0` would give that window a second watcher.
 *
 * 🚨 Which is why main must load the primary window WITHOUT that query
 * (`createWindowOnDisplay(0, { primary: true })`). For three weeks it loaded
 * it with `?display=0` like any copy, this answered NO everywhere, and the
 * nudge, the gifts and the what's-new modal mounted in no window at all —
 * with nothing to say so, since "not the primary" is a legitimate silence.
 */
export function isPrimaryShellWindow(search: string = typeof window === 'undefined' ? '' : window.location.search): boolean {
  try {
    const params = new URLSearchParams(search);
    if (params.get('pluginId')) return false;
    // The floating orb carries no `display` and no `pluginId`, and is not a shell.
    if (params.has(FLOATING_ORB_QUERY)) return false;
    // A Sentinel window of another screen is not a shell either (it carries `display` too).
    if (params.get('sentinel') === '1') return false;
    // The veil of a screen capture (doc 220) draws the frozen picture and nothing else.
    if (params.has('captureVeil')) return false;
    // The hidden recorder of the capture rewind (doc 220 §9) is not a shell either.
    if (params.has('captureRewind')) return false;
    if (params.has('display')) return false;
    return true;
  } catch {
    // An unreadable URL is the main window's ordinary state (there is no query
    // string at all), and erring towards primary keeps the singletons alive
    // rather than silently switching them off everywhere.
    return true;
  }
}
