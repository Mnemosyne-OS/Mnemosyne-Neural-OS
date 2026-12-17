// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Pointer/wheel interaction + focus-link centering for the 2D Neural Graph.
 * Operates on the shared mutable refs owned by NeuralGraph.
 */
import { useCallback, useEffect, useRef, useState, type MutableRefObject, type RefObject } from 'react';
import { focusLinkTargets, type FocusLinkDetail } from './focusLinkTargets';
import { getSpineColor } from '../../lib/spineColors';
import { GraphNode, SparkParticle } from './neuralTypes';

/** Mutable graph state shared between NeuralGraph and its interaction layer. */
export interface GraphInteractionRefs {
  canvasRef: RefObject<HTMLCanvasElement>;
  nodesRef: MutableRefObject<GraphNode[]>;
  /**
   * The population the pointer can actually hit, when it is not `nodesRef`.
   *
   * 🚨 The atlas needs this: `nodesRef` holds only the nodes that ended up in a
   * link (the hook filters them), and the atlas paints the UNLINKED ones too —
   * hit-testing the filtered list would have left a third of the visible dots
   * un-hoverable, un-openable, and impossible to tell apart from a dead pixel.
   */
  hitNodesRef?: MutableRefObject<GraphNode[]>;
  nodeMapRef: MutableRefObject<Map<number, GraphNode>>;
  projMapRef: MutableRefObject<Map<number, { sx: number; sy: number }>>;
  nodeRadiusFnRef: MutableRefObject<(n: GraphNode) => number>;
  transformRef: MutableRefObject<{ x: number; y: number; scale: number }>;
  dragRef: MutableRefObject<{ nodeId: number | null; panStart: { x: number; y: number } | null }>;
  hoveredRef: MutableRefObject<number | null>;
  alphaRef: MutableRefObject<number>;
  sparksRef: MutableRefObject<SparkParticle[]>;
  rotXRef: MutableRefObject<number>;
  rotYRef: MutableRefObject<number>;
  highlightedLinkRef: MutableRefObject<{ sourceId: number; targetId: number; age: number } | null>;
  targetCenterRef: MutableRefObject<{ sourceId: number; targetId: number; active: boolean; duration: number; elapsed: number } | null>;
  frameCountRef: MutableRefObject<number>;
}

type GraphCursor = 'crosshair' | 'pointer' | 'grab' | 'grabbing';

/**
 * What a FLAT view (the atlas) does differently with the same pointer.
 *
 * 🚨 `flat` is not a cosmetic flag: on a map whose whole promise is that a
 * memory stays where you left it, dragging a node would be a control that
 * silently breaks the promise — and in the atlas it would not even move the dot,
 * since positions come from the layout and not from `node.x/y`. So a press on a
 * dot pans, like a press anywhere else, and rotation (which the atlas frame
 * ignores) is off too — a gesture with no visible effect reads as a bug.
 */
export interface GraphInteractionOptions {
  flat?: boolean;
  /** Flat views only: a click that panned nothing, on no node. */
  onEmptyClick?: (cx: number, cy: number) => void;
  /** Flat views only: a double-click on no node. */
  onEmptyDoubleClick?: (cx: number, cy: number) => void;
  /**
   * Flat views only: the pointer moved over no node (`null` when it is over a
   * node). Returns true when what is under it answers a click, for the cursor.
   */
  onEmptyHover?: (cx: number | null, cy: number | null) => boolean;
}

/** A press that moved less than this many px is a click, not a pan. */
const CLICK_SLOP = 4;

/** A burst of sparks out of a node's projected point (the canvas centre when it has none). */
function spawnExplosion(n: GraphNode, { projMapRef, canvasRef, sparksRef }: GraphInteractionRefs): void {
  const proj = projMapRef.current.get(n.id);
  const sx = proj ? proj.sx : (canvasRef.current ? canvasRef.current.width / 2 : 400);
  const sy = proj ? proj.sy : (canvasRef.current ? canvasRef.current.height / 2 : 300);
  const nodeColor = getSpineColor(n.spineType);
  for (let i = 0; i < 35; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 1.8 + Math.random() * 4.2;
    sparksRef.current.push({
      x: sx,
      y: sy,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      color: nodeColor,
      alpha: 1.0,
      size: 1.5 + Math.random() * 3.5,
    });
  }
}

