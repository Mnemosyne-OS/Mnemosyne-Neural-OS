// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useGalleryDropZone — the gallery's OS-file drop target, near or far.
 *
 * 🚨 THE DROP IS HANDLED NATIVELY, NOT WITH REACT'S onDrop (doc 96 §10.1 —
 * same fix as todo/todoDragDrop.ts's useDropZone and the studio's
 * PlaneLayers). The canvas root (CanvasCapture) attaches its own
 * `addEventListener('dragover'/'drop', …)` directly on the plane, which sits
 * BELOW the app's React root in the DOM — so on the way up, that native
 * listener fires and settles the event's fate BEFORE React's own delegated
 * dispatch ever reaches a widget's `onDrop` prop. A plain React handler here
 * silently never ran (field: "aucune erreur visible" — there is no error,
 * the handler simply never fired). Stopping the event on THIS zone keeps the
 * canvas out of it, and that is also the only way to make the drop land here
 * at all — hence a native listener, not a React one.
 *
 * 🪤 The zone is a STATE-tracked element (a callback ref), never a plain
 * `useRef`: near/far swap the whole subtree, and an effect keyed on a ref
 * that never re-renders would not learn a new element arrived.
 */
import { useEffect, useRef, useState } from 'react';

/** A drag carrying MNEMO_IMAGES_MIME (a gallery selection dragged for the
 *  chat) or the viewer's plain-text path never has dataTransfer.types
 *  include 'Files' — only a real OS/browser file drop does, so this zone
 *  never intercepts the gallery's own in-app drags. */
const hasFilePayload = (dt: DataTransfer | null): boolean => !!dt?.types.includes('Files');

/**
 * 🚨 An image dragged out of a WEB PAGE often carries no file at all — just its
 * URL. Chromium synthesizes a file for it only sometimes, which is what "it
 * worked once and then not" looks like from the outside (field 2026-09-15).
 * A zone that opts in with `onDrop` accepts that payload too; the default stays
 * files-only, so the gallery's own in-app drags keep passing straight through.
 */
const hasUrlPayload = (dt: DataTransfer | null): boolean =>
  !!dt && (dt.types.includes('text/uri-list') || dt.types.includes('text/plain'));

export interface GalleryDropZoneOptions {
  /** A drop with nothing to land in (no vault displayed) is left alone. */
  enabled: boolean;
  /** Files-only zone: called with the OS files of the drop. */
  onFiles?: (files: File[]) => void;
  /**
   * Widens the zone to any image source and hands over the WHOLE DataTransfer.
   * Takes precedence over `onFiles` — a zone declares one shape, not both.
   */
  onDrop?: (dt: DataTransfer) => void;
  /**
   * With `onDrop`: take EVERY drop, including a payload this module cannot name,
   * so the zone can say what it could not use. For a dedicated target that owns
   * its area (a field in a modal) — never for one sitting on the plane.
   */
  claimAll?: boolean;
}

/**
 * What THIS zone counts as something it can take.
 *
 * 🚨 A zone that declares `onDrop` claims EVERY drop while it is enabled, not
 * only the payloads this module can name. It is a dedicated target inside a
 * modal — nothing else is listening for those events — and the alternative is
 * the failure that made a broken drop impossible to report (field 2026-09-15,
 * « marche pas »): an unrecognised payload returned here, `onDrop` was never
 * called, and NOTHING appeared on screen. A refusal the human can read is worth
 * more than a payload test that is right in the abstract.
 *
 * The files-only zones keep the narrow rule: they sit on the plane, where the
 * gallery's own in-app drags must pass straight through them.
 */
const accepts = (dt: DataTransfer | null, opts: GalleryDropZoneOptions): boolean =>
  hasFilePayload(dt) || (!!opts.onDrop && (hasUrlPayload(dt) || opts.claimAll === true));

/** @returns whether a file is currently being dragged over the zone. */
export function useGalleryDropZone(el: HTMLElement | null, opts: GalleryDropZoneOptions): boolean {
  const [dragOver, setDragOver] = useState(false);
  const optsRef = useRef(opts);
  optsRef.current = opts;

  useEffect(() => {
    if (!el) return;
    const onEnter = (e: DragEvent): void => {
      if (!optsRef.current.enabled || !accepts(e.dataTransfer, optsRef.current)) return;
      e.stopPropagation();
      e.preventDefault();
      setDragOver(true);
    };
    const onOver = (e: DragEvent): void => {
      if (!optsRef.current.enabled || !accepts(e.dataTransfer, optsRef.current)) return;
      e.stopPropagation();
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const onLeave = (e: DragEvent): void => {
      // Fires for every child crossed too; only a leave past the zone's own
      // boundary counts, or the overlay flickers off between two cells.
      const to = e.relatedTarget;
      if (to instanceof Node && el.contains(to)) return;
      setDragOver(false);
    };
    const onDrop = (e: DragEvent): void => {
      setDragOver(false);
      if (!optsRef.current.enabled || !accepts(e.dataTransfer, optsRef.current)) return;
      e.stopPropagation();
      e.preventDefault();
      if (optsRef.current.onDrop) {
        if (e.dataTransfer) optsRef.current.onDrop(e.dataTransfer);
        return;
      }
      optsRef.current.onFiles?.(Array.from(e.dataTransfer?.files ?? []));
    };
    el.addEventListener('dragenter', onEnter);
    el.addEventListener('dragover', onOver);
    el.addEventListener('dragleave', onLeave);
    el.addEventListener('drop', onDrop);
    return () => {
      el.removeEventListener('dragenter', onEnter);
      el.removeEventListener('dragover', onOver);
      el.removeEventListener('dragleave', onLeave);
      el.removeEventListener('drop', onDrop);
    };
  }, [el]);

  return dragOver;
}
