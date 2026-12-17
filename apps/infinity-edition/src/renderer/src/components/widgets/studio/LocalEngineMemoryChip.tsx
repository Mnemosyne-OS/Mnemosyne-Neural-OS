// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The chip on LocalEnginePanel's fold line: what the engine is holding in
 * memory, and the button that hands it back.
 */
import { Loader2, MemoryStick } from 'lucide-react';
import type { useI18n } from '../../../i18n/useI18n';
import { memChipStyle, releaseBtnStyle } from './LocalEnginePanel.styles';

type T = ReturnType<typeof useI18n>['t'];

/** What the engine is holding in memory, and the way to hand it back. */
export default function LocalEngineMemoryChip({ memory, release, releasing, t }: {
  memory: { running: boolean; loaded: boolean | null; residentMb: number | null };
  release: () => Promise<void>;
  releasing: boolean;
  t: T;
}) {
  return (
    <>
      <span style={memChipStyle} title={t('imageStudio.localInMemoryHint')}>
        <MemoryStick size={11} />
        {memory.loaded === null
          ? '—'
          : memory.residentMb === null
            // Unreadable is said as itself. A zero here would be a figure nobody
            // measured, on the one control whose whole job is to justify itself.
            ? t('imageStudio.localInMemory')
            : `${(memory.residentMb / 1024).toFixed(1)} GB`}
      </span>
      <button
        onClick={() => { void release(); }}
        disabled={releasing}
        style={{ ...releaseBtnStyle, opacity: releasing ? 0.5 : 1 }}
      >
        {releasing ? <Loader2 size={11} className="mnemo-spin" /> : null}
        {t('imageStudio.localRelease')}
      </button>
    </>
  );
}
