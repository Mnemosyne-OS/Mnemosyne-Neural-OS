// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * usePortraitMap — a free face's map, fetched when a scene is about to wear it
 * (doc 180 §27). The scene is built once it is `ready`; while `loading` there is
 * no face yet, and a fetch that failed says `error` (and tries again on the
 * next face asked).
 *
 * @module components/canvas/brain/usePortraitMap
 */
import { useEffect, useState } from 'react';
import { isPortraitMapLoaded, loadPortraitMap } from '@mnemosyne_os/avatar/portraitMaps';
import type { PortraitShape } from '@mnemosyne_os/avatar/portraitIds';

export type PortraitMapState = 'ready' | 'loading' | 'error';

/** The state of `shape`'s map; null asks for none (a face of one's own carries its map) and is ready. */
export function usePortraitMap(shape: PortraitShape | null): PortraitMapState {
  const [state, setState] = useState<{ shape: PortraitShape | null; value: PortraitMapState }>(() => ({
    shape, value: !shape || isPortraitMapLoaded(shape) ? 'ready' : 'loading',
  }));
  useEffect(() => {
    if (!shape || isPortraitMapLoaded(shape)) { setState({ shape, value: 'ready' }); return; }
    let cancelled = false;
    setState({ shape, value: 'loading' });
    loadPortraitMap(shape).then(
      () => { if (!cancelled) setState({ shape, value: 'ready' }); },
      (err: unknown) => {
        console.error(`[usePortraitMap] the ${shape} portrait could not be fetched:`, err);
        if (!cancelled) setState({ shape, value: 'error' });
      },
    );
    return () => { cancelled = true; };
  }, [shape]);
  // A face just asked for is not ready until its own map is: never the last face's verdict.
  if (state.shape !== shape) return !shape || isPortraitMapLoaded(shape) ? 'ready' : 'loading';
  return state.value;
}
