// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EgressPortBadge — the diagnostic port, in sight while it is open (doc 284
 * §3.2, lot 5).
 *
 * In the title bar, beside the Guard. Nothing while the port is closed or still
 * loading. Unreadable: a quiet icon that says so, since the port may be open.
 * Open:
 * a lit pill saying agents can read the network journal, and one click on it
 * closes the port. Reopening is done in Settings › Governance › Diagnostic port, never
 * from here and never by an agent.
 *
 * @module components/shell/EgressPortBadge
 */
import { useState } from 'react';
import { Radio } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { useEgressPort } from '../../hooks/useEgressPort';

/** @param compact Icons mode (titleBarMode): the icon only, the sentence in the tooltip. */
export default function EgressPortBadge({ compact = false }: { compact?: boolean } = {}) {
  const { t } = useI18n();
  const { reading, set } = useEgressPort();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (reading.kind === 'error') {
    const why = `${t('egressPort.error')} ${reading.error}`;
    return (
      <span
        data-testid="egress-port-badge-error"
        title={why}
        aria-label={why}
        style={{
          display: 'flex', alignItems: 'center', height: '22px', padding: '0 6px',
          color: 'var(--text-muted)', WebkitAppRegion: 'no-drag',
        } as React.CSSProperties}
      >
        <Radio size={12} aria-hidden />
      </span>
    );
  }
  if (reading.kind !== 'read' || !reading.state.enabled) return null;

  const close = async (): Promise<void> => {
    setBusy(true);
    const err = await set(false);
    if (err) console.warn('[egress badge] the port could not be closed:', err);
    setError(err);
    setBusy(false);
  };

  const tooltip = error ? `${t('egressPort.error')} ${error}` : t('egressPort.badgeTooltip');

  return (
    <button
      type="button"
      data-testid="egress-port-badge"
      onClick={() => { void close(); }}
      disabled={busy}
      title={tooltip}
      aria-label={tooltip}
      style={{
        display: 'flex', alignItems: 'center', gap: '6px',
        height: '22px', padding: compact ? '0 6px' : '0 10px', borderRadius: '11px',
        fontSize: '11px', cursor: busy ? 'default' : 'pointer',
        background: 'var(--accent-warning-bg, var(--bg-surface))',
        border: '1px solid var(--accent-warning-border, var(--border-subtle))',
        color: 'var(--accent-warning-text, var(--text-primary))',
        WebkitAppRegion: 'no-drag',
      } as React.CSSProperties}
    >
      <Radio size={12} aria-hidden />
      {!compact && <span>{t('egressPort.badge')}</span>}
    </button>
  );
}
