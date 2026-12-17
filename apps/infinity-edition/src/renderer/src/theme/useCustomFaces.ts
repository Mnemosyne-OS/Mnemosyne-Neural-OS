// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useCustomFaces — the assistant's faces of one's own (doc 180 §11): the
 * faces read from a photo and kept by main, one file each in
 * `~/.mnemosyne/faces/` (faces:list / faces:save / faces:delete).
 *
 * One list per window, fetched the first time something asks for it and kept:
 * the Profile card and the board read the same copy. A save or a delete
 * updates it in place and tells every reader.
 *
 * @module theme/useCustomFaces
 */
import { useEffect, useMemo, useState } from 'react';
import { withIpcTimeout } from '../lib/ipcTimeout';
import { createPortraitFigure, type PortraitFigure, type PortraitSpec } from '@mnemosyne_os/avatar/portraitFigure';
import { isRobotId } from '@mnemosyne_os/avatar/robotRecipes';
import { robotFigure } from '@mnemosyne_os/avatar/robotSpec';

export interface CustomFace { id: string; name: string; createdAt: number; spec: PortraitSpec; /** The picture it was read from. */ source?: string }

export type CustomFacesState =
  | { status: 'loading'; faces: CustomFace[] }
  | { status: 'error'; faces: CustomFace[]; error: string }
  | { status: 'ready'; faces: CustomFace[] };

/** A face of one's own is named by the id main gave it. */
export const CUSTOM_FACE_RE = /^face-[a-z0-9]{6,32}$/;
export const isCustomFaceId = (v: unknown): v is `face-${string}` => typeof v === 'string' && CUSTOM_FACE_RE.test(v);


let state: CustomFacesState = { status: 'loading', faces: [] };
let started = false;
const listeners = new Set<(s: CustomFacesState) => void>();
const figures = new Map<string, PortraitFigure>();

function set(next: CustomFacesState): void {
  state = next;
  for (const l of listeners) l(state);
}


/** Reads the list from main (again). */
export async function refreshCustomFaces(): Promise<void> {
  started = true;
  try {
    const res = await withIpcTimeout(window.mnemo.faces.list(), 'faces:list');
    if (!res.success) throw new Error(res.error ?? 'faces:list failed');
    set({ status: 'ready', faces: (res.data ?? []) as CustomFace[] });
  } catch (err) {
    console.error('[useCustomFaces] the faces could not be listed:', err);
    set({ status: 'error', faces: state.faces, error: err instanceof Error ? err.message : String(err) });
  }
}

/**
 * Keeps a face read from a photo; the saved face, or the error main gave. With
 * `replace`, that kept face is read again in place: same tile, new points.
 */
export async function saveCustomFace(
  name: string, spec: PortraitSpec, opts: { replace?: string; source?: string } = {},
): Promise<{ ok: true; face: CustomFace } | { ok: false; error: string }> {
  try {
    const res = await withIpcTimeout(window.mnemo.faces.save({
      name, spec, ...(opts.replace ? { id: opts.replace } : {}), ...(opts.source ? { source: opts.source } : {}),
    }), 'faces:save');
    if (!res.success || !res.data) return { ok: false, error: res.error ?? 'faces:save failed' };
    const face = res.data as CustomFace;
    figures.delete(face.id);
    set({ status: 'ready', faces: state.faces.some(f => f.id === face.id) ? state.faces.map(f => (f.id === face.id ? face : f)) : [...state.faces, face] });
    return { ok: true, face };
  } catch (err) {
    console.error('[useCustomFaces] the face could not be saved:', err);
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Deletes a face of one's own. */
export async function deleteCustomFace(id: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await withIpcTimeout(window.mnemo.faces.delete({ id }), 'faces:delete');
    // Already gone is what was asked.
    if (!res.success && res.error !== 'NOT_FOUND') return { ok: false, error: res.error ?? 'faces:delete failed' };
    figures.delete(id);
    set({ ...state, faces: state.faces.filter(f => f.id !== id) } as CustomFacesState);
    return { ok: true };
  } catch (err) {
    console.error('[useCustomFaces] the face could not be deleted:', err);
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** The faces of one's own; `active` false never asks main (the board, with a built-in face). */
export function useCustomFaces(active = true): CustomFacesState {
  const [s, setS] = useState(state);
  useEffect(() => {
    if (!active) return;
    listeners.add(setS);
    setS(state);
    if (!started) void refreshCustomFaces();
    return () => { listeners.delete(setS); };
  }, [active]);
  return s;
}

/** A saved face as a figure the backdrop draws, built once per face. */
export function figureForFace(face: CustomFace): PortraitFigure {
  let f = figures.get(face.id);
  if (!f) { f = createPortraitFigure(face.spec); figures.set(face.id, f); }
  return f;
}

/** The figure of a face of one's own, or null while it loads or when it is gone. */
export function useCustomFaceFigure(id: string): { figure: PortraitFigure | null; status: CustomFacesState['status'] | 'missing' } {
  const custom = isCustomFaceId(id);
  const s = useCustomFaces(custom);
  const face = custom ? s.faces.find(f => f.id === id) : undefined;
  const figure = useMemo(() => (face ? figureForFace(face) : null), [face]);
  // A shipped robot (doc 181 §12.2): drawn from its recipe, never a face of one's own, no file, no license.
  if (isRobotId(id)) return { figure: robotFigure(id), status: 'ready' };
  if (!custom) return { figure: null, status: 'missing' };
  if (face) return { figure, status: 'ready' };
  return { figure: null, status: s.status === 'ready' ? 'missing' : s.status };
}

/** Tests only: forget the window's copy. */
export function __resetCustomFacesForTests(): void {
  state = { status: 'loading', faces: [] };
  started = false;
  listeners.clear();
  figures.clear();
}
