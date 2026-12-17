// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useStudioClipboard — Ctrl+C, Ctrl+X, Ctrl+V on the planes (doc 92 §17.5-17.6).
 *
 * Copy takes the picked planes; cut takes them and removes them (one undoable
 * step); paste puts copies on the board of whatever plan is open, so a cut in
 * one plan and a paste in another MOVES planes between plans. Each paste is one
 * undoable step and selects what it pasted.
 *
 * Ctrl+V is read from the real PASTE event, so the most recent copy wins, as
 * everywhere else: a copy in the studio leaves a marker in the system
 * clipboard (`clipMarker`); if the paste still carries it, the planes come; if
 * it carries an image instead (copied from a web page since), the IMAGE
 * becomes a new plane. Anything else is left to the canvas's own paste.
 *
 * 🚨 The keys are only taken while the studio is the thing being worked in
 * (`isActive`), and never from a text field or a text selection: Ctrl+C
 * anywhere else on the canvas must keep copying text.
 *
 * ⚠️ A cut does NOT retire the files: the planes are on their way to another
 * plan, and a plan switch empties the stack, which would delete the very
 * pictures the clipboard is carrying.
 *
 * @module studio/useStudioClipboard
 */
import { useCallback, useEffect, useRef } from 'react';
import { clipMarker, pastePlanes, readClip, writeClip } from './planeClipboard';
import type { Artboard } from './studioBoardStore';

export interface StudioClipboardDeps {
  boards: Artboard[];
  /** The picked planes, primary first. */
  picked: string[];
  docId: string;
  /** Where the eye is, in board points: a paste from elsewhere lands there. */
  viewCenter: () => { x: number; y: number };
  /** True while the studio is where the human last worked. */
  isActive: () => boolean;
  removePlanes: (ids: string[], label: string, opts?: { keepFiles?: boolean }) => void;
  addPlanes: (made: Artboard[], label: string) => void;
  select: (ids: string[]) => void;
  /** An image pasted from outside (a web page, a screenshot): make it a plane. */
  pasteImage: (file: File) => void;
  setNotice: (text: string | null) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

/** True when the key belongs to whatever is being typed in, not to the board. */
export function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  const tag = el?.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!el?.isContentEditable;
}

export function useStudioClipboard(deps: StudioClipboardDeps): {
  copy: () => boolean;
  cut: () => boolean;
  pasteNow: () => boolean;
} {
  const {
    boards, picked, docId, viewCenter, isActive, removePlanes, addPlanes, select, pasteImage, setNotice, t,
  } = deps;
  /** Whether the marker reached the system clipboard. When it could not, a paste with no image is ours. */
  const markerOnSystem = useRef(false);

  /** The picked planes, in stacking order (back first), so a paste keeps who covers whom. */
  const pickedPlanes = useCallback((): Artboard[] => {
    const want = new Set(picked);
    return boards.filter(b => want.has(b.id));
  }, [boards, picked]);

  /** Leaves the marker in the system clipboard. A refusal is remembered, never thrown. */
  const mark = useCallback(() => {
    markerOnSystem.current = false;
    const marker = clipMarker();
    const write = navigator.clipboard?.writeText;
    if (!marker || typeof write !== 'function') return;
    write.call(navigator.clipboard, marker)
      .then(() => { markerOnSystem.current = true; })
      .catch((err: unknown) => {
        console.warn('[STUDIO] the system clipboard refused the copy marker:', err);
      });
  }, []);

  const copy = useCallback((): boolean => {
    const planes = pickedPlanes();
    if (planes.length === 0) return false;
    writeClip({ planes, fromDoc: docId });
    mark();
    setNotice(t('imageStudio.clipCopied', { count: planes.length }));
    return true;
  }, [pickedPlanes, docId, mark, setNotice, t]);

  const cut = useCallback((): boolean => {
    const planes = pickedPlanes();
    if (planes.length === 0) return false;
    writeClip({ planes, fromDoc: docId });
    mark();
    removePlanes(planes.map(p => p.id), t('imageStudio.historyCut'), { keepFiles: true });
    setNotice(t('imageStudio.clipCut', { count: planes.length }));
    return true;
  }, [pickedPlanes, docId, mark, removePlanes, setNotice, t]);

  /** Puts the copied planes on this board, now. */
  const pasteNow = useCallback((): boolean => {
    const from = readClip();
    if (!from) return false;
    const made = pastePlanes(from, boards, docId, viewCenter(), Date.now());
    addPlanes(made, t('imageStudio.historyPaste'));
    select(made.map(p => p.id).reverse());
    return true;
  }, [boards, docId, viewCenter, addPlanes, select, t]);

  // Ctrl+C / Ctrl+X: the planes, when some are picked and no text is selected.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      const key = e.key.toLowerCase();
      if (key !== 'c' && key !== 'x') return;
      if (typing(e.target) || !isActive()) return;
      // Text selected on screen is what Ctrl+C means there, not the planes.
      if ((window.getSelection?.()?.toString() ?? '') !== '') return;
      if (key === 'c' ? copy() : cut()) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [copy, cut, isActive]);

  // Ctrl+V: the paste event itself, in the capture phase, so the studio answers
  // before the canvas's own paste (which would open the capture window).
  useEffect(() => {
    const onPaste = (e: ClipboardEvent): void => {
      if (typing(e.target) || !isActive()) return;
      const data = e.clipboardData;
      const text = data?.getData('text/plain') ?? '';
      const image = [...(data?.items ?? [])]
        .find(i => i.kind === 'file' && i.type.startsWith('image/'))
        ?.getAsFile() ?? null;
      const marker = clipMarker();
      const ours = marker !== null && (text === marker || (!markerOnSystem.current && !image));
      if (ours) {
        e.preventDefault();
        e.stopImmediatePropagation();
        pasteNow();
        return;
      }
      if (image) {
        e.preventDefault();
        e.stopImmediatePropagation();
        pasteImage(image);
      }
    };
    window.addEventListener('paste', onPaste, true);
    return () => window.removeEventListener('paste', onPaste, true);
  }, [isActive, pasteNow, pasteImage]);

  return { copy, cut, pasteNow };
}
