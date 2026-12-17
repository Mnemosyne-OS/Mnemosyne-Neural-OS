// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * mascotEngine — loads the MascotStudio engine (`tools/mascot-lib`) on demand (doc 265 lot 1).
 *
 * Dynamic import: the engine stays out of the board's first paint, and a
 * failure to load leaves the placeholder drawing instead of an empty corner.
 * Loaded once per window, the promise is shared.
 *
 * @module components/canvas/mascots/mascotEngine
 */
import { useEffect, useState } from 'react';

/** The part of the engine the visitors use. */
export interface MascotEngine {
  renderMascotSvg(spec: Record<string, unknown>, t?: number, opts?: { width?: number; height?: number }): string;
  defaultStyleForMascot(mascotId: string): string;
  /** The catalogue: every character the engine draws. */
  MASCOTS: ReadonlyArray<{ id: string; name: string }>;
}

let pending: Promise<MascotEngine | null> | null = null;
let loaded: MascotEngine | null = null;

export function loadMascotEngine(): Promise<MascotEngine | null> {
  pending ??= (
    // @ts-expect-error -- plain .mjs package without declarations; MascotEngine above pins the shape used.
    import('../../../../../../../../tools/mascot-lib/src/index.mjs') as Promise<MascotEngine>
  )
    .then((m) => {
      const ok = typeof m?.renderMascotSvg === 'function' && typeof m.defaultStyleForMascot === 'function' && Array.isArray(m.MASCOTS);
      loaded = ok ? m : null;
      return loaded;
    })
    .catch((err: unknown) => {
      console.warn('[Mascots] engine unavailable, placeholder drawing kept:', err);
      return null;
    });
  return pending;
}

/** The engine once loaded, null before (or if it cannot load). */
export function useMascotEngine(): MascotEngine | null {
  const [engine, setEngine] = useState<MascotEngine | null>(loaded);
  useEffect(() => {
    let alive = true;
    void loadMascotEngine().then((e) => { if (alive) setEngine(e); });
    return () => { alive = false; };
  }, []);
  return engine;
}

/** A character's display name: the engine's, else its id. Proper nouns, never translated. */
export function mascotName(engine: MascotEngine | null, id: string): string {
  return engine?.MASCOTS.find((m) => m.id === id)?.name ?? id;
}
