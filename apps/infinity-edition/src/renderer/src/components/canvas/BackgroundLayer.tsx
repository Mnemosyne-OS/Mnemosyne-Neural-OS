// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BackgroundLayer — the spatial canvas backdrop, behind all widgets.
 *
 * Renders one or more stacked background layers (grid / infinity / neural /
 * custom image / sandboxed module). Bottom→top order is fixed so opaque bases
 * (image, module) sit under the transparent decorations (grid, neural, ∞).
 * Absolute, inset 0, pointer-events none → widgets stay fully interactive.
 */
import { useEffect, useState, useCallback, Fragment, Suspense } from 'react';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import type { BackgroundId, BackgroundConfig } from '../../theme/useBackground';
import { DEFAULT_BG_CONFIG } from '../../theme/useBackground';
import { useAiFace } from '../../theme/useAiFace';
import { useCustomFaceFigure } from '../../theme/useCustomFaces';
import { isPortraitShape } from '@mnemosyne_os/avatar/portraitIds';
import { usePortraitMap } from './brain/usePortraitMap';
import { BOARD_IMAGE_ATTR } from './brain/brainColors';
import InfinityLoader from '../shell/InfinityLoader';
import NeuralBackdrop from './NeuralBackdrop';
import SandboxedBackground from './SandboxedBackground';

// The real data graph is heavy (physics + three.js chunk). Keep it lazy so it
// never lands in the boot bundle and is only fetched when the backdrop uses it.
const NeuralGraph = lazyWithRetry(() => import('../neural/NeuralGraph'), { name: 'NeuralGraph' });
// The math-shape backdrop pulls in neuralMath; lazy-load it too so that module
// stays out of the boot bundle and is only fetched when the 'neuralmap' layer runs.
const NeuralShapeBackdrop = lazyWithRetry(() => import('./NeuralShapeBackdrop'), { name: 'NeuralShapeBackdrop' });
// EXPERIMENTAL physics (MuJoCo wasm + three.js): only fetched when the layer is on.
const PhysicsBackdrop = lazyWithRetry(() => import('./physics/PhysicsBackdrop'), { name: 'PhysicsBackdrop' });
// The site's particle brain (three.js + bloom): only fetched when the layer is on.
const BrainBackdrop = lazyWithRetry(() => import('./brain/BrainBackdrop'), { name: 'BrainBackdrop' });

function hexToRgba(hex: string, a: number): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!m || !m[1] || !m[2] || !m[3]) return `rgba(130,150,255,${a})`;
  return `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${a})`;
}

function gridStyle(color: string, cell: number): React.CSSProperties {
  const line = hexToRgba(color, 0.06);
  const glow = hexToRgba(color, 0.10);
  return {
    ...base,
    backgroundImage:
      `linear-gradient(${line} 1px, transparent 1px),` +
      `linear-gradient(90deg, ${line} 1px, transparent 1px),` +
      `radial-gradient(circle at 50% 42%, ${glow} 0%, transparent 62%)`,
    // The unlocked canvas pans AND zooms: SpatialCanvas writes both into CSS
    // variables per frame, so the grid lines travel and scale with the widget
    // plane — the visual proof the view is moving. The radial glow is a
    // vignette of the SCREEN and deliberately stays put. Locked canvas: vars
    // absent → offset 0, zoom 1.
    backgroundSize:
      `calc(var(--mnemo-zoom, 1) * ${cell}px) calc(var(--mnemo-zoom, 1) * ${cell}px), ` +
      `calc(var(--mnemo-zoom, 1) * ${cell}px) calc(var(--mnemo-zoom, 1) * ${cell}px), 100% 100%`,
    backgroundPosition:
      'var(--mnemo-pan-x, 0px) var(--mnemo-pan-y, 0px), var(--mnemo-pan-x, 0px) var(--mnemo-pan-y, 0px), 0 0',
  };
}

/** Safety cap on each wallpaper read across IPC (rule 9). */
const READ_TIMEOUT_MS = 15_000;

const base: React.CSSProperties = {
  position: 'absolute', inset: 0, zIndex: 0, pointerEvents: 'none', overflow: 'hidden',
};

// Paint order (bottom → top): bases first, decorations on top. The brain paints
// its own night ground, so it is a base: it covers an image or a module under it.
// Except in a theme whose wallpaper shows through the particles (Glass, HUD):
// there the scene adds its light to whatever is under it.
const ORDER: BackgroundId[] = ['custom', 'module', 'brain', 'physics', 'grid', 'neural', 'neuralmap', 'infinity'];

