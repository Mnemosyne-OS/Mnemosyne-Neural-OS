// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useDesktops — the switching machinery for the canvas desktops ("bureaux").
 *
 * Holds the list of worlds and which one is on screen, and owns the only
 * delicate moment in the feature: the swap. Leaving a desktop CAPTURES what it
 * looks like right now (windows, camera, decor) into its record; entering one
 * APPLIES its record onto the canvas. Nothing is written to disk here — the
 * layout file is still useLayoutPersistence's, and this hook only hands it the
 * two extra fields through `getExtras`.
 *
 * 🚨 The decor rides localStorage, which is ONE slot shared by every window of
 * the app. A second window opened on another display therefore follows this
 * window's decor when it switches desktop. That is exactly what happens today
 * with a single decor, so nothing regresses — but it means a per-display decor
 * is not something this hook already provides.
 *
 * @module components/canvas/desktops/useDesktops
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { PersistedWidget } from '../../../hooks/useLayoutPersistence';
import { emptyOrnamentsPrefs, isBareOrnaments, readOrnaments, replaceOrnaments } from '../ornaments/useOrnaments';
import {
  closeCartridgeElsewhere, createDesktop, addDesktopVerdict, neighbourDesktopId, openWindowCount,
  parseDesktops, removeDesktop, renameDesktop, replaceActive, serializeDesktops, takeCartridgeElsewhere,
  type Desktop, type DesktopsExtras,
} from './desktopModel';
import { learnProject, setUnroutedVisibility } from './desktopProject';
import { publishActiveDesktop } from '../../../lib/activeDesktop';

/** What the canvas can tell about itself — the decor is the hook's business. */
export interface CanvasSnapshot {
  widgets: PersistedWidget[];
  pan: { x: number; y: number };
  zoom: number;
}

export interface UseDesktopsOptions {
  /** Reads the canvas as it is RIGHT NOW (must not be a stale render's copy). */
  capture: () => CanvasSnapshot;
  /** Installs a desktop's windows and camera on the canvas. */
  apply: (desktop: Desktop) => void;
  /** The layout is dirty / must hit the disk now. */
  markDirty: () => void;
  /**
   * Writes the layout now, optionally told which board is on the canvas.
   *
   * 🚨 The argument is not an optimisation: a switch saves from inside the
   * event handler that changed the board, and the saver's own view of the
   * widgets is one render behind — without it, the file says "active desktop 2"
   * over desktop 1's windows, and the next boot opens desktop 1.
   */
  saveNow: (board?: PersistedWidget[]) => void;
  /** Catalogue rows a brand-new desktop starts from — every one of them closed. */
  initialWidgets: readonly PersistedWidget[];
  /**
   * useLicensed's answer. `false` caps creation at FREE_DESKTOP_CAP; `null`
   * (unknown) and absent never lock.
   */
  licensed?: boolean | null;
  /** A press hit the license wall: the caller shows it. */
  onLicenseWall?: () => void;
}

export interface RemoveOutcome {
  removed: boolean;
  /** How many open windows the deletion closed — what the caller reports. */
  closedWindows: number;
}

/**
 * The world the canvas starts in before anything is read from disk.
 *
 * Deliberately empty of widgets: it is a placeholder that the first `capture()`
 * fills with whatever the canvas actually holds. Seeding it with the catalogue
 * would make a first-ever save claim a layout the user never arranged.
 */
function bootDesktop(): Desktop {
  return { id: 'main', name: '', widgets: [], pan: { x: 0, y: 0 }, zoom: 1, ornaments: null };
}

