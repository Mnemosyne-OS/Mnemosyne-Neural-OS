// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SdkAppsSection — the apps registered on the SDK door (:7799), and the button
 * that takes one's access back.
 *
 * Same reasoning as {@link LanAccessSection}: a permission that can be given
 * and never found again is not a permission, it is a one-way door. An agent
 * registers itself, gets a 24h token and keeps it across restarts — until now
 * there was nowhere in the app to see that, let alone undo it.
 *
 * 🎭 Three outcomes, three sentences, because folding them loses the one that
 * matters:
 *   - revoked AND consent withdrawn → it is out, and it will be asked for
 *     again next time it connects;
 *   - revoked but consent NOT withdrawn → the connections are closed and it
 *     WILL come back. That is not a failure and must not be printed as a
 *     success either;
 *   - the list could not be read → "I could not look", never "no app is
 *     connected". Telling someone their door is shut while it is open is the
 *     failure this whole section exists to prevent.
 */
import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';

type AppRow = {
  id: string;
  name: string;
  version: string;
  scopes: string[];
  connections: number;
  firstParty: boolean;
};

type Outcome = { id: string; kind: 'gone' | 'returning' | 'nothing' };

export default function SdkAppsSection(): JSX.Element {
  const { t } = useI18n();
  const [apps, setApps] = useState<AppRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const load = useCallback(async (): Promise<void> => {
    const res = await window.mnemo.sdkApps.list();
    if (!res.success) {
      // 🚨 An unreadable list is NOT an empty one.
      setError(res.error ?? 'LOAD_FAILED');
      return;
    }
    setError(null);
    setApps(res.data ?? []);
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        await load();
      } catch (err) {
        if (alive) setError(String(err));
      }
    })();
    return () => { alive = false; };
  }, [load]);

  const revoke = async (id: string): Promise<void> => {
    setBusy(id);
    setOutcome(null);
    try {
      const res = await window.mnemo.sdkApps.revoke(id);
      if (!res.success || !res.data) {
        setError(res.error ?? 'REVOKE_FAILED');
        return;
      }
      setError(null);
      const { revoked, consentWithdrawn } = res.data;
      setOutcome({ id, kind: !revoked ? 'nothing' : consentWithdrawn ? 'gone' : 'returning' });
      await load();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }} data-testid="sdk-apps">
      <p style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
        {t('sdkApps.hint')}
      </p>

      {error && (
        <div data-testid="sdk-apps-error" style={{
          padding: '10px 12px', borderRadius: '8px',
          background: 'var(--accent-danger-bg, rgba(255,68,68,0.08))', border: '1px solid var(--accent-danger-border, rgba(255,68,68,0.25))',
          color: 'var(--accent-danger-text, #ff6b6b)', fontSize: '11px',
        }}>
          {t('sdkApps.error')} {error}
        </div>
      )}

      {apps === null && !error && (
        <p style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('sdkApps.loading')}</p>
      )}

      {outcome && (
        <div data-testid={`sdk-apps-outcome-${outcome.kind}`} style={{
          padding: '10px 12px', borderRadius: '8px',
          background: outcome.kind === 'gone' ? 'var(--bg-surface)' : 'rgba(255,176,32,0.08)',
          border: `1px solid ${outcome.kind === 'gone' ? 'var(--border-subtle)' : 'rgba(255,176,32,0.3)'}`,
          fontSize: '11px', lineHeight: 1.5,
          color: outcome.kind === 'gone' ? 'var(--text-secondary)' : 'var(--text-primary)',
        }}>
          {t(`sdkApps.outcome.${outcome.kind}`, { app: outcome.id })}
        </div>
      )}

      {apps !== null && apps.length === 0 && !error && (
        <div data-testid="sdk-apps-empty" style={{
          padding: '12px 14px', borderRadius: '8px',
          background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
          fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.5,
        }}>
          {t('sdkApps.empty')}
        </div>
      )}

      {(apps ?? []).map(app => (
        <div key={app.id} data-testid={`sdk-app-${app.id}`} style={{
          display: 'flex', flexDirection: 'column', gap: '6px',
          padding: '12px 14px', borderRadius: '8px',
          background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
        }}>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '12px' }}>
            <div style={{ minWidth: 0 }}>
              <p style={{ fontSize: '12px', color: 'var(--text-primary)' }}>
                {app.name} <span style={{ color: 'var(--text-muted)' }}>v{app.version}</span>
              </p>
              <code style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>{app.id}</code>
            </div>
            <button
              onClick={() => void revoke(app.id)}
              disabled={busy !== null}
              aria-label={`${t('sdkApps.revoke')} ${app.id}`}
              style={{
                flexShrink: 0,
                padding: '4px 10px', borderRadius: '6px', fontSize: '11px',
                cursor: busy ? 'default' : 'pointer',
                background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              {busy === app.id ? t('sdkApps.revoking') : t('sdkApps.revoke')}
            </button>
          </div>

          {/* 🎭 The connection count is MEASURED, and zero is printed as its own
              sentence rather than as "0": an app with a live token and no open
              socket is the access hardest to notice, so it says so in words. */}
          <p style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
            {app.connections > 0
              ? t('sdkApps.connections', { n: String(app.connections) })
              : t('sdkApps.noConnection')}
            {app.firstParty ? ` · ${t('sdkApps.firstParty')}` : ''}
          </p>

          {app.scopes.length > 0 && (
            <code style={{ fontSize: '10.5px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
              {app.scopes.join(' · ')}
            </code>
          )}
        </div>
      ))}
    </div>
  );
}
