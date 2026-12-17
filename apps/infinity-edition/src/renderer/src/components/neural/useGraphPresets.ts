// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Graph preset management for the Neural Graph — built-in presets,
 * localStorage persistence, and save/load/delete actions.
 */
import { useCallback, useState } from 'react';

/** A saved Neural Graph layout configuration. */
export interface GraphPreset {
  id: string;
  name: string;
  topology: string;
  primeFamily: string;
  primeSeed: number;
  disablePrimes: boolean;
  threshold: number;
  nodeLimit: number;
  expansionScale: number;
  cometSpeed: number;
  pulseRate: number;
  autoOrbit: boolean;
  autoOrbitSpeed: number;
  infiniteDepth: boolean;
  isDefault?: boolean;
}

const DEFAULT_PRESETS: GraphPreset[] = [
  {
    id: 'default-helix',
    name: 'Riemannian Helix',
    topology: 'cylindrical',
    primeFamily: 'standard',
    primeSeed: 1,
    disablePrimes: false,
    threshold: 0.72,
    nodeLimit: 600,
    expansionScale: 1.0,
    cometSpeed: 1.0,
    pulseRate: 1.0,
    autoOrbit: true,
    autoOrbitSpeed: 0.8,
    infiniteDepth: false,
    isDefault: true,
  },
  {
    id: 'default-nebula',
    name: 'Spherical Nebula',
    topology: 'spherical',
    primeFamily: 'twin',
    primeSeed: 2,
    disablePrimes: false,
    threshold: 0.65,
    nodeLimit: 1500,
    expansionScale: 1.2,
    cometSpeed: 1.5,
    pulseRate: 1.3,
    autoOrbit: true,
    autoOrbitSpeed: 1.2,
    infiniteDepth: true,
    isDefault: true,
  },
  {
    id: 'default-torus',
    name: 'Toroidal Ring',
    topology: 'toroidal',
    primeFamily: 'euler',
    primeSeed: 3,
    disablePrimes: false,
    threshold: 0.55,
    nodeLimit: 800,
    expansionScale: 1.0,
    cometSpeed: 0.8,
    pulseRate: 1.0,
    autoOrbit: true,
    autoOrbitSpeed: 0.6,
    infiniteDepth: false,
    isDefault: true,
  },
  {
    id: 'default-chaos',
    name: 'Quantum Chaos',
    topology: 'flat',
    primeFamily: 'mersenne',
    primeSeed: 5,
    disablePrimes: true,
    threshold: 0.40,
    nodeLimit: 1200,
    expansionScale: 1.4,
    cometSpeed: 2.0,
    pulseRate: 1.8,
    autoOrbit: false,
    autoOrbitSpeed: 0.0,
    infiniteDepth: false,
    isDefault: true,
  },
  // Appended, never first: DEFAULT_PRESETS[0] is the fallback a deleted active
  // preset falls back to, and that fallback is the helix the app has always
  // opened on.
  {
    id: 'default-cortex',
    name: 'Cerebral Cortex',
    topology: 'brain',
    primeFamily: 'standard',
    primeSeed: 1,
    disablePrimes: false,
    threshold: 0.72,
    nodeLimit: 1500,
    expansionScale: 1.0,
    cometSpeed: 0.8,
    pulseRate: 1.0,
    autoOrbit: true,
    autoOrbitSpeed: 0.5,
    infiniteDepth: false,
    isDefault: true,
  },
];

/** Current values of every preset-managed graph setting. */
export interface GraphSettingsSnapshot {
  topology: string;
  primeFamily: string;
  primeSeed: number;
  disablePrimes: boolean;
  threshold: number;
  nodeLimit: number;
  expansionScale: number;
  cometSpeed: number;
  pulseRate: number;
  autoOrbit: boolean;
  autoOrbitSpeed: number;
  infiniteDepth: boolean;
}

/** Plain state setters for every preset-managed graph setting. */
export interface GraphSettingsSetters {
  setTopology: (v: string) => void;
  setPrimeFamily: (v: string) => void;
  setPrimeSeed: (v: number) => void;
  setDisablePrimes: (v: boolean) => void;
  setThreshold: (v: number) => void;
  setNodeLimit: (v: number) => void;
  setExpansionScale: (v: number) => void;
  setCometSpeed: (v: number) => void;
  setPulseRate: (v: number) => void;
  setAutoOrbit: (v: boolean) => void;
  setAutoOrbitSpeed: (v: number) => void;
  setInfiniteDepth: (v: boolean) => void;
  /**
   * Makes a preset's node limit legal for the view on screen. Presets predate
   * the atlas and carry 600-1 500: loaded as-is in the atlas they went under its
   * floor, and the next mount raised them back without a word.
   */
  legalNodeLimit?: (v: number) => number;
}

/**
 * Manages graph layout presets (built-in + user-saved).
 *
 * @param values - Current setting values, captured when saving a preset
 * @param setters - Setting setters, driven when loading/deleting a preset
 * @returns Preset list, active id, and save/load/delete actions
 */
