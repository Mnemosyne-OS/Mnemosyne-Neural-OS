// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useState, useEffect, useRef, useCallback } from 'react';
import { GraphNode, GraphLink } from './neuralTypes';
import { getSpineColor, buildVaultColorMap, SPINE_DEFAULT_COLOR } from '../../lib/spineColors';
import {
  initializeCoordinates,
  calculateTopologyStats,
  TopologyNode,
  TopologyLink
} from './neuralMath';
import { onVaultTreeChanged } from '../../lib/vaultEvents';
import { useGraphPresets } from './useGraphPresets';
import { useNeuralSettings } from './useNeuralSettings';
import { readAttentionBroadcast, type AttentionDetail } from './neuralVaultWeights';
import { writeGraphView, clampLimitForView, nodeCeiling, resolveView, splitLinksForView, streamBatchSize, type GraphView } from './graphView';

interface TopologyMap {
  success: boolean;
  nodes?: TopologyNode[];
  links?: TopologyLink[];
  meta?: {
    vaults: string[];
  };
}

// Re-exported so existing imports from useNeuralGraph keep working.
export type { GraphPreset } from './useGraphPresets';


/** The graph a view switch trims: what is loaded, and the linked part the renderer draws. */
interface LoadedGraph {
  allNodesRef: { current: GraphNode[] };
  nodesRef: { current: GraphNode[] };
  linksRef: { current: GraphLink[] };
  allLinksRef: { current: GraphLink[] };
  nodeMapRef: { current: Map<number, GraphNode> };
}

/** Drops whatever is loaded above a view's ceiling, and recounts what is left. */
function trimToCeiling(
  { allNodesRef, nodesRef, linksRef, allLinksRef, nodeMapRef }: LoadedGraph,
  ceiling: number,
  setNodeCount: (n: number) => void,
  setLinkCount: (n: number) => void,
): void {
  if (allNodesRef.current.length > ceiling) {
    allNodesRef.current = allNodesRef.current.slice(0, ceiling);
  }
  if (nodesRef.current.length > ceiling) {
    nodesRef.current = nodesRef.current.slice(0, ceiling);
    const remainingIds = new Set(nodesRef.current.map(n => n.id));
    linksRef.current = linksRef.current.filter(l => remainingIds.has(l.source) && remainingIds.has(l.target));
    allLinksRef.current = allLinksRef.current.filter(l => remainingIds.has(l.source) && remainingIds.has(l.target));
    nodeMapRef.current = new Map(nodesRef.current.map(n => [n.id, n]));
    setNodeCount(nodesRef.current.length);
    setLinkCount(linksRef.current.length);
  }
}

/** A copy of a hidden set with one entry flipped. */
function toggled(prev: Set<string>, item: string): Set<string> {
  const next = new Set(prev);
  if (next.has(item)) {
    next.delete(item);
  } else {
    next.add(item);
  }
  return next;
}

/**
 * Custom React hook capturing all states, IPC handlers, and load routines for the Neural Graph.
 */
