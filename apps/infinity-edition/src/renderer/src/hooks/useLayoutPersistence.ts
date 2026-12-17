// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useLayoutPersistence — Auto-save widget layout every 60s + restore on mount
 *
 * Strategy:
 *   - On mount: load last saved layout from disk via IPC
 *   - Dirty flag: set to true when any widget moves/resizes/opens/closes
 *   - Interval (60s): if dirty → save via IPC + reset flag
 *   - beforeunload: immediate save as safety net
 *   - Nothing is written before the saved layout has been read (readRef)
 *
 * @module hooks/useLayoutPersistence
 */
import { useEffect, useRef, useCallback } from 'react';
import { refreshCartridgeNames } from '../lib/cartridgeNames';
import { deskPrefsChanged, deskPrefsForSave, deskPrefsWriteFailed, type DeskPrefsByOrigin } from '../lib/deskPrefs';

/** How long the boot waits for the installed cartridges before keeping the names it has. */
const NAMES_TIMEOUT_MS = 15_000;
import { saveWidgetGeometry } from '../components/widgets/widgetGeometryStore';

/** Serializable widget state (matches SpatialCanvas.WidgetState) */
export interface PersistedWidget {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  visible: boolean;
  zIndex: number;
  isPlugin?: boolean;
  pluginId?: string;
  pluginName?: string;
  widgetName?: string;
  entrypointUrl?: string;
  pluginIcon?: string;
  /**
   * A window of a cartridge's board (lib/cartridgeBoard): the cartridge id. Carried by the window
   * and saved with the layout, so « close one, the board closes » survives a reload (an in-memory
   * list did not: field, 08/10, « ça marche pas »).
   */
  boardOf?: string;
  /** A window a board opened HERE closed while it is open: the cartridge id. It comes back with the board's close. */
  boardHid?: string;
  /** Kept above every other window of the board (doc 156 lot 2). */
  onTop?: boolean;
}

export interface LayoutPreset {
  id: string;
  name: string;
  widgets: PersistedWidget[];
  createdAt: string;
  updatedAt: string;
}

const SAVE_INTERVAL_MS = 60_000; // 60 seconds

/**
 * The desk settings copy riding on every layout write (doc 194). Absent when
 * the boot read did not complete: main then keeps the copy on disk.
 */
function deskPrefsField(): { deskPrefs?: DeskPrefsByOrigin } {
  const deskPrefs = deskPrefsForSave();
  return deskPrefs ? { deskPrefs } : {};
}

/**
 * Fired when a whole layout takes over the canvas (boot restore or a preset).
 *
 * A widget's size lives inside its WidgetShell (a motion value seeded once at
 * mount), so a shell that is ALREADY mounted cannot learn a new size from the
 * canvas state — `initW`/`initH` are per-component constants that never change.
 * This event is how the layout reaches those live shells; each one picks its own
 * id out of the payload and resizes. Same idiom as the other cross-component
 * signals in the shell (mnemo:launch-cartridge, mnemo:quit-consolidate).
 */
export const LAYOUT_APPLIED_EVENT = 'mnemo:layout-applied';

/** Payload of {@link LAYOUT_APPLIED_EVENT} — the sizes the layout dictates. */
export interface LayoutAppliedDetail {
  sizes: Array<{ id: string; w: number; h: number }>;
}

/** Push a layout's sizes into the geometry store AND to the mounted shells. */
export function applyLayoutSizes(widgetList: PersistedWidget[]): void {
  for (const w of widgetList) saveWidgetGeometry(w.id, { w: w.w, h: w.h });
  const detail: LayoutAppliedDetail = {
    sizes: widgetList.map(w => ({ id: w.id, w: w.w, h: w.h })),
  };
  window.dispatchEvent(new CustomEvent<LayoutAppliedDetail>(LAYOUT_APPLIED_EVENT, { detail }));
}

/**
 * Extracts the display index from the window URL (?display=N), defaults to 0.
 * Exported for main.tsx, whose boot reads this display's layout file to
 * restore the desk settings before the first render (doc 194).
 */
