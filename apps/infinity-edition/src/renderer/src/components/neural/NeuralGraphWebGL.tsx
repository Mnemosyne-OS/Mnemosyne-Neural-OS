// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React, { useRef, useEffect, useState, useCallback } from 'react';
import * as THREE from 'three';
import { getSpineColor, SPINE_DEFAULT_COLOR } from '../../lib/spineColors';
import { GraphNode, GraphLink } from './neuralTypes';
import { computePhysicsStep } from './neuralPhysics';
import { MountContext, initializeThreeScene, shouldResizeRenderer } from './neuralGraphWebGLUtils';
import { drawWebGLNodes, drawWebGLSynapses, drawWebGLComets, updateWebGLSparks, spawnWebGLSparks } from './neuralGraphWebGLDraw';
import { focusLinkTargets, type FocusLinkDetail } from './focusLinkTargets';
import { getPrimeRotationSpeeds } from './neuralMath';
import { syncWebGLState as syncWebGLStateImpl } from './webglSyncState';
import { reportWebGLFailure, watchContextLoss } from './webglSupport';
import { NEURAL_WIDGET_ID } from '../canvas/gesture/gestureTargets';
import { registerGestureClient, type GestureMessage } from '../canvas/gesture/gestureClients';
import { orbitRotateOffset, orbitZoomDistance } from './neuralGestureCamera';
import { frameDue } from './frameGate';

/** The tumble waits this long after the last hand move before it resumes. */
const GESTURE_TUMBLE_PAUSE_MS = 600;

interface NeuralGraphWebGLProps {
  nodes: GraphNode[];
  links: GraphLink[];
  isDark: boolean;
  threshold: number;
  groupByType: boolean;
  groupByVault: boolean;
  interVaultOnly: boolean;
  hiddenSpines: Set<string>;
  /** [VAULT-LENS] Origin-vault legend: hidden vault ids + color map + active lens. */
  hiddenVaults: Set<string>;
  vaultColors: Record<string, string>;
  legendLens: 'spine' | 'vault';
  vaultWeights: Record<string, number>;
  autoOrbit: boolean;
  autoOrbitSpeed: number;
  infiniteDepth: boolean;
  isFocused: boolean;
  onClose?: () => void;
  cometSpeed: number;
  pulseRate: number;
  topology: string;
  primeSeed: number;
  primeFamily: string;
  disablePrimes: boolean;
  /** When true, the auto-orbit tumble is paused (e.g. while the context menu is open). */
  frozen?: boolean;
  /** "Graph only": the four corner marks are not drawn. */
  chromeHidden?: boolean;
  /**
   * No animation loop at all: no physics, no comet, no render. The board is far
   * from the window and its far view (NeuralFar) is drawn over this one. The
   * scene, the camera and the layout are kept; the loop resumes where it stopped.
   */
  paused?: boolean;
  /**
   * Told which memories this view draws, after each pass of its filters: the
   * largest connected component, or the cascade when something is hidden. The
   * far view paints these and no other (NeuralFar), the same node objects the
   * physics moves.
   */
  onShown?: (nodes: GraphNode[]) => void;
}

// ── Physics Parameters (identical to 2D for layout parity) ────────────────────
const SETTLE_FRAMES = 500;

/** Eases the orbit target towards a clicked node; the flight ends once it is there. */
function easeCameraFocus(mount: MountContext, cameraFocus: { x: number; y: number; z: number; active: boolean } | null): void {
  if (cameraFocus && cameraFocus.active) {
    const targetVec = new THREE.Vector3(cameraFocus.x, cameraFocus.y, cameraFocus.z);
    mount.controls.target.lerp(targetVec, 0.08);
    if (mount.controls.target.distanceTo(targetVec) < 0.1) {
      cameraFocus.active = false;
    }
  }
}