export function useNeuralGraph() {
  const nodesRef = useRef<GraphNode[]>([]);
  const allNodesRef = useRef<GraphNode[]>([]);
  const linksRef = useRef<GraphLink[]>([]);
  const allLinksRef = useRef<GraphLink[]>([]);
  /** Every link above the threshold, the vault filter NOT applied: what the 2D constellation is arranged by. */
  const layoutLinksRef = useRef<GraphLink[]>([]);
  const nodeMapRef = useRef<Map<number, GraphNode>>(new Map());

  const [status, setStatus] = useState<'loading' | 'ready' | 'empty' | 'error'>('loading');
  const [nodeCount, setNodeCount] = useState(0);
  /**
   * How many nodes have STREAMED IN, linked or not.
   *
   * 🚨 Not the same number as `nodeCount`, which counts the nodes that ended up
   * in a link. The atlas draws the unlinked ones too, and it needs a re-layout
   * whenever its population grows — a batch of ten nodes that all happen to be
   * unlinked leaves `nodeCount` exactly where it was, so a layout keyed on it
   * would never learn those ten existed and they would be painted nowhere.
   */
  const [allNodeCount, setAllNodeCount] = useState(0);
  const [linkCount, setLinkCount] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const [meta, setMeta] = useState<{ vaults: string[] } | null>(null);

  // Every persisted knob (and the two debounced ones) lives in useNeuralSettings.
  const {
    threshold, setThreshold, thresholdRef,
    view, chosenView, webgl, setView, webglMode, atlasMode,
    atlasShape, handleAtlasShapeChange,
    atlasMinChars, handleAtlasMinCharsChange,
    nodeLimit, setNodeLimit, nodeLimitRef,
    relief2d, handleRelief2dChange,
    autoOrbit, setAutoOrbit, handleAutoOrbitChange,
    autoOrbitSpeed, setAutoOrbitSpeed,
    infiniteDepth, setInfiniteDepth,
    primeSeed, setPrimeSeed, handlePrimeSeedChange,
    primeFamily, setPrimeFamily, handlePrimeFamilyChange,
    topology, setTopology, handleTopologyChange,
    disablePrimes, setDisablePrimes, handleDisablePrimesChange,
    cometSpeed, setCometSpeed, handleCometSpeedChange,
    expansionScale, setExpansionScale, handleExpansionScaleChange,
    pulseRate, setPulseRate, handlePulseRateChange,
    debouncedThreshold, debouncedNodeLimit,
    setDebouncedNodeLimit,
  } = useNeuralSettings(useCallback(() => setReloadKey(k => k + 1), []));
  // Read by the preset loader, whose callback is built once.
  const viewRef = useRef(view);
  viewRef.current = view;
  const webglOkRef = useRef(webgl.ok);
  webglOkRef.current = webgl.ok;

  // ── Presets (built-ins + user-saved, persisted in localStorage) ────────────
  const { presets, activePresetId, handleSavePreset, handleLoadPreset, handleDeletePreset } = useGraphPresets(
    {
      topology, primeFamily, primeSeed, disablePrimes, threshold, nodeLimit,
      expansionScale, cometSpeed, pulseRate, autoOrbit, autoOrbitSpeed,
      infiniteDepth,
    },
    {
      setTopology, setPrimeFamily, setPrimeSeed, setDisablePrimes, setThreshold,
      setNodeLimit, setExpansionScale, setCometSpeed, setPulseRate, setAutoOrbit,
      setAutoOrbitSpeed, setInfiniteDepth,
      legalNodeLimit: v => clampLimitForView(v, viewRef.current, webglOkRef.current),
    }
  );


  const [vaultWeights, setVaultWeights] = useState<Record<string, number>>({});
  const [interVaultOnly, setInterVaultOnly] = useState(false);
  const [groupByType, setGroupByType] = useState(false);
  const [groupByVault, setGroupByVault] = useState(false);

  const [presentSpines, setPresentSpines] = useState<{ type: string; color: string; count: number }[]>([]);
  const [hiddenSpines, setHiddenSpines] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem('mnemo:graph_hidden_spines');
      if (raw) return new Set(JSON.parse(raw) as string[]);
    } catch (err) {
      console.warn('[NeuralGraph] could not read the hidden spines — the map opens with all of them:', err);
    }
    return new Set();
  });

  // [VAULT-LENS] Second legend lens: color/filter nodes by ORIGIN VAULT instead
  // of semantic spine — "where does this memory come from" vs "what kind is it".
  const [legendLens, setLegendLens] = useState<'spine' | 'vault'>(() =>
    localStorage.getItem('mnemo:graph_legend_lens') === 'vault' ? 'vault' : 'spine');
  const [presentVaults, setPresentVaults] = useState<{ id: string; name: string; color: string; count: number }[]>([]);
  const [vaultColors, setVaultColors] = useState<Record<string, string>>({});
  const [hiddenVaults, setHiddenVaults] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem('mnemo:graph_hidden_vaults');
      if (raw) return new Set(JSON.parse(raw) as string[]);
    } catch (err) {
      // Rule 7. This one is worth hearing: the human turned a vault off and the
      // map is about to come back with it on, which reads as the switch not
      // working rather than as a storage that could not be read.
      console.warn('[NeuralGraph] could not read the hidden vaults — the map opens with all of them:', err);
    }
    return new Set();
  });

  const [isStandby, setIsStandby] = useState(() => performance.now() < 8000);
  const [isActivating, setIsActivating] = useState(false);

  const vaultWeightsRef = useRef<Record<string, number>>({});
  const hiddenSpinesRef = useRef<Set<string>>(hiddenSpines);
  const hiddenVaultsRef = useRef<Set<string>>(hiddenVaults);
  const legendLensRef = useRef<'spine' | 'vault'>(legendLens);
  const interVaultOnlyRef = useRef(interVaultOnly);
  const groupByTypeRef = useRef(groupByType);
  const groupByVaultRef = useRef(groupByVault);

  // The two refs come from useNeuralSettings; a ref object is stable, so listing
  // it changes nothing at runtime and keeps exhaustive-deps honest.
  useEffect(() => { thresholdRef.current = threshold; }, [threshold, thresholdRef]);
  useEffect(() => { nodeLimitRef.current = nodeLimit; }, [nodeLimit, nodeLimitRef]);
  useEffect(() => { hiddenSpinesRef.current = hiddenSpines; }, [hiddenSpines]);
  useEffect(() => { hiddenVaultsRef.current = hiddenVaults; }, [hiddenVaults]);
  useEffect(() => { legendLensRef.current = legendLens; }, [legendLens]);
  useEffect(() => { interVaultOnlyRef.current = interVaultOnly; }, [interVaultOnly]);
  useEffect(() => { groupByTypeRef.current = groupByType; }, [groupByType]);
  useEffect(() => { groupByVaultRef.current = groupByVault; }, [groupByVault]);

  // Subscribe to vault weights from components. The decision lives in
  // `readAttentionBroadcast` because the case that mattered — a broadcast this
  // map cannot key on — used to clear every weight instead of being ignored.
  useEffect(() => {
    const handler = (e: Event) => {
      const update = readAttentionBroadcast((e as CustomEvent).detail as AttentionDetail | undefined);
      if (update.kind === 'keep') {
        console.warn('[NeuralGraph] attention broadcast ignored:', update.reason);
        return;
      }
      vaultWeightsRef.current = update.weights;
      setVaultWeights(update.weights);
    };
    window.addEventListener('mnemo:vaultWeightsChanged', handler);
    return () => window.removeEventListener('mnemo:vaultWeightsChanged', handler);
  }, []);

  // Re-fetch when the SET of mapped vaults changes under us. Only two reasons
  // move it: a vault deleted (its nodes must stop being drawn — the map used to
  // keep showing memory that no longer existed until a manual reload), and a
  // vault promoted out of provisional/sandbox (visibleInNeuralMap flips true, so
  // it ENTERS the map). A creation changes nothing — a new vault is empty, and
  // the legend is built from the nodes we receive — and re-fetching would restage
  // the whole streaming layout for zero new nodes.
  useEffect(() => onVaultTreeChanged(change => {
    if (change.reason === 'deleted' || change.reason === 'promoted') {
      setReloadKey(k => k + 1);
    }
  }), []);

  // Listen to custom spine/colors configurations changes
  useEffect(() => {
    const handleSpinesChanged = () => {
      setPresentSpines(prev =>
        prev.map(item => ({ ...item, color: getSpineColor(item.type) }))
      );
    };
    window.addEventListener('mnemo:spines_changed', handleSpinesChanged);
    return () => window.removeEventListener('mnemo:spines_changed', handleSpinesChanged);
  }, []);

  const handleLegendLensChange = useCallback((lens: 'spine' | 'vault') => {
    setLegendLens(lens);
    try { localStorage.setItem('mnemo:graph_legend_lens', lens); } catch (err) {
      console.warn('[neural] could not save the legend lens; it resets on reload', err);
    }
  }, []);

  const handleToggleVault = useCallback((vaultId: string) => {
    setHiddenVaults(prev => {
      const next = toggled(prev, vaultId);
      try {
        localStorage.setItem('mnemo:graph_hidden_vaults', JSON.stringify([...next]));
      } catch (err) {
        // The vault IS hidden for this session; what failed is remembering it.
        console.warn('[NeuralGraph] could not persist the hidden vaults — this choice lasts until the map reloads:', err);
      }
      return next;
    });
    // Retrigger autofit + physics cooling so the camera re-centers on visible nodes.
    window.dispatchEvent(new CustomEvent('mnemo:graphLayoutChanged'));
  }, []);

  /**
   * The way back. A vault turned off disappears from the board WITH its title,
   * so the surface that hid it cannot offer to bring it back — and a choice with
   * no visible way back is a choice people are afraid to make. The legend fold
   * still lists them one by one; this is the one press that undoes all of it.
   */
  const handleShowAllVaults = useCallback(() => {
    setHiddenVaults(prev => {
      if (prev.size === 0) return prev;
      try {
        localStorage.setItem('mnemo:graph_hidden_vaults', JSON.stringify([]));
      } catch (err) {
        console.warn('[NeuralGraph] could not persist the hidden vaults — this choice lasts until the map reloads:', err);
      }
      return new Set();
    });
    window.dispatchEvent(new CustomEvent('mnemo:graphLayoutChanged'));
  }, []);

  const handleToggleSpine = useCallback((type: string) => {
    setHiddenSpines(prev => {
      const next = toggled(prev, type);
      try {
        localStorage.setItem('mnemo:graph_hidden_spines', JSON.stringify([...next]));
      } catch (err) {
        console.warn('[NeuralGraph] could not persist the hidden spines — this choice lasts until the map reloads:', err);
      }
      return next;
    });
    // Retrigger autofit + physics cooling so the camera re-centers on visible nodes.
    window.dispatchEvent(new CustomEvent('mnemo:graphLayoutChanged'));
  }, []);

  /**
   * Switching view. Three things happen, in this order:
   *
   * 1. the choice is stored (graphView writes the legacy boolean too);
   * 2. the node limit is made legal for the new view — clamped DOWN to its
   *    ceiling, and for the atlas raised to its floor, because 400 dots spread
   *    over thirty vaults is a map of nothing (graphView.clampLimitForView);
   * 3. whatever is already loaded above the new ceiling is dropped, so the
   *    first frame of the new view is not one the renderer cannot afford.
   *
   * Then a re-fetch: the limit went to main, so the population itself changes.
   */
  const handleViewChange = useCallback((chosen: GraphView) => {
    setView(chosen);
    writeGraphView(localStorage, chosen);
    // Limits follow the view that will be DRAWN (3D on a machine without WebGL
    // is drawn as 2D), the storage line keeps what was chosen.
    const next = resolveView(chosen, webgl.ok);

    const clamped = clampLimitForView(nodeLimitRef.current, next, webgl.ok);
    if (clamped !== nodeLimitRef.current) {
      setNodeLimit(clamped);
      // Committed now, not after the 450 ms debounce: the reload below must
      // fetch with the new limit, or entering the atlas costs main two
      // topologies (the old limit now, the new one half a second later).
      setDebouncedNodeLimit(clamped);
      nodeLimitRef.current = clamped;
      localStorage.setItem('mnemo:graph_node_limit', String(clamped));
    }

    const ceiling = nodeCeiling(next, webgl.ok);
    trimToCeiling({ allNodesRef, nodesRef, linksRef, allLinksRef, nodeMapRef }, ceiling, setNodeCount, setLinkCount);

    setReloadKey(k => k + 1);
  }, [nodeLimitRef, setNodeLimit, setDebouncedNodeLimit, setView, webgl.ok]);

  // Fetch topology map and stream nodes progressively
  useEffect(() => {
    if (isStandby) return;

    // Abort guard: a deps change or unmount must stop both the in-flight
    // fetch handling and the recursive streaming timers — otherwise the
    // old stream keeps appending stale batches into the new load's refs
    // (duplicated nodes) or fires timers after unmount.
    let aborted = false;

    const load = async () => {
      setStatus('loading');
      try {
        const rawMap = await window.mnemo.neural.getTopologyMap({
          limit: debouncedNodeLimit,
          threshold: debouncedThreshold,
          // Named, so a settling threshold supersedes only THIS map's previous
          // build and never the notes widget's (main: topologyShared).
          requester: 'neural-map',
        });
        if (aborted) return;
        const map = rawMap as unknown as TopologyMap;

        if (!map?.success || !map.nodes?.length) {
          setStatus('empty');
          return;
        }

        const { degreeMap, spineCount } = calculateTopologyStats(
          map.links ?? [],
          map.nodes
        );

        const initialNodesList = initializeCoordinates({
          nodes: map.nodes,
          cx: 0,
          cy: 0,
          radius: 200 * expansionScale,
          degreeMap,
          primeSeed,
          primeFamily,
          topology,
          disablePrimes
        });

        setPresentSpines(
          [...spineCount.entries()]
            .sort((a, b) => b[1] - a[1])
            .map(([type, count]) => ({ type, color: getSpineColor(type), count }))
        );
        // Do NOT reset hiddenSpines here — the selection is persisted in
        // localStorage so it survives reloads (needed for debugging).

        // [VAULT-LENS] Same legend data keyed by ORIGIN VAULT. Colors are
        // assigned from the sorted id list so they stay stable across reloads.
        const vaultCount = new Map<string, { name: string; count: number }>();
        for (const n of map.nodes) {
          const nv = n as { vaultId?: string; vaultName?: string };
          const id = nv.vaultId ?? '';
          if (!id) continue;
          const cur = vaultCount.get(id) ?? { name: nv.vaultName ?? id, count: 0 };
          cur.count++;
          vaultCount.set(id, cur);
        }
        const vColors = buildVaultColorMap([...vaultCount.keys()]);
        setVaultColors(vColors);
        setPresentVaults(
          [...vaultCount.entries()]
            .sort((a, b) => b[1].count - a[1].count)
            .map(([id, v]) => ({ id, name: v.name, color: vColors[id] ?? SPINE_DEFAULT_COLOR, count: v.count }))
        );

        allLinksRef.current = [];
        allNodesRef.current = [];
        nodesRef.current = [];
        linksRef.current = [];
        nodeMapRef.current = new Map();

        setNodeCount(0);
        setAllNodeCount(0);
        setLinkCount(0);
        setMeta(map.meta ?? null);
        setStatus('ready');

        let nodeIdx = 0;
        const BATCH_SIZE = streamBatchSize(initialNodesList.length);
        const intervalTime = 30;

        const streamNextNodesBatch = () => {
          if (aborted || nodeIdx >= initialNodesList.length) return;

          const limit = Math.min(nodeIdx + BATCH_SIZE, initialNodesList.length);
          const nextBatch = initialNodesList.slice(nodeIdx, limit);
          nodeIdx = limit;

          allNodesRef.current = [...allNodesRef.current, ...nextBatch];
          setAllNodeCount(allNodesRef.current.length);

          const activeLinks = linksRef.current;
          const activeNodeIds = new Set<number>();
          activeLinks.forEach(l => {
            activeNodeIds.add(l.source);
            activeNodeIds.add(l.target);
          });

          const activeNodes = activeLinks.length === 0
            ? allNodesRef.current
            : allNodesRef.current.filter(n => activeNodeIds.size === 0 || activeNodeIds.has(n.id));

          nodesRef.current = activeNodes;
          nodeMapRef.current = new Map(activeNodes.map(n => [n.id, n]));
          setNodeCount(activeNodes.length);

          if (nodeIdx < initialNodesList.length) {
            setTimeout(streamNextNodesBatch, intervalTime);
          }
        };

        streamNextNodesBatch();
      } catch (err) {
        if (aborted) return;
        console.error('[NeuralGraph] Hook loading error:', err);
        setStatus('error');
      }
    };
    load();
    return () => { aborted = true; };
    // Layout params (primeSeed, topology, …) are read live inside load(); only a
    // reload or a density/limit change should re-fetch the topology map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey, isStandby, debouncedThreshold, debouncedNodeLimit]);

  // Update node positions in-place when layout parameters change.
  // NOTE: `topology` is intentionally NOT a dependency — a figure change forces
  // a full reload (see handleTopologyChange) so it re-streams from scratch
  // rather than morphing. This effect only smoothly morphs seed/family/expansion.
  useEffect(() => {
    if (status !== 'ready' || allNodesRef.current.length === 0) return;
    // The 2D view is arranged by its constellation (useConstellation), not by
    // a figure: morphing to a preset's figure here would blot it out.
    if (view === '2d') return;

    const degreeMap = new Map<number, number>();
    allLinksRef.current.forEach(l => {
      degreeMap.set(l.source, (degreeMap.get(l.source) ?? 0) + 1);
      degreeMap.set(l.target, (degreeMap.get(l.target) ?? 0) + 1);
    });

    const updated = initializeCoordinates({
      nodes: allNodesRef.current,
      cx: 0,
      cy: 0,
      radius: 200 * expansionScale,
      degreeMap,
      primeSeed,
      primeFamily,
      topology,
      disablePrimes
    });

    const updatedMap = new Map(updated.map(n => [n.id, n]));

    allNodesRef.current.forEach(n => {
      const up = updatedMap.get(n.id);
      if (up) {
        n.x = up.x;
        n.y = up.y;
        n.z = up.z;
        // Refresh the canonical positions too — WebGL's syncWebGLState resets
        // nodes to initX/initY/initZ, so without this a topology switch is
        // overwritten by the previous topology and needs a manual reload.
        n.initX = up.initX;
        n.initY = up.initY;
        n.initZ = up.initZ;
        n.vx = 0;
        n.vy = 0;
        n.vz = 0;
      }
    });

    nodesRef.current.forEach(n => {
      const up = updatedMap.get(n.id);
      if (up) {
        n.x = up.x;
        n.y = up.y;
        n.z = up.z;
        // Refresh the canonical positions too — WebGL's syncWebGLState resets
        // nodes to initX/initY/initZ, so without this a topology switch is
        // overwritten by the previous topology and needs a manual reload.
        n.initX = up.initX;
        n.initY = up.initY;
        n.initZ = up.initZ;
        n.vx = 0;
        n.vy = 0;
        n.vz = 0;
      }
    });

    window.dispatchEvent(new CustomEvent('mnemo:graphLayoutChanged'));
    // `status` is read only as a ready-guard; re-running on its change would force
    // a redundant relayout, so it is intentionally excluded. `topology` is excluded
    // on purpose too — it triggers a full reload instead (handleTopologyChange).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [primeSeed, primeFamily, disablePrimes, expansionScale]);

  // Synchronize links streaming chunks
  useEffect(() => {
    if (status !== 'ready') return;

    const unsubscribe = window.mnemo.neural.onLinksProgress((data: {
      links: Array<{ source: number; target: number; weight: number; interVault: boolean }>;
      progress: number;
      isDone: boolean;
    }) => {
      allLinksRef.current = data.links.map(l => ({ ...l, flowOffset: Math.random() }));

      const split = splitLinksForView(allLinksRef.current, thresholdRef.current, interVaultOnlyRef.current, viewRef.current);
      const activeLinks = split.drawn;
      linksRef.current = activeLinks;
      layoutLinksRef.current = split.layout;
      setLinkCount(activeLinks.length);

      const activeNodeIds = split.nodeIds;

      const activeNodes = (split.layout.length === 0 && !data.isDone)
        ? allNodesRef.current
        : allNodesRef.current.filter(n => activeNodeIds.has(n.id));
      
      nodesRef.current = activeNodes;
      setNodeCount(activeNodes.length);
      nodeMapRef.current = new Map(activeNodes.map(n => [n.id, n]));

      allLinksRef.current = [...allLinksRef.current];
      allNodesRef.current = [...allNodesRef.current];
    });

    return () => unsubscribe();
  }, [status, thresholdRef]);

  // Re-filter elements on settings configuration change
  useEffect(() => {
    const split = splitLinksForView(allLinksRef.current, threshold, interVaultOnly, view);
    const activeLinks = split.drawn;
    linksRef.current = activeLinks;
    layoutLinksRef.current = split.layout;
    setLinkCount(activeLinks.length);

    const activeNodes = allNodesRef.current.filter(n => split.nodeIds.has(n.id));
    nodesRef.current = activeNodes;
    setNodeCount(activeNodes.length);
    nodeMapRef.current = new Map(activeNodes.map(n => [n.id, n]));
  }, [threshold, interVaultOnly, view]);

  return {
    nodesRef,
    allNodesRef,
    linksRef,
    allLinksRef,
    nodeMapRef,
    status,
    nodeCount,
    allNodeCount,
    linkCount,
    reloadKey,
    setReloadKey,
    meta,
    threshold,
    setThreshold,
    view,
    chosenView,
    webgl,
    webglMode,
    atlasMode,
    handleViewChange,
    atlasShape,
    handleAtlasShapeChange,
    atlasMinChars,
    handleAtlasMinCharsChange,
    nodeLimit,
    setNodeLimit,
    relief2d,
    handleRelief2dChange,
    autoOrbitSpeed,
    setAutoOrbitSpeed,
    infiniteDepth,
    setInfiniteDepth,
    primeSeed,
    handlePrimeSeedChange,
    primeFamily,
    handlePrimeFamilyChange,
    topology,
    handleTopologyChange,
    disablePrimes,
    handleDisablePrimesChange,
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
    handleLegendLensChange,
    presentVaults,
    vaultColors,
    hiddenVaults,
    handleToggleVault,
    handleShowAllVaults,
    hiddenVaultsRef,
    legendLensRef,
    isStandby,
    setIsStandby,
    isActivating,
    setIsActivating,
    vaultWeightsRef,
    hiddenSpinesRef,
    interVaultOnlyRef,
    layoutLinksRef,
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
  };
}
