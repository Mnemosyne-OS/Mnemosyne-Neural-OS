// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NeuralGraph — Mnemosyne Cognitive Hologram (Infinity Edition)
 * Port of dev-edition/NeuralGraph.tsx, adapted for window.mnemo.*
 * Force-directed canvas, radar sweep, tooltip, drag/pan/zoom.
 */
import { useRef, useEffect, useState, useMemo, useCallback } from 'react';
import { Eye } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import NeuralGraphWebGL from './NeuralGraphWebGL';
import NeuralGraphStandby from './NeuralGraphStandby';
import NeuralGraphControls from './NeuralGraphControls';
import InfinityLoader from '../shell/InfinityLoader';
import {
  normalizeSpineType,
  SPINE_COLORS_DEFAULT,
  SPINE_ABBR,
} from '../../lib/spineColors';
import { GraphNode, SparkParticle, hudVaultReadout } from './neuralTypes';
import { getPrimeRotationSpeeds } from './neuralMath';
import { useNeuralGraph } from './useNeuralGraph';
import { useGraphInteraction } from './useGraphInteraction';
import { useAtlasView } from './useAtlasView';
import NeuralNodePanels from './NeuralNodePanels';
import { copyToClipboard } from '../../utils/clipboard';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { drawNeuralFrame, type NeuralFrameEnv, type GL2dTarget } from './neuralGraphFrame';
import { createGL2dLayer } from './neuralGL2d';
import { GLFrameBuilder } from './glFrameBuffers';
import { reportWebGLFailure } from './webglSupport';
import { useConstellation } from './useConstellation';
import { chronicleRef } from './chronicleRef';
import { useStarPilot } from './useStarPilot';
import { arcadeLabelsFor } from './arcadeLabels';
import ArcadePanel from './ArcadePanel';
import ArcadeLobby from './ArcadeLobby';
import type { ProjectedNode } from './canvasGraphTypes';
import { drawAtlasFrame, type AtlasFrameEnv } from './atlasFrame';
import { plotAt } from './neuralAtlas';
import type { GraphView } from './graphView';
import { createVisibleSetCache, isShownOnMap } from './neuralVisibleSet';
import { NEURAL_PALETTE_DARK, NEURAL_PALETTE_LIGHT } from './neuralGraphPalette';
import NeuralGraphSearch from './NeuralGraphSearch';
import { useNeuralPanels } from './useNeuralPanels';
import ContextMenuShell, { menuItemStyle } from '../ui/ContextMenuShell';
import NeuralFar from './NeuralFar';
import { frameDue } from './frameGate';
import { useFarView } from '../../hooks/useFarView';

export { SPINE_COLORS_DEFAULT };

const getAbbr = (s: string) => SPINE_ABBR[normalizeSpineType(s)] ?? s.slice(0, 3).toUpperCase();

const NODE_R_MIN = 4;
const NODE_R_MAX = 10;
/** A memory in the 2D constellation is a star: small, hubs brighter by the square root of their degree. */
const STAR_R_MIN = 1.2;
const STAR_R_MAX = 4.5;

/**
 * @param widgetId - The window's id on the board. Only a map inside a window
 *   has a distance to be read from (NeuralFar); the backdrop passes none.
 */
