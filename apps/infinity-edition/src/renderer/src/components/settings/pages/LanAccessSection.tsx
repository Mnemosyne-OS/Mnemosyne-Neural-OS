// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LanAccessSection — every device on the local network an app is allowed to
 * read, and the button that takes it back (doc 94 §11.5, half A).
 *
 * The grant itself is given in a native prompt at first use, because nobody
 * knows their box's address before they need it. This is the other half, and
 * it is not optional: a permission that can be given and never found again is
 * not a permission, it is a one-way door. Everything approved shows up here,
 * named by the app that holds it, with one click to close it.
 *
 * Revocation reaches the background watch too — the grant is re-read on every
 * pass rather than cached at registration, so a device stops being polled from
 * the next tick.
 */
import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';

type Grants = Record<string, string[]>;

export default function LanAccessSection(): JSX.Element {
  const { t } = useI18n();
  const [grants, setGrants] = useState<Grants | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async (): Promise<Grants | null> => {
    const res = await window.mnemo.lan.grants();
    if (!res.success) {
      // An unreadable list is NOT an empty one. Showing "no device approved"
      // when we simply could not look would tell someone their network is
      // closed while it is open.
      setError(res.error ?? 'LOAD_FAILED');
      return null;
    }
    setError(null);
    setGrants(res.data ?? {});
    return res.data ?? {};
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const data = await load();
        if (!alive || !data) return;
      } catch (err) {
        if (alive) setError(String(err));
      }
    })();
    return () => { alive = false; };
  }, [load]);

  const revoke = async (cartridgeId: string, hostKey: string): Promise<void> => {
    setBusy(`${cartridgeId} ${hostKey}`);
    try {
      const res = await window.mnemo.lan.revoke({ cartridgeId, hostKey });
      if (!res.success) setError(res.error ?? 'REVOKE_FAILED');
      else { setError(null); setGrants(res.data ?? {}); }
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(null);
    }
  };

  const entries = Object.entries(grants ?? {}).filter(([, hosts]) => hosts.length > 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }} data-testid="lan-access">
      <p style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
        {t('lanAccess.hint')}
      </p>

      {error && (
        <div style={{
          padding: '10px 12px', borderRadius: '8px',
          background: 'var(--accent-danger-bg, rgba(255,68,68,0.08))', border: '1px solid var(--accent-danger-border, rgba(255,68,68,0.25))',
          color: 'var(--accent-danger-text, #ff6b6b)', fontSize: '11px',
        }}>
          {t('lanAccess.error')} {error}
        </div>
      )}

      {grants === null && !error && (
        <p style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('lanAccess.loading')}</p>
      )}

      {grants !== null && entries.length === 0 && (
        <div data-testid="lan-access-empty" style={{
          padding: '12px 14px', borderRadius: '8px',
          background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
          fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.5,
        }}>
          {t('lanAccess.empty')}
        </div>
      )}

      {entries.map(([cartridgeId, hosts]) => (
        <div key={cartridgeId} style={{
          display: 'flex', flexDirection: 'column', gap: '6px',
          padding: '12px 14px', borderRadius: '8px',
          background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
        }}>
          <p style={{ fontSize: '12px', color: 'var(--text-primary)' }}>{cartridgeId}</p>
          {hosts.map(hostKey => (
            <div key={hostKey} style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px',
            }}>
              <code style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>{hostKey}</code>
              <button
                onClick={() => void revoke(cartridgeId, hostKey)}
                disabled={busy !== null}
                aria-label={`${t('lanAccess.revoke')} ${hostKey}`}
                style={{
                  flexShrink: 0,
                  padding: '4px 10px', borderRadius: '6px', fontSize: '11px',
                  cursor: busy ? 'default' : 'pointer',
                  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                {busy === `${cartridgeId} ${hostKey}` ? t('lanAccess.revoking') : t('lanAccess.revoke')}
              </button>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
