// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NeuralFar — the Neural Map read from across the board (doc 59 §6.14).
 *
 * Its memories as dots, FAR_MAX_DOTS at most, and nothing else: no synapse, no
 * comet, no label, no HUD. The scene is built once per change (the population,
 * the filters, the lens, the box). A 3D figure then turns slowly, repainted ten
 * times a second; a flat map (2D, atlas) is painted once and its halos breathe
 * by CSS opacity alone, nothing repainted. Both stop off screen and under
 * reduced motion. While it shows, the map underneath has stopped its own loops
 * (NeuralGraph pauses the canvas painter and the WebGL renderer).
 *
 * Drawn over the map, which stays mounted and keeps its camera, its layout and
 * its panels. A press anywhere brings the camera to the window (§6.7); on the
 * standby screen the press also starts the map, as the near button would.
 *
 * @module neural/NeuralFar
 */
import { useEffect, useRef, useState, type CSSProperties, type MutableRefObject, type RefObject } from 'react';
import { useI18n } from '../../i18n/useI18n';
import { requestWidgetFocus } from '../canvas/canvasPan';
import { useReducedMotion } from '../shell/nav/dockLensPrefs';
import { dotColor, type AtlasState } from './atlasFrame';
// Not `neuralFar`: on a disk that ignores case (Windows, macOS) `./NeuralFar`
// would resolve to it, `.ts` being tried before `.tsx`.
import {
  colourPerKind, farScene, frameDots, FAR_FRAME_MS, FAR_TURN_MS, type FarDot, type FarPosition, type FarScene,
} from './neuralFarPicture';
import type { GraphView } from './graphView';
import type { GraphNode } from './neuralTypes';

type T = ReturnType<typeof useI18n>['t'];

export interface NeuralFarProps {
  /** Whether the board is far from this window (useFarView). Nothing renders near. */
  far: boolean;
  /** The window's id on the board, for the camera trip. */
  widgetId: string | undefined;
  status: 'loading' | 'ready' | 'empty' | 'error';
  /** The boot standby: nothing is fetched until a press starts the map. */
  standby: boolean;
  /** What the standby screen's button does. */
  onActivate: () => void;
  /** The view being drawn: it decides the population and where each memory sits. */
  view: GraphView;
  /** The 2D figure's memories (the ones a link over the threshold reaches). */
  nodesRef: MutableRefObject<GraphNode[]>;
  /** Every memory loaded: the atlas places them all. */
  allNodesRef: MutableRefObject<GraphNode[]>;
  /** What the 3D view said it draws (NeuralGraphWebGL `onShown`); null until it has. */
  shown3dRef: MutableRefObject<GraphNode[] | null>;
  atlasRef: MutableRefObject<AtlasState | null>;
  hiddenVaults: Set<string>;
  hiddenSpines: Set<string>;
  vaultWeights: Record<string, number>;
  lens: 'spine' | 'vault';
  vaultColors: Record<string, string>;
  /** Changes whenever the population or its arrangement does: the repaint trigger. */
  revision: string;
}

/** How many dots were painted, out of how many memories the map shows. */
interface FarCount {
  shown: number;
  total: number;
}

/**
 * Over everything the map stacks in its own box (node panels climb from 50,
 * one step per press). NeuralGraph isolates that box, so this stays under the
 * window's drag shield.
 */
const FAR_LAYER_Z = 100_000;

/**
 * 🪤 Grounded on --widget-panel-solid, opaque in every theme: the map under it
 * keeps its last frame painted, and in Glass --bg-void inside a window is a 22 %
 * wash that let it read through the dots (farOverlayOpaqueGround.drift.test).
 */
const LAYER: CSSProperties = {
  position: 'absolute', inset: 0, zIndex: FAR_LAYER_Z, overflow: 'hidden', containerType: 'size',
  background: 'var(--widget-panel-solid)', color: 'var(--text-primary)',
};
const FACE: CSSProperties = {
  position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center',
  justifyContent: 'center', gap: '3cqmin', margin: 0, padding: '6cqmin', border: 'none',
  background: 'none', cursor: 'pointer', font: 'inherit', color: 'inherit',
};
const CANVAS: CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' };

/**
 * The flat map's halos breathe: their canvas's opacity alone, in steps of a
 * tenth of a second, painted once and never again (memory note
 * lasting-css-motion-must-not-repaint). Motion at rest is an exception to
 * style-cartouche §7, made on request for the far view.
 */
