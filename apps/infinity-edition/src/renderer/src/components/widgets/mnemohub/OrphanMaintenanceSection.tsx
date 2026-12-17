// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrphanMaintenanceSection — governed cleanup of dead-weight plugin folders.
 *
 * The userData plugins folder can hold directories with NO mnemo-plugin.json at
 * their root — e.g. a whole-repo snapshot a pre-guard install copied in. The app
 * silently skips them at discovery, so they linger as dead weight. This surfaces
 * them and lets the human purge them; nothing with a valid manifest is ever
 * touched, and every removal is logged main-side (governance: the human governs).
 *
 * @module widgets/mnemohub/OrphanMaintenanceSection
 */
import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { HubDialog } from './HubDialog';

interface Orphan {
  name: string;
  absolutePath: string;
  sizeBytes: number;
}

const cardStyle: CSSProperties = {
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
  borderRadius: '8px', padding: '10px 12px', display: 'flex', alignItems: 'center', gap: '10px',
};

/** Bytes → a short "N.N MB" figure (advisory only). */
function formatMb(bytes: number): string {
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

export function OrphanMaintenanceSection() {
  const { t } = useI18n();
  const [orphans, setOrphans] = useState<Orphan[] | null>(null); // null = loading
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const refresh = useCallback(async (alive?: () => boolean) => {
    try {
      const res = await window.mnemo.plugins.listOrphans();
      if (alive && !alive()) return;
      if (res.success) {
        setOrphans(res.data ?? []);
        setLoadError(null);
      } else {
        setLoadError(res.error ?? 'unknown');
      }
    } catch (err) {
      if (alive && !alive()) return;
      setLoadError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    let alive = true;
    void refresh(() => alive);
    return () => { alive = false; };
  }, [refresh]);

  const purgeAll = async () => {
    setConfirming(false);
    setActionError(null);
    setBusy(true);
    try {
      const res = await window.mnemo.plugins.purgeOrphans();
      if (!res.success) {
        setActionError(`${t('hub.maintenance.purgeError')} ${res.error ?? 'unknown'}`);
      } else if (res.data && res.data.errors.length > 0) {
        setActionError(`${t('hub.maintenance.purgeError')} ${res.data.errors.map(e => `${e.name} (${e.error})`).join(', ')}`);
      }
      await refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const totalBytes = (orphans ?? []).reduce((sum, o) => sum + o.sizeBytes, 0);

  return (
    <div style={{ marginTop: '22px' }}>
      <div style={{ fontSize: '0.82rem', fontWeight: 500, color: 'var(--text-primary)', marginBottom: '4px' }}>
        🧹 {t('hub.maintenance.title')}
      </div>
      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginBottom: '10px', lineHeight: 1.5 }}>
        {t('hub.maintenance.hint')}
      </div>

      {actionError && (
        <div style={{ padding: '8px 14px', marginBottom: '10px', background: 'color-mix(in srgb, var(--hub-red) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--hub-red) 25%, transparent)', borderRadius: '6px', color: 'var(--hub-red)', fontSize: '0.76rem', lineHeight: 1.5 }}>
          ⚠️ {actionError}
        </div>
      )}

      {orphans === null && !loadError && (
        <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', padding: '8px 2px' }}>{t('hub.maintenance.loading')}</div>
      )}

      {loadError && (
        <div style={{ padding: '8px 14px', marginBottom: '10px', background: 'color-mix(in srgb, var(--hub-red) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--hub-red) 25%, transparent)', borderRadius: '6px', color: 'var(--hub-red)', fontSize: '0.76rem' }}>
          ⚠️ {t('hub.maintenance.loadError')} {loadError}
          <button onClick={() => { setLoadError(null); setOrphans(null); void refresh(); }} className="hub-action-btn" style={{ marginLeft: '10px', background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)', borderRadius: '6px', padding: '2px 10px', fontSize: '0.72rem', cursor: 'pointer', outline: 'none' }}>
            {t('hub.maintenance.retry')}
          </button>
        </div>
      )}

      {orphans !== null && !loadError && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {orphans.length === 0 && (
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', padding: '4px 2px' }}>{t('hub.maintenance.clean')}</div>
          )}
          {orphans.map((o) => (
            <div key={o.absolutePath} style={{ ...cardStyle }}>
              <span style={{ fontSize: '1rem', flexShrink: 0 }}>📦</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: '0.78rem', fontWeight: 500, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={o.absolutePath}>
                  {o.name}
                </span>
                <span style={{ display: 'block', fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                  {formatMb(o.sizeBytes)} · {t('hub.maintenance.noManifest')}
                </span>
              </span>
            </div>
          ))}
          {orphans.length > 0 && (
            <div>
              <button
                onClick={() => setConfirming(true)}
                disabled={busy}
                className="hub-action-btn"
                style={{ background: 'var(--accent-danger-bg)', border: '1px solid var(--accent-danger-text)', color: 'var(--accent-danger-text)', borderRadius: '999px', padding: '7px 16px', fontSize: '0.78rem', fontWeight: 500, cursor: busy ? 'default' : 'pointer', outline: 'none', opacity: busy ? 0.6 : 1 }}
              >
                {t('hub.maintenance.purgeAll')} · {orphans.length} · {formatMb(totalBytes)}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Removing dead weight is destructive — the human confirms first. Clicking
          outside cancels: a stray click must never delete folders. These dirs have
          no valid manifest, so nothing the app uses is affected. */}
      {confirming && (
        <HubDialog
          label={t('hub.maintenance.confirm.title')}
          onCancel={() => setConfirming(false)}
          dismissOnBackdrop
          layer="fixed"
          zIndex={50}
          panelStyle={{ maxWidth: '380px', borderRadius: '12px', padding: '16px', gap: '10px' }}
        >
            <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
              {t('hub.maintenance.confirm.title')}
            </div>
            <div style={{ fontSize: '11px', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
              {(orphans ?? []).length} {t('hub.maintenance.confirm.body')} {formatMb(totalBytes)}
            </div>
            <div style={{ fontSize: '10px', lineHeight: 1.5, color: 'var(--text-muted)' }}>
              {t('hub.maintenance.confirm.hint')}
            </div>
            <div style={{ display: 'flex', gap: '8px', marginTop: '4px', flexWrap: 'wrap' }}>
              <button
                onClick={() => void purgeAll()}
                style={{
                  flex: 1, minWidth: '120px', padding: '7px 10px', borderRadius: '8px',
                  background: 'var(--accent-danger-bg)', border: '1px solid var(--accent-danger-text)',
                  color: 'var(--accent-danger-text)', fontSize: '11px', cursor: 'pointer',
                }}
              >
                {t('hub.maintenance.confirm.confirm')}
              </button>
              <button
                onClick={() => setConfirming(false)}
                style={{
                  padding: '7px 10px', borderRadius: '8px', background: 'transparent',
                  border: 'none', color: 'var(--text-muted)', fontSize: '11px', cursor: 'pointer',
                }}
              >
                {t('hub.maintenance.confirm.cancel')}
              </button>
            </div>
        </HubDialog>
      )}
    </div>
  );
}
