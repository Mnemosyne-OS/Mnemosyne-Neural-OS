// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FlowLayers — dashes that run along paths, without redrawing them.
 *
 * Dashes that move along a curve are a new stroke of that curve at every step:
 * animated the plain way (`stroke-dashoffset`), eight lit paths cost 0.17 core
 * of the process that draws them, even at twelve steps a second (measured in a
 * Chromium composited by a graphics card, 2026-11-18, doc 248 §6).
 *
 * So the same paths are drawn FOUR times, a quarter of a dash period apart,
 * each drawing on a layer of its own, and only one layer shows at a time
 * (logTower.css, `.lt-flow` and `lt-march`). Showing the next layer is the
 * compositor's work: nothing is stroked again, nothing is repainted.
 *
 * No path, no layer: at rest this draws nothing at all. Without motion the
 * first drawing shows alone, still.
 *
 * @module components/widgets/dev/logTower/FlowLayers
 */
import type { CSSProperties } from 'react';

export interface FlowPath {
  key: string;
  d: string;
  /**
   * What runs along it: a failure (`error`, `warn`) towards the process that
   * reported it, an engine at `work`, or a source that is writing lines now
   * (`write`), the quietest of the four.
   */
  tone: 'error' | 'warn' | 'work' | 'write';
}

/** How many drawings one period is cut in. The stylesheet's `lt-march` is written for this count. */
const PHASES = [0, 1, 2, 3] as const;

interface FlowLayersProps {
  paths: readonly FlowPath[];
  width: number;
  height: number;
}

/** The four drawings of `paths`, or nothing at all when no path runs: an empty layer is still a layer to composite. */
export default function FlowLayers({ paths, width, height }: FlowLayersProps) {
  if (paths.length === 0) return null;
  return (
    <>
      {PHASES.map(phase => (
        <svg
          key={phase}
          className="lt-map-edges lt-flow" data-phase={phase}
          style={{ '--lt-phase': phase } as CSSProperties}
          viewBox={`0 0 ${width} ${height}`} width={width} height={height} aria-hidden="true"
        >
          {paths.map(path => <path key={path.key} className="lt-flow-path" data-tone={path.tone} d={path.d} />)}
        </svg>
      ))}
    </>
  );
}