const BREATHE_CSS = `
@keyframes mnemo-far-breathe { 0%, 100% { opacity: 0.45 } 50% { opacity: 1 } }
[data-far-breathe] { animation: mnemo-far-breathe 4s steps(40) infinite }
@media (prefers-reduced-motion: reduce) { [data-far-breathe] { animation: none } }
`;
const GLYPH: CSSProperties = { fontSize: '22cqmin', lineHeight: 1, color: 'var(--accent)' };
const STATE: CSSProperties = { fontSize: '6cqmin', color: 'var(--text-muted)', textAlign: 'center', maxWidth: '80cqw' };
const STATE_ERROR: CSSProperties = { ...STATE, color: 'var(--accent-danger-text)' };

/** The far layer. Renders nothing while the board is close. */
export default function NeuralFar(props: NeuralFarProps) {
  if (!props.far) return null;
  return <FarLayer {...props} />;
}

/** The one line a face says when there is no picture yet. */
function stateLine(p: NeuralFarProps, t: T): string {
  if (p.standby) return t('neural.standbyAction');
  if (p.status === 'loading') return t('neural.loading');
  if (p.status === 'empty') return t('neural.empty');
  return t('neural.error');
}

/** What the tooltip and the screen reader say: what is shown, then what a press does. */
function farLabel(p: NeuralFarProps, ready: boolean, count: FarCount | null, t: T): string {
  // 🎭 A count not measured yet is « — », never a confident 0 (doc 59 §6.7).
  const what = ready
    ? t('neural.farCount', { shown: count ? String(count.shown) : '—', total: count ? String(count.total) : '—' })
    : stateLine(p, t);
  return `${what} · ${t('neural.farComeCloser')}`;
}

function FarLayer(p: NeuralFarProps) {
  const { t } = useI18n();
  const [count, setCount] = useState<FarCount | null>(null);
  const ready = p.status === 'ready' && !p.standby;
  const label = farLabel(p, ready, count, t);
  const press = () => {
    if (p.standby) p.onActivate();
    if (p.widgetId) requestWidgetFocus(p.widgetId);
  };
  return (
    <div data-testid="neural-far" style={LAYER}>
      <button type="button" style={FACE} title={label} aria-label={label} onClick={press}>
        {ready ? (
          <FarCanvas p={p} onCount={setCount} />
        ) : (
          <>
            <span aria-hidden style={GLYPH}>◈</span>
            <span data-testid="neural-far-state" style={p.status === 'error' && !p.standby ? STATE_ERROR : STATE}>
              {stateLine(p, t)}
            </span>
          </>
        )}
      </button>
    </div>
  );
}

/**
 * The memories the view being drawn shows: every one for the atlas, what the
 * 3D view said it draws, the figure's for 2D. Null while the 3D view has not said.
 */
function populationOf(view: GraphView, p: Pick<NeuralFarProps, 'nodesRef' | 'allNodesRef' | 'shown3dRef'>): readonly GraphNode[] | null {
  if (view === 'atlas') return p.allNodesRef.current;
  if (view === '3d') return p.shown3dRef.current;
  return p.nodesRef.current;
}

/** Where each memory sits in the view being drawn: the atlas's board, else its own coordinates. */
function positionsFor(view: GraphView, atlas: AtlasState | null): FarPosition {
  if (view !== 'atlas') return (n) => n;
  const placed = atlas?.layout.positions;
  return (n) => {
    const at = placed?.get(n.id);
    return at ? { x: at.x, y: at.y, z: 0 } : undefined;
  };
}

/** Sizes a canvas to the box, one pixel per pixel, only when it changed (a resize clears it), and hands its context back cleared. */
function freshContext(canvas: HTMLCanvasElement, width: number, height: number): CanvasRenderingContext2D | null {
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    console.warn('[NeuralFar] no 2D context: the far view stays empty');
    return null;
  }
  ctx.clearRect(0, 0, width, height);
  return ctx;
}