export function useGraphPresets(values: GraphSettingsSnapshot, setters: GraphSettingsSetters) {
  const [presets, setPresets] = useState<GraphPreset[]>(() => {
    try {
      const stored = localStorage.getItem('mnemo:graph_presets');
      if (stored) {
        const parsed = JSON.parse(stored) as GraphPreset[];
        return [...DEFAULT_PRESETS, ...parsed.filter(p => !p.isDefault)];
      }
    } catch (err) {
      console.warn('[NeuralGraph] Failed to load presets:', err);
    }
    return DEFAULT_PRESETS;
  });

  const [activePresetId, setActivePresetId] = useState<string>(() => {
    return localStorage.getItem('mnemo:graph_active_preset') || 'default-helix';
  });

  const handleSavePreset = useCallback((name: string) => {
    const newPreset: GraphPreset = {
      id: 'custom-' + Date.now(),
      name,
      ...values,
    };

    setPresets(prev => {
      const next = [...prev, newPreset];
      localStorage.setItem(
        'mnemo:graph_presets',
        JSON.stringify(next.filter(p => !p.isDefault))
      );
      return next;
    });

    setActivePresetId(newPreset.id);
    localStorage.setItem('mnemo:graph_active_preset', newPreset.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    values.topology, values.primeFamily, values.primeSeed, values.disablePrimes,
    values.threshold, values.nodeLimit, values.expansionScale, values.cometSpeed,
    values.pulseRate, values.autoOrbit, values.autoOrbitSpeed,
    values.infiniteDepth,
  ]);

  /** Applies a preset's settings to state and persists them to localStorage. */
  const applyPreset = useCallback((preset: GraphPreset) => {
    setters.setTopology(preset.topology);
    localStorage.setItem('mnemo:graph_topology', preset.topology);

    setters.setPrimeFamily(preset.primeFamily);
    localStorage.setItem('mnemo:graph_prime_family', preset.primeFamily);

    setters.setPrimeSeed(preset.primeSeed);
    localStorage.setItem('mnemo:graph_prime_seed', String(preset.primeSeed));

    setters.setDisablePrimes(preset.disablePrimes);
    localStorage.setItem('mnemo:graph_disable_primes', String(preset.disablePrimes));

    setters.setThreshold(preset.threshold);
    localStorage.setItem('mnemo:graph_threshold', String(preset.threshold));

    const nodeLimit = setters.legalNodeLimit ? setters.legalNodeLimit(preset.nodeLimit) : preset.nodeLimit;
    setters.setNodeLimit(nodeLimit);
    localStorage.setItem('mnemo:graph_node_limit', String(nodeLimit));

    setters.setExpansionScale(preset.expansionScale);
    localStorage.setItem('mnemo:graph_expansion_scale', String(preset.expansionScale));

    setters.setCometSpeed(preset.cometSpeed);
    localStorage.setItem('mnemo:graph_comet_speed', String(preset.cometSpeed));

    setters.setPulseRate(preset.pulseRate);
    localStorage.setItem('mnemo:graph_pulse_rate', String(preset.pulseRate));

    setters.setAutoOrbit(preset.autoOrbit);
    localStorage.setItem('mnemo:graph_webgl_auto_orbit', String(preset.autoOrbit));

    setters.setAutoOrbitSpeed(preset.autoOrbitSpeed);
    localStorage.setItem('mnemo:graph_webgl_auto_orbit_speed', String(preset.autoOrbitSpeed));

    setters.setInfiniteDepth(preset.infiniteDepth);
    localStorage.setItem('mnemo:graph_webgl_infinite_depth', String(preset.infiniteDepth));
    // Setters are stable useState setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleLoadPreset = useCallback((id: string) => {
    const preset = presets.find(p => p.id === id);
    if (!preset) return;

    setActivePresetId(id);
    localStorage.setItem('mnemo:graph_active_preset', id);
    applyPreset(preset);
  }, [presets, applyPreset]);

  const handleDeletePreset = useCallback((id: string) => {
    if (id.startsWith('default-')) return;

    setPresets(prev => {
      const next = prev.filter(p => p.id !== id);
      localStorage.setItem(
        'mnemo:graph_presets',
        JSON.stringify(next.filter(p => !p.isDefault))
      );
      return next;
    });

    if (activePresetId === id) {
      setActivePresetId('default-helix');
      localStorage.setItem('mnemo:graph_active_preset', 'default-helix');
      const defaultHelix = DEFAULT_PRESETS[0];
      if (defaultHelix) {
        setters.setTopology(defaultHelix.topology);
        setters.setPrimeFamily(defaultHelix.primeFamily);
        setters.setPrimeSeed(defaultHelix.primeSeed);
        setters.setDisablePrimes(defaultHelix.disablePrimes);
        setters.setThreshold(defaultHelix.threshold);
        setters.setNodeLimit(defaultHelix.nodeLimit);
        setters.setExpansionScale(defaultHelix.expansionScale);
        setters.setCometSpeed(defaultHelix.cometSpeed);
        setters.setPulseRate(defaultHelix.pulseRate);
        setters.setAutoOrbit(defaultHelix.autoOrbit);
        setters.setAutoOrbitSpeed(defaultHelix.autoOrbitSpeed);
        setters.setInfiniteDepth(defaultHelix.infiniteDepth);
      }
    }
    // Setters are stable useState setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePresetId]);

  return { presets, activePresetId, handleSavePreset, handleLoadPreset, handleDeletePreset };
}
