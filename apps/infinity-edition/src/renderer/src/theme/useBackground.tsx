// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useBackground.tsx — Spatial-canvas background selection.
 *
 * Mirrors theme/useTheme: the choice is persisted to localStorage and synced
 * across same-window listeners (custom event) and other windows (storage event).
 *
 *   - 'grid'     → the ruled damier + violet glow (default, matches the boot splash)
 *   - 'infinity' → a faint animated ∞ logo
 *   - 'neural'   → an animated neural-connection constellation
 *   - 'custom'   → the user's own image (an absolute path, read as a data URL)
 *   - 'brain'    → the website's particle brain, its regions the five engines
 */
import { useState, useEffect, useCallback } from 'react';
import type { BrainQuality } from '@mnemosyne_os/avatar/brainBackdropModel';
import type { BrainShape } from '@mnemosyne_os/avatar/brainShapes';

export type BackgroundId = 'grid' | 'infinity' | 'neural' | 'neuralmap' | 'custom' | 'module' | 'physics' | 'brain';

export interface BackgroundOption {
  id: BackgroundId;
  label: string;
  description: string;
}

export const BACKGROUNDS: Record<BackgroundId, BackgroundOption> = {
  grid:     { id: 'grid',     label: 'Grid',     description: 'Ruled damier + glow' },
  infinity: { id: 'infinity', label: 'Infinity', description: 'Faint animated ∞' },
  neural:   { id: 'neural',   label: 'Neural',   description: 'Living connections' },
  neuralmap:{ id: 'neuralmap', label: 'Neural map', description: 'Live math shape · light' },
  custom:   { id: 'custom',   label: 'Custom',   description: 'Your own image' },
  module:   { id: 'module',   label: 'Animated', description: 'Sandboxed code (.html/.js)' },
  // EXPERIMENTAL: real physics (MuJoCo) to play with, see canvas/physics/.
  physics:  { id: 'physics',  label: 'Physics',  description: 'MuJoCo · experimental' },
  brain:    { id: 'brain',    label: 'Brain',    description: 'Particle brain · the five engines' },
};

// ── Per-layer options ────────────────────────────────────────────────────────
export type InfinityVariant = 'trail' | 'pulse' | 'solid';
/** Which neural backdrop to paint: the cheap decorative constellation, or the
 *  real memory data graph (NeuralGraph) rendered in passive background mode. */
export type NeuralSource = 'decorative' | 'graph';
export interface GridCfg { color: string; cell: number }
export interface NeuralCfg { color: string; speed: number; density: number; opacity: number; source: NeuralSource }
/** The dedicated 'Neural map' background layer: a light point-cloud of the math
 *  shape (topology) currently selected in the Neural Map widget. */
export interface NeuralMapCfg { color: string; speed: number; opacity: number }
export interface InfinityCfg { color: string; speed: number; variant: InfinityVariant }
/** The particle brain: its colours are the engines' (CSS tokens), so no colour
 *  here — how fast it tours, how strongly it shows, and how heavy it may be. */
export interface BrainCfg { speed: number; opacity: number; quality: BrainQuality; shape: BrainShape }
export interface BackgroundConfig { grid: GridCfg; neural: NeuralCfg; neuralmap: NeuralMapCfg; infinity: InfinityCfg; brain: BrainCfg }

export const DEFAULT_BG_CONFIG: BackgroundConfig = {
  grid:     { color: '#8296ff', cell: 46 },
  neural:   { color: '#a78bfa', speed: 1, density: 42, opacity: 50, source: 'decorative' },
  neuralmap:{ color: '#a78bfa', speed: 1, opacity: 60 },
  infinity: { color: '#8b7bff', speed: 1, variant: 'trail' },
  brain:    { speed: 1, opacity: 100, quality: 'auto', shape: 'brain' },
};

const BRAIN_QUALITIES: readonly BrainQuality[] = ['auto', 'full', 'lite'];
/**
 * The figures the background offers, written here and not imported: this
 * module is in the boot graph and brainShapes is not. A test holds them equal
 * to brainShapes' figures minus the faces: a face is the assistant's, chosen in
 * Settings › Profile (useAiFace), not a decoration of the background.
 */
export const BRAIN_SHAPE_IDS: readonly BrainShape[] = ['brain', 'butterfly', 'skull', 'lion'];

/** A stored brain config, field by field: an unreadable field falls back alone. */
export function readBrainCfg(raw: unknown): BrainCfg {
  const d = DEFAULT_BG_CONFIG.brain;
  if (!raw || typeof raw !== 'object') return d;
  const p = raw as Record<string, unknown>;
  const num = (v: unknown, min: number, max: number, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
  return {
    speed: num(p.speed, 0.2, 3, d.speed),
    opacity: num(p.opacity, 0, 100, d.opacity),
    quality: BRAIN_QUALITIES.includes(p.quality as BrainQuality) ? p.quality as BrainQuality : d.quality,
    shape: BRAIN_SHAPE_IDS.includes(p.shape as BrainShape) ? p.shape as BrainShape : d.shape,
  };
}

const LS_MODE = 'mnemo_background';
const LS_PATH = 'mnemo_background_path';
const LS_MODULE = 'mnemo_background_module_path';
const LS_CONFIG = 'mnemo_background_config';
const CHANGED_EVENT = 'mnemo:background-changed';

function isBackgroundId(v: unknown): v is BackgroundId {
  return v === 'grid' || v === 'infinity' || v === 'neural' || v === 'neuralmap' || v === 'custom' || v === 'module' || v === 'physics' || v === 'brain';
}

// Layers are stored as a JSON array; older builds stored a single id string.
/** Exported for tests — the migration/degradation branches have no other seam. */
export function readLayers(): Set<BackgroundId> {
  try {
    const raw = localStorage.getItem(LS_MODE);
    if (raw) {
      if (raw.startsWith('[')) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) return new Set(arr.filter(isBackgroundId));
      } else if (isBackgroundId(raw)) {
        return new Set([raw]); // migrate single → layer set
      }
    }
  } catch (err) {
    console.warn('[useBackground] failed to read background layers:', err);
  }
  return new Set<BackgroundId>(['grid']);
}

