// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useAtlasView — the atlas view's state, camera and gestures (doc 37).
 *
 * Moved out of NeuralGraph.tsx unchanged (2026-09-28): the layout rebuilt on
 * every streamed batch, the camera that follows the growing board until it is
 * somebody else's, the click on a title, the plot hover, the double-click, and
 * the answers to "Recenter" and to a picked search result. NeuralGraph keeps
 * the canvas, the frame loop and the shared refs, and passes them in.
 *
 * @module components/neural/useAtlasView
 */
import { useRef, useEffect, useState, useCallback, type MutableRefObject } from 'react';
import { plotTitleShown, type AtlasPlotLabels, type AtlasState } from './atlasFrame';
import {
  layoutAtlas, degreesOf, filterBySize, filterHiddenVaults, filterMutedVaults, fitRect, plotAt, plotRect,
  type AtlasRect, type AtlasPlotShape,
} from './neuralAtlas';
import type { GraphNode, GraphLink } from './neuralTypes';
import { NEURAL_WIDGET_ID } from '../canvas/gesture/gestureTargets';
import { registerGestureClient, type GestureMessage } from '../canvas/gesture/gestureClients';
import { panView, zoomView } from './neuralGestureCamera';

/** What the atlas reads from the graph around it. */
export interface AtlasViewInputs {
  atlasActive: boolean;
  status: 'loading' | 'ready' | 'empty' | 'error';
  canvasRef: MutableRefObject<HTMLCanvasElement | null>;
  transformRef: MutableRefObject<{ x: number; y: number; scale: number }>;
  /** The WHOLE streamed population, unlinked nodes included. */
  allNodesRef: MutableRefObject<GraphNode[]>;
  linksRef: MutableRefObject<GraphLink[]>;
  allNodeCount: number;
  linkCount: number;
  atlasShape: AtlasPlotShape;
  atlasMinChars: number;
  hiddenVaults: Set<string>;
  vaultWeights: Record<string, number>;
  effectiveWebglMode: boolean;
  background: boolean;
  /** The 2D view's auto-fit flag: "Recenter" clears it outside the atlas. */
  autoFitDoneRef: MutableRefObject<boolean>;
  /** Where the last 2D frame put each node on screen: where a searched memory is. */
  projMapRef: MutableRefObject<Map<number, { sx: number; sy: number }>>;
  t: (key: string) => string;
}

/** The 2D view does not zoom further in than this to show a searched memory. */
export const FOCUS_MIN_SCALE_2D = 1.6;

/**
 * The 2D camera that brings the node drawn at (sx, sy) to the centre of a
 * width × height canvas, zooming in to FOCUS_MIN_SCALE_2D if it is further out
 * (never out). Pure: the zoom is about the centre, after the pan.
 */
export function focusCamera2d(
  cam: { x: number; y: number; scale: number }, sx: number, sy: number, width: number, height: number,
): { x: number; y: number; scale: number } {
  const cx = width / 2, cy = height / 2;
  const x = cam.x + (cx - sx);
  const y = cam.y + (cy - sy);
  const scale = Math.max(cam.scale, FOCUS_MIN_SCALE_2D);
  const k = scale / cam.scale;
  return { scale, x: cx - (cx - x) * k, y: cy - (cy - y) * k };
}

/**
 * The atlas's state and gestures.
 *
 * @param inputs - The graph's refs and the values the layout depends on
 * @returns The atlas state for the frame loop, and the handlers for the pointer
 */