export function useDesktops({ capture, apply, markDirty, saveNow, initialWidgets, licensed = null, onLicenseWall }: UseDesktopsOptions) {
  const [desktops, setDesktops] = useState<Desktop[]>(() => [bootDesktop()]);
  const [activeId, setActiveId] = useState('main');

  // The switch runs outside React's render, from a keystroke or a click, and
  // may run twice before a single re-render lands. Refs are the truth it reads.
  const desktopsRef = useRef(desktops);
  desktopsRef.current = desktops;
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;

  const optsRef = useRef({ capture, apply, markDirty, saveNow, initialWidgets, licensed, onLicenseWall });
  optsRef.current = { capture, apply, markDirty, saveNow, initialWidgets, licensed, onLicenseWall };

  // Which desktop is shown and which exist, for readers outside the board: the
  // background wears that desktop's avatar (doc 181 §2). Only a real change is heard.
  useEffect(() => {
    publishActiveDesktop({ id: activeId, desktops: desktops.map(d => ({ id: d.id, name: d.name })) });
  }, [activeId, desktops]);

  /** The active desktop's record, refreshed from what is live on the canvas. */
  const captureActive = useCallback((): Desktop[] => {
    const snap = optsRef.current.capture();
    return replaceActive(desktopsRef.current, activeIdRef.current, {
      ...snap,
      ornaments: readOrnaments(),
    });
  }, []);

  /**
   * Puts a desktop on screen.
   *
   * Order matters: the record is installed in state BEFORE the canvas is
   * touched, so anything that re-renders in between reads the world it is
   * about to see rather than the one being left.
   */
  const enter = useCallback((list: Desktop[], id: string) => {
    const target = list.find(d => d.id === id);
    if (!target) return;
    setDesktops(list);
    setActiveId(id);
    desktopsRef.current = list;
    activeIdRef.current = id;
    // A null decor means "keep the plane as it is" — the migrated desktop, and
    // only it, carries one.
    if (target.ornaments) replaceOrnaments(target.ornaments);
    optsRef.current.apply(target);
    optsRef.current.markDirty();
    // A switch is a big, deliberate move; the 60s autosave is too far away to
    // be the only thing standing between it and a crash.
    //
    // Read back through `capture()` rather than passing `target.widgets`: the
    // canvas merges catalogue rows and compacts z on the way in, so what it now
    // holds is the board, and `target.widgets` is only its raw record.
    optsRef.current.saveNow(optsRef.current.capture().widgets);
  }, []);

  const switchTo = useCallback((id: string) => {
    if (id === activeIdRef.current) return;
    if (!desktopsRef.current.some(d => d.id === id)) return;
    enter(captureActive(), id);
  }, [captureActive, enter]);

  /**
   * One desktop over, wrapping. Bound to the pager keys and the swipe gesture.
   * @returns false when there is no other desktop to enter (a single one):
   *   the gesture must not say « next desktop » over a screen that did not
   *   change.
   */
  const step = useCallback((dir: 1 | -1): boolean => {
    const next = neighbourDesktopId(desktopsRef.current, activeIdRef.current, dir);
    if (next === activeIdRef.current) return false;
    switchTo(next);
    return true;
  }, [switchTo]);

  /**
   * A new, empty world — and you land in it. Returns its id, or null when the
   * pager is full (the caller says so; nothing happens silently) or when the
   * free cap is reached without a license (the license wall is raised here,
   * once for every caller: the rail, the palette, the Dev desktop, a board).
   */
  const createNew = useCallback((name = ''): string | null => {
    const verdict = addDesktopVerdict(desktopsRef.current, optsRef.current.licensed);
    if (verdict === 'license') optsRef.current.onLicenseWall?.();
    if (verdict !== 'ok') return null;
    const fresh = createDesktop(name, optsRef.current.initialWidgets, emptyOrnamentsPrefs());
    enter([...captureActive(), fresh], fresh.id);
    return fresh.id;
  }, [captureActive, enter]);

  /**
   * Bind this desktop to a project, so the cards of that project come here.
   *
   * 🚨 Never overwrites. `learnProject` refuses a desktop that already answers
   * for a project and refuses a project another desktop already answers for,
   * and it says so by handing the SAME list back — which is why the write and
   * the dirty flag both hang off that identity check rather than running
   * unconditionally. A silent re-bind would make every earlier card's route
   * wrong at once, with nothing on screen to explain it.
   */
  const bindProject = useCallback((id: string, projectKey: string | null): boolean => {
    let changed = false;
    setDesktops(prev => {
      const next = learnProject(prev, id, projectKey) as Desktop[];
      changed = next !== prev;
      if (changed) desktopsRef.current = next;
      return next;
    });
    if (changed) optsRef.current.markDirty();
    return changed;
  }, []);

  /**
   * Say whether this desktop draws the cards no desktop answers for.
   *
   * The write is skipped only when that is already the STORED answer — never
   * because it matches what was being derived. See `setUnroutedVisibility`: the
   * gesture records a decision, and one recorded as "nothing changed" would
   * evaporate the next time the desktop is bound to a project.
   */
  const showUnrouted = useCallback((id: string, show: boolean): boolean => {
    let changed = false;
    setDesktops(prev => {
      const next = setUnroutedVisibility(prev, id, show) as Desktop[];
      changed = next !== prev;
      if (changed) desktopsRef.current = next;
      return next;
    });
    if (changed) optsRef.current.markDirty();
    return changed;
  }, []);

  const rename = useCallback((id: string, name: string) => {
    setDesktops(prev => {
      const next = renameDesktop(prev, id, name);
      desktopsRef.current = next;
      return next;
    });
    optsRef.current.markDirty();
  }, []);

  /**
   * Deletes a world and closes the windows in it.
   *
   * They are NOT moved to another desktop: window ids are unique per desktop,
   * so a heir already owning a `notes` would end up with two records under one
   * React key. The count comes back so the caller can say what it closed.
   */
  const remove = useCallback((id: string): RemoveOutcome => {
    const list = captureActive();
    const doomed = list.find(d => d.id === id);
    const out = removeDesktop(list, id);
    if (!out.removed || !doomed) return { removed: false, closedWindows: 0 };
    const closedWindows = openWindowCount(doomed);
    if (id === activeIdRef.current) {
      enter(out.desktops, out.nextActiveId);
    } else {
      // Deleting a world you are not in must not move you: the canvas keeps the
      // windows and the camera it has.
      setDesktops(out.desktops);
      desktopsRef.current = out.desktops;
      optsRef.current.markDirty();
      optsRef.current.saveNow(optsRef.current.capture().widgets);
    }
    return { removed: true, closedWindows };
  }, [captureActive, enter]);

  /**
   * Reads the desktops out of the saved layout, at boot.
   *
   * Installs the other worlds, the names, the active id and the decor, and
   * RETURNS the active desktop's own board so the caller can put that on the
   * canvas — or null when the file has nothing to say, in which case the top
   * level of the file is all there is.
   *
   * 🚨 Two places in one file describe the board the user was on: the active
   * desktop's record, and the top-level `widgets` duplicated for builds that
   * know nothing about desktops. They disagreed for a whole class of saves, and
   * the boot trusted the WRONG one — the duplicate, written by a saver running
   * one render behind the switch. Whichever way the write races, the record is
   * the one captured from the canvas at the moment it was left, so it is the
   * authority here and the duplicate stays a downgrade courtesy.
   */
  const restoreFromSaved = useCallback((saved: unknown): PersistedWidget[] | null => {
    const parsed = parseDesktops(saved);
    if (!parsed) return null;
    setDesktops(parsed.desktops);
    setActiveId(parsed.activeId);
    desktopsRef.current = parsed.desktops;
    activeIdRef.current = parsed.activeId;
    const active = parsed.desktops.find(d => d.id === parsed.activeId);
    // 🚨 A bare decor from the FILE must never erase a populated one already
    // live on screen — the file is shared across every window/profile this
    // app runs as (doc 95), so a save from a profile or a moment that never
    // had any decor is not proof this one has none. A DELIBERATE switch
    // (useDesktops' own `enter`) is not gated by this: going to an empty
    // desktop on purpose must keep working.
    if (active?.ornaments && !(isBareOrnaments(active.ornaments) && !isBareOrnaments(readOrnaments()))) {
      replaceOrnaments(active.ornaments);
    }
    // An EMPTY record is not a board: a file written before this feature, or a
    // desktop whose windows failed to parse, must fall back to the top level
    // rather than boot the user onto a canvas with nothing on it.
    return active && active.widgets.length > 0 ? active.widgets : null;
  }, []);

  /**
   * An uninstalled cartridge's windows on the OTHER desktops close, so none of
   * them reopens on files that are gone when its desktop is entered. The active
   * desktop is the canvas's to close. Returns how many were closed.
   */
  const closeCartridge = useCallback((pluginId: string): number => {
    const out = closeCartridgeElsewhere(desktopsRef.current, activeIdRef.current, pluginId);
    if (out.closed === 0) return 0;
    setDesktops(out.desktops);
    desktopsRef.current = out.desktops;
    optsRef.current.markDirty();
    return out.closed;
  }, []);

  /**
   * A launch means « here »: the cartridge's windows open on the OTHER desktops
   * close there (desktopModel.takeCartridgeElsewhere), and their records come
   * back so the canvas opens it here with the size it had. Returns [] when it
   * was open nowhere else, and then nothing is written.
   */
  const takeCartridge = useCallback((pluginId: string): PersistedWidget[] => {
    const out = takeCartridgeElsewhere(desktopsRef.current, activeIdRef.current, pluginId);
    if (out.taken.length === 0) return [];
    setDesktops(out.desktops);
    desktopsRef.current = out.desktops;
    optsRef.current.markDirty();
    return out.taken;
  }, []);

  /** The two fields the layout file gains, with the active desktop refreshed. */
  const getExtras = useCallback((): DesktopsExtras => {
    const list = captureActive();
    // The ref is updated but state is not: this runs from the autosave timer and
    // from beforeunload, where a re-render would be pointless work.
    desktopsRef.current = list;
    return serializeDesktops(list, activeIdRef.current);
  }, [captureActive]);

  const addVerdict = addDesktopVerdict(desktops, licensed);

  return {
    desktops,
    activeId,
    activeIndex: Math.max(0, desktops.findIndex(d => d.id === activeId)),
    canAdd: addVerdict === 'ok',
    /** 'license' = the add button stays and opens the license wall. */
    addVerdict,
    switchTo,
    step,
    createNew,
    rename,
    bindProject,
    showUnrouted,
    remove,
    closeCartridge,
    takeCartridge,
    restoreFromSaved,
    getExtras,
  };
}

