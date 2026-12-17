// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EgressPortSection — the person's switch of the diagnostic port (doc 284 lot 5).
 *
 * The journal of what the app sends always runs and stays on this machine.
 * This switch opens it to the agents of the person's IDE, through the
 * Mnemosyne MCP server, read only. Off by default: an IDE wired to a cloud
 * model sends what it reads to that cloud. Here only, never from an agent.
 *
 * @module components/settings/pages/EgressPortSection
 */
import { useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { useEgressPort } from '../../../hooks/useEgressPort';
import EgressError from '../../egress/EgressError';

/** Settings › Governance › Diagnostic port: the person's switch for the diagnostic port, with its three states. */
export default function EgressPortSection(): JSX.Element {
  const { t } = useI18n();
  const { reading, set } = useEgressPort();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const flip = async (enabled: boolean): Promise<void> => {
    setBusy(true);
    const err = await set(enabled);
    setError(err);
    setBusy(false);
  };

  const enabled = reading.kind === 'read' && reading.state.enabled;
  const since = reading.kind === 'read' && reading.state.changedAt ? new Date(reading.state.changedAt).toLocaleString() : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }} data-testid="egress-port">
      <p style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
        {t('egressPort.hint')}
      </p>

      {reading.kind === 'loading' && (
        <p style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('egressPort.loading')}</p>
      )}

      {(reading.kind === 'error' || error) && (
        <EgressError
          sentence={t('egressPort.error')}
          code={error ?? (reading.kind === 'error' ? reading.error : '')}
          testId="egress-port-error"
        />
      )}

      {reading.kind === 'read' && (
        <label style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px',
          padding: '10px 14px', borderRadius: '8px',
          background: 'var(--bg-surface)', border: `1px solid ${enabled ? 'var(--accent-warning-border, var(--border-subtle))' : 'var(--border-subtle)'}`,
          cursor: busy ? 'default' : 'pointer',
        }}>
          <span style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
            <span style={{ fontSize: '12px', color: 'var(--text-primary)' }}>{t('egressPort.toggle')}</span>
            <span data-testid="egress-port-state" style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
              {enabled ? (since ? t('egressPort.openSince', { when: since }) : t('egressPort.open')) : t('egressPort.closed')}
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            aria-checked={enabled}
            checked={enabled}
            disabled={busy}
            onChange={(e) => { void flip(e.target.checked); }}
            data-testid="egress-port-switch"
          />
        </label>
      )}
    </div>
  );
}
