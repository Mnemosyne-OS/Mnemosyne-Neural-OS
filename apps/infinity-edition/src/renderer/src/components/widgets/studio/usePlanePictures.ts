// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * usePlanePictures — the bytes behind every plane, read through the host.
 *
 * The CSP forbids `file://`, so a board full of paths shows nothing until each
 * one is fetched. What is gathered here is a hundred-odd lines of caching,
 * ceilings and failure reporting that have nothing to do with drawing a board,
 * and nearly every line is a field lesson rather than a preference — which is
 * exactly why they belong together, with their scars written down.
 *
 * It hands back what the board needs (the pictures, and the reasons the missing
 * ones are missing) plus two verbs: `seed`, for pixels this window just made
 * and must not read back off the disk, and `retry`, because an unreadable
 * picture is usually a passing thing.
 *
 * @module studio/usePlanePictures
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { withIpcTimeout, readImageAsDataUrl } from '../../../lib/ipcTimeout';
import { note } from './studioErrors';

/** A read that never answers is the failure this ceiling was written for. */
const READ_TIMEOUT_MS = 15_000;

export interface PlanePictures {
  /** path → data URL. A missing entry is a picture not in hand YET. */
  urls: Record<string, string>;
  /** path → why it could not be read. Shown on the plane, never swallowed. */
  readErrors: Record<string, string>;
  /** Pixels this window made: held without a trip to the disk and back. */
  seed: (path: string, dataUrl: string) => void;
  /** Ask again for one file, dropping the stale reason while we wait. */
  retry: (path: string) => void;
}

/**
 * @param paths every plane's file, nulls included — the caller does not filter,
 *   and a board of pending planes is not a special case.
 */
export function usePlanePictures(paths: Array<string | null>): PlanePictures {
  const [urls, setUrls] = useState<Record<string, string>>({});
  /** Why a picture could not be read, per path — shown on its plane. */
  const [readErrors, setReadErrors] = useState<Record<string, string>>({});
  /**
   * Paths whose bytes are IN HAND, and paths being read right now.
   *
   * 🪤 One set called "asked" used to do both, and a path entered it BEFORE the
   * read returned. So a read that failed — or that was cut short when the
   * effect re-ran — marked its path as done forever, and the plane showed an
   * empty frame for the rest of the session. Whole boards came back from a
   * restart with their words and none of their pictures (field 2026-08-27).
   *
   * Two sets, and the difference between them is the whole fix: in flight is
   * temporary, in hand is final.
   */
  const loaded = useRef<Set<string>>(new Set());
  const inflight = useRef<Set<string>>(new Set());
  const mounted = useRef(true);

  // 🪤 The flag is raised in the BODY, not only lowered in the cleanup. Written
  // the short way — `useEffect(() => () => { mounted.current = false }, [])` —
  // it is a one-way switch: a hot reload (or any re-run of the effect) fires
  // the cleanup, nothing ever sets it back, and from then on every read that
  // returns is dropped by the `if (!mounted.current) return`. Measured in the
  // journal 2026-08-27: five rounds of four pictures, zero successes and zero
  // failures, while a freshly generated picture still displayed — because that
  // path never consults this flag. Restored boards came back wordless.
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  /**
   * Reads the bytes of some paths, one at a time.
   *
   * The CSP forbids file://, so every picture on this board comes through the
   * host — including the ones restored from a previous session. A read that
   * fails leaves its path OUT of the loaded set, so the next pass tries again,
   * and says why in the meantime instead of leaving an empty frame.
   */
  const readPixels = useCallback(async (paths: string[]) => {
    // 🪤 The renderer console is not the app journal: a picture that would not
    // load left its reason in DevTools, where nobody was looking, and the board
    // looked identically broken from the outside (field 2026-08-27, twice).
    // `logs.note` puts it in the file, marked as coming from this side.
    note(`[STUDIO] reading ${paths.length} picture(s) back`);
    for (const path of paths) {
      if (loaded.current.has(path) || inflight.current.has(path)) continue;
      inflight.current.add(path);
      try {
        // 🪤 BOUNDED, and with a second way home. Measured 2026-08-27 from the
        // journal: five attempts to read four restored pictures produced zero
        // successes AND zero failures — the invoke never settled, so the board
        // waited forever on a promise nobody would answer, in silence. An async
        // call with no ceiling is against this app's own rules (CONVENTIONS 9)
        // and this is what it costs. When the image reader does not answer,
        // the file is asked for again through the OTHER channel the house
        // already has, which is a different handler on a different lock.
        let data: string | null = null;
        try {
          const read = await withIpcTimeout(
            window.mnemo.stickers.imageData(path), 'stickers.imageData', READ_TIMEOUT_MS,
          );
          data = read?.success && read.data ? read.data : null;
          if (!data && read && !read.success) {
            note(`[STUDIO] picture refused: ${path} — ${read.error ?? 'no reason'}`);
          }
        } catch (err) {
          note(`[STUDIO] image reader did not answer for ${path} — ${err instanceof Error ? err.message : String(err)}; trying the file reader`);
          data = await readImageAsDataUrl(path);
        }
        const read = data ? { success: true as const, data } : { success: false as const, error: 'READ_FAILED' };
        if (!mounted.current) return;
        if (read?.success && read.data) {
          loaded.current.add(path);
          note(`[STUDIO] picture back: ${path}`);
          setUrls(prev => ({ ...prev, [path]: read.data as string }));
          setReadErrors(prev => {
            if (!prev[path]) return prev;
            const next = { ...prev };
            delete next[path];
            return next;
          });
        } else {
          // 🪤 This branch used to be silent: a refused read left no trace in
          // any log and no word on screen, which is why the missing pictures
          // took a file-by-file audit to explain.
          const why = read?.error ?? 'READ_FAILED';
          console.warn('[STUDIO] picture unreadable:', path, why);
          note(`[STUDIO] picture unreadable: ${path} — ${why}`);
          setReadErrors(prev => ({ ...prev, [path]: why }));
        }
      } catch (err) {
        const why = err instanceof Error ? err.message : String(err);
        console.warn('[STUDIO] picture unreadable:', path, why);
        note(`[STUDIO] picture read threw: ${path} — ${why}`);
        if (mounted.current) setReadErrors(prev => ({ ...prev, [path]: why }));
      } finally {
        inflight.current.delete(path);
      }
    }
  }, []);

  // 🪤 A fresh array arrives on every render, so this depends on the CONTENT of
  // the list, never on its identity. Keyed on the array itself the effect
  // re-runs forever, reading nothing and never settling.
  const key = paths.filter(Boolean).join('|');
  useEffect(() => {
    const missing = key.split('|').filter(p => p && !loaded.current.has(p) && !inflight.current.has(p));
    if (missing.length > 0) void readPixels(missing);
  }, [key, readPixels]);

  const seed = useCallback((path: string, dataUrl: string) => {
    loaded.current.add(path);
    setUrls(prev => ({ ...prev, [path]: dataUrl }));
  }, []);

  const retry = useCallback((path: string) => {
    // The reason goes first: a stale one under a spinner is the widget arguing
    // with itself.
    setReadErrors(prev => {
      if (!prev[path]) return prev;
      const next = { ...prev };
      delete next[path];
      return next;
    });
    void readPixels([path]);
  }, [readPixels]);

  return { urls, readErrors, seed, retry };
}