export function getDisplayId(): number {
  try {
    const params = new URLSearchParams(window.location.search);
    return parseInt(params.get('display') ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

interface UseLayoutPersistenceOptions {
  /** Current widgets state */
  widgets: PersistedWidget[];
  /** State setter — called on load to restore layout */
  setWidgets: (widgets: PersistedWidget[]) => void;
  /** Called after layout is loaded from disk (or null if none) */
  onLoaded?: (loaded: boolean) => void;
  /** Extra top-level fields merged into the persisted layout (e.g. the canvas pan). */
  getExtras?: () => Record<string, unknown>;
  /** Handed the raw saved layout on restore, so the owner of those extras can
   *  read them back. Fires only when a saved layout exists. */
  onExtras?: (saved: Record<string, unknown>) => void;
}

/** What the mount-time loader reads and writes: the hook's refs, and the callbacks of its first render. */
interface LayoutLoad {
  displayId: { current: number };
  readRef: { current: boolean };
  dirtyRef: { current: boolean };
  widgetsRef: { current: PersistedWidget[] };
  onExtrasRef: { current: ((saved: Record<string, unknown>) => void) | undefined };
  setWidgets: (widgets: PersistedWidget[]) => void;
  onLoaded?: (loaded: boolean) => void;
  /** True once the hook that started the load has unmounted. */
  isCancelled: () => boolean;
}

/** Load on mount: reads this display's saved layout and puts it on the board. */
async function loadSavedLayout(load: LayoutLoad): Promise<void> {
  const { displayId, readRef, onExtrasRef, setWidgets, onLoaded, isCancelled } = load;
  try {
    const saved = await window.mnemo.layout.get(displayId.current);
    if (isCancelled()) return;
    readRef.current = true;
    if (saved && typeof saved === 'object') {
      onExtrasRef.current?.(saved as Record<string, unknown>);
    }
    if (saved && Array.isArray(saved.widgets) && saved.widgets.length > 0) {
      const widgetList = saved.widgets as PersistedWidget[];
      // Disk is the authority at boot: a shell already mounted (a
      // default-visible widget) must take the saved size, not its default.
      applyLayoutSizes(widgetList);
      setWidgets(widgetList);
      onLoaded?.(true);
      refreshSavedNames(load, widgetList);
    } else {
      onLoaded?.(false);
    }
  } catch (err) {
    console.error('[LAYOUT] Failed to load saved layout — nothing will be saved this session, the file on disk is kept as it is:', err);
    onLoaded?.(false);
  }
}

/** A cartridge renamed since its window was saved: the window takes today's name. */
function refreshSavedNames(load: LayoutLoad, widgetList: PersistedWidget[]): void {
  const { widgetsRef, dirtyRef, setWidgets, isCancelled } = load;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), NAMES_TIMEOUT_MS); });
  void Promise.race([window.mnemo.plugins.getInstalled(), late]).then((res) => {
    clearTimeout(timer);
    if (isCancelled() || !res?.success || !res.plugins) return;
    const base = widgetsRef.current.length ? widgetsRef.current : widgetList;
    const next = refreshCartridgeNames(base, res.plugins);
    if (next !== base) { setWidgets(next); dirtyRef.current = true; }
  }, (err: unknown) => { clearTimeout(timer); console.warn('[LAYOUT] Cartridge names not refreshed:', err); });
}

