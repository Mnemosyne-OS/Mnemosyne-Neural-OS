// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * bootParticles — the boot splash's particles (doc 173 §9): the site's brain
 * gathers while the app starts, seen three quarters on, its engine regions
 * lit one after another.
 *
 * A scene of its own over createBrainScene, never a board backdrop (that one
 * registers with the board). Loaded by a dynamic import from BootSplash, so
 * three never holds up the splash's first paint.
 *
 * @module components/shell/bootParticles
 */
import { createBrainScene } from '@mnemosyne_os/avatar/brainScene';
import { easeOutCubic, resolveTier, tourView, AMBIENT_ALL } from '@mnemosyne_os/avatar/brainBackdropModel';
import { readBrainColors } from '../canvas/brain/brainColors';
import { FRONT } from '../canvas/brain/brainCues';

/** Seconds the brain takes to gather: shorter than the board's, a boot is waiting on it. */
export const GATHER_S = 1.6;

export interface BootParticles {
  dispose(): void;
}

/**
 * The brain's turn (radians, by seconds of life): seen three quarters on (the
 * side the site shows first), swaying; head-on its two hemispheres read as
 * two balls.
 */
export const swayAt = (t: number): number => -1.3 + 0.3 * Math.sin(t * 0.4);

/** Null without WebGL: the splash shows its sign. */
export function startBootParticles(host: HTMLElement, motion: boolean): BootParticles | null {
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
  host.appendChild(canvas);
  const brain = createBrainScene(canvas, {
    pickTier: (gpu: string | null) => resolveTier('auto', gpu).tier,
    colors: readBrainColors(host),
    motion,
    width: host.clientWidth,
    height: host.clientHeight,
    pixelRatio: window.devicePixelRatio || 1,
  });
  if (!brain) { canvas.remove(); return null; }

  // Wall-clock seconds, not summed frames: a boot is when frames come late, and the
  // brain must still gather on time.
  const born = performance.now();
  let raf = 0;
  const frame = (now: number): void => {
    raf = requestAnimationFrame(frame);
    const life = Math.max(0, (now - born) / 1000);
    brain.render({
      ...tourView(life * 1.6),
      rx: FRONT.rx, ry: FRONT.ry + swayAt(life), cam: FRONT.cam,
      form: motion ? easeOutCubic(Math.min(1, life / GATHER_S)) : 1,
      all: AMBIENT_ALL,
    }, life);
  };
  raf = requestAnimationFrame(frame);

  const ro = new ResizeObserver(() => brain.resize(host.clientWidth, host.clientHeight, window.devicePixelRatio || 1));
  ro.observe(host);

  return {
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      brain.dispose();
      canvas.remove();
    },
  };
}
