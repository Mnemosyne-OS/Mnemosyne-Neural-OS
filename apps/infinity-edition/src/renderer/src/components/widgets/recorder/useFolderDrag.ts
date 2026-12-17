// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useFolderDrag — a recording dragged onto a folder (doc 112 §18).
 *
 * The drop target is read from the DOM under the pointer: every folder (a
 * card in the list, a tile, an entry of the sidebar) carries
 * `data-rec-folder="<batch id>"`, and the zone itself carries ROOT_FOLDER, so
 * a drop anywhere inside the library that is not a folder means « outside
 * every folder ». `closest()` decides, so a row inside a folder card lands in
 * that folder.
 *
 * 🚨 The drop is the house zone (`useDropZone`, written for the to-do list),
 * handled NATIVELY: the canvas listens for drops to import files, and a React
 * `onDrop` arrives after it. A file dragged in from the desktop is not ours
 * (`enabled` is false) and still reaches the import zone untouched.
 *
 * @module widgets/recorder/useFolderDrag
 */
import { useCallback, useEffect, useRef, useState, type DragEvent as ReactDragEvent } from 'react';
import { useDropZone, valueAt } from '../todo/todoDragDrop';
import { FOLDER_ATTR, RECORDING_MIME, ROOT_FOLDER, dragIdsFor } from './batchModel';

export interface FolderDrag {
  /** The recordings in the air, or null when nothing is dragged. */
  dragging: string[] | null;
  /** The target under the pointer (a batch id or ROOT_FOLDER), or null. */
  over: string | null;
  /** Where drops are listened for. An element, not a ref: the view that owns it can be swapped. */
  zoneRef: (el: HTMLElement | null) => void;
  /** A row's `onDragStart`. */
  start: (e: ReactDragEvent, sessionId: string) => void;
}

/**
 * @param selected What is selected now: a selected recording carries the selection.
 * @param onDrop   Called once per drop, with the folder (`null` = outside every folder).
 * @param autoScroll Scroll the zone near its edges (the list view, where the zone scrolls).
 */
export function useFolderDrag(
  selected: ReadonlySet<string>,
  onDrop: (ids: string[], folderId: string | null) => void,
  autoScroll: boolean,
): FolderDrag {
  const [zone, setZone] = useState<HTMLElement | null>(null);
  const [dragging, setDragging] = useState<string[] | null>(null);
  const [over, setOver] = useState<string | null>(null);
  // Read during dragover, where React state from the same gesture may not have landed yet.
  const draggingRef = useRef<string[] | null>(null);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const onDropRef = useRef(onDrop);
  onDropRef.current = onDrop;

  const end = useCallback((): void => {
    draggingRef.current = null;
    setDragging(null);
    setOver(null);
  }, []);

  useDropZone(zone, {
    enabled: () => draggingRef.current !== null,
    onOver: (e) => {
      const target = valueAt(e, FOLDER_ATTR);
      setOver(prev => (prev === target ? prev : target));
    },
    onDrop: (e) => {
      const ids = draggingRef.current;
      const target = valueAt(e, FOLDER_ATTR);
      end();
      if (ids && target) onDropRef.current(ids, target === ROOT_FOLDER ? null : target);
    },
    onLeave: () => setOver(null),
    autoScroll,
  });

  // ESC, a drop outside the window, a drop the zone refused: `dragend` is the
  // one event that always arrives, so the gesture always ends (rule 10).
  useEffect(() => {
    if (!dragging) return undefined;
    const onEnd = (): void => end();
    document.addEventListener('dragend', onEnd);
    return () => document.removeEventListener('dragend', onEnd);
  }, [dragging, end]);

  const start = (e: ReactDragEvent, sessionId: string): void => {
    const ids = dragIdsFor(sessionId, selectedRef.current);
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      // Chromium refuses a drag with no payload; the ids themselves travel in
      // the ref, because the payload cannot be read during dragover.
      e.dataTransfer.setData(RECORDING_MIME, ids.join(','));
    }
    draggingRef.current = ids;
    setDragging(ids);
  };

  return { dragging, over, zoneRef: setZone, start };
}
