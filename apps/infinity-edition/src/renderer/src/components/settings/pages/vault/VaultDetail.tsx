// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultDetail — Settings' host for the shared vault panel.
 *
 * The panel itself lives in `components/vault/VaultPanel` and is mounted
 * identically by the Vaults Pad. This file used to be a second, parallel
 * implementation: it could delete a vault and set its protection but not its
 * attention, confirmed a sandbox unlock through `window.confirm()` while the Pad
 * confirmed inline, and carried a "Cognitive Commits" card advertising a feature
 * that has never existed ("available in v2.1"). All of it is gone — not moved,
 * gone: the shared panel does the same job once.
 *
 * @module components/settings/pages/vault/VaultDetail
 */
import VaultPanel from '../../../vault/VaultPanel';
import type { PanelVaultManifest, VaultDescendant } from '../../../vault/vaultPanelTypes';
import type { ResolvedTileMetric, SpineStatRow } from '../../../widgets/vaultTypes';
import type { VaultManifest } from './vaultTypes';

interface VaultDetailProps {
  vault: VaultManifest;
  /** RAG attention of this vault, 0–100. */
  weight: number;
  memBytes?: number;
  tileMetrics?: ResolvedTileMetric[];
  spineStats?: SpineStatRow[];
  appNames?: Record<string, string>;
  /** Back to the list of vaults: this page replaces it (2026-11-14). */
  onBack?: () => void;
  /** The sub-vaults deleted with this one, for the delete dialog. */
  descendants?: VaultDescendant[];
  onUpdate: () => void;
  onDeleted: () => void;
  onWeightChange: (id: string, value: number) => void;
}

/**
 * Renders one vault's page, in place of the list of vaults.
 */
export function VaultDetail({
  vault,
  weight,
  memBytes,
  tileMetrics,
  spineStats,
  appNames,
  onBack,
  descendants,
  onUpdate,
  onDeleted,
  onWeightChange,
}: VaultDetailProps) {
  // No card around it: the page is the panel's own cards, side by side.
  return (
    <div>
      <VaultPanel
        vault={vault as unknown as PanelVaultManifest}
        weight={weight}
        memBytes={memBytes}
        tileMetrics={tileMetrics}
        spineStats={spineStats}
        appNames={appNames}
        onBack={onBack}
        descendants={descendants}
        onRefresh={onUpdate}
        onDeleted={onDeleted}
        onWeightChange={onWeightChange}
      />
    </div>
  );
}
