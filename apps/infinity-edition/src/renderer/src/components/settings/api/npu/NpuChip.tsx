// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NpuChip — the small « NPU » chip on the local model row that has an Intel
 * NPU version (doc 294 §6), so the person sees which model the NPU card is
 * about. Nothing on any other row.
 *
 * @module settings/api/npu/NpuChip
 */
import type { CSSProperties } from 'react';
import { useI18n } from '../../../../i18n/useI18n';
import { NPU_TWIN_ENTRY_ID } from './npuSteps';

export default function NpuChip({ modelId, style }: { modelId: unknown; style: CSSProperties }) {
  const { t } = useI18n();
  if (modelId !== NPU_TWIN_ENTRY_ID) return null;
  return (
    <span title={t('video.npu.badge')} style={{
      ...style,
      color: 'var(--accent-info-text)', background: 'var(--accent-info-bg)',
      border: '1px solid var(--accent-info-border)',
    }}>NPU</span>
  );
}