// Layers dropped in perf "light" mode: the WebGL memory graph, the animated ∞,
// the math point-cloud, the sandboxed module and the particle brain are GPU/CPU
// heavy. The static grid and a custom still image stay (essentially free).
const HEAVY_LAYERS = new Set<BackgroundId>(['module', 'neural', 'neuralmap', 'infinity', 'physics', 'brain']);

export default function BackgroundLayer({ layers, customPath, modulePath, config = DEFAULT_BG_CONFIG, perfLite = false }: { layers: Set<BackgroundId>; customPath?: string; modulePath?: string; config?: BackgroundConfig; perfLite?: boolean }) {
  const [customUrl, setCustomUrl] = useState<string | null>(null);
  // The assistant's face (Settings › Profile): when one is set it takes the particle layer's
  // place, whether or not the brain layer is on (one particle scene at a time).
  const [aiFace] = useAiFace();
  const faceOn = aiFace.face !== 'none';
  // A face of one's own, read from its file once; null for the built-in ones.
  const custom = useCustomFaceFigure(aiFace.face);
  // A free face's map is fetched when it is worn, not with the board (doc 180 §27).
  const portraitMap = usePortraitMap(isPortraitShape(aiFace.face) ? aiFace.face : null);
  const [moduleError, setModuleError] = useState(false);
  const onModuleError = useCallback(() => setModuleError(true), []);

  // Fresh attempt whenever the module source changes.
  useEffect(() => { setModuleError(false); }, [modulePath]);

  /**
   * Read the custom image as a data URL (CSP forbids file://; data: is allowed).
   *
   * 🚨 Keyed on whether the custom layer is ON, never on the `layers` Set
   * itself. `layers` is rebuilt on every toggle, so depending on it re-ran this
   * whole effect — a full `dialog.readFile` of the wallpaper, base64-encoded
   * across IPC — every time ANY OTHER layer was switched, for a file that had
   * not moved.
   */
  const hasCustom = layers.has('custom');
  useEffect(() => {
    if (!hasCustom || !customPath) { setCustomUrl(null); return; }
    let cancelled = false;
    /**
     * The home-fenced reader first, then the sticker reader: an image of the
     * plane set as wallpaper (OrnamentMenu) may live on another drive, where
     * only the sticker reader goes. Each read has its own 15 s cap (rule 9).
     */
    const capped = <T,>(p: Promise<T> | undefined): Promise<T | null> => {
      if (!p) return Promise.resolve(null);
      // The cap answers null instead of rejecting, and its timer is cleared
      // once the read settles: a read that came back leaves nothing armed.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const cap = new Promise<null>(r => { timer = setTimeout(() => r(null), READ_TIMEOUT_MS); });
      return Promise.race([p, cap]).finally(() => clearTimeout(timer));
    };
    const load = async () => {
      try {
        const r = await capped(window.mnemo?.dialog?.readFile?.(customPath) as Promise<{ success: boolean; content?: string }> | undefined);
        if (r?.success && r.content) return r.content;
      } catch (err) {
        console.warn('[BackgroundLayer] wallpaper read failed, trying the image reader:', err);
      }
      const s = await capped(window.mnemo?.stickers?.imageData?.(customPath) as Promise<{ success: boolean; data?: string }> | undefined);
      if (s?.success && s.data) return s.data;
      console.warn('[BackgroundLayer] wallpaper could not be read:', customPath);
      return null;
    };
    load()
      .then(url => { if (!cancelled) setCustomUrl(url); })
      .catch(err => {
        console.warn('[BackgroundLayer] wallpaper read failed:', err);
        if (!cancelled) setCustomUrl(null);
      });
    return () => { cancelled = true; };
  }, [hasCustom, customPath]);

  /**
   * While the person's picture is on the board, the root says so: the particle
   * scene (the face, the brain) then lets it through in every theme instead of
   * painting its night ground over it (brainColors.wallpaperShowsThrough).
   * The custom layer is never stripped by the perf "light" mode, so neither is the mark.
   */
  const imageShown = hasCustom && customUrl !== null;
  useEffect(() => {
    if (!imageShown) return;
    const root = document.documentElement;
    root.setAttribute(BOARD_IMAGE_ATTR, '');
    return () => root.removeAttribute(BOARD_IMAGE_ATTR);
  }, [imageShown]);

  const renderLayer = (id: BackgroundId): React.ReactNode => {
    switch (id) {
      case 'grid':
        return <div className="mnemo-bg-layer" style={gridStyle(config.grid.color, config.grid.cell)} />;
      case 'infinity':
        return (
          <div className="mnemo-bg-layer" style={{ ...base, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div style={{ opacity: config.infinity.variant === 'solid' ? 0.5 : 0.08, transform: 'scale(2.6)' }}>
              <InfinityLoader size={420} color={config.infinity.color} speed={config.infinity.speed} variant={config.infinity.variant} />
            </div>
          </div>
        );
      case 'neural': {
        const op = Math.max(0, Math.min(1, config.neural.opacity / 100));
        // 'graph' swaps the decorative constellation for the real memory graph,
        // rendered in passive background mode. Only mount the heavy graph when the
        // layer is actually visible (opacity > 0) to avoid paying for it idle.
        if (config.neural.source === 'graph') {
          if (op <= 0) return null;
          return (
            <div className="mnemo-bg-layer" style={{ ...base, opacity: op }}>
              <Suspense fallback={null}><NeuralGraph background /></Suspense>
            </div>
          );
        }
        return <div className="mnemo-bg-layer" style={{ ...base, opacity: op }}><NeuralBackdrop color={config.neural.color} speed={config.neural.speed} density={config.neural.density} /></div>;
      }
      case 'neuralmap': {
        // Dedicated layer: a light point-cloud of the math shape (topology)
        // selected in the Neural Map widget. GPU-cheap (no data/physics/WebGL).
        const op = Math.max(0, Math.min(1, config.neuralmap.opacity / 100));
        if (op <= 0) return null;
        return (
          <div className="mnemo-bg-layer" style={{ ...base, opacity: op }}>
            <Suspense fallback={null}><NeuralShapeBackdrop color={config.neuralmap.color} speed={config.neuralmap.speed} /></Suspense>
          </div>
        );
      }
      case 'custom':
        return customUrl ? (
          <div className="mnemo-bg-layer" style={{
            ...base,
            backgroundImage: `linear-gradient(rgba(10,10,12,0.5), rgba(10,10,12,0.62)), url("${customUrl}")`,
            backgroundSize: 'cover', backgroundPosition: 'center',
          }} />
        ) : null;
      case 'physics':
        return (
          <div className="mnemo-bg-layer" style={base}>
            <Suspense fallback={null}><PhysicsBackdrop /></Suspense>
          </div>
        );
      case 'brain': {
        if (aiFace.face !== 'none') {
          const builtIn = isPortraitShape(aiFace.face);
          // A face of one's own still loading, or deleted elsewhere: nothing rather than a stranger's face.
          if (!builtIn && !custom.figure) return null;
          // A free face whose map is still on its way (or could not come): no face yet.
          if (builtIn && portraitMap !== 'ready') return null;
          return (
            // data-avatar-face: the board keeps the bust clear of the moving lights (globals.css).
            <div className="mnemo-bg-layer" data-avatar-face="" style={{ ...base, opacity: aiFace.presence / 100 }}>
              <Suspense fallback={null}>
                <BrainBackdrop
                  // On the board: where the theme has a wallpaper, the scene lets it through (doc 173 §10).
                  overWallpaper
                  quality={config.brain.quality} speed={config.brain.speed}
                  // A face of one's own is framed like hers; its points, arcs and rig are its own.
                  shape={isPortraitShape(aiFace.face) ? aiFace.face : 'woman'}
                  portrait={builtIn ? undefined : custom.figure ?? undefined}
                  trueColor={aiFace.colors === 'photo'}
                  life={{ expressions: aiFace.expressions, gaze: aiFace.gaze, voice: aiFace.voice, arcs: aiFace.arcs }}
                />
              </Suspense>
            </div>
          );
        }
        // The intensity is the effects' light (lit regions, flashes, comets),
        // never the layer's opacity: the points stay whole (Tony, 24/10: a
        // faded layer looked dull).
        const intensity = Math.max(0, Math.min(1, config.brain.opacity / 100));
        return (
          <div className="mnemo-bg-layer" style={base}>
            <Suspense fallback={null}><BrainBackdrop overWallpaper quality={config.brain.quality} speed={config.brain.speed} shape={config.brain.shape} intensity={intensity} /></Suspense>
          </div>
        );
      }
      case 'module':
        return (modulePath && !moduleError)
          ? <div className="mnemo-bg-layer" style={base}><SandboxedBackground path={modulePath} onError={onModuleError} /></div>
          : null;
    }
  };

  const active = ORDER.filter(id => (layers.has(id) || (id === 'brain' && faceOn)) && !(perfLite && HEAVY_LAYERS.has(id)));

  // Empty selection (or perf mode stripped everything) → keep the grid so it
  // never looks broken.
  if (active.length === 0) {
    return <div className="mnemo-bg-layer" style={gridStyle(config.grid.color, config.grid.cell)} />;
  }

  return <>{active.map(id => <Fragment key={id}>{renderLayer(id)}</Fragment>)}</>;
}
