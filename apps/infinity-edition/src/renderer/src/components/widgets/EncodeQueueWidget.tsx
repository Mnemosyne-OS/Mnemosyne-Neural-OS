// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EncodeQueueWidget — the encoding queue in its own board window (doc 196 §20):
 * the copy being made, the time left, the ones waiting and finished, without
 * opening the review window. The same panel as the review window's Encoding
 * tab.
 *
 * @module widgets/EncodeQueueWidget
 */
import WidgetShell, { type WidgetShellProps } from './WidgetShell';
import { useI18n } from '../../i18n/useI18n';
import { EncodeQueuePanel } from './review/EncodeQueuePanel';
import './review/review.css';

type Props = Omit<WidgetShellProps, 'title' | 'icon' | 'children'>;

/** The Encoding window of the board. */
export default function EncodeQueueWidget(props: Props) {
  const { t, lang } = useI18n();
  return (
    <WidgetShell {...props} icon="⏳" title={t('review.queue.label').toUpperCase()} initW={560} initH={620} minW={360} minH={320}>
      <div className="rv-root">
        <EncodeQueuePanel t={t} lang={lang} />
      </div>
    </WidgetShell>
  );
}
