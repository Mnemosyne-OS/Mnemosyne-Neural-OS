// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EgressPanel — what the app sent over the network, beside what it logged
 * (doc 284 §3.2, §12.4).
 *
 * The « Network » panel of the Journaux: the live map on top (this machine,
 * the hosts it reached, a light when a request leaves), the internet cut in
 * its header, then the same journal view as Settings › Governance ›
 * Diagnostic port, all fed by the same read. Shown on request only
 * (towerView's `ON_REQUEST`): a window that never asked for it reads nothing,
 * and it reads only while it is mounted, every {@link LIVE_REFRESH_MS} while
 * the document is visible.
 *
 * It is not a source of the log journal: its lines come from `egress.jsonl`,
 * which the rail and the other panels do not count.
 *
 * @module components/widgets/dev/logTower/EgressPanel
 */
import { useEgressJournal } from '../../../../hooks/useEgressJournal';
import EgressJournalView from '../../../egress/EgressJournalView';
import EgressLiveMap from '../../../egress/EgressLiveMap';
import InternetCutSwitch from '../../../shell/InternetCutSwitch';
import type { Translate } from './towerTypes';

/** How often the panel reads the journal again: a request shows on the map within this delay. */
export const LIVE_REFRESH_MS = 3_000;

export default function EgressPanel({ t }: { t: Translate }) {
  const journal = useEgressJournal(true, LIVE_REFRESH_MS);
  return (
    <section className="lt-panel" data-panel="egress" data-wide aria-label={t('devLogs.panel.egress')}>
      <header className="lt-panel-head">
        <span className="lt-panel-title">{t('devLogs.panel.egress')}</span>
        <InternetCutSwitch />
      </header>
      <div className="lt-panel-body lt-egress">
        <EgressLiveMap journal={journal} />
        <EgressJournalView journal={journal} />
      </div>
    </section>
  );
}
