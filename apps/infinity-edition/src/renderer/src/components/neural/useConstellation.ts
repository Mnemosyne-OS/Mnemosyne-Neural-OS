// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useConstellation — runs the 2D view's constellation layout (constellationLayout)
 * a few milliseconds per frame, writes the positions into the graph's nodes as
 * it goes, and keeps the relief (reliefField) that sits under it.
 *
 * On the main thread, in slices, and not in a Worker: the renderer has no
 * worker today, and a module worker loaded from the packaged app's origin is a
 * path nobody has run. A slice of FRAME_BUDGET_MS a frame keeps the map
 * interactive at 10 000 nodes (measured: ~11 ms an iteration there), and the
 * human sees the constellation form — then nothing moves again.
 *
 * It runs again only when the POPULATION changes (a different set of nodes or
 * links, after the stream has settled for SETTLE_MS), never because a frame
 * was drawn or a setting unrelated to the arrangement moved.
 */
import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { ConstellationLayout } from './constellationLayout';
import { buildRelief, type ReliefImage, type ReliefContour } from './reliefField';
import type { GraphLink, GraphNode } from './neuralTypes';

/** Layout work per frame. */
export const FRAME_BUDGET_MS = 8;
/** Quiet time after the last streamed batch before the layout starts. */
export const SETTLE_MS = 350;
/** Iterations between two rebuilds of the relief while the layout forms. */
const RELIEF_EVERY = 25;

/** The relief, drawn once into a canvas, and the world rectangle it covers. */
export interface ReliefLayer {
  image: CanvasImageSource;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Contour lines in world coordinates, drawn as vectors (sharp at any zoom). */
  contours: ReliefContour[];
  color: string;
}

export interface ConstellationInputs {
  /** The 2D view is on screen (not the backdrop, not 3D, not the atlas). */
  active: boolean;
  ready: boolean;
  nodesRef: MutableRefObject<GraphNode[]>;
  linksRef: MutableRefObject<GraphLink[]>;
  /** Changes when the stream adds nodes or links: the trigger, read as a number. */
  nodeCount: number;
  linkCount: number;
  /** The relief is drawn at all (a drawer switch). */
  reliefOn: boolean;
  reliefColor: string;
  transformRef: MutableRefObject<{ x: number; y: number; scale: number }>;
  autoFitDoneRef: MutableRefObject<boolean>;
  /**
   * The nodes the last frame actually DREW (the frame writes it). The relief
   * is built from these and not from the whole layout: hidden spines, muted
   * vaults and the nodes outside the drawn component are placed by the layout
   * but not painted, and counting them left hills with no stars on them
   * (terrain, 2026-09-29).
   */
  drawnRef: MutableRefObject<ReadonlyArray<{ n: GraphNode }> | null>;
}

/** How often the drawn population is checked for a change (a spine hidden, a vault muted). */
export const RELIEF_CHECK_MS = 500;

/** A cheap fingerprint of the drawn population: count and a hash of the ids. */
export function drawnKey(drawn: ReadonlyArray<{ n: GraphNode }> | null): string {
  if (!drawn) return '';
  let h = 0;
  for (const p of drawn) h = (Math.imul(h, 31) + p.n.id) | 0;
  return `${drawn.length}:${h}`;
}

/** A cheap fingerprint of the population: same nodes and links, same picture, no rerun. */
export function populationKey(nodes: GraphNode[], links: GraphLink[]): string {
  let h = 0;
  for (const n of nodes) h = (Math.imul(h, 31) + n.id) | 0;
  for (const l of links) h = (Math.imul(h, 31) + l.source * 7 + l.target) | 0;
  return `${nodes.length}:${links.length}:${h}`;
}

function toCanvas(relief: ReliefImage): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = relief.width;
  c.height = relief.height;
  const ctx = c.getContext('2d');
  if (!ctx || typeof ctx.putImageData !== 'function' || typeof ImageData === 'undefined') return null;
  ctx.putImageData(new ImageData(relief.data, relief.width, relief.height), 0, 0);
  return c;
}

