// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FarMap — the map of the Log viewer, for the window's distant view.
 *
 * The same map as up close (MapPanel), with what it needs around it: the faces
 * of the sources, the time that decides what is recent, and the sample of what
 * is running. It is mounted only while the distant view shows it, so a window
 * too small for it asks the machine for nothing.
 *
 * @module components/widgets/dev/logTower/FarMap
 */
import { useI18n } from '../../../../i18n/useI18n';
import { useIconPack } from '../../../../theme/iconPacks';
import type { CartridgeFace } from '../../../../lib/logTower/sourceFace';
import type { TowerState } from '../../../../lib/logTower/towerState';
import MapPanel from './MapPanel';
import { useFaceLookup, useFreshClock } from './towerHooks';
import { useProcessSample } from './useProcessSample';
import './logTower.css';

interface FarMapProps {
  tower: TowerState;
  cartridges: ReadonlyMap<string, CartridgeFace>;
}

/** Nothing is chosen from across the board: a click there is for the window. */
const NO_CHOICE = (): void => {};

/**
 * The map for the distant view. Mounting it starts the process sample, so the
 * distant view mounts it only when it has the room to show it.
 */
export default function FarMap({ tower, cartridges }: FarMapProps) {
  const { t } = useI18n();
  const { pack } = useIconPack();
  const faceOf = useFaceLookup(cartridges, t);
  const now = useFreshClock(tower);
  const procs = useProcessSample();
  return (
    <div className="lt-root" data-far>
      <MapPanel
        tower={tower} faceOf={faceOf} pack={pack} now={now}
        selected={null} onSelect={NO_CHOICE} procs={procs} far t={t}
      />
    </div>
  );
}