/** One disc per dot, at `scale` times its radius and `dim` times its alpha. */
function paintDiscs(ctx: CanvasRenderingContext2D, dots: readonly FarDot[], scale: number, dim: number): void {
  for (const d of dots) {
    ctx.fillStyle = d.color;
    ctx.globalAlpha = d.alpha * dim;
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.r * scale, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

interface FarCanvases {
  halo: RefObject<HTMLCanvasElement>;
  dots: RefObject<HTMLCanvasElement>;
}

/** Paints a frame: the faint halos on their own canvas (the one that breathes), the dots on theirs. */
function paintFrame(c: FarCanvases, box: { w: number; h: number }, scene: FarScene, angle: number): void {
  const halo = c.halo.current;
  const dots = c.dots.current;
  if (!halo || !dots) return;
  const frame = frameDots(scene, box.w, box.h, angle);
  const hctx = freshContext(halo, box.w, box.h);
  if (hctx) paintDiscs(hctx, frame, 2, 0.18);
  const dctx = freshContext(dots, box.w, box.h);
  if (dctx) paintDiscs(dctx, frame, 1, 1);
}

/** Whether the element is on screen; true where nothing can tell (no IntersectionObserver). */
function useOnScreen(ref: RefObject<Element>): boolean {
  const [on, setOn] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver((entries) => {
      const last = entries[entries.length - 1];
      if (last) setOn(last.isIntersecting);
    });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return on;
}

/**
 * Turns the 3D figure while `on`: a step every FAR_FRAME_MS, painted in an
 * animation frame, the angle kept in `angleRef` so a scene rebuilt mid-turn
 * goes on from where it was. A hidden window gets no animation frame, and the
 * chain stops there until one comes.
 */
function useFarTurn(on: boolean, angleRef: MutableRefObject<number>, repaint: () => void): void {
  const repaintRef = useRef(repaint);
  repaintRef.current = repaint;
  useEffect(function farTurn() {
    if (!on) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let raf = 0;
    let last = performance.now();
    const step = () => {
      raf = 0;
      const now = performance.now();
      // A step late (a busy machine) turns by at most two steps: no jump.
      angleRef.current += (Math.min(now - last, 2 * FAR_FRAME_MS) * 2 * Math.PI) / FAR_TURN_MS;
      last = now;
      repaintRef.current();
      timer = setTimeout(ask, FAR_FRAME_MS);
    };
    const ask = () => { raf = requestAnimationFrame(step); };
    timer = setTimeout(ask, FAR_FRAME_MS);
    return () => {
      clearTimeout(timer);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [on, angleRef]);
}

/**
 * The dots. Measured by its own box (layout pixels: the board's zoom is a CSS
 * transform and does not change them). The scene is built in ONE animation
 * frame per change: the atlas lays its board out in an effect of NeuralGraph,
 * which runs after this child's effects, so building from the effect itself
 * would read the previous layout.
 */
function FarCanvas({ p, onCount }: { p: NeuralFarProps; onCount: (c: FarCount | null) => void }) {
  const haloRef = useRef<HTMLCanvasElement>(null);
  const dotsRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<FarScene | null>(null);
  const angleRef = useRef(0);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const onScreen = useOnScreen(dotsRef);
  const still = useReducedMotion();
  const { view, nodesRef, allNodesRef, shown3dRef, atlasRef, hiddenVaults, hiddenSpines, vaultWeights, lens, vaultColors, revision } = p;

  useEffect(() => {
    const el = dotsRef.current;
    if (!el) return;
    const measure = () => setBox((prev) =>
      (prev.w === el.clientWidth && prev.h === el.clientHeight ? prev : { w: el.clientWidth, h: el.clientHeight }));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    // Not measured = nothing painted and nothing counted (no fit on a box of 0).
    if (box.w === 0 || box.h === 0) return;
    const id = requestAnimationFrame(() => {
      const atlas = view === 'atlas' ? atlasRef.current : null;
      const nodes = populationOf(view, { nodesRef, allNodesRef, shown3dRef });
      const scene = farScene({
        nodes: nodes ?? [],
        positionOf: positionsFor(view, atlas),
        filters: { hiddenVaults, hiddenSpines, vaultWeights },
        colorOf: colourPerKind(lens, (n) => dotColor(n, lens, vaultColors)),
        depth: view === '3d',
      });
      sceneRef.current = scene;
      paintFrame({ halo: haloRef, dots: dotsRef }, box, scene, angleRef.current);
      // An atlas not laid out yet, a 3D view that has not said what it draws:
      // unmeasured, not empty. Counted once per scene, never per frame.
      const known = nodes !== null && (view !== 'atlas' || atlas !== null);
      onCount(known ? { shown: scene.points.length, total: scene.total } : null);
    });
    return () => cancelAnimationFrame(id);
  }, [box, view, nodesRef, allNodesRef, shown3dRef, atlasRef, hiddenVaults, hiddenSpines, vaultWeights, lens, vaultColors, revision, onCount]);

  const measured = box.w > 0 && box.h > 0;
  const moving = measured && onScreen && !still;
  useFarTurn(moving && view === '3d', angleRef, () => {
    if (sceneRef.current) paintFrame({ halo: haloRef, dots: dotsRef }, box, sceneRef.current, angleRef.current);
  });

  return (
    <>
      <style>{BREATHE_CSS}</style>
      <canvas
        ref={haloRef} data-testid="neural-far-halo" aria-hidden style={CANVAS}
        data-far-breathe={moving && view !== '3d' ? '' : undefined}
      />
      <canvas ref={dotsRef} data-testid="neural-far-canvas" aria-hidden style={CANVAS} />
    </>
  );
}
