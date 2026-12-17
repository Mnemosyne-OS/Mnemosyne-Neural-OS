// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ClioMomentChips — « 🕰 1780 in MnemoClio » under an answer that read a moment of history
 * MnemoClio poured (doc 137 §5sedecies, lot E: "ask Mnemosyne about a period and the map centres
 * on it").
 *
 * Decided from the sources SHOWN, never the prose (the law notice's rule, doc 134). A press opens
 * MnemoClio through the cockpit's "opened by" path: the cartridge reads the intent at start, or
 * hears it when it is already open, and brings that country and that year under its cursor. A
 * launch that fails is SAID (a chip that does nothing reads as broken).
 */
import { useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { launchAppById } from '../launchApp';
import { markCardOpened } from '../../canvas/cockpit/cockpitBridge';
import { CLIO_ID, clioMomentsOf } from '../../../lib/clioLinks';
import { withDeadlineCode } from '../../../lib/ipcTimeout';

/** Rule 9: a launcher that never answers ends in a sentence, not in a press with no effect. */
const LAUNCH_DEADLINE_MS = 15_000;

export default function ClioMomentChips({ sources }: { sources: ReadonlyArray<{ sourceRef?: string }> }) {
  const { t } = useI18n();
  const [failed, setFailed] = useState<string | null>(null);
  const moments = clioMomentsOf(sources);
  if (!moments.length) return null;
  const open = (intent: string) => {
    setFailed(null);
    markCardOpened(CLIO_ID, intent);
    void withDeadlineCode(launchAppById(CLIO_ID), 'LAUNCH_TIMEOUT', LAUNCH_DEADLINE_MS).then(
      (r) => { if (!r.success) setFailed(r.error === 'NOT_INSTALLED' ? t('chat.clioMissing') : t('chat.clioFailed', { why: r.detail ?? r.error ?? '' })); },
      (e: unknown) => setFailed(t('chat.clioFailed', { why: e instanceof Error ? e.message : String(e) })),
    );
  };
  return (
    <div data-testid="clio-moments" style={{ marginTop: 6, display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
      {moments.map((m) => (
        <button key={m.intent} type="button" onClick={() => open(m.intent)} title={t('chat.clioHint')}
          style={{
            fontSize: 11, padding: '3px 9px', borderRadius: 999, cursor: 'pointer',
            border: '1px solid var(--border-subtle)', background: 'transparent', color: 'var(--text-secondary)',
          }}>
          🕰 {t('chat.clioOpen', { year: m.year < 0 ? t('chat.clioBc', { y: -m.year }) : String(m.year) })}
        </button>
      ))}
      {failed && <span role="alert" style={{ fontSize: 10.5, color: 'var(--status-error, var(--text-muted))' }}>{failed}</span>}
    </div>
  );
}
