// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useNeuralSettings — every knob of the graph, and the localStorage line that
 * remembers it.
 *
 * One shape repeated fifteen times: read the stored value (clamped, with a
 * default when it is missing or unparseable), and a handler that writes it back
 * on change. Gathered here so the data hook can be about LOADING the graph, and
 * so adding a knob is one obvious place instead of three.
 *
 * Threshold and node limit are DEBOUNCED (450ms): both re-query the whole
 * topology, and a slider drag would otherwise fire a query per pixel.
 */
import { useState, useEffect, useRef, useCallback, useSyncExternalStore } from 'react';
import { readGraphView, clampLimitForView, resolveView, type GraphView } from './graphView';
import { getWebGLVerdict, subscribeWebGLVerdict } from './webglSupport';
import type { AtlasPlotShape } from './neuralAtlas';

/**
 * @param onNeedsRefetch called when a setting changed that cannot be applied in
 *   place — today only the topology, which must rebuild from scratch.
 */
export function useNeuralSettings(onNeedsRefetch: () => void) {
  const [threshold, setThreshold] = useState(() => {
    const stored = parseFloat(localStorage.getItem('mnemo:graph_threshold') ?? '');
    return isNaN(stored) ? 0.72 : Math.max(0.05, Math.min(0.99, stored));
  });
  /**
   * WHICH view — three of them since 2026-09-12 (graphView.ts owns the storage
   * line, the legacy boolean and the per-view ceilings). `webglMode` survives as
   * a derived boolean because a dozen call sites ask exactly that question: is
   * the WebGL renderer the one drawing?
   */
  const [chosenView, setView] = useState<GraphView>(() => readGraphView(localStorage));
  /**
   * Can this machine draw WebGL at all (webglSupport). `view` below is the view
   * DRAWN: the human's choice, except that 3D on a machine that refuses WebGL is
   * drawn as 2D. Every limit and every renderer reads `view`; only the drawer's
   * 3D card reads `chosenView`/`webgl`, to say why it is not the one on screen.
   */
  const webgl = useSyncExternalStore(subscribeWebGLVerdict, getWebGLVerdict);
  const view = resolveView(chosenView, webgl.ok);
  const webglMode = view === '3d';
  const atlasMode = view === 'atlas';

  /**
   * The atlas's own two knobs. Neither re-fetches: the population is the same,
   * only its arrangement (shape) and how much of it is drawn (the size floor)
   * change, and the layout effect in `useNeuralGraph`'s consumer re-runs on both.
   */
  const [atlasShape, setAtlasShape] = useState<AtlasPlotShape>(() =>
    localStorage.getItem('mnemo:graph_atlas_shape') === 'disc' ? 'disc' : 'rect');
  const handleAtlasShapeChange = useCallback((shape: AtlasPlotShape) => {
    setAtlasShape(shape);
    localStorage.setItem('mnemo:graph_atlas_shape', shape);
  }, []);

  /**
   * Hide memories shorter than this many CHARACTERS. 0 = hide nothing.
   *
   * Characters, not tokens: nothing on this path tokenizes, and multiplying a
   * character count by a ratio would put the units of a measurement on a number
   * nobody measured. The slider's label says characters for the same reason.
   */
  const [atlasMinChars, setAtlasMinChars] = useState(() => {
    const stored = parseInt(localStorage.getItem('mnemo:graph_atlas_min_chars') ?? '');
    return isNaN(stored) ? 0 : Math.max(0, Math.min(4000, stored));
  });
  const handleAtlasMinCharsChange = useCallback((val: number) => {
    const clamped = Math.max(0, Math.min(4000, Number.isFinite(val) ? Math.floor(val) : 0));
    setAtlasMinChars(clamped);
    localStorage.setItem('mnemo:graph_atlas_min_chars', String(clamped));
  }, []);

  const [nodeLimit, setNodeLimit] = useState(() => {
    const stored = parseInt(localStorage.getItem('mnemo:graph_node_limit') ?? '');
    const ok = getWebGLVerdict().ok;
    return clampLimitForView(isNaN(stored) ? 400 : stored, resolveView(readGraphView(localStorage), ok), ok);
  });
  const nodeLimitRef = useRef(nodeLimit);
  const thresholdRef = useRef(threshold);

  /**
   * The relief under the 2D constellation (reliefField). On by default: it is
   * half of what the view is. Stored as the string 'false' only when turned off,
   * so an unreadable value reads as the default rather than as a choice.
   */
  const [relief2d, setRelief2d] = useState(() => localStorage.getItem('mnemo:graph_2d_relief') !== 'false');
  const handleRelief2dChange = useCallback((on: boolean) => {
    setRelief2d(on);
    localStorage.setItem('mnemo:graph_2d_relief', String(on));
  }, []);

  const [autoOrbit, setAutoOrbit] = useState(() => {
    return localStorage.getItem('mnemo:graph_webgl_auto_orbit') !== 'false';
  });

  const handleAutoOrbitChange = useCallback((val: boolean) => {
    setAutoOrbit(val);
    localStorage.setItem('mnemo:graph_webgl_auto_orbit', String(val));
  }, []);

  const [autoOrbitSpeed, setAutoOrbitSpeed] = useState(() => {
    const stored = parseFloat(localStorage.getItem('mnemo:graph_webgl_auto_orbit_speed') ?? '');
    return isNaN(stored) ? 0.8 : stored;
  });
  const [infiniteDepth, setInfiniteDepth] = useState(() => {
    return localStorage.getItem('mnemo:graph_webgl_infinite_depth') === 'true';
  });
  const [primeSeed, setPrimeSeed] = useState(() => {
    const stored = parseInt(localStorage.getItem('mnemo:graph_prime_seed') ?? '');
    return isNaN(stored) ? 1 : Math.max(1, Math.min(23, stored));
  });
  const [primeFamily, setPrimeFamily] = useState(() => {
    return localStorage.getItem('mnemo:graph_prime_family') || 'standard';
  });
  const [topology, setTopology] = useState(() => {
    return localStorage.getItem('mnemo:graph_topology') || 'cylindrical';
  });

  /**
   * ⚠️ These three do NOT ask for a re-fetch, and that is deliberate — see the
   * effect in `useNeuralGraph` keyed on `[primeSeed, primeFamily, disablePrimes,
   * expansionScale]`, whose own comment says it "only smoothly morphs
   * seed/family/expansion" while a topology change re-streams from scratch.
   * The nodes are re-laid-out in place and `mnemo:graphLayoutChanged` tells the
   * canvas backdrop to repaint, so the control IS observable without one.
   *
   * Adding a re-fetch here (tried on 2026-09-04 when the section was restored,
   * on the mistaken belief that `initializeCoordinates` only ran at load) costs
   * a full `neural:getTopologyMap` per change — the call doc 37 spent a whole
   * campaign cutting down — and the seed is a RANGE input, so a drag would fire
   * one per step. It also trades a smooth morph for a re-stream.
   */
  const handlePrimeSeedChange = useCallback((val: number) => {
    setPrimeSeed(val);
    localStorage.setItem('mnemo:graph_prime_seed', String(val));
  }, []);

  const handlePrimeFamilyChange = useCallback((family: string) => {
    setPrimeFamily(family);
    localStorage.setItem('mnemo:graph_prime_family', family);
  }, []);

  const handleTopologyChange = useCallback((val: string) => {
    setTopology(val);
    localStorage.setItem('mnemo:graph_topology', val);
    // Force a full re-fetch + re-stream so the new figure builds cleanly from
    // scratch (loader → streaming) instead of morphing in place — which could
    // leave nodes stranded at the previous topology's coordinates.
    onNeedsRefetch();
  }, [onNeedsRefetch]);

  const [disablePrimes, setDisablePrimes] = useState(() => {
    return localStorage.getItem('mnemo:graph_disable_primes') === 'true';
  });

  /** Morphs in place like the seed and the family — see `handlePrimeSeedChange`. */
  const handleDisablePrimesChange = useCallback((val: boolean) => {
    setDisablePrimes(val);
    localStorage.setItem('mnemo:graph_disable_primes', String(val));
  }, []);

  const [cometSpeed, setCometSpeed] = useState(() => {
    const stored = parseFloat(localStorage.getItem('mnemo:graph_comet_speed') ?? '');
    return isNaN(stored) ? 1.0 : stored;
  });
  const [expansionScale, setExpansionScale] = useState(() => {
    const stored = parseFloat(localStorage.getItem('mnemo:graph_expansion_scale') ?? '');
    return isNaN(stored) ? 1.0 : stored;
  });
  const [pulseRate, setPulseRate] = useState(() => {
    const stored = parseFloat(localStorage.getItem('mnemo:graph_pulse_rate') ?? '');
    return isNaN(stored) ? 1.0 : stored;
  });

  const handleCometSpeedChange = useCallback((val: number) => {
    setCometSpeed(val);
    localStorage.setItem('mnemo:graph_comet_speed', String(val));
  }, []);

  const handleExpansionScaleChange = useCallback((val: number) => {
    setExpansionScale(val);
    localStorage.setItem('mnemo:graph_expansion_scale', String(val));
  }, []);

  const handlePulseRateChange = useCallback((val: number) => {
    setPulseRate(val);
    localStorage.setItem('mnemo:graph_pulse_rate', String(val));
  }, []);

  const [debouncedThreshold, setDebouncedThreshold] = useState(threshold);
  const [debouncedNodeLimit, setDebouncedNodeLimit] = useState(nodeLimit);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedThreshold(threshold);
    }, 450);
    return () => clearTimeout(timer);
  }, [threshold]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedNodeLimit(nodeLimit);
    }, 450);
    return () => clearTimeout(timer);
  }, [nodeLimit]);

  // The drawn view can change with nobody touching the view switch: the 3D
  // renderer failed to start and the map dropped to 2D. Its limit (up to
  // 100 000) would then be asked of a canvas built for 1 500, so it is brought
  // inside the new ceiling — in MEMORY only: a failure is not a choice, and the
  // stored limit is still the human's for the day the GPU answers again. A
  // switch the human made has already clamped (and stored) before this runs,
  // so here it finds nothing to do.
  useEffect(() => {
    const legal = clampLimitForView(nodeLimitRef.current, view, webgl.ok);
    if (legal === nodeLimitRef.current) return;
    nodeLimitRef.current = legal;
    setNodeLimit(legal);
    setDebouncedNodeLimit(legal);
    onNeedsRefetch();
  }, [view, webgl.ok, onNeedsRefetch]);

  return {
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
    debouncedThreshold, debouncedNodeLimit, setDebouncedNodeLimit,
  };
}