/** The node under a canvas point, or null. */
function pickNode(
  cx: number, cy: number,
  { hitNodesRef, nodesRef, projMapRef, nodeRadiusFnRef, transformRef }: GraphInteractionRefs,
  flat: boolean,
): GraphNode | null {
  // 🪤 A flat view picks the NEAREST dot in range, not the first one the array
  // happens to hold: in the atlas the dots sit on a regular grid, so at any
  // zoom below 1 the hit circles of four neighbours overlap and "first match"
  // means "whichever vault streamed in earliest" — which is the wrong memory
  // opening under a precise click. The 3D/2D paths keep first-match (their
  // nodes are scattered, and the depth-sorted picture already disambiguates).
  let best: GraphNode | null = null;
  let bestD2 = Infinity;
  for (const n of (hitNodesRef?.current ?? nodesRef.current)) {
    const proj = projMapRef.current.get(n.id);
    if (!proj) continue;
    const r0 = nodeRadiusFnRef.current(n);
    const dx = cx - proj.sx;
    const dy = cy - proj.sy;
    const hitRadius = Math.max(8, r0 * transformRef.current.scale * 1.5 + 4);
    const d2 = dx * dx + dy * dy;
    if (d2 >= hitRadius * hitRadius) continue;
    if (!flat) return n;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = n;
    }
  }
  return best;
}

/**
 * Wires mouse drag/pan/rotate/zoom and the `mnemo:focus-link` centering
 * event onto the graph refs.
 *
 * @param refs - Shared mutable graph state
 * @param status - Graph load status (wheel listener active when 'ready')
 * @param handleAutoOrbitChange - Disables auto-orbit on manual interaction
 * @param options - Flat-view behaviour (see GraphInteractionOptions)
 * @returns Cursor state and React mouse handlers for the canvas element
 */