export function useLayoutPersistence({ widgets, setWidgets, onLoaded, getExtras, onExtras }: UseLayoutPersistenceOptions) {
  const dirtyRef = useRef(false);
  /**
   * 🚨 True once the file on disk has been READ (a layout, or "there is none").
   * Every write waits for it. A board marks itself dirty from its first render
   * (the locked board's ResizeObserver pulls windows in on the first
   * measurement), so a window closed or reloaded before the read landed wrote
   * the catalogue default with a single desktop over the person's file: eight
   * desktops gone on 2026-10-28, from a reload that came 1 s after a mount.
   * A read that FAILED leaves it false for the session: what is on disk is then
   * unknown, and overwriting the unknown is the one write that cannot be undone.
   */
  const readRef = useRef(false);
  const widgetsRef = useRef(widgets);
  const displayId = useRef(getDisplayId());
  // Same stale-closure guard as widgetsRef: the interval/beforeunload savers and
  // the mount-time loader must see the CURRENT callbacks.
  const getExtrasRef = useRef(getExtras);
  getExtrasRef.current = getExtras;
  const onExtrasRef = useRef(onExtras);
  onExtrasRef.current = onExtras;

  // Keep ref in sync with latest state (avoids stale closures in interval/beforeunload)
  useEffect(() => {
    widgetsRef.current = widgets;
  }, [widgets]);

  // ── Load on mount ────────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    void loadSavedLayout({
      displayId, readRef, dirtyRef, widgetsRef, onExtrasRef, setWidgets, onLoaded,
      isCancelled: () => cancelled,
    });
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Save function ────────────────────────────────────────────────────────
  /**
   * Writes the layout now.
   *
   * 🪤 `board` exists because `widgetsRef` lags by one render: it is filled from
   * an effect, so a caller that changes the board and asks for a save IN THE
   * SAME event handler (the desktop switch does exactly that) would persist the
   * board it just left. The desktops then wrote the OLD world's windows at the
   * top level under the NEW world's id, and the next boot opened the wrong
   * desktop. Callers holding a fresher list hand it over.
   */
  const save = useCallback((board?: PersistedWidget[]) => {
    if (!readRef.current) {
      console.warn('[LAYOUT] Save skipped: the saved layout has not been read yet');
      return;
    }
    const data = {
      widgets: board ?? widgetsRef.current,
      ...(getExtrasRef.current?.() ?? {}),
      ...deskPrefsField(),
      savedAt: new Date().toISOString(),
    };
    // A write that did not land, refused by main or lost on the way: the desk
    // settings copy is unknown again, and the next tick writes it.
    const failed = (why: unknown): void => {
      if (data.deskPrefs) deskPrefsWriteFailed();
      console.warn('[LAYOUT] Failed to save:', why);
    };
    window.mnemo.layout.save(displayId.current, data)
      .then((r) => { if (r && r.success === false) failed(r.error); })
      .catch(failed);
  }, []);

  // ── Dirty flag setter ────────────────────────────────────────────────────
  const markDirty = useCallback(() => {
    dirtyRef.current = true;
  }, []);

  // ── Interval: save every 60s if dirty ────────────────────────────────────
  useEffect(() => {
    const timer = setInterval(() => {
      // Not read yet: the flag stays up, the next tick after the read saves.
      if ((dirtyRef.current || deskPrefsChanged()) && readRef.current) {
        save();
        dirtyRef.current = false;
      }
    }, SAVE_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [save]);

  // ── beforeunload: save immediately on close ──────────────────────────────
  useEffect(() => {
    const handleUnload = () => {
      // Not read yet: this board is the default, never the person's (see readRef).
      if ((dirtyRef.current || deskPrefsChanged()) && readRef.current) {
        // sendSync, not the async save() above: this handler cannot usefully
        // await, and an un-awaited invoke can lose the race against the
        // window (and the process that would have delivered its reply) being
        // torn down — the resize/move made seconds before quit then survives
        // in widgetGeometryStore (written synchronously) but not on disk, and
        // the next boot frames the board for a size the widget no longer has.
        try {
          const data = {
            widgets: widgetsRef.current,
            ...(getExtrasRef.current?.() ?? {}),
            ...deskPrefsField(),
            savedAt: new Date().toISOString(),
          };
          window.mnemo.layout.saveSync(displayId.current, data);
        } catch (err) {
          // Best effort: the window is closing, there is no user-facing surface
          // left to report to, but the failure is still worth a log line.
          console.warn('[LAYOUT] beforeunload save failed:', err);
        }
      }
    };

    window.addEventListener('beforeunload', handleUnload);
    return () => window.removeEventListener('beforeunload', handleUnload);
  }, []);

  // ── Preset operations ────────────────────────────────────────────────────

  const savePreset = useCallback(async (name: string): Promise<boolean> => {
    try {
      await window.mnemo.layout.savePreset(name, widgetsRef.current);
      return true;
    } catch (err) {
      console.warn('[LAYOUT] Failed to save preset:', err);
      return false;
    }
  }, []);

  const loadPreset = useCallback(async (presetId: string): Promise<boolean> => {
    try {
      const preset = await window.mnemo.layout.loadPreset(presetId);
      if (preset && Array.isArray(preset.widgets)) {
        const widgetList = preset.widgets as PersistedWidget[];
        // A preset owns the sizes it carries: resize the live shells AND record
        // the sizes, otherwise a widget reopened later would restore the size it
        // had BEFORE the preset was applied and quietly undo it.
        applyLayoutSizes(widgetList);
        setWidgets(widgetList);
        // 🚨 Applying a preset replaces the WHOLE board and nothing marked the
        // layout dirty, so quitting straight afterwards wrote nothing — the
        // preset was gone at the next boot, and the only way to keep it was to
        // happen to move a window first.
        //
        // Dirty rather than the immediate write a desktop switch does, and the
        // difference is what is at stake: a desktop exists ONLY in this file,
        // so losing the sixty seconds after a switch loses the world. A preset
        // is its own file — the worst a crash costs here is applying it again.
        // The interval and beforeunload write the merged board the canvas
        // actually holds; `widgetList` above is the preset before the catalogue
        // rows are folded in, so waiting also keeps the file's two halves
        // describing the same board.
        markDirty();
        return true;
      }
      return false;
    } catch (err) {
      console.warn('[LAYOUT] Failed to load preset:', err);
      return false;
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const listPresets = useCallback(async (): Promise<{ id: string; name: string; createdAt: string; updatedAt: string }[]> => {
    try {
      return await window.mnemo.layout.listPresets() ?? [];
    } catch (err) {
      console.warn('[LAYOUT] Failed to list presets:', err);
      return [];
    }
  }, []);

  const deletePreset = useCallback(async (presetId: string): Promise<boolean> => {
    try {
      await window.mnemo.layout.deletePreset(presetId);
      return true;
    } catch (err) {
      console.warn('[LAYOUT] Failed to delete preset:', err);
      return false;
    }
  }, []);

  return {
    markDirty,
    savePreset,
    loadPreset,
    listPresets,
    deletePreset,
    saveNow: save,
  };
}