export default function NeuralGraph({ onClose, background = false, widgetId }: { onClose?: () => void; background?: boolean; widgetId?: string }) {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  /** Holds the GPU layer's canvas under `canvasRef` in the 2D view (neuralGL2d). */
  const glHostRef = useRef<HTMLDivElement>(null);
  const glTargetRef = useRef<GL2dTarget | null>(null);
  /** The canvas under the GPU layer: the background and the constellation's relief. */
  const backRef = useRef<{ canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null>(null);
  const flatRef = useRef(false);
  /** What the last 2D frame drew, for the constellation's relief. */
  const drawnRef = useRef<ReadonlyArray<ProjectedNode> | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const animRef = useRef<number>(0);

  const {
    nodesRef,
    allNodesRef,
    linksRef,
    layoutLinksRef,
    allLinksRef,
    nodeMapRef,
    status,
    nodeCount,
    allNodeCount,
    linkCount,
    setReloadKey,
    meta,
    threshold,
    setThreshold,
    view,
    handleViewChange,
    webgl,
    atlasShape,
    handleAtlasShapeChange,
    atlasMinChars,
    handleAtlasMinCharsChange,
    nodeLimit,
    relief2d,
    handleRelief2dChange,
    setNodeLimit,
    autoOrbitSpeed,
    setAutoOrbitSpeed,
    infiniteDepth,
    setInfiniteDepth,
    // The prime knobs still drive the layout (tumble speeds, azimuths) from
    // their stored values; their fold left the drawer on 2026-09-08.
    primeSeed,
    primeFamily,
    topology,
    handleTopologyChange,
    disablePrimes,
    vaultWeights,
    interVaultOnly,
    setInterVaultOnly,
    groupByType,
    setGroupByType,
    groupByVault,
    setGroupByVault,
    presentSpines,
    hiddenSpines,
    handleToggleSpine,
    legendLens,
    legendLensRef,
    handleLegendLensChange,
    presentVaults,
    vaultColors,
    hiddenVaults,
    handleToggleVault,
    handleShowAllVaults,
    hiddenVaultsRef,
    isStandby,
    setIsStandby,
    isActivating,
    setIsActivating,
    vaultWeightsRef,
    hiddenSpinesRef,
    groupByTypeRef,
    groupByVaultRef,
    cometSpeed,
    handleCometSpeedChange,
    expansionScale,
    handleExpansionScaleChange,
    pulseRate,
    handlePulseRateChange,
    autoOrbit,
    handleAutoOrbitChange,
    presets,
    activePresetId,
    handleSavePreset,
    handleLoadPreset,
    handleDeletePreset,
  } = useNeuralGraph();

  // Background mode: the graph is rendered as the spatial-canvas backdrop, not a
  // widget. It must paint immediately (skip the boot standby gate) and use the
  // lighter 2D canvas path — the WebGL renderer draws its own HUD chrome that
  // would leak into the backdrop. The atlas is not a backdrop either: it is a
  // surface to READ, with vault titles and cables, and behind the windows it
  // would be furniture pretending to be a map.
  const effectiveView: GraphView = background ? '2d' : view;
  const effectiveWebglMode = effectiveView === '3d';
  const atlasActive = effectiveView === 'atlas';
  // The 2D view's nodes, synapses and comets go to the GPU when the session can
  // draw WebGL; the canvas painter stays the answer everywhere else.
  const gl2d = effectiveView === '2d' && webgl.ok;
  // The 2D view arranges the memories as a constellation (useConstellation)
  // instead of flattening the 3D figures. Not as the desktop backdrop: that one
  // is decoration behind the windows and keeps its figure.
  const constellation = effectiveView === '2d' && !background;
  flatRef.current = constellation;
  useEffect(() => {
    if (background) setIsStandby(false);
  }, [background, setIsStandby]);

  // From across the board (doc 59 §6.14) the window shows its memories as dots
  // alone (NeuralFar), and the map's own loops STOP: the canvas painter below
  // and the WebGL renderer (`paused`). Only a map in a window has a distance:
  // the backdrop has no id, and useFarView without one follows the zoom alone.
  const far = useFarView(widgetId) && widgetId !== undefined && !background;
  // What the 3D view draws, as it says after each pass of its filters: its own
  // population (largest component, cascade), not this hook's `nodesRef`. Null
  // until it has said, so the far view counts « — », not 0.
  const shown3dRef = useRef<GraphNode[] | null>(null);
  const onShown3d = useCallback((nodes: GraphNode[]) => { shown3dRef.current = nodes; }, []);

  // The standby screen's button, and a press on the far view of that screen.
  const activate = useCallback(() => {
    setIsActivating(true);
    setTimeout(() => {
      setIsStandby(false);
    }, 100);
  }, [setIsActivating, setIsStandby]);

  const transformRef = useRef({ x: 0, y: 0, scale: 1 });
  const dragRef = useRef<{ nodeId: number | null; panStart: { x: number; y: number } | null }>({ nodeId: null, panStart: null });
  const hoveredRef = useRef<number | null>(null);
  const sweepAngleRef = useRef(0);
  const pingMapRef = useRef<Map<number, { age: number; color: string }>>(new Map());
  const autoFitDoneRef = useRef(false);
  const rotYRef = useRef(0);
  const rotXRef = useRef(0);
  const frameCountRef = useRef(0);
  const alphaRef = useRef(1.0);

  const autoOrbitRef = useRef(autoOrbit);
  useEffect(() => { autoOrbitRef.current = autoOrbit; }, [autoOrbit]);

  // The atlas paints under the vault lens too, and the colour map is state.
  const vaultColorsRef = useRef(vaultColors);
  vaultColorsRef.current = vaultColors;

  const cometSpeedRef = useRef(cometSpeed);
  useEffect(() => { cometSpeedRef.current = cometSpeed; }, [cometSpeed]);

  // Prime-driven tumble speeds (2D projection supports X + Y axes).
  const primeTumbleRef = useRef(getPrimeRotationSpeeds(primeSeed, primeFamily, disablePrimes));
  useEffect(() => {
    primeTumbleRef.current = getPrimeRotationSpeeds(primeSeed, primeFamily, disablePrimes);
  }, [primeSeed, primeFamily, disablePrimes]);

  const projMapRef = useRef<Map<number, { sx: number; sy: number }>>(new Map());
  const sparksRef = useRef<SparkParticle[]>([]);
  const highlightedLinkRef = useRef<{ sourceId: number; targetId: number; age: number } | null>(null);
  const targetCenterRef = useRef<{ sourceId: number; targetId: number; active: boolean; duration: number; elapsed: number } | null>(null);
  const hudCountRef = useRef<HTMLSpanElement>(null);

  const nodeRadiusFnRef = useRef<(n: GraphNode) => number>(() => 5);
  // Memo of "who is drawn", kept per instance: the backdrop graph and the widget
  // graph each have their own filters and must not share an answer.
  const visibleSetCache = useRef(createVisibleSetCache()).current;


  // ── ATLAS ──────────────────────────────────────────────────────────────────
  // The third view's layout, camera and gestures live in useAtlasView.
  const {
    atlasRef, atlasFrameKeyRef, atlasAutoCamRef, atlasHidden, atlasFit, toWorld,
    hoveredPlotRef, hoveredPlotClickableRef, plotLabelsRef,
    handleAtlasClick, handleAtlasDoubleClick, handleAtlasHover,
  } = useAtlasView({
    atlasActive, status, canvasRef, transformRef, allNodesRef, linksRef,
    allNodeCount, linkCount, atlasShape, atlasMinChars, hiddenVaults, vaultWeights,
    effectiveWebglMode, background, autoFitDoneRef, projMapRef, t,
  });

  const [isDark, setIsDark] = useState(() => document.documentElement.getAttribute('data-theme') !== 'light');
  const isDarkRef = useRef(isDark);
  isDarkRef.current = isDark;

  useEffect(() => {
    const el = document.documentElement;
    const obs = new MutationObserver(() => {
      const dark = el.getAttribute('data-theme') !== 'light';
      setIsDark(dark);
    });
    obs.observe(el, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, []);

  // The two palettes are constants (neuralGraphPalette); all that is left here
  // is choosing between them when the theme flips.
  const TC = useMemo(() => (isDark ? NEURAL_PALETTE_DARK : NEURAL_PALETTE_LIGHT), [isDark]);
  const TCRef = useRef(TC);
  TCRef.current = TC;

  const { reliefRef, forming } = useConstellation({
    active: constellation,
    ready: status === 'ready',
    // Arranged by every link above the threshold: "inter-vault only" filters
    // what is DRAWN over a constellation, not its islands (splitLinksForView).
    nodesRef, linksRef: layoutLinksRef, nodeCount, linkCount,
    reliefOn: relief2d,
    reliefColor: isDark ? '#5aa9ff' : '#2a5db0',
    transformRef, autoFitDoneRef, drawnRef,
  });

  const [isFocused, setIsFocused] = useState(true);
  // The pilot takes keys only once the map itself was pressed: `isFocused`
  // starts true (it sets the painting rate), and arrows typed elsewhere right
  // after opening the widget flew the ship (verification pass, 2026-09-29).
  const [pressedIn, setPressedIn] = useState(false);
  useEffect(() => {
    const handleFocus = () => setIsFocused(true);
    const handleBlur = () => setIsFocused(false);
    // 🪤 pointerdown in CAPTURE, not mousedown: the canvas pan calls
    // preventDefault() on its pointerdown, which suppresses the compatibility
    // mouse events — so pressing the plane never blurred the graph, and it
    // kept painting at full rate for a window nobody was looking at.
    const handleDocumentPointerDown = (e: PointerEvent) => {
      if (wrapRef.current) {
        const inside = wrapRef.current.contains(e.target as Node);
        setIsFocused(inside);
        setPressedIn(inside);
      }
    };
    window.addEventListener('focus', handleFocus);
    window.addEventListener('blur', handleBlur);
    document.addEventListener('pointerdown', handleDocumentPointerDown, true);
    return () => {
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('pointerdown', handleDocumentPointerDown, true);
    };
  }, []);

  // "Graphe seul": every piece of chrome (HUD, search, toolbar, drawer, formula,
  // the corner marks of both renderers) steps aside and the graph is all there
  // is. Per instance and never persisted — a map that opened with no controls
  // at all on the next boot would read as broken, not as a choice. Node panels,
  // the tooltip and the right-click menu stay: they are content the human asked
  // for, not chrome.
  const [chromeHidden, setChromeHidden] = useState(false);
  const chromeHiddenRef = useRef(chromeHidden);
  useEffect(() => { chromeHiddenRef.current = chromeHidden; }, [chromeHidden]);

  // Flying the constellation from the keyboard (useStarPilot / starPilot).
  const arcadeLabels = useMemo(() => arcadeLabelsFor(t), [t]);
  const {
    pilotRef, piloting, pressMinimap, pressCanvas, mouseAim, arcade, setArcadeOn, setArcadeShip, setArcadeCamera, setArcadeMuted,
    setArcadeVolume, setArcadeLevel, insertCoin,
  } = useStarPilot({
    active: constellation && status === 'ready',
    focused: isFocused && pressedIn,
    chromeHidden,
    canvasRef, transformRef, projMapRef, drawnRef, linksRef, nodeMapRef,
    hoveredRef, highlightedLinkRef, arcadeLabels,
  });

  const [selectedNodeId, setSelectedNodeId] = useState<number | null>(null);
  useEffect(() => {
    const handleNodeSelected = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      setSelectedNodeId(detail?.node?.id ?? null);
    };
    window.addEventListener('mnemo:node-selected', handleNodeSelected);
    return () => window.removeEventListener('mnemo:node-selected', handleNodeSelected);
  }, []);


  // Reset physics alpha when topology or parameters change to transition smoothly
  useEffect(() => {
    const handler = () => {
      alphaRef.current = 1.0;
      frameCountRef.current = 0;
      autoFitDoneRef.current = false;
    };
    window.addEventListener('mnemo:graphLayoutChanged', handler);
    return () => window.removeEventListener('mnemo:graphLayoutChanged', handler);
  }, []);

  // Sync node radius computation function dynamically
  useEffect(() => {
    // In the atlas the radius is NOT a function of degree: the dots sit on a
    // regular grid, so this value only feeds the hit test, and a hub with a
    // 10-unit radius would swallow the three memories next to it.
    if (atlasActive) {
      nodeRadiusFnRef.current = () => 3.2;
      return;
    }
    if (nodesRef.current.length > 0) {
      // A loop, not Math.max(...spread): at 10 000 nodes a spread is 10 000 arguments.
      let maxDeg = 1;
      for (const nd of nodesRef.current) if (nd.degree > maxDeg) maxDeg = nd.degree;
      // In the constellation, balls of 4 to 10 units ran into each other and
      // the clusters read as blots: a memory is a star there, and a hub stands
      // out by the square root of its degree, so it shines without swallowing
      // its neighbours.
      nodeRadiusFnRef.current = constellation
        ? (n: GraphNode) => STAR_R_MIN + (STAR_R_MAX - STAR_R_MIN) * Math.sqrt(n.degree / maxDeg)
        : (n: GraphNode) => NODE_R_MIN + (NODE_R_MAX - NODE_R_MIN) * (n.degree / maxDeg);
    }
  }, [nodeCount, nodesRef, atlasActive, constellation]);


  // Handle canvas size resizing dynamically to support high-DPI and center of gravity offset tracking
  useEffect(() => {
    if (effectiveWebglMode) return;
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ro = new ResizeObserver(() => {
      const oldW = canvas.width;
      const oldH = canvas.height;
      const newW = wrap.clientWidth;
      const newH = wrap.clientHeight;

      canvas.width = newW;
      canvas.height = newH;

      if (oldW > 0 && oldH > 0) {
        transformRef.current.x += (newW - oldW) / 2;
        transformRef.current.y += (newH - oldH) / 2;
        // 🪤 The same nudge onto the recorded camera. Without it, resizing the
        // window once made `atlasCamUntouched()` false for ever after — the
        // atlas stopped re-fitting while it streamed, and the human was left
        // looking at the corner of a board that kept growing.
        const auto = atlasAutoCamRef.current;
        if (auto) {
          auto.x += (newW - oldW) / 2;
          auto.y += (newH - oldH) / 2;
        }
      } else {
        autoFitDoneRef.current = false;
      }

      // The atlas layout may have been built before the canvas had a size, in
      // which case its fit was skipped and nothing has framed the board yet.
      // `atlasRef` is only non-null in the atlas view, so this reads the live
      // state instead of an `atlasActive` this effect would have captured stale.
      const atlas = atlasRef.current;
      if (atlas && atlasAutoCamRef.current === null) {
        atlasFit(atlas.layout.board, { follow: true });
      }

      alphaRef.current = 1.0;
      frameCountRef.current = 0;
    });
    ro.observe(wrap);
    canvas.width = wrap.clientWidth;
    canvas.height = wrap.clientHeight;
    return () => ro.disconnect();
  }, [effectiveWebglMode, atlasFit, atlasAutoCamRef, atlasRef]);

  // The 2D view's GPU layer. A layer that cannot start, or a context the GPU
  // drops later, is reported like a failed 3D renderer: the session's verdict
  // turns to 'error', `gl2d` goes false, this effect tears the layer down and
  // the canvas painter takes the whole frame again (with its own ceiling).
  //
  // 🚨 Every layer gets a canvas of its OWN, made here and removed with it. A
  // disposed layer hands its context back (`loseContext`), and a canvas that
  // gave its context back answers the next `getContext` with that same LOST
  // context. With one canvas kept in the JSX, the second mount of StrictMode
  // (dev) — or any re-run of this effect — built its shaders on a dead context,
  // reported a WebGL failure, and greyed out the 3D view for the session on a
  // machine whose GPU was fine (2026-09-29, the first launch).
  useEffect(() => {
    if (!gl2d || status !== 'ready') return;
    const host = glHostRef.current;
    if (!host) return;
    // Under the GPU layer: the background and the relief (a 2D canvas, drawn by
    // the frame). Made and removed with the layer, like its canvas.
    const back = document.createElement('canvas');
    back.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    host.appendChild(back);
    const backCtx = back.getContext('2d');
    backRef.current = backCtx ? { canvas: back, ctx: backCtx } : null;
    const canvas = document.createElement('canvas');
    canvas.dataset.testid = 'neural-gl2d-canvas';
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    host.appendChild(canvas);
    const layer = createGL2dLayer(canvas, () => reportWebGLFailure(new Error('the 2D map lost its WebGL context')));
    if (!layer) {
      canvas.remove();
      back.remove();
      backRef.current = null;
      reportWebGLFailure(new Error('the 2D map could not start its WebGL layer'));
      return;
    }
    glTargetRef.current = { layer, builder: new GLFrameBuilder() };
    return () => {
      glTargetRef.current = null;
      backRef.current = null;
      layer.dispose();
      canvas.remove();
      back.remove();
    };
  }, [gl2d, status]);

  // Main 2D Canvas rendering tick loop. None while the board is far: the far
  // view paints its own picture once, and the last frame waits under it.
  useEffect(() => {
    if (status !== 'ready' || effectiveWebglMode || far) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Built once per loop: every entry is either a ref (read live each frame) or
    // a value already in this effect's dependency array.
    const frameEnv: NeuralFrameEnv = {
      ctx, canvas,
      nodesRef, linksRef, nodeMapRef,
      hiddenSpinesRef, hiddenVaultsRef, vaultWeightsRef,
      groupByTypeRef, groupByVaultRef,
      alphaRef, frameCountRef, autoFitDoneRef, transformRef,
      rotXRef, rotYRef, autoOrbitRef, cometSpeedRef, primeTumbleRef,
      sweepAngleRef, pingMapRef, projMapRef, sparksRef,
      hoveredRef, highlightedLinkRef, targetCenterRef,
      nodeRadiusFnRef, isDarkRef, TCRef, hudCountRef,
      selectedNodeId, getAbbr, visibleSetCache,
      chromeHiddenRef, glRef: glTargetRef,
      flatRef, reliefRef, backRef, drawnRef, pilotRef,
    };

    // The atlas is the same canvas and the same schedule, a different painter.
    // It also decides for itself whether there is anything to repaint — the
    // picture only moves when the camera, the filters or the population do.
    const atlasEnv: AtlasFrameEnv = {
      ctx, canvas,
      allNodesRef, linksRef, atlasRef,
      hiddenSpinesRef, hiddenVaultsRef, vaultWeightsRef,
      transformRef, projMapRef, hoveredRef,
      hoveredPlotRef, hoveredPlotClickableRef, plotLabelsRef,
      legendLensRef, vaultColorsRef,
      isDarkRef, TCRef, hudCountRef,
      frameKeyRef: atlasFrameKeyRef,
      selectedNodeId, chromeHiddenRef,
    };

    let lastTime = 0;
    const tick = (now: number) => {
      animRef.current = requestAnimationFrame(tick);

      if (!frameDue(now, lastTime, isFocused)) return;
      lastTime = now;

      if (atlasActive) {
        drawAtlasFrame(atlasEnv);
        return;
      }
      drawNeuralFrame(frameEnv);
    };

    animRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animRef.current);
    // The loop reads graph data through stable refs (nodesRef, linksRef, …) each
    // frame, so they are intentionally excluded from the dependency array.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, isDark, effectiveWebglMode, atlasActive, isFocused, TC, selectedNodeId, far]);


  // ── Mouse / wheel interaction + focus-link centering (see useGraphInteraction) ──
  const { cursor, onMouseMove, onMouseDown, onMouseUp, onDoubleClick, onContextMenu } = useGraphInteraction(
    {
      canvasRef, nodesRef,
      // The atlas paints the unlinked nodes, so the pointer must be able to
      // reach them (see GraphInteractionRefs.hitNodesRef).
      hitNodesRef: atlasActive ? allNodesRef : undefined,
      nodeMapRef, projMapRef, nodeRadiusFnRef,
      transformRef, dragRef, hoveredRef, alphaRef, sparksRef,
      rotXRef, rotYRef, highlightedLinkRef, targetCenterRef, frameCountRef,
    },
    status,
    handleAutoOrbitChange,
    atlasActive
      ? { flat: true, onEmptyClick: handleAtlasClick, onEmptyDoubleClick: handleAtlasDoubleClick, onEmptyHover: handleAtlasHover }
      // A constellation is flat too: no rotation to give, and a press on a
      // dot pans (dragging one would be undone by the next arrangement).
      : constellation ? { flat: true } : {}
  );


  // Floating node panels + the right-click menu (useNeuralPanels).
  const { panels, closePanel, focusPanel, contextMenu, setContextMenu } = useNeuralPanels();

  // Escape brings the chrome back — but only while this map has the pointer's
  // attention, and never while the context menu is open (its shell already
  // answers Escape by closing; one key must not do two things).
  useEffect(() => {
    if (!chromeHidden || background) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || contextMenu !== null) return;
      if (!wrapRef.current) return;
      setChromeHidden(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [chromeHidden, background, contextMenu]);

  // ── Node search ─────────────────────────────────────────────────────────────
  const [searchQuery, setSearchQuery] = useState('');
  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [] as GraphNode[];
    const out: GraphNode[] = [];
    // In the atlas an unlinked memory is on screen, so it must be findable too —
    // and a memory the size floor is holding back must NOT be, or picking it
    // opens a panel while the map stays where it is, with nothing to fly to.
    const placed = atlasActive ? atlasRef.current?.layout.positions : undefined;
    for (const n of (atlasActive ? allNodesRef.current : nodesRef.current)) {
      // A vault the human turned off is painted by NO view — the atlas drops it
      // before the layout, the 2D frame and the WebGL sync both filter on it —
      // so offering its memories here is offering to fly the camera to a dot
      // that is not on the board. Same for a vault the attention muted, a kind
      // of memory hidden in the legend, and the atlas's size floor: every frame
      // skips their dots, so the search must too (one rule: isShownOnMap).
      if (!isShownOnMap(n, { hiddenVaults, hiddenSpines, vaultWeights, placed })) continue;
      if (n.label?.toLowerCase().includes(q)) {
        out.push(n);
        if (out.length >= 8) break;
      }
    }
    return out;
    // The counts drive the recompute as nodes stream in (the atlas searches the
    // whole streamed population, so it needs allNodeCount); the refs are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, nodeCount, allNodeCount, atlasActive, atlasHidden, atlasShape, hiddenVaults,
      vaultWeights, hiddenSpines]);

  const focusSearchResult = useCallback((node: GraphNode) => {
    window.dispatchEvent(new CustomEvent('mnemo:neural-open-node', { detail: { node } }));
    window.dispatchEvent(new CustomEvent('mnemo:neural-focus-node', { detail: { nodeId: node.id } }));
    setSearchQuery('');
  }, []);

  // What moves the far view's picture besides its filters: the population as it
  // streams in, the constellation as it forms, the atlas's board as it is laid out.
  const farRevision = `${allNodeCount}:${nodeCount}:${linkCount}:${String(forming)}:${atlasHidden}:${atlasShape}:${atlasMinChars}`;


  return (
    <div
      ref={wrapRef}
      // Rapid clicks are play here, not a person stuck (see ZoomHint).
      data-arcade-active={arcade.on ? '' : undefined}
      style={{
        width: '100%',
        height: '100%',
        position: 'relative',
        backgroundColor: 'var(--bg-void, #141416)',
        backgroundImage: 'var(--bg-void-image)',
        overflow: 'hidden',
        // As a backdrop the graph must never intercept clicks meant for widgets.
        pointerEvents: background ? 'none' : undefined,
        // Everything the map stacks (node panels, overlays, the far view) stays
        // inside its own box, under the window's drag shield (zIndex 9999).
        isolation: 'isolate',
      }}
    >
      {effectiveWebglMode && status === 'ready' ? (
        <NeuralGraphWebGL
          nodes={allNodesRef.current}
          links={allLinksRef.current}
          isDark={isDark}
          threshold={threshold}
          groupByType={groupByType}
          groupByVault={groupByVault}
          interVaultOnly={interVaultOnly}
          hiddenSpines={hiddenSpines}
          hiddenVaults={hiddenVaults}
          vaultColors={vaultColors}
          legendLens={legendLens}
          vaultWeights={vaultWeights}
          autoOrbit={autoOrbit}
          autoOrbitSpeed={autoOrbitSpeed}
          infiniteDepth={infiniteDepth}
          isFocused={isFocused}
          onClose={onClose}
          cometSpeed={cometSpeed}
          pulseRate={pulseRate}
          topology={topology}
          primeSeed={primeSeed}
          primeFamily={primeFamily}
          disablePrimes={disablePrimes}
          frozen={contextMenu !== null}
          chromeHidden={chromeHidden}
          paused={far}
          onShown={onShown3d}
        />
      ) : (
        <>
        {gl2d && (
          <div
            ref={glHostRef}
            data-testid="neural-gl2d"
            style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
          />
        )}
        <canvas
          ref={canvasRef}
          // Positioned so it stacks ABOVE the GPU layer: it takes the pointer and
          // draws what the GPU does not (labels, tooltip, the hovered node).
          style={{ display: 'block', position: 'relative', cursor }}
          onMouseMove={onMouseMove}
          onMouseDown={e => {
            // A press on the minimap flies the ship there instead of panning.
            if (constellation && canvasRef.current) {
              const r = canvasRef.current.getBoundingClientRect();
              if (pressMinimap(e.clientX - r.left, e.clientY - r.top)) return;
              // Elsewhere, in the third person, the press is the game's (aim / fire).
              if (pressCanvas(e.button)) return;
            }
            onMouseDown(e);
          }}
          onMouseUp={onMouseUp}
          onMouseLeave={() => { onMouseUp(); hoveredPlotRef.current = null; }}
          onDoubleClick={onDoubleClick}
          onContextMenu={onContextMenu}
        />
        </>
      )}

      {/* HUD top-left readouts */}
      {!background && !chromeHidden && (
        <div style={{ position: 'absolute', top: 10, left: 12, display: 'flex', flexDirection: 'column', gap: 4, pointerEvents: 'none' }}>
          <span ref={hudCountRef} style={{ fontSize: 10, fontFamily: 'monospace', color: TC.hudText, opacity: 0.7 }}>
            {nodeCount}N · {linkCount}E
          </span>
          {/* While the constellation forms (a few seconds): said, because the
              map is moving on its own and that is otherwise read as a glitch. */}
          {constellation && forming !== null && (
            <span data-testid="constellation-forming" style={{ fontSize: 10, fontFamily: 'monospace', color: TC.hudText, opacity: 0.7 }}>
              {t('neural.constellationForming').replace('{pct}', String(Math.round(forming * 100)))}
            </span>
          )}
          {/* The list of vaults is worth having over a figure, where nothing else
              says which vaults are in it. Over the ATLAS it is the same names a
              second time, painted across the top-left plots and their titles —
              the one part of that board you are meant to read. The count stays:
              it is the half nothing else says.

              🚨 Bounded (2026-09-13). It printed one line per vault with no
              ceiling: 43 names ran most of the height of the map, and nothing
              stopped it growing. The remainder is COUNTED, never trimmed away
              — a readout that silently shows six of forty-three is worse than
              one that takes six lines. */}
          {/* Nor over a constellation: each vault's name is already on its cluster. */}
          {!atlasActive && !constellation && (() => {
            const hud = hudVaultReadout(meta?.vaults);
            return (
              <>
                {hud.names.map(v => (
                  <span key={v} style={{ fontSize: 9, fontFamily: 'monospace', color: TC.hudVault, opacity: 0.5 }}>{v}</span>
                ))}
                {hud.more > 0 && (
                  <span style={{ fontSize: 9, fontFamily: 'monospace', color: TC.hudVault, opacity: 0.4 }}>
                    {t('neural.hudMoreVaults', { count: hud.more })}
                  </span>
                )}
              </>
            );
          })()}
        </div>
      )}

      {/* The pilot's keys, bottom-left under the minimap: the whole list while
          flying, one line saying how to start otherwise. */}
      {!background && !chromeHidden && constellation && status === 'ready' && (
        <span
          data-testid="star-pilot-hint"
          style={{
            position: 'absolute', left: 12, bottom: 10, fontSize: 10, fontFamily: 'monospace',
            color: TC.hudText, opacity: piloting ? 0.8 : 0.5, pointerEvents: 'none',
          }}
        >
          {!piloting
            ? t('neural.pilotStart')
            : arcade.on && arcade.camera === 'chase'
              ? (mouseAim === 'locked' ? t('neural.pilotKeysChase')
                : mouseAim === 'free' ? t('neural.pilotChaseFree') : t('neural.pilotChaseClick'))
              : arcade.on ? `${t('neural.pilotKeys')} · ${t('neural.arcadeBombKey')}` : t('neural.pilotKeys')}
        </span>
      )}

      {/* The arcade mode: its switch and choices (fictional destruction, said on screen). */}
      {!background && !chromeHidden && constellation && status === 'ready' && (
        <ArcadePanel
          arcade={arcade}
          onToggle={(on) => {
            setArcadeOn(on);
            // The arcade is the game behind the ship: no other view is offered.
            if (on) setArcadeCamera('chase');
          }}
          onMuted={setArcadeMuted}
          TC={TC}
          t={t}
        />
      )}

      {/* The insert-coin screen: ship, difficulty and sound, chosen before a round. */}
      {!background && !chromeHidden && constellation && status === 'ready' && arcade.on && arcade.lobby && (
        <ArcadeLobby
          arcade={arcade}
          onShip={setArcadeShip}
          onLevel={setArcadeLevel}
          onMuted={setArcadeMuted}
          onVolume={setArcadeVolume}
          onCoin={insertCoin}
          TC={TC}
          t={t}
        />
      )}

      {/* Node search — find a memory in the graph and fly the camera to it */}
      {!background && !chromeHidden && status === 'ready' && (
        <NeuralGraphSearch
          query={searchQuery}
          setQuery={setSearchQuery}
          matches={searchMatches}
          onPick={focusSearchResult}
          getAbbr={getAbbr}
          t={t}
        />
      )}

      {/* Toolbar, settings drawer, legend and hero formula */}
      {!background && !chromeHidden && status === 'ready' && (
        <NeuralGraphControls
          onClose={onClose}
          onReload={() => setReloadKey(k => k + 1)}
          onHideChrome={() => setChromeHidden(true)}
          threshold={threshold}
          onThresholdChange={v => {
            setThreshold(v);
            localStorage.setItem('mnemo:graph_threshold', String(v));
          }}
          linkCount={linkCount}
          nodeLimit={nodeLimit}
          onNodeLimitChange={v => {
            setNodeLimit(v);
            localStorage.setItem('mnemo:graph_node_limit', String(v));
            setReloadKey(k => k + 1);
          }}
          view={view}
          onViewChange={handleViewChange}
          webglRefusal={webgl.ok ? null : webgl.reason}
          atlasShape={atlasShape}
          onAtlasShapeChange={handleAtlasShapeChange}
          atlasMinChars={atlasMinChars}
          relief2d={relief2d}
          onRelief2dChange={handleRelief2dChange}
          onAtlasMinCharsChange={handleAtlasMinCharsChange}
          atlasHidden={atlasHidden}
          interVaultOnly={interVaultOnly}
          onInterVaultOnlyChange={setInterVaultOnly}
          groupByType={groupByType}
          onGroupByTypeChange={v => {
            setGroupByType(v);
            if (v) setGroupByVault(false);
            alphaRef.current = 1.0;
            frameCountRef.current = 0;
          }}
          groupByVault={groupByVault}
          onGroupByVaultChange={v => {
            setGroupByVault(v);
            if (v) setGroupByType(false);
            alphaRef.current = 1.0;
            frameCountRef.current = 0;
          }}
          autoOrbit={autoOrbit}
          onAutoOrbitChange={handleAutoOrbitChange}
          autoOrbitSpeed={autoOrbitSpeed}
          onAutoOrbitSpeedChange={v => {
            setAutoOrbitSpeed(v);
            localStorage.setItem('mnemo:graph_webgl_auto_orbit_speed', String(v));
          }}
          infiniteDepth={infiniteDepth}
          onInfiniteDepthChange={v => {
            setInfiniteDepth(v);
            localStorage.setItem('mnemo:graph_webgl_infinite_depth', String(v));
          }}
          presentSpines={presentSpines}
          hiddenSpines={hiddenSpines}
          onToggleSpine={handleToggleSpine}
          legendLens={legendLens}
          onLegendLensChange={handleLegendLensChange}
          presentVaults={presentVaults}
          hiddenVaults={hiddenVaults}
          onToggleVault={handleToggleVault}
          isDark={isDark}
          TC={TC}
          topology={topology}
          onTopologyChange={handleTopologyChange}
          cometSpeed={cometSpeed}
          onCometSpeedChange={handleCometSpeedChange}
          expansionScale={expansionScale}
          onExpansionScaleChange={handleExpansionScaleChange}
          pulseRate={pulseRate}
          onPulseRateChange={handlePulseRateChange}
          presets={presets}
          activePresetId={activePresetId}
          onSavePreset={handleSavePreset}
          onLoadPreset={handleLoadPreset}
          onDeletePreset={handleDeletePreset}
        />
      )}

      {/* Graph-only mode: the eye in the corner is the way back (with Escape).
          Field 2026-09-08: a 28 %-opacity glyph on a bare background was « pas
          assez visible » — the way back has to be FOUND, so it is a real pill
          (panel background, hairline border, accent colour) that only brightens
          further on hover. */}
      {!background && chromeHidden && status === 'ready' && (
        <button
          type="button"
          onClick={() => setChromeHidden(false)}
          title={`${t('neural.showInterface')} · ${t('neural.graphOnlyHint')}`}
          aria-label={t('neural.showInterface')}
          data-testid="neural-show-chrome"
          style={{
            position: 'absolute', top: 8, right: 8, width: 34, height: 34,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: TC.ctrlBg, border: `1px solid ${TC.ctrlBorder}`, borderRadius: 9, cursor: 'pointer',
            color: isDark ? '#00e5ff' : '#0064D2', opacity: 0.85,
            boxShadow: isDark ? '0 2px 12px rgba(0,0,0,0.45)' : '0 2px 12px rgba(0,0,0,0.12)',
            backdropFilter: 'blur(10px)',
            transition: 'opacity 180ms ease, transform 180ms ease', zIndex: 6,
          }}
          onMouseEnter={e => { e.currentTarget.style.opacity = '1'; e.currentTarget.style.transform = 'scale(1.06)'; }}
          onMouseLeave={e => { e.currentTarget.style.opacity = '0.85'; e.currentTarget.style.transform = 'scale(1)'; }}
        >
          <Eye size={18} />
        </button>
      )}

      {/* Standby screen preventing boot lag */}
      {!background && isStandby && (
        <NeuralGraphStandby
          isActivating={isActivating}
          onActivate={activate}
        />
      )}

      {/* Status overlays are widget chrome — suppressed in backdrop mode so the
          background stays clean (no centered orb / 🧠 / error text).
          `!isStandby` is load-bearing: in standby the fetch has not started, so
          the status is still 'loading' — and this overlay is OPAQUE and sits at
          zIndex 11, one above the standby screen. Without the guard it covered
          the activation button with a spinner that could never finish, which is
          what "the graph never loads" looked like whenever the widget was
          restored at boot (mounted inside the 8s standby window). */}
      {!background && !isStandby && status === 'loading' && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, zIndex: 11, backgroundColor: 'var(--bg-void, #141416)' }}>
          <InfinityLoader size={96} />
          <span style={{ color: '#40c4ff', fontFamily: 'monospace', fontSize: 12 }}>{t('neural.loading')}</span>
        </div>
      )}
      {!background && status === 'empty' && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
          <span style={{ fontSize: 32 }}>🧠</span>
          <span style={{ color: '#64748b', fontFamily: 'monospace', fontSize: 12 }}>{t('neural.empty')}</span>
        </div>
      )}
      {!background && status === 'error' && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <span style={{ color: '#ff4081', fontFamily: 'monospace', fontSize: 12 }}>{t('neural.error')}</span>
        </div>
      )}

      {/* The window read from across the board: dots alone, over a map whose
          loops are stopped and whose state is kept (NeuralFar). */}
      <NeuralFar
        far={far}
        widgetId={widgetId}
        status={status}
        standby={isStandby}
        onActivate={activate}
        view={effectiveView}
        nodesRef={nodesRef}
        allNodesRef={allNodesRef}
        shown3dRef={shown3dRef}
        atlasRef={atlasRef}
        hiddenVaults={hiddenVaults}
        hiddenSpines={hiddenSpines}
        vaultWeights={vaultWeights}
        lens={legendLens}
        vaultColors={vaultColors}
        revision={farRevision}
      />

      {/* Double-click floating node-content panels (draggable, stackable) */}
      {!background && panels.length > 0 && (
        <NeuralNodePanels
          panels={panels}
          onClose={closePanel}
          onFocus={focusPanel}
          labels={{
            loading: t('neural.nodeLoading'), error: t('neural.nodeError'), empty: t('neural.nodeEmpty'), close: t('neural.close'),
            imageLoading: t('neural.nodeImageLoading'), imageNone: t('neural.nodeImageNone'), imageOpen: t('neural.nodeImageOpen'),
          }}
        />
      )}

      {/* Right-click context menu (graph is frozen while open).

          Built on the shared ContextMenuShell since 2026-09-07. It used to be a
          hand-rolled fixed div that clamped NOTHING: opened low on the graph its
          last rows went off the bottom edge, and at z-index 100000 it also
          painted over the modal overlays. The shell owns the position, the
          height cap, the stacking order, the portal and the dismiss — the rows
          below are all this menu still has to say. */}
      {!background && contextMenu && (() => {
        const node = contextMenu.node;
        // WHICH vault this menu can speak about. A node names its own; on empty
        // space the atlas can still answer, because the press landed inside a
        // plot and a plot IS a vault. The 2D/3D views have no plots, so there
        // the menu only offers it over a node — where it is unambiguous.
        const canvasRect = canvasRef.current?.getBoundingClientRect();
        const plotHit = (atlasActive && canvasRect && atlasRef.current)
          ? (() => {
              const w = toWorld(contextMenu.x - canvasRect.left, contextMenu.y - canvasRect.top);
              return plotAt(atlasRef.current.layout.plots, w.x, w.y);
            })()
          : null;
        const vaultId = node?.vaultId ?? plotHit?.plot.vaultId;
        const vaultName = node?.vaultName ?? plotHit?.plot.label;
        const item = (icon: string, label: string, onClick: () => void) => (
          <button key={label} role="menuitem" onClick={onClick} style={menuItemStyle}>
            <span style={{ opacity: 0.7, width: 14, textAlign: 'center' }}>{icon}</span>{label}
          </button>
        );
        return (
          <ContextMenuShell
            x={contextMenu.x}
            y={contextMenu.y}
            // On a node the menu is ABOUT that node, and its label says which —
            // right-clicking in a dense graph is easy to miss by a few pixels.
            title={node ? node.label : t('neural.widgetTitle')}
            onClose={() => setContextMenu(null)}
          >
            {item('✦', t('neural.openChatHere'), () => {
              // On a node → chat focused on its memory; on empty space → blank chat.
              window.dispatchEvent(new CustomEvent('mnemo:spawn-chat', {
                detail: node ? {
                  node: {
                    label: node.label, vaultId: node.vaultId, vaultName: node.vaultName,
                    spineType: node.spineType, vectorDim: node.vectorDim, degree: node.degree,
                  },
                } : undefined,
              }));
              setContextMenu(null);
            })}
            {node && item('▤', t('neural.showContent'), () => {
              window.dispatchEvent(new CustomEvent('mnemo:neural-open-node', { detail: { node } }));
              setContextMenu(null);
            })}
            {node && item('⧉', t('neural.copyContent'), () => {
              setContextMenu(null);
              // Rule 9 + rule 7: bounded, and a failure is SAID. It used to be
              // an unbounded await whose every failure — a refused read, a vault
              // that never answers — was swallowed, so "Copy" and "Copy, but
              // your clipboard still holds the last thing you copied" looked
              // exactly alike.
              withIpcTimeout(
                window.mnemo.neural.getNodeContent(chronicleRef(node)),
                'neural.getNodeContent',
              )
                .then(res => {
                  if (res.success && res.data) return copyToClipboard(res.data.content);
                  console.warn('[NeuralGraph] could not read the memory to copy:', res.error ?? 'no content');
                  return undefined;
                })
                .catch(err => { console.warn('[NeuralGraph] copy failed:', err); });
            })}
            {vaultId !== undefined && vaultName !== undefined && (
              <div style={{ height: 1, background: 'var(--border-subtle)', margin: '4px 6px' }} />
            )}
            {vaultId !== undefined && vaultName !== undefined && item('◍', t('neural.hideVault').replace('{name}', vaultName), () => {
              handleToggleVault(vaultId);
              setContextMenu(null);
            })}
            {/* The way back, offered wherever the press landed — the plot that
                could offer it is exactly the one that is no longer drawn. */}
            {hiddenVaults.size > 0 && item('◌', t('neural.showAllVaults').replace('{n}', String(hiddenVaults.size)), () => {
              handleShowAllVaults();
              setContextMenu(null);
            })}
            <div style={{ height: 1, background: 'var(--border-subtle)', margin: '4px 6px' }} />
            {item('◎', t('neural.recenter'), () => {
              window.dispatchEvent(new CustomEvent('mnemo:neural-recenter'));
              setContextMenu(null);
            })}
            {/* The one toggle that is reachable in BOTH directions from the
                graph itself — with the chrome gone, the menu is the surface
                that is still there. */}
            {item(chromeHidden ? '◉' : '◌', chromeHidden ? t('neural.showInterface') : t('neural.graphOnly'), () => {
              setChromeHidden(h => !h);
              setContextMenu(null);
            })}
          </ContextMenuShell>
        );
      })()}
    </div>
  );
}
