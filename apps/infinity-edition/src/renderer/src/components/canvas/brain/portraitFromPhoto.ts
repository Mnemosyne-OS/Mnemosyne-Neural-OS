// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * portraitFromPhoto — a photo into a backdrop face, in the renderer (doc 180
 * §11): MediaPipe's face landmarker reads the face's 478 points, the photo is
 * aligned on the portrait frame, its pixels classified (with the subject's
 * matte when Theia could cut it out), and portraitBuild turns all of it into a
 * PortraitSpec the backdrop draws like the woman and the man.
 *
 * The landmarker is created for one photo and closed after it: a portrait is
 * read once, never per frame.
 *
 * @module components/canvas/brain/portraitFromPhoto
 */
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { GESTURE_WASM_FILESET, faceLandmarkerModelUrl } from '../gesture/mediapipeAssets';
import type { PortraitSpec } from '@mnemosyne_os/avatar/portraitFigure';
import { FRAME, alignTransform, applySim, buildMaps, classifyPixels, LM, specFromLandmarks, type Pt } from '@mnemosyne_os/avatar/portraitBuild';

/** Why a photo could not become a face. */
export type PortraitError = 'NO_FACE' | 'LANDMARKER_FAILED' | 'NO_CANVAS';

/**
 * What reading a face has found so far, handed out as it is found (doc 181 §6): the
 * face's 478 points on the photo, then each pixel of the aligned frame classified
 * (Px: background, skin, hair) with the frame's own pixels. The Avatar Studio draws
 * them; the result does not depend on anyone listening.
 */
export type ReadStage =
  | { kind: 'landmarks'; points: ReadonlyArray<Pt>; width: number; height: number }
  | { kind: 'classified'; px: Uint8Array; rgba: Uint8ClampedArray; width: number; height: number };

export type PortraitResult =
  | { ok: true; spec: PortraitSpec; skinCells: number; hairCells: number }
  | { ok: false; error: PortraitError; detail?: string };

/** How long reading a face may take before it is given up (model load included). */
const READ_TIMEOUT_MS = 15_000;

/** An image from a data URL (dialog.readFile hands those over). */
export function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('the picture could not be decoded'));
    img.src = dataUrl;
  });
}

/** The face's 478 points, in the photo's pixels; null when there is no face. */
async function readLandmarks(img: HTMLImageElement): Promise<Pt[] | null> {
  const { FaceLandmarker } = await import('@mediapipe/tasks-vision');
  const landmarker = await FaceLandmarker.createFromOptions(GESTURE_WASM_FILESET, {
    baseOptions: { modelAssetPath: faceLandmarkerModelUrl },
    runningMode: 'IMAGE',
    numFaces: 1,
  });
  try {
    const res = landmarker.detect(img);
    const face = res.faceLandmarks[0];
    if (!face || face.length < 478) return null;
    return face.map(p => [p.x * img.naturalWidth, p.y * img.naturalHeight] as const);
  } finally {
    landmarker.close();
  }
}

/**
 * A photo (and the subject's matte, a cut-out with transparency, when there is
 * one) into a backdrop face. The photo should show a face from the front, with
 * its neck; anything else still gives a face, a poorer one.
 */
export async function portraitFromPhoto(photo: HTMLImageElement, matte: HTMLImageElement | null, onStage?: (stage: ReadStage) => void): Promise<PortraitResult> {
  let raw: Pt[] | null;
  try {
    raw = await withIpcTimeout(readLandmarks(photo), 'face landmarker', READ_TIMEOUT_MS);
  } catch (err) {
    console.error('[portraitFromPhoto] the face landmarker failed:', err);
    return { ok: false, error: 'LANDMARKER_FAILED', detail: err instanceof Error ? err.message : String(err) };
  }
  if (!raw) return { ok: false, error: 'NO_FACE' };
  onStage?.({ kind: 'landmarks', points: raw, width: photo.naturalWidth, height: photo.naturalHeight });

  // The eyes, the viewer's left one first.
  const a = raw[LM.irisL] ?? [0, 0], b = raw[LM.irisR] ?? [0, 0];
  const [eyeL, eyeR] = a[0] <= b[0] ? [a, b] : [b, a];
  const m = alignTransform(eyeL, eyeR);

  const canvas = document.createElement('canvas');
  canvas.width = FRAME.w; canvas.height = FRAME.h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { ok: false, error: 'NO_CANVAS' };
  // Outside the photo, the plain grey a generated portrait sits on: read as background.
  ctx.fillStyle = '#c8c8c8';
  ctx.fillRect(0, 0, FRAME.w, FRAME.h);
  ctx.setTransform(m.a, m.b, -m.b, m.a, m.tx, m.ty);
  ctx.drawImage(photo, 0, 0);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const rgba = ctx.getImageData(0, 0, FRAME.w, FRAME.h).data;

  let alpha: Uint8Array | null = null;
  if (matte) {
    ctx.clearRect(0, 0, FRAME.w, FRAME.h);
    ctx.setTransform(m.a, m.b, -m.b, m.a, m.tx, m.ty);
    ctx.drawImage(matte, 0, 0, photo.naturalWidth, photo.naturalHeight);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const md = ctx.getImageData(0, 0, FRAME.w, FRAME.h).data;
    alpha = new Uint8Array(FRAME.w * FRAME.h);
    for (let i = 0; i < alpha.length; i++) alpha[i] = md[i * 4 + 3] ?? 0;
  }

  const pts = raw.map(p => applySim(m, p) as Pt);
  const oval = LM.oval.map(i => pts[i] ?? [0, 0] as const);
  const chinY = pts[LM.chin]?.[1] ?? FRAME.h * 0.7;
  const kind = classifyPixels(rgba, alpha, oval, chinY);
  // Copies: the maps below are built from these, and a listener draws them later.
  if (onStage) onStage({ kind: 'classified', px: kind.slice(), rgba: rgba.slice(), width: FRAME.w, height: FRAME.h });
  const maps = buildMaps(rgba, kind);
  const spec: PortraitSpec = { ...specFromLandmarks(pts, kind), map: { b64: maps.b64, w: maps.w, h: maps.h, rgb: maps.rgb } };
  return { ok: true, spec, skinCells: maps.skinCells, hairCells: maps.hairCells };
}
