// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EgressDiagnosticCards — the Diagnostic port tab of Settings › Governance
 * (doc 284): the switch that opens the journal to agents and who read through
 * it, the strict mode and the content inspection, the journal itself, and the
 * ports the app listens on.
 *
 * One read of `egress:read` feeds the journal, the listening ports and the
 * reads: the three never show three different moments.
 *
 * @module components/settings/pages/EgressDiagnosticCards
 */
import { useI18n } from '../../../i18n/useI18n';
import { useEgressJournal } from '../../../hooks/useEgressJournal';
import { SettingsCard } from '../SettingsCard';
import EgressJournalView from '../../egress/EgressJournalView';
import { EgressListeningList, EgressReadsList } from '../../egress/EgressSideLists';
import EgressPortSection from './EgressPortSection';
import EgressModesSection from './EgressModesSection';

/** `active` false reads nothing: the tab is not on screen. */
export default function EgressDiagnosticCards({ active }: { active: boolean }): JSX.Element {
  const { t } = useI18n();
  const journal = useEgressJournal(active);
  const data = journal.state.kind === 'ready' ? journal.state.data : null;

  return (
    <>
      <SettingsCard title={t('egressPort.title')}>
        <EgressPortSection />
        {data && (
          <div style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{t('egressPort.reads.title')}</span>
            <EgressReadsList agentReads={data.agentReads} />
          </div>
        )}
      </SettingsCard>

      <SettingsCard title={t('egressPort.modesTitle')}>
        {/* A mode that changes what is refused or kept changes what the journal shows: read it again. */}
        <EgressModesSection onChanged={journal.refresh} />
      </SettingsCard>

      <SettingsCard wide title={t('egressPort.journal.title')}>
        <EgressJournalView journal={journal} />
      </SettingsCard>

      {data && (
        <SettingsCard title={t('egressPort.listen.title')}>
          <EgressListeningList listening={data.listening} />
        </SettingsCard>
      )}
    </>
  );
}