export function useAtlasView(inputs: AtlasViewInputs) {
  const {
    atlasActive, status, canvasRef, transformRef, allNodesRef, linksRef,
    allNodeCount, linkCount, atlasShape, atlasMinChars, hiddenVaults, vaultWeights,
    effectiveWebglMode, background, autoFitDoneRef, projMapRef, t,
  } = inputs;

  // The third view's whole state: the layout (plots + a place per node), the
  // degrees measured on the links we actually have, and a by-id map over the
  // WHOLE population — `nodeMapRef` holds only the linked nodes, and an atlas
  // that cannot name an unlinked dot is an atlas with holes in it.
  const atlasRef = useRef<AtlasState | null>(null);
  const atlasFrameKeyRef = useRef('');
  const atlasRevisionRef = useRef(0);
  /**
   * The camera the atlas last chose by itself, and whether it is still allowed
   * to choose.
   *
   * While nodes stream in the board GROWS, so the fit has to be redone or the
   * first ten dots fill the window and everything after them lands off screen.
   * But doc 59 §6.10 is the rule: the movement a person triggered is welcome,
   * the one that arrives by itself is a nuisance. So the atlas follows the
   * growing board only until the camera is somebody else's — which happens two
   * different ways, and both had to be handled:
   *
   * - the human pans or zooms: the camera no longer equals the one we recorded
   *   (`atlasCamUntouched` is false);
   * - a GESTURE framed something on purpose (a vault's title, a double-click for
   *   the whole board, a searched memory): the camera IS one we set, so the
   *   comparison would say "untouched" and the next streamed batch would yank
   *   the view back to the whole board. Hence the flag: framing on purpose stops
   *   the following for good.
   */
  const atlasAutoCamRef = useRef<{ x: number; y: number; scale: number } | null>(null);
  const atlasFollowRef = useRef(true);
  /** How many memories the size floor is holding back — said, never implied. */
  const [atlasHidden, setAtlasHidden] = useState(0);

  const atlasFit = useCallback((rect: AtlasRect, opts: { follow?: boolean } = {}) => {
    const canvas = canvasRef.current;
    if (!canvas || canvas.width === 0 || canvas.height === 0) return;
    const cam = fitRect(rect, canvas.width, canvas.height);
    transformRef.current = { ...cam };
    atlasAutoCamRef.current = { ...cam };
    atlasFollowRef.current = opts.follow === true;
  }, [canvasRef, transformRef]);

  /** True while the camera is still exactly where the atlas last put it. */
  const atlasCamUntouched = useCallback(() => {
    const auto = atlasAutoCamRef.current;
    if (!auto) return true;
    const t = transformRef.current;
    return Math.abs(t.x - auto.x) < 0.5 && Math.abs(t.y - auto.y) < 0.5
      && Math.abs(t.scale - auto.scale) < 0.001;
  }, [transformRef]);

  // Rebuilt whenever the population moves — which, while nodes stream in, is
  // every batch. `layoutAtlas` is a pure sort-and-pack over a few thousand
  // items; the alternative (place each arriving node beside the previous one)
  // would mean the plots never match their vault's real size.
  useEffect(() => {
    if (!atlasActive || status !== 'ready') return;
    const nodes = allNodesRef.current;
    if (nodes.length === 0) return;
    // The size floor is applied BEFORE the layout, not as a coat of paint over
    // it: a board full of holes where the short memories used to be would waste
    // the space the filter was asked to free. The consequence is stated in the
    // drawer — the places move when the floor moves.
    const { kept, hidden } = filterBySize(nodes, atlasMinChars);
    // A vault turned off (here) or muted (by the attention) frees its SPACE
    // (filterHiddenVaults says why).
    const shown = filterMutedVaults(filterHiddenVaults(kept, hiddenVaults), vaultWeights);
    const layout = layoutAtlas(shown, { shape: atlasShape });
    atlasRef.current = {
      layout,
      degrees: degreesOf(linksRef.current),
      nodeById: new Map(shown.map(n => [n.id, n])),
      revision: ++atlasRevisionRef.current,
    };
    setAtlasHidden(hidden);
    if (atlasFollowRef.current && atlasCamUntouched()) atlasFit(layout.board, { follow: true });
    // Refs are stable; these counts and the two atlas knobs are what change —
    // and it is `allNodeCount`, not `nodeCount`, because the atlas's population
    // includes the nodes no link reached.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atlasActive, status, allNodeCount, linkCount, atlasShape, atlasMinChars, hiddenVaults,
      vaultWeights, atlasFit, atlasCamUntouched]);

  // Leaving the atlas drops its state: keeping a layout built for a population
  // the other views have already trimmed would paint dots at stale places on the
  // next return, before the first rebuild.
  useEffect(() => {
    if (atlasActive) return;
    atlasRef.current = null;
    atlasFrameKeyRef.current = '';
    atlasAutoCamRef.current = null;
    atlasFollowRef.current = true;
    setAtlasHidden(0);
  }, [atlasActive]);

  /** Canvas px → board coordinates, the inverse of what the atlas frame paints. */
  const toWorld = useCallback((cx: number, cy: number) => {
    const t = transformRef.current;
    return { x: (cx - t.x) / t.scale, y: (cy - t.y) / t.scale };
  }, [transformRef]);

  // A click on a vault's title strip brings that vault's plot to the window. It
  // is the atlas's one navigation gesture besides pan and zoom, and it is why
  // the title is drawn at screen size: from far out it is the only thing left to
  // aim at. A plot too narrow on screen for its title answers nothing: the strip
  // paints no name there, so a click on it would be a button nobody can see.
  const handleAtlasClick = useCallback((cx: number, cy: number) => {
    const state = atlasRef.current;
    if (!state) return;
    const w = toWorld(cx, cy);
    const hit = plotAt(state.layout.plots, w.x, w.y);
    if (!hit?.onHeader || !plotTitleShown(hit.plot, transformRef.current.scale)) return;
    atlasFit(plotRect(hit.plot));  // on purpose: stop following
  }, [atlasFit, toWorld, transformRef]);

  // The plot under the pointer, on no dot: its tooltip names the vault in full
  // (a narrow plot's title is cut, a tiny one's is not drawn at all) and says
  // what it holds. The words are read through a ref by the frame loop.
  const hoveredPlotRef = useRef<string | null>(null);
  const hoveredPlotClickableRef = useRef(false);
  const plotLabelsRef = useRef<AtlasPlotLabels>({ memories: n => String(n), frame: '' });
  plotLabelsRef.current = {
    memories: n => t('neural.atlasPlotMemories').replace('{n}', n.toLocaleString()),
    frame: t('neural.atlasPlotFrameHint'),
  };
  const handleAtlasHover = useCallback((cx: number | null, cy: number | null): boolean => {
    const state = atlasRef.current;
    const hit = state && cx !== null && cy !== null
      ? (() => { const w = toWorld(cx, cy); return plotAt(state.layout.plots, w.x, w.y); })()
      : null;
    const clickable = !!hit?.onHeader && plotTitleShown(hit.plot, transformRef.current.scale);
    hoveredPlotRef.current = hit?.plot.vaultId ?? null;
    hoveredPlotClickableRef.current = clickable;
    return clickable;
  }, [toWorld, transformRef]);

  /** Double-click on no dot = the whole board again. */
  const handleAtlasDoubleClick = useCallback(() => {
    const state = atlasRef.current;
    if (state) atlasFit(state.layout.board);
  }, [atlasFit]);

  /**
   * Recentring, and flying to a searched memory — on the CANVAS paths.
   *
   * Both events existed and only `NeuralGraphWebGL` listened: the right-click
   * menu's "Recenter" did nothing at all in the 2D view, and picking a search
   * result opened the memory's panel without the map ever going there. A control
   * with no observable effect reads as broken, so both are answered here now:
   * the atlas by moving its camera, the 2D view by asking for a new auto-fit
   * (the one recentring its own layout can express).
   */
  useEffect(() => {
    if (effectiveWebglMode || background) return;
    const recenter = () => {
      const state = atlasRef.current;
      if (atlasActive && state) atlasFit(state.layout.board);
      else autoFitDoneRef.current = false;
    };
    const focusNode = (e: Event) => {
      const state = atlasRef.current;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const nodeId = Number((e as CustomEvent).detail?.nodeId);
      // The 2D view: the node is where the last frame drew it. Picking a search
      // result opened the panel and left the map where it was — the atlas and
      // the 3D flew to it, the 2D did not (verification pass, 2026-09-29).
      if (!atlasActive) {
        const p = projMapRef.current.get(nodeId);
        if (!p) return;
        transformRef.current = focusCamera2d(transformRef.current, p.sx, p.sy, canvas.width, canvas.height);
        return;
      }
      if (!state) return;
      const pos = state.layout.positions.get(nodeId);
      if (!pos) return;
      // Close enough to read the labels, and never further out than we already are.
      const scale = Math.max(transformRef.current.scale, 2.2);
      transformRef.current = {
        scale,
        x: canvas.width / 2 - pos.x * scale,
        y: canvas.height / 2 - pos.y * scale,
      };
      atlasAutoCamRef.current = { ...transformRef.current };
      atlasFollowRef.current = false;
    };
    // The gesture channel, while the map is the fullscreen window (doc 106
    // §29.5): the same moves as a drag, a wheel and « recenter ».
    const gestureCamera = (req: GestureMessage): boolean => {
      const canvas = canvasRef.current;
      if (!canvas) return false;
      if (req.kind === 'recenter') {
        recenter();
        return true;
      }
      if (req.kind === 'pan') {
        transformRef.current = panView(transformRef.current, req.dx, req.dy);
      } else if (req.kind === 'zoom') {
        const rect = canvas.getBoundingClientRect();
        transformRef.current = zoomView(transformRef.current, req.factor, rect.width / 2, rect.height / 2);
      } else {
        return false;
      }
      // A camera moved by hand is the human's: the atlas stops following the
      // board as it grows, exactly as after a mouse drag.
      atlasFollowRef.current = false;
      return true;
    };
    window.addEventListener('mnemo:neural-recenter', recenter);
    window.addEventListener('mnemo:neural-focus-node', focusNode as EventListener);
    // The 2D and atlas views are a gesture client too (doc 106 §32.6): a
    // drag MOVES the map, and the hand's depth is not theirs.
    const unregisterGestures = registerGestureClient(NEURAL_WIDGET_ID, {
      takes: ['pan', 'zoom', 'recenter'],
      receive: gestureCamera,
    });
    return () => {
      window.removeEventListener('mnemo:neural-recenter', recenter);
      window.removeEventListener('mnemo:neural-focus-node', focusNode as EventListener);
      unregisterGestures();
    };
  }, [effectiveWebglMode, background, atlasActive, atlasFit, autoFitDoneRef, canvasRef, transformRef, projMapRef]);

  return {
    atlasRef, atlasFrameKeyRef, atlasAutoCamRef, atlasHidden, atlasFit, toWorld,
    hoveredPlotRef, hoveredPlotClickableRef, plotLabelsRef,
    handleAtlasClick, handleAtlasDoubleClick, handleAtlasHover,
  };
}