export function useGraphInteraction(
  refs: GraphInteractionRefs,
  status: 'loading' | 'ready' | 'empty' | 'error',
  handleAutoOrbitChange: (val: boolean) => void,
  options: GraphInteractionOptions = {}
) {
  const { flat = false, onEmptyClick, onEmptyDoubleClick, onEmptyHover } = options;
  /** Pointer position and travelled distance of the press in flight. */
  const pressRef = useRef({ x: 0, y: 0, moved: 0, onNode: false });
  const {
    canvasRef, nodesRef, hitNodesRef, nodeMapRef,
    transformRef, dragRef, hoveredRef, alphaRef,
    rotXRef, rotYRef, highlightedLinkRef, targetCenterRef, frameCountRef,
  } = refs;

  const [cursor, setCursor] = useState<GraphCursor>('crosshair');

  // Centering link triggers
  useEffect(() => {
    const handler = (e: Event) => {
      // The same resolution as the WebGL renderer (focusLinkTargets): the
      // event carries CHRONICLE ids and vault names, the map keys by its own ids.
      const [nodeA, nodeB] = focusLinkTargets((e as CustomEvent).detail as FocusLinkDetail | undefined, nodesRef.current);
      if (!nodeA || !nodeB) return;

      handleAutoOrbitChange(false);
      highlightedLinkRef.current = { sourceId: nodeA.id, targetId: nodeB.id, age: 0 };

      spawnExplosion(nodeA, refs);
      spawnExplosion(nodeB, refs);

      targetCenterRef.current = {
        sourceId: nodeA.id,
        targetId: nodeB.id,
        active: true,
        duration: 45,
        elapsed: 0
      };

      alphaRef.current = Math.max(alphaRef.current, 0.45);
      frameCountRef.current = 0;
    };

    window.addEventListener('mnemo:focus-link', handler as EventListener);
    return () => window.removeEventListener('mnemo:focus-link', handler as EventListener);
    // Refs are stable; handleAutoOrbitChange is a stable useCallback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodesRef]);

  // ── Mouse events ─────────────────────────────────────────────────────────────
  const hitTest = useCallback((cx: number, cy: number): GraphNode | null => {
    return pickNode(cx, cy, refs, flat);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodesRef, hitNodesRef, flat]);

  const onMouseMove = useCallback((e: React.MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const drag = dragRef.current;
    pressRef.current.x = cx;
    pressRef.current.y = cy;
    if (drag.panStart) {
      pressRef.current.moved += Math.abs(cx - drag.panStart.x) + Math.abs(cy - drag.panStart.y);
    }
    if (drag.nodeId !== null) {
      const n = nodeMapRef.current.get(drag.nodeId);
      if (n) {
        const { x: ox, y: oy, scale: sc } = transformRef.current;
        n.x = (cx - ox) / sc;
        n.y = (cy - oy) / sc;
        n.vx = 0;
        n.vy = 0;
      }
      return;
    }
    if (drag.panStart) {
      if (e.shiftKey && !flat) {
        const dx = cx - drag.panStart.x;
        const dy = cy - drag.panStart.y;
        rotYRef.current = (rotYRef.current + dx * 0.007) % (Math.PI * 2);
        rotXRef.current = Math.max(-Math.PI / 2.2, Math.min(Math.PI / 2.2, rotXRef.current - dy * 0.007));
        drag.panStart = { x: cx, y: cy };
        handleAutoOrbitChange(false);
        return;
      }
      transformRef.current.x += cx - drag.panStart.x;
      transformRef.current.y += cy - drag.panStart.y;
      drag.panStart = { x: cx, y: cy };
      return;
    }
    const hit = hitTest(cx, cy);
    hoveredRef.current = hit?.id ?? null;
    const emptyClickable = hit ? (onEmptyHover?.(null, null), false) : (onEmptyHover?.(cx, cy) ?? false);
    setCursor(hit || emptyClickable ? 'pointer' : 'crosshair');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hitTest, onEmptyHover]);

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const hit = hitTest(cx, cy);
    pressRef.current = { x: cx, y: cy, moved: 0, onNode: hit !== null };
    if (hit && !flat) {
      // Left-click on a node = drag it (manipulation). No selection/sparks —
      // node content is opened via double-click, and actions via right-click.
      dragRef.current.nodeId = hit.id;
      setCursor('grabbing');
      alphaRef.current = Math.max(alphaRef.current, 0.12);
    } else {
      dragRef.current.panStart = { x: cx, y: cy };
      setCursor('grab');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hitTest]);

  // Double-click a node → open its floating content panel (NeuralGraph handles it).
  const onDoubleClick = useCallback((e: React.MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const hit = hitTest(cx, cy);
    if (hit) {
      window.dispatchEvent(new CustomEvent('mnemo:neural-open-node', { detail: { node: hit } }));
      return;
    }
    onEmptyDoubleClick?.(cx, cy);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hitTest, onEmptyDoubleClick]);

  // Right-click → context menu (NeuralGraph handles it). node may be null.
  const onContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const hit = hitTest(e.clientX - rect.left, e.clientY - rect.top);
    window.dispatchEvent(new CustomEvent('mnemo:neural-context', {
      detail: { x: e.clientX, y: e.clientY, node: hit ?? null },
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hitTest]);

  const onMouseUp = useCallback(() => {
    const press = pressRef.current;
    const wasPanning = dragRef.current.panStart !== null;
    dragRef.current.nodeId = null;
    dragRef.current.panStart = null;
    setCursor(hoveredRef.current !== null ? 'pointer' : 'crosshair');
    // A press that went nowhere, on nothing: the flat view's "click" (a vault
    // title). Guarded on the travelled distance, or every pan that ends over a
    // plot header would fit that plot — a camera move nobody asked for.
    if (wasPanning && !press.onNode && press.moved <= CLICK_SLOP) {
      onEmptyClick?.(press.x, press.y);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onEmptyClick]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.12 : 0.9;
      const t = transformRef.current;
      t.scale = Math.max(0.1, Math.min(8, t.scale * factor));
      t.x = cx - (cx - t.x) * factor;
      t.y = cy - (cy - t.y) * factor;
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  return { cursor, onMouseMove, onMouseDown, onMouseUp, onDoubleClick, onContextMenu };
}