/**
 * An uninstalled cartridge closes EVERYWHERE, not only where it is mounted.
 *
 * On this desktop a minimized or off-screen window is not mounted, so the
 * listener in PluginWidget never hears it. On the other desktops the window
 * would reopen on files that are gone the next time that desktop is entered.
 * Field report 2026-09-25: a window left running after the uninstall asked the
 * bridge for an unknown id every 2 s.
 *
 * Lives here rather than in SpatialCanvas so the wiring is tested without
 * mounting the canvas; the canvas passes the three things it owns.
 */
export function useCloseUninstalledCartridges(
  widgetsRef: RefObject<ReadonlyArray<Pick<PersistedWidget, 'id' | 'visible' | 'isPlugin' | 'pluginId'>>>,
  closeWidget: (id: string) => void,
  desktopsRef: RefObject<{ closeCartridge: (pluginId: string) => number } | null>,
): void {
  useEffect(() => {
    return window.mnemo.plugins.onChanged(({ pluginId, kind }) => {
      if (kind !== 'uninstalled') return;
      for (const w of widgetsRef.current ?? []) {
        if (w.visible && w.isPlugin && w.pluginId === pluginId) closeWidget(w.id);
      }
      desktopsRef.current?.closeCartridge(pluginId);
    });
  }, [widgetsRef, closeWidget, desktopsRef]);
}