export function useConstellation(inputs: ConstellationInputs): {
  reliefRef: MutableRefObject<ReliefLayer | null>;
  /** 0..1 while the constellation forms, null when it is still. */
  forming: number | null;
} {
  const { active, ready, nodesRef, linksRef, nodeCount, linkCount, reliefOn, reliefColor, transformRef, autoFitDoneRef, drawnRef } = inputs;
  const reliefRef = useRef<ReliefLayer | null>(null);
  const lastKeyRef = useRef<string>('');
  const [forming, setForming] = useState<number | null>(null);

  const reliefKeyRef = useRef<string>('');
  const rebuildRelief = (layout: ConstellationLayout | null) => {
    if (!reliefOn || !layout) { reliefRef.current = null; return; }
    // The drawn nodes when the frame has said which ones; the whole layout
    // before the first frame (their positions are the same: the layout
    // writes them into the nodes).
    const drawn = drawnRef.current;
    reliefKeyRef.current = drawnKey(drawn);
    // What the frame drew — EVEN when that is nothing: every vault hidden
    // must leave no hills behind (the whole layout came back when the list was
    // empty). The layout itself only before the first frame has said anything.
    const points = drawn !== null
      ? drawn.map((p) => ({ x: p.n.x, y: p.n.y }))
      : [...layout.normalized().values()];
    const relief = buildRelief(points, reliefColor);
    const image = relief ? toCanvas(relief) : null;
    reliefRef.current = relief && image
      ? { image, x: relief.x, y: relief.y, w: relief.w, h: relief.h, contours: relief.contours, color: reliefColor }
      : null;
  };
  const layoutRef = useRef<ConstellationLayout | null>(null);

  // Relief switched or recoloured: redraw it from the arrangement in hand.
  useEffect(() => {
    rebuildRelief(layoutRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reliefOn, reliefColor]);

  // The drawn population changes without the layout running (a spine hidden
  // in the legend, a vault muted): the relief follows, the arrangement does not
  // move — hiding a vault must not rearrange the others.
  useEffect(() => {
    if (!active || !reliefOn) return;
    const id = setInterval(() => {
      const layout = layoutRef.current;
      if (!layout || !layout.done) return;
      if (drawnKey(drawnRef.current) !== reliefKeyRef.current) rebuildRelief(layout);
    }, RELIEF_CHECK_MS);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, reliefOn, reliefColor]);

  useEffect(() => {
    if (!active || !ready) {
      // Leaving the 2D view: the next entry arranges again (the view change
      // reloads the nodes at their figure positions anyway).
      lastKeyRef.current = '';
      layoutRef.current = null;
      reliefRef.current = null;
      setForming(null);
      return;
    }
    let raf = 0;
    let cancelled = false;
    const timer = setTimeout(() => {
      const nodes = nodesRef.current;
      const links = linksRef.current;
      const key = populationKey(nodes, links);
      if (key === lastKeyRef.current || nodes.length === 0) return;
      lastKeyRef.current = key;

      const layout = new ConstellationLayout(
        nodes.map((n) => ({ id: n.id, vault: n.vaultId })),
        links.map((l) => ({ source: l.source, target: l.target, weight: l.weight })),
      );
      layoutRef.current = layout;
      // What the last frame drew belongs to the previous population: the first
      // relief of this one is built from the layout until a frame has drawn it.
      drawnRef.current = null;
      const byId = new Map(nodes.map((n) => [n.id, n]));
      const camAtStart = { ...transformRef.current };
      layout.applyTo(byId);
      rebuildRelief(layout);
      setForming(0);

      const tick = () => {
        if (cancelled) return;
        const until = performance.now() + FRAME_BUDGET_MS;
        let ran = 0;
        while (!layout.done && performance.now() < until) { layout.step(); ran++; }
        layout.applyTo(byId);
        if (layout.done || (ran > 0 && layout.iteration % RELIEF_EVERY < ran)) rebuildRelief(layout);
        if (layout.done) {
          setForming(null);
          // Re-frame on the finished shape, unless the human moved the camera
          // while it formed: that view is theirs now.
          const t = transformRef.current;
          if (t.x === camAtStart.x && t.y === camAtStart.y && t.scale === camAtStart.scale) {
            autoFitDoneRef.current = false;
          }
          return;
        }
        // Rounded to 5 %: a state change re-renders the whole map component,
        // and a value that changed every frame would do it sixty times a second.
        setForming(Math.floor(layout.progress * 20) / 20);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }, SETTLE_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      // A layout cut off mid-way must run again on the next pass, not be
      // skipped as "already arranged".
      if (layoutRef.current && !layoutRef.current.done) lastKeyRef.current = '';
    };
    // The refs are read live; the counts are the trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, ready, nodeCount, linkCount]);

  return { reliefRef, forming };
}