function readPath(): string {
  try {
    return localStorage.getItem(LS_PATH) ?? '';
  } catch (err) {
    console.warn('[useBackground] failed to read custom background path:', err);
    return '';
  }
}

function readModulePath(): string {
  try {
    return localStorage.getItem(LS_MODULE) ?? '';
  } catch (err) {
    console.warn('[useBackground] failed to read background module path:', err);
    return '';
  }
}

function readConfig(): BackgroundConfig {
  try {
    const raw = localStorage.getItem(LS_CONFIG);
    if (raw) {
      const p = JSON.parse(raw) as Partial<BackgroundConfig>;
      return {
        grid:     { ...DEFAULT_BG_CONFIG.grid,     ...p.grid },
        neural:   { ...DEFAULT_BG_CONFIG.neural,   ...p.neural },
        neuralmap:{ ...DEFAULT_BG_CONFIG.neuralmap, ...p.neuralmap },
        infinity: { ...DEFAULT_BG_CONFIG.infinity, ...p.infinity },
        brain:    readBrainCfg(p.brain),
      };
    }
  } catch (err) {
    console.warn('[useBackground] failed to read background config:', err);
  }
  return DEFAULT_BG_CONFIG;
}

/**
 * Tell the other instances (the canvas, the reset button) that the choice changed.
 *
 * 🪤 Deferred to a microtask: the layer and config setters persist from INSIDE a
 * state updater, which React runs while rendering the settings page. A
 * synchronous event there made SpatialCanvas's own instance set state during
 * BackgroundSection's render (« Cannot update a component while rendering a
 * different component », field log 2026-10-03, clicking a background tile).
 */
function announceChange(): void {
  queueMicrotask(() => window.dispatchEvent(new CustomEvent(CHANGED_EVENT)));
}

export function useBackground() {
  const [layers, setLayersState] = useState<Set<BackgroundId>>(readLayers);
  const [customPath, setPath] = useState<string>(readPath);
  const [modulePath, setMod] = useState<string>(readModulePath);
  const [config, setConfigState] = useState<BackgroundConfig>(readConfig);

  useEffect(() => {
    const onLocal = () => { setLayersState(readLayers()); setPath(readPath()); setMod(readModulePath()); setConfigState(readConfig()); };
    const onStorage = (e: StorageEvent) => { if (e.key === LS_MODE || e.key === LS_PATH || e.key === LS_MODULE || e.key === LS_CONFIG) onLocal(); };
    window.addEventListener(CHANGED_EVENT, onLocal);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(CHANGED_EVENT, onLocal);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const persistLayers = (s: Set<BackgroundId>) => {
    try {
      localStorage.setItem(LS_MODE, JSON.stringify([...s]));
    } catch (err) {
      console.warn('[useBackground] failed to persist background layers:', err);
    }
    announceChange();
  };

  /** Add or remove a background layer (stackable). */
  const toggleLayer = useCallback((id: BackgroundId) => {
    setLayersState(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      persistLayers(next);
      return next;
    });
  }, []);

  /** Force a layer on or off. */
  const setLayerOn = useCallback((id: BackgroundId, on: boolean) => {
    setLayersState(prev => {
      const next = new Set(prev);
      if (on) next.add(id); else next.delete(id);
      persistLayers(next);
      return next;
    });
  }, []);

  const setCustomPath = useCallback((p: string) => {
    setPath(p);
    try {
      localStorage.setItem(LS_PATH, p);
    } catch (err) {
      console.warn('[useBackground] failed to persist custom background path:', err);
    }
    window.dispatchEvent(new CustomEvent(CHANGED_EVENT));
  }, []);

  const setModulePath = useCallback((p: string) => {
    setMod(p);
    try {
      localStorage.setItem(LS_MODULE, p);
    } catch (err) {
      console.warn('[useBackground] failed to persist background module path:', err);
    }
    window.dispatchEvent(new CustomEvent(CHANGED_EVENT));
  }, []);

  /** Patch one layer's options (color / speed / density / variant / …). */
  const setLayerConfig = useCallback(<K extends keyof BackgroundConfig>(layer: K, partial: Partial<BackgroundConfig[K]>) => {
    setConfigState(prev => {
      const next: BackgroundConfig = { ...prev, [layer]: { ...prev[layer], ...partial } };
      try {
        localStorage.setItem(LS_CONFIG, JSON.stringify(next));
      } catch (err) {
        console.warn('[useBackground] failed to persist background config:', err);
      }
      announceChange();
      return next;
    });
  }, []);

  return { layers, toggleLayer, setLayerOn, customPath, setCustomPath, modulePath, setModulePath, config, setLayerConfig };
}
