// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * towerHooks — what the Log viewer's two distances both need: the time that
 * decides what is recent, and the face of a source.
 *
 * @module components/widgets/dev/logTower/towerHooks
 */
import { useEffect, useMemo, useState } from 'react';
import { sourceFromId } from '../../../../lib/logTower/logSource';
import { faceName, faceOf as faceOfSource, type CartridgeFace } from '../../../../lib/logTower/sourceFace';
import { nextFreshExpiry, type TowerState } from '../../../../lib/logTower/towerState';
import type { FaceLookup, NamedFace, Translate } from './towerTypes';

/**
 * "Now", for deciding what is recent, without a ticking clock.
 *
 * It is re-read when lines arrive, and once more when the last recent problem
 * stops being recent. Between the two nothing on screen depends on the time,
 * so nothing re-renders: a clock ticking every second to ask "still fresh?"
 * would be forty re-renders for one answer.
 */
export function useFreshClock(tower: TowerState): number {
  const [tick, setTick] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `tick` is the clock: it re-reads the time when a freshness expires
  const now = useMemo(() => Date.now(), [tower, tick]);
  useEffect(() => {
    const at = nextFreshExpiry(tower, Date.now());
    if (at === null) return;
    const id = setTimeout(() => setTick(n => n + 1), Math.max(50, at - Date.now() + 25));
    return () => clearTimeout(id);
  }, [tower, tick]);
  return now;
}

/**
 * One face per source id, built on first ask and kept: a stream row keyed on
 * it does not re-render each time a batch of lines lands.
 */
export function useFaceLookup(cartridges: ReadonlyMap<string, CartridgeFace>, t: Translate): FaceLookup {
  return useMemo<FaceLookup>(() => {
    const known = new Map<string, NamedFace>();
    return (sourceId: string) => {
      let named = known.get(sourceId);
      if (!named) {
        const face = faceOfSource(sourceFromId(sourceId), cartridges);
        named = { face, name: faceName(face, t) };
        known.set(sourceId, named);
      }
      return named;
    };
  }, [cartridges, t]);
}
