// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useAudioImport — dropping an audio file onto the recorder, or picking one.
 *
 * 🚨 The drop itself is `useGalleryDropZone`, the house zone, not a second
 * implementation. It already carries the lessons this would have had to learn
 * again: the listener is NATIVE (the canvas attaches its own `drop` below the
 * React root, so a React `onDrop` here never fires), the element is tracked in
 * STATE (a callback ref, because a plain ref never re-renders the effect), the
 * `dragleave` of a child does not count as leaving (or the zone flickers while
 * the pointer crosses its own text), and the cursor is told it may copy.
 *
 * ## Folders (doc 112 §13)
 *
 * 🚨 Every dropped path goes to main, the ones without an audio extension
 * too. A `File` dropped in the window does not say whether it is a folder, and
 * « Interviews 2024.03 » looks like a file with an odd extension: only main can
 * `stat` it. A path that turns out to be a file main cannot decode comes back
 * refused BY NAME, exactly as the zone used to refuse it itself.
 *
 * @module widgets/recorder/useAudioImport
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useGalleryDropZone } from '../galleryDropZone';
import { filePathOf } from '../../../lib/filePathOf';

export interface AudioImport {
  /** Something is being dragged over the zone right now. */
  over: boolean;
  /** The file being decoded, or null. One at a time, in order. */
  busyName: string | null;
  /** When the current import began, for a clock. Null when nothing is running. */
  busySince: number | null;
  /** Files handled so far out of all of them, once main has counted. Null otherwise. */
  progress: { done: number; total: number } | null;
  /** Files that could not be imported, with the reason main gave per file. */
  failed: { name: string; error: string }[];
  /** Folders past the file cap: what was kept, out of how many found. */
  truncated: { name: string; kept: number; found: number }[];
  /** Files were imported but their batch could not be saved: why. */
  batchError: string | null;
  /** Attach to the drop zone element. */
  zoneRef: (el: HTMLElement | null) => void;
  /** Open the OS picker. Cancelling imports nothing and says nothing. */
  browse: () => void;
  /** Open the OS picker for FOLDERS: each one becomes a batch. */
  browseFolder: () => void;
}

/** Imports dropped or picked audio, one batch at a time. A file it cannot
 *  decode is refused out loud in `failed`; `onImported` runs when at least one
 *  file made it, even in a partial batch. */
export function useAudioImport(onImported: () => void): AudioImport {
  const [busyName, setBusyName] = useState<string | null>(null);
  const [busySince, setBusySince] = useState<number | null>(null);
  const [failed, setFailed] = useState<{ name: string; error: string }[]>([]);
  const [truncated, setTruncated] = useState<{ name: string; kept: number; found: number }[]>([]);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  /** 🪤 The element in STATE, never a ref: the zone is unmounted and remounted
   *  as the widget swaps views, and an effect keyed on a ref would not learn. */
  const [zone, setZone] = useState<HTMLElement | null>(null);
  const alive = useRef(true);
  /** One import at a time: the decoder is the sidecar, which serialises. */
  const running = useRef(false);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  /**
   * Main's count, pushed per file. Only read while THIS hook is importing: a
   * second recorder window shows its own import, not the other one's.
   *
   * 🚨 The refusals ride on it too, so a file that is not audio is named
   * while the others are still decoding — not minutes later, at the end.
   */
  useEffect(() => window.mnemo.recorder.onImport((p) => {
    if (!alive.current || !running.current) return;
    if (!p) { setProgress(null); return; }
    setProgress({ done: p.done, total: p.total });
    setBusyName(p.name);
    if (Array.isArray(p.failed)) setFailed(p.failed);
  }), []);

  /** Hand paths to main, which sorts folders from files and answers per file. */
  const send = useCallback(async (paths: string[]) => {
    const [first] = paths;
    if (first === undefined || running.current) return;
    running.current = true;
    setFailed([]);
    setTruncated([]);
    setBatchError(null);
    setProgress(null);
    // The first name until main has counted; then main says which one it is on.
    setBusyName(first.split(/[\\/]/).pop() ?? first);
    setBusySince(Date.now());
    try {
      const res = await window.mnemo.recorder.import(paths);
      if (!alive.current) return;
      if (!res.success) setFailed([{ name: '', error: res.error ?? 'IMPORT_FAILED' }]);
      else if (res.data) {
        setFailed(res.data.failed);
        // `?? []` / `?? null`: an older main answers without them.
        setTruncated(res.data.truncated ?? []);
        setBatchError(res.data.batchError ?? null);
        // Refresh even for a partial batch: the ones that worked are there.
        if (res.data.imported.length > 0) onImported();
      }
    } catch (err) {
      if (alive.current) setFailed([{ name: '', error: err instanceof Error ? err.message : String(err) }]);
    } finally {
      running.current = false;
      if (alive.current) { setBusyName(null); setBusySince(null); setProgress(null); }
    }
  }, [onImported]);

  /**
   * Everything dropped goes to main (see the module note on folders).
   *
   * 🎭 Still refused OUT LOUD: main names each file it cannot decode, and the
   * zone shows them. Dropping something and seeing nothing happen is the
   * failure this zone exists to avoid.
   */
  const takeFiles = useCallback((files: File[]) => {
    // `File.path` is gone since Electron 32: the path comes from the preload
    // (`webUtils.getPathForFile`), read by filePathOf.
    const paths = files
      .map(f => filePathOf(f))
      .filter((p): p is string => p !== null);
    void send(paths);
  }, [send]);

  const over = useGalleryDropZone(zone, {
    // Refused while one is decoding: the sidecar takes them one at a time, and
    // a zone that accepts a second drop it will silently ignore is worse than
    // one that visibly does not light up.
    enabled: busyName === null,
    onFiles: takeFiles,
  });

  const pick = useCallback((folder: boolean) => {
    void (async () => {
      const res = await window.mnemo.recorder.pickAudio(folder ? { folder: true } : undefined);
      if (!alive.current) return;
      if (!res.success) { setFailed([{ name: '', error: res.error ?? 'PICKER_FAILED' }]); return; }
      // An empty list is a cancel, and a cancel says nothing at all.
      await send(res.data?.paths ?? []);
    })();
  }, [send]);
  const browse = useCallback(() => pick(false), [pick]);
  const browseFolder = useCallback(() => pick(true), [pick]);

  return {
    over, busyName, busySince, progress, failed, truncated, batchError,
    zoneRef: setZone, browse, browseFolder,
  };
}
