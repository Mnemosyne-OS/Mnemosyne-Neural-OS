// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FaceThumb — a face as points (doc 180 §10): its density map sampled onto a
 * small canvas, in its colours or the theme's, the way the board draws it. A
 * photo would promise a realism the face does not have.
 *
 * @module widgets/avatarStudio/FaceThumb
 */
import { useEffect, useRef, useState } from 'react';
import { builtInMap, mapBytes, mapPrint, THUMB_H, THUMB_W, type FaceMap } from './faceMaps';
import { isPortraitShape } from '@mnemosyne_os/avatar/portraitIds';
import { isRobotId } from '@mnemosyne_os/avatar/robotRecipes';
import { robotSpecOf } from '@mnemosyne_os/avatar/robotSpec';
import { useCustomFaces } from '../../../theme/useCustomFaces';

/**
 * One thumbnail per task. The studio opens with some thirty of them (the
 * catalogue and the face picker), and drawn in one task they held the main
 * thread long enough to freeze the board (doc 181 §11.7). A timeout and not a
 * frame: a hidden window runs no frames.
 */
const nextTask = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

interface FaceThumbProps {
  /** Changes when the map changes: the thumbnail draws again. */
  mapKey: string;
  load: () => Promise<FaceMap>;
  photoColors: boolean;
  w?: number;
  h?: number;
}

export function FaceThumb({ mapKey, load, photoColors, w = THUMB_W, h = THUMB_H }: FaceThumbProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<'loading' | 'error' | 'ready'>('loading');
  // The loader is a new closure every render: the key says when the map changed.
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    let cancelled = false;
    // The loader runs in its task too: a robot's map is drawn from its recipe there.
    nextTask().then(() => (cancelled ? null : loadRef.current())).then(m => {
      const canvas = ref.current;
      const ctx = canvas?.getContext('2d');
      if (cancelled || !m || !canvas || !ctx) return;
      const { cells, rgb } = mapBytes(m);
      const theme = getComputedStyle(canvas).getPropertyValue('--accent').trim() || '#8fe0e0';
      const dpr = window.devicePixelRatio || 1;
      canvas.width = w * dpr; canvas.height = h * dpr;
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);
      // A fixed seed: the same thumbnail every time.
      let s = 7;
      const rand = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
      const dots = Math.round(2600 * (w * h) / (THUMB_W * THUMB_H));
      for (let i = 0; i < dots; i++) {
        const cx = Math.floor(rand() * m.w), cy = Math.floor(rand() * m.h);
        const v = cells[cy * m.w + cx] ?? 0;
        if (v === 0) continue;
        const d = v >= 128 ? (v - 128) / 127 : (v - 1) / 126;
        if (rand() > 0.05 + 0.95 * d) continue;
        const at = (cy * m.w + cx) * 3;
        const r = rgb?.[at] ?? 0, g = rgb?.[at + 1] ?? 0, b = rgb?.[at + 2] ?? 0;
        const top = Math.max(r, g, b);
        ctx.fillStyle = photoColors && rgb && top >= 40 ? `rgb(${(r / top) * 255}, ${(g / top) * 255}, ${(b / top) * 255})` : theme;
        ctx.globalAlpha = 0.35 + 0.65 * d;
        ctx.fillRect((cx / m.w) * w, (cy / m.h) * h, 1.1, 1.1);
      }
      setState('ready');
    }).catch((err: unknown) => {
      console.warn(`[FaceThumb] could not draw the ${mapKey} thumbnail:`, err);
      if (!cancelled) setState('error');
    });
    return () => { cancelled = true; };
  }, [mapKey, photoColors, w, h]);
  return (
    <canvas
      ref={ref}
      aria-hidden
      data-state={state}
      style={{ width: w, height: h, borderRadius: 8, background: 'var(--bg-void, #0e0f13)', opacity: state === 'ready' ? 1 : 0.4 }}
    />
  );
}

/** Any face by its id: a built-in one, one of one's own, or an empty frame for none or a face gone. */
export function FaceThumbById({ face, photoColors, w = THUMB_W, h = THUMB_H }: { face: string; photoColors: boolean; w?: number; h?: number }) {
  const custom = useCustomFaces(face.startsWith('face-'));
  const own = custom.faces.find(f => f.id === face);
  if (isPortraitShape(face)) return <FaceThumb mapKey={face} load={() => builtInMap(face)} photoColors={photoColors} w={w} h={h} />;
  // A robot's map is drawn from its recipe (doc 181 §12.1), nothing to fetch.
  if (isRobotId(face)) return <FaceThumb mapKey={face} load={() => Promise.resolve(robotSpecOf(face).map)} photoColors={photoColors} w={w} h={h} />;
  if (own) return <FaceThumb mapKey={`${own.id}:${mapPrint(own.spec.map.b64)}`} load={() => Promise.resolve(own.spec.map)} photoColors={photoColors} w={w} h={h} />;
  return <span aria-hidden style={{ width: w, height: h, borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px dashed var(--border-subtle)', color: 'var(--text-muted)', fontSize: 20 }}>∅</span>;
}