export default function NeuralGraphWebGL({
  nodes: initialNodes,
  links: initialLinks,
  isDark,
  threshold,
  groupByType,
  groupByVault,
  interVaultOnly,
  hiddenSpines,
  hiddenVaults,
  vaultColors,
  legendLens,
  vaultWeights,
  autoOrbit,
  autoOrbitSpeed,
  infiniteDepth,
  isFocused,
  cometSpeed,
  pulseRate,
  topology,
  primeSeed,
  primeFamily,
  disablePrimes,
  frozen = false,
  chromeHidden = false,
  paused = false,
  onShown,
}: NeuralGraphWebGLProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef<MountContext | null>(null);

  const nodesRef = useRef<GraphNode[]>([]);
  const linksRef = useRef<GraphLink[]>([]);
  const nodeMapRef = useRef<Map<number, GraphNode>>(new Map());
  const alphaRef = useRef(1.0);
  const frameCountRef = useRef(0);
  const matricesUpdatedRef = useRef(false);
  // Hard gate: topology-preserving mode — physics must never run while spines
  // are filtered so force-directed layout cannot overwrite the surface positions.
  const topologyFrozenRef = useRef(false);

  // [VAULT-LENS] Live lens values for the RAF loop (refs — the loop must not
  // tear down on a lens flip). The effect re-tints the settled instanced
  // meshes: colors only, node positions are never touched.
  const legendLensRef = useRef(legendLens);
  const vaultColorsRef = useRef(vaultColors);
  useEffect(() => {
    legendLensRef.current = legendLens;
    vaultColorsRef.current = vaultColors;
    const m = mountRef.current;
    if (m?.nucleusMesh?.userData) m.nucleusMesh.userData.initialized = false;
    if (m?.haloMesh?.userData) m.haloMesh.userData.initialized = false;
    matricesUpdatedRef.current = false;
  }, [legendLens, vaultColors]);

  const colorForNode = useCallback((n: GraphNode): string =>
    legendLensRef.current === 'vault'
      ? (vaultColorsRef.current[n.vaultId] ?? SPINE_DEFAULT_COLOR)
      : getSpineColor(n.spineType), []);

  const hoveredNodeIdRef = useRef<number | null>(null);
  const [hoveredNode, setHoveredNode] = useState<GraphNode | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const cameraFocusRef = useRef<{ x: number; y: number; z: number; active: boolean } | null>(null);

  // Live values for the prime-driven multi-axis tumble — kept in refs so the
  // animation loop never tears down when these props change.
  /** The auto tumble waits until this time: a hand is moving the view. */
  const gestureHoldUntilRef = useRef(0);
  const autoOrbitRef = useRef(autoOrbit);
  useEffect(() => { autoOrbitRef.current = autoOrbit; }, [autoOrbit]);
  // Pause flag (right-click context menu) — read in the rAF loop via ref so the
  // loop never tears down when it toggles.
  const frozenRef = useRef(frozen);
  useEffect(() => { frozenRef.current = frozen; }, [frozen]);
  const autoOrbitSpeedRef = useRef(autoOrbitSpeed);
  useEffect(() => { autoOrbitSpeedRef.current = autoOrbitSpeed; }, [autoOrbitSpeed]);
  const tumbleRef = useRef(getPrimeRotationSpeeds(primeSeed, primeFamily, disablePrimes));
  useEffect(() => {
    tumbleRef.current = getPrimeRotationSpeeds(primeSeed, primeFamily, disablePrimes);
  }, [primeSeed, primeFamily, disablePrimes]);

  const performWebGLHitTest = useCallback((
    mount: MountContext,
    nodes: GraphNode[],
    width: number,
    height: number,
    container: HTMLDivElement
  ) => {
    const { raycaster, mouse, camera, instancedMesh } = mount;
    raycaster.setFromCamera(mouse, camera);
    const intersects = raycaster.intersectObject(instancedMesh);
    const hit = intersects[0];
    const hovered = hit?.instanceId !== undefined ? nodes[hit.instanceId] : undefined;

    if (hovered) {
      if (hoveredNodeIdRef.current !== hovered.id) {
        hoveredNodeIdRef.current = hovered.id;
        setHoveredNode(hovered);
        alphaRef.current = Math.max(alphaRef.current, 0.08);
      }

      const tempV = new THREE.Vector3(hovered.x, hovered.y, hovered.z);
      tempV.applyMatrix4(mount.pivot.matrixWorld);
      tempV.project(camera);
      const x = (tempV.x * 0.5 + 0.5) * width;
      const y = (tempV.y * -0.5 + 0.5) * height;
      setTooltipPos({ x, y });
      container.style.cursor = 'pointer';
    } else {
      if (hoveredNodeIdRef.current !== null) {
        hoveredNodeIdRef.current = null;
        setHoveredNode(null);
      }
      container.style.cursor = 'grab';
    }
  }, []);

  // The filter → cascade → layout pass lives in webglSyncState; the component
  // keeps the mount, the loop and the React surface.
  const syncWebGLState = useCallback(() => {
    syncWebGLStateImpl({
      initialNodes, initialLinks, threshold, interVaultOnly, hiddenSpines, hiddenVaults,
      vaultWeights, groupByType, topology, mountRef, containerRef, nodesRef, linksRef, nodeMapRef,
      alphaRef, topologyFrozenRef, matricesUpdatedRef, frameCountRef,
    });
    onShown?.(nodesRef.current);
    // groupByType and topology are read live when this callback runs (driven by the
    // graphLayoutChanged event), so they are intentionally excluded from the deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialNodes, initialLinks, threshold, interVaultOnly, hiddenSpines, hiddenVaults, vaultWeights, onShown]);

  // Sync state with props
  useEffect(() => {
    syncWebGLState();
  }, [syncWebGLState]);

  // Handle resizing — observe the CONTAINER, not just the window. The widget can
  // be resized via its WidgetShell handles (or maximized), which changes the
  // container size WITHOUT firing a window 'resize' event; a ResizeObserver
  // catches both so the renderer/camera always fill the current widget size.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // 🚨 setSize reallocates the WebGL drawing buffer even at the SAME size
    // (assigning canvas.width clears and reallocates it): 410-523 ms each on the
    // packaged E43 build, the stutter of opening the map (renderer profile,
    // 2026-10-06). So a size already applied is skipped, and the burst a widget
    // resize animation produces is folded into one resize per frame.
    let frame = 0;
    const applyResize = () => {
      frame = 0;
      const mount = mountRef.current;
      if (!mount) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (!shouldResizeRenderer(mount.renderer, w, h)) return;
      mount.camera.aspect = w / h;
      mount.camera.updateProjectionMatrix();
      mount.renderer.setSize(w, h);
    };
    const handleResize = () => {
      if (frame === 0) frame = requestAnimationFrame(applyResize);
    };

    applyResize();
    const ro = new ResizeObserver(handleResize);
    ro.observe(container);
    window.addEventListener('resize', handleResize);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', handleResize);
      if (frame !== 0) cancelAnimationFrame(frame);
    };
  }, []);

  // Sync WebGL settings
  useEffect(() => {
    if (mountRef.current) {
      const { controls } = mountRef.current;
      controls.maxDistance = infiniteDepth ? 8000 : 1500;
      controls.minDistance = infiniteDepth ? 10 : 100;
    }
  }, [infiniteDepth]);

  // Reset physics alpha when topology or parameters change to transition smoothly
  useEffect(() => {
    const handler = () => {
      syncWebGLState();
    };
    window.addEventListener('mnemo:graphLayoutChanged', handler);
    return () => window.removeEventListener('mnemo:graphLayoutChanged', handler);
  }, [syncWebGLState]);

  // External camera commands: fly to a specific node (search) or recenter on the
  // whole graph (context menu). Both ease the orbit target via cameraFocusRef.
  useEffect(() => {
    const focusNode = (e: Event) => {
      const id = (e as CustomEvent).detail?.nodeId as number | undefined;
      const mount = mountRef.current;
      if (id === undefined || !mount) return;
      const node = nodesRef.current.find(n => n.id === id);
      if (!node) return;
      const w = new THREE.Vector3(node.x, node.y, node.z).applyMatrix4(mount.pivot.matrixWorld);
      cameraFocusRef.current = { x: w.x, y: w.y, z: w.z, active: true };
      alphaRef.current = Math.max(alphaRef.current, 0.12);
    };
    const recenter = () => {
      const mount = mountRef.current;
      const nodes = nodesRef.current;
      if (!mount || nodes.length === 0) return;
      let ax = 0, ay = 0, az = 0;
      for (const n of nodes) { ax += n.x; ay += n.y; az += n.z; }
      ax /= nodes.length; ay /= nodes.length; az /= nodes.length;
      const w = new THREE.Vector3(ax, ay, az).applyMatrix4(mount.pivot.matrixWorld);
      cameraFocusRef.current = { x: w.x, y: w.y, z: w.z, active: true };
    };
    /**
     * Focusing a connection throws sparks out of BOTH of its ends — the same
     * gesture, from the same event, as on the 2D canvas (`useGraphInteraction`
     * spawns an explosion per endpoint on `mnemo:focus-link`, raised by the
     * Epiphany widget). WebGL had the whole spark machinery and never listened
     * for it, so the renderer you were in decided whether the app answered.
     */
    const focusLink = (e: Event) => {
      const mount = mountRef.current;
      if (!mount) return;
      for (const node of focusLinkTargets((e as CustomEvent).detail as FocusLinkDetail, nodesRef.current)) {
        spawnWebGLSparks(mount, node);
      }
    };
    /**
     * The gesture channel, while the map is the fullscreen window (doc 106
     * §29.5). OrbitControls keeps its mouse handlers to itself, so the same
     * moves are made here. A hand's drag TURNS the view around its target,
     * like the mouse (Tony, 2026-10-01: « là il pivote pas »); a zoom, or
     * the hand coming closer to the camera (`depth`), changes the distance
     * within the controls' own limits. While a hand moves the view, the
     * auto tumble waits: two rotations at once read as the view slipping.
     */
    const gestureCamera = (req: GestureMessage): boolean => {
      const mount = mountRef.current;
      if (!mount) return false;
      if (req.kind === 'recenter') {
        recenter();
        return true;
      }
      if (req.kind !== 'orbit' && req.kind !== 'zoom' && req.kind !== 'depth') return false;
      const { camera, controls, renderer } = mount;
      const distance = camera.position.distanceTo(controls.target);
      gestureHoldUntilRef.current = performance.now() + GESTURE_TUMBLE_PAUSE_MS;
      if (req.kind === 'orbit') {
        const offset = camera.position.clone().sub(controls.target);
        const next = orbitRotateOffset(offset, renderer.domElement.clientHeight, req.dx, req.dy);
        if (!next) return false;
        camera.position.copy(controls.target).add(new THREE.Vector3(next.x, next.y, next.z));
      } else {
        const next = orbitZoomDistance(distance, req.factor, controls.minDistance, controls.maxDistance);
        if (next === null) return false;
        const offset = camera.position.clone().sub(controls.target).setLength(next);
        camera.position.copy(controls.target).add(offset);
      }
      // A hand on the camera ends any eased flight toward a node.
      cameraFocusRef.current = null;
      controls.update();
      return true;
    };
    // The map is a gesture client like any app (doc 106 §32.6): the 3D view
    // turns, goes deep, zooms and frames itself.
    const unregisterGestures = registerGestureClient(NEURAL_WIDGET_ID, {
      takes: ['orbit', 'depth', 'zoom', 'recenter'],
      receive: gestureCamera,
    });
    window.addEventListener('mnemo:neural-focus-node', focusNode as EventListener);
    window.addEventListener('mnemo:neural-recenter', recenter);
    window.addEventListener('mnemo:focus-link', focusLink as EventListener);
    return () => {
      unregisterGestures();
      window.removeEventListener('mnemo:neural-focus-node', focusNode as EventListener);
      window.removeEventListener('mnemo:neural-recenter', recenter);
      window.removeEventListener('mnemo:focus-link', focusLink as EventListener);
    };
  }, []);

  // Sync ambient light changes dynamically
  const ambientLightRef = useRef<THREE.AmbientLight | null>(null);
  useEffect(() => {
    if (ambientLightRef.current) {
      ambientLightRef.current.color.setHex(isDark ? 0x222222 : 0x777777);
    }
  }, [isDark]);

  // Initialize Three.js Scene
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // 🚨 three throws from its constructor when the GPU refuses a context, and
    // the probe (webglSupport) can say yes to a context three then cannot get.
    // Reporting it drops the whole map to the 2D view for the session — the
    // parent stops mounting this component — instead of an empty widget.
    let setup: ReturnType<typeof initializeThreeScene>;
    try {
      setup = initializeThreeScene(
        container,
        isDark,
        infiniteDepth,
        (context) => {
          mountRef.current = context;
        }
      );
    } catch (err) {
      reportWebGLFailure(err);
      return;
    }

    ambientLightRef.current = setup.ambientLight;
    const canvas = mountRef.current?.renderer.domElement;
    const unwatch = canvas ? watchContextLoss(canvas, 'the 3D map') : () => {};

    return () => {
      // Thorough cleanup of all meshes in the scene
      if (mountRef.current) {
        const { scene, cometsGroup, sparksGroup } = mountRef.current;
        
        // Dispose shared geometries
        if (cometsGroup.userData.geom) cometsGroup.userData.geom.dispose();
        if (cometsGroup.userData.mat) cometsGroup.userData.mat.dispose();
        // Real since 2026-09-04: `spawnWebGLSparks` creates this shared geometry
        // on first use, the way the comets' is created. It was dead for as long
        // as nothing ever added a spark — the type, the physics and this very
        // line were all in place and only the spawn was missing.
        if (sparksGroup.userData.geom) sparksGroup.userData.geom.dispose();

        scene.traverse((object) => {
          const obj = object as THREE.Mesh & THREE.Line;
          if (!obj.isMesh && !obj.isLine) return;
          if (obj.geometry) obj.geometry.dispose();
          if (obj.material) {
            if (Array.isArray(obj.material)) {
              obj.material.forEach((m) => m.dispose());
            } else {
              obj.material.dispose();
            }
          }
        });
      }

      // Before the cleanup: it hands the context back, which fires the very
      // event a GPU failure fires (webglSupport.watchContextLoss).
      unwatch();
      setup.cleanup();
      mountRef.current = null;
      ambientLightRef.current = null;
    };
    // One-shot scene bootstrap: camera/orbit/light props are applied here once and
    // thereafter synced by their own effects, so they are intentionally omitted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Animation Loop. None while paused (the board is far, see `paused`).
  useEffect(function animationLoop() {
    if (paused) return;
    let animId = 0;
    let lastTime = 0;

    const tick = (now: number) => {
      animId = requestAnimationFrame(tick);

      if (!frameDue(now, lastTime, isFocused)) return;
      lastTime = now;

      const mount = mountRef.current;
      if (!mount) return;

      const container = containerRef.current;
      if (!container) return;

      const W = container.clientWidth || 900;
      const H = container.clientHeight || 700;
      const frame = frameCountRef.current++;

      // Prime-driven multi-axis tumble of the whole graph (pivot group).
      if (autoOrbitRef.current && !frozenRef.current && performance.now() >= gestureHoldUntilRef.current) {
        const s = tumbleRef.current;
        const k = autoOrbitSpeedRef.current;
        mount.pivot.rotation.x = (mount.pivot.rotation.x + s.x * k) % (Math.PI * 2);
        mount.pivot.rotation.y = (mount.pivot.rotation.y + s.y * k) % (Math.PI * 2);
        mount.pivot.rotation.z = (mount.pivot.rotation.z + s.z * k) % (Math.PI * 2);
        mount.pivot.updateMatrixWorld();
      }

      const nodes = nodesRef.current;
      const links = linksRef.current;
      const nodeMap = nodeMapRef.current;

      const alpha = alphaRef.current;
      const isGrouping = groupByType || groupByVault;
      if (frame > SETTLE_FRAMES) {
        const coolRate = isGrouping ? 0.0003 : 0.0008;
        alphaRef.current = Math.max(0, alpha - coolRate);
      }

      const runPhysics = alpha > 0.001 && nodes.length <= 2000 && !topologyFrozenRef.current;
      if (runPhysics) {
        computePhysicsStep({
          nodes,
          links,
          nodeMap,
          groupByType,
          groupByVault,
          width: W,
          height: H,
          alpha,
          frame,
        });
      }

      // Animate flowOffset
      for (const link of links) {
        link.flowOffset = (link.flowOffset + 0.0035 * (0.6 + link.weight * 0.8) * cometSpeed) % 1;
      }

      const isPulsing = pulseRate > 0 && nodes.length <= 8000;
      const shouldUpdateMatrices = runPhysics || isPulsing || !matricesUpdatedRef.current;
      
      drawWebGLNodes(mount, nodes, shouldUpdateMatrices, frame, runPhysics, pulseRate, colorForNode);
      drawWebGLSynapses(mount, links, nodeMap, shouldUpdateMatrices);
      drawWebGLComets(mount, links, nodeMap, isDark);
      updateWebGLSparks(mount);
      performWebGLHitTest(mount, nodes, W, H, container);

      if (!runPhysics && !isPulsing) {
        matricesUpdatedRef.current = true;
      }

      // Interpolate camera target for smooth centering on clicked node
      easeCameraFocus(mount, cameraFocusRef.current);

      mount.controls.update();
      mount.renderer.render(mount.scene, mount.camera);
    };

    animId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animId);
  }, [isDark, groupByType, groupByVault, isFocused, performWebGLHitTest, cometSpeed, pulseRate, colorForNode, paused]);

  // Raycaster mouse movement mapping
  const onMouseMove = useCallback((e: React.MouseEvent) => {
    const mount = mountRef.current;
    const container = containerRef.current;
    if (!mount || !container) return;

    const rect = container.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;

    mount.mouse.x = (cx / container.clientWidth) * 2 - 1;
    mount.mouse.y = -(cy / container.clientHeight) * 2 + 1;
  }, []);

  // Raycast at a screen position → the node under the cursor (or null).
  const pickNodeAt = useCallback((clientX: number, clientY: number): GraphNode | null => {
    const mount = mountRef.current;
    const container = containerRef.current;
    if (!mount || !container) return null;
    const { raycaster, mouse, camera, instancedMesh } = mount;
    const rect = container.getBoundingClientRect();
    mouse.x = ((clientX - rect.left) / container.clientWidth) * 2 - 1;
    mouse.y = -((clientY - rect.top) / container.clientHeight) * 2 + 1;
    raycaster.setFromCamera(mouse, camera);
    const intersects = raycaster.intersectObject(instancedMesh);
    const hit = intersects[0];
    return hit?.instanceId !== undefined ? (nodesRef.current[hit.instanceId] ?? null) : null;
  }, []);

  // Double-click a node → open its floating content panel (handled by NeuralGraph).
  // Left single-click stays pure navigation (OrbitControls rotate/zoom/pan).
  const onDoubleClick = useCallback((e: React.MouseEvent) => {
    const node = pickNodeAt(e.clientX, e.clientY);
    if (node) {
      // Gentle focus glow + camera ease toward the opened node.
      alphaRef.current = Math.max(alphaRef.current, 0.12);
      const mount = mountRef.current;
      if (mount) {
        const w = new THREE.Vector3(node.x, node.y, node.z).applyMatrix4(mount.pivot.matrixWorld);
        cameraFocusRef.current = { x: w.x, y: w.y, z: w.z, active: true };
      }
      window.dispatchEvent(new CustomEvent('mnemo:neural-open-node', { detail: { node } }));
    }
  }, [pickNodeAt]);

  // Right-click → freeze + context menu (handled by NeuralGraph). node may be null.
  const onContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const node = pickNodeAt(e.clientX, e.clientY);
    window.dispatchEvent(new CustomEvent('mnemo:neural-context', {
      detail: { x: e.clientX, y: e.clientY, node: node ?? null },
    }));
  }, [pickNodeAt]);

  return (
    <div
      ref={containerRef}
      onMouseMove={onMouseMove}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
      style={{
        width: '100%',
        height: '100%',
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      {!chromeHidden && <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 10 }}>
        {/* Top-Left */}
        <div style={{ position: 'absolute', top: 16, left: 16, width: 12, height: 12, borderTop: '1px solid rgba(0, 229, 255, 0.15)', borderLeft: '1px solid rgba(0, 229, 255, 0.15)' }} />
        {/* Top-Right */}
        <div style={{ position: 'absolute', top: 16, right: 16, width: 12, height: 12, borderTop: '1px solid rgba(0, 229, 255, 0.15)', borderRight: '1px solid rgba(0, 229, 255, 0.15)' }} />
        {/* Bottom-Left */}
        <div style={{ position: 'absolute', bottom: 16, left: 16, width: 12, height: 12, borderBottom: '1px solid rgba(0, 229, 255, 0.15)', borderLeft: '1px solid rgba(0, 229, 255, 0.15)' }} />
        {/* Bottom-Right */}
        <div style={{ position: 'absolute', bottom: 16, right: 16, width: 12, height: 12, borderBottom: '1px solid rgba(0, 229, 255, 0.15)', borderRight: '1px solid rgba(0, 229, 255, 0.15)' }} />
      </div>}

      {hoveredNode && (
        <div
          style={{
            position: 'absolute',
            zIndex: 100,
            pointerEvents: 'none',
            left: `${tooltipPos.x + 16}px`,
            top: `${tooltipPos.y - 20}px`,
            background: isDark ? 'rgba(10, 10, 12, 0.90)' : 'rgba(255, 255, 255, 0.92)',
            border: `1.5px solid ${colorForNode(hoveredNode)}ee`,
            borderRadius: '6px',
            padding: '7px 11px',
            boxShadow: '0 4px 16px rgba(0,0,0,0.6)',
            transform: 'translateY(-50%)',
            maxWidth: '240px',
            backdropFilter: 'blur(6px)',
          }}
        >
          <div
            style={{
              fontSize: '11px',
              fontFamily: 'monospace',
              fontWeight: 'bold',
              color: colorForNode(hoveredNode),
              marginBottom: '3px',
              textOverflow: 'ellipsis',
              overflow: 'hidden',
              whiteSpace: 'nowrap',
            }}
          >
            {hoveredNode.label}
          </div>
          <div
            style={{
              fontSize: '9px',
              fontFamily: 'monospace',
              color: isDark ? '#94a3b8' : '#475569',
            }}
          >
            {hoveredNode.spineType} · {hoveredNode.vaultName}
          </div>
        </div>
      )}
    </div>
  );
}
