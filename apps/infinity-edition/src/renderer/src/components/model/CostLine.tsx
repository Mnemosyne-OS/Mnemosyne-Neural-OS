// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CostLine — the measured cost of a model call, as one line (doc 154 lots 7-8).
 *
 * 🎭 A journal that could not be read says so; a call with no price says « no
 * price », never 0; a sum with an unpriced call is a floor; calls in the window
 * that were not ours are counted next to it.
 *
 * @module model/CostLine
 */
import { useI18n } from '../../i18n/useI18n';
import type { MeasuredCost } from '../widgets/recorder/summaryPlan';

/** One line, under the answer it priced. */
export default function CostLine({ cost, testId }: { cost: MeasuredCost | 'unread'; testId: string }) {
  const { t } = useI18n();
  return (
    <span data-testid={testId} style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
      {cost === 'unread'
        ? t('summary.costUnknown')
        : cost.usd === null
          ? t('summary.costNone', { calls: String(cost.calls) })
          : t(cost.floor ? 'summary.costFloor' : 'summary.costExact', { calls: String(cost.calls), usd: cost.usd.toFixed(4) })}
      {cost !== 'unread' && cost.foreign > 0 && ` · ${t('summary.costForeign', { n: String(cost.foreign) })}`}
    </span>
  );
}
