// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EgressModesSection — the two modes of the diagnostic port the person turns
 * on from Settings (doc 284 lot 7 and §3.2).
 *
 * Strict mode: a request is refused when its first host has no declared
 * reason, is not on the local network and is not an address chosen in the
 * app. Off by default, shown to everyone.
 *
 * Content inspection: for a duration, the contents the app itself sends are
 * kept on this machine so the person can read them next to their journal
 * line. It starts only with the box ticked, and that agreement is asked again
 * in every session: main keeps the mode in memory, never on disk.
 *
 * Here only, never from an agent: main refuses a cartridge's frame on
 * `egress:setModes`, and no SDK method reaches it.
 *
 * @module components/settings/pages/EgressModesSection
 */
import { useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { useEgressModes } from '../../../hooks/useEgressModes';
import { totalBytes } from '../../../lib/diagnosticsFormat';
import EgressError from '../../egress/EgressError';
import '../../egress/egress.css';

const DURATIONS = [15, 60, 240] as const;
type Duration = (typeof DURATIONS)[number];

/** Settings › Governance › Diagnostic port: the strict mode and the content inspection, each with its three states. */
export default function EgressModesSection({ onChanged }: { onChanged?: () => void }): JSX.Element {
  const { t } = useI18n();
  const { reading, set } = useEgressModes();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duration, setDuration] = useState<Duration>(15);
  const [agreed, setAgreed] = useState(false);

  const change = async (req: Parameters<typeof set>[0]): Promise<void> => {
    setBusy(true);
    const err = await set(req);
    setError(err);
    setBusy(false);
    if (!err) { setAgreed(false); onChanged?.(); }
  };

  if (reading.kind === 'loading') {
    return <p style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('egressPort.loading')}</p>;
  }
  if (reading.kind === 'error') {
    return <EgressError sentence={t('egressPort.error')} code={reading.error} testId="egress-modes-error" />;
  }

  const { strict, inspection } = reading.modes;
  const strictSince = strict.enabled && strict.changedAt ? new Date(strict.changedAt).toLocaleString() : null;
  const until = inspection.until ? new Date(inspection.until).toLocaleTimeString() : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }} data-testid="egress-modes">
      {error && <EgressError sentence={t('egressPort.error')} code={error} testId="egress-modes-error" />}

      <label className="ej-mode" data-on={strict.enabled || undefined} style={{ cursor: busy ? 'default' : 'pointer' }}>
        <span className="ej-mode-text">
          <span className="ej-mode-name">{t('egressPort.strict.toggle')}</span>
          <span className="ej-mode-state" data-testid="egress-strict-state">
            {strict.unreadable
              ? t('egressPort.strict.unreadable')
              : strict.enabled
                ? (strictSince ? t('egressPort.strict.onSince', { when: strictSince }) : t('egressPort.strict.on'))
                : t('egressPort.strict.rule')}
          </span>
        </span>
        <input
          type="checkbox" role="switch" aria-checked={strict.enabled} checked={strict.enabled} disabled={busy}
          onChange={(e) => { void change({ strict: e.target.checked }); }}
          data-testid="egress-strict-switch"
        />
      </label>

      <div className="ej-mode" data-on={inspection.active || undefined}>
        <span className="ej-mode-text">
          <span className="ej-mode-name">{t('egressPort.inspect.title')}</span>
          <span className="ej-mode-state" data-testid="egress-inspect-state">
            {inspection.active && until
              ? [
                t('egressPort.inspect.until', { time: until }),
                t('egressPort.inspect.kept', { n: inspection.kept, size: totalBytes(inspection.keptBytes) }),
                inspection.withheld > 0 ? t('egressPort.inspect.withheld', { n: inspection.withheld }) : null,
                inspection.tooLarge > 0 ? t('egressPort.inspect.tooLarge', { n: inspection.tooLarge }) : null,
              ].filter(Boolean).join(' · ')
              : t('egressPort.inspect.scope')}
          </span>
        </span>
        {inspection.active ? (
          <span className="ej-mode-controls">
            <button type="button" className="ej-btn" disabled={busy} onClick={() => { void change({ inspect: null }); }} data-testid="egress-inspect-stop">
              {t('egressPort.inspect.stop')}
            </button>
          </span>
        ) : (
          <span className="ej-mode-controls">
            <span className="ej-seg" role="group" aria-label={t('egressPort.inspect.duration')}>
              {DURATIONS.map((d) => (
                <button
                  key={d} type="button" className="ej-chip" data-chosen={duration === d || undefined} aria-pressed={duration === d}
                  onClick={() => setDuration(d)} data-testid={`egress-inspect-${d}`}
                >
                  {t(`egressPort.inspect.min_${d}`)}
                </button>
              ))}
            </span>
            <button
              type="button" className="ej-btn" data-primary disabled={busy || !agreed}
              onClick={() => { void change({ inspect: { minutes: duration, consent: true } }); }}
              data-testid="egress-inspect-start"
            >
              {t('egressPort.inspect.start')}
            </button>
            <label className="ej-consent">
              <input type="checkbox" checked={agreed} disabled={busy} onChange={(e) => setAgreed(e.target.checked)} data-testid="egress-inspect-consent" />
              {t('egressPort.inspect.consent')}
            </label>
          </span>
        )}
      </div>
    </div>
  );
}
