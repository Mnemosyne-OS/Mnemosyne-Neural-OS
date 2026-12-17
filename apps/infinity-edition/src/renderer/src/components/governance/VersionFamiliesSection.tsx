// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VersionFamiliesSection — the version families of doc 261, shown and correctable.
 *
 * The detector links an older file to the newest version of the same document by
 * name (v2 → v3, edition 2025 → 2026, draft → signed), and answers step the older
 * one aside. Tony's decision (2026-11-26): it applies on its own, and the desktop
 * SHOWS it, with a way to say « not a version ». A link broken here stays broken
 * (a human ruling the detector never writes over) and can be linked again.
 *
 * Reads rulings only (cheap): it loads on mount. Handles loading / error / data.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/useI18n';

type Family = { vaultId: string; vaultName: string; newest: string; older: string[]; broken: string[] };

/** CLAUDE rule 9: no IPC call waits forever. */
const IPC_TIMEOUT_MS = 15_000;

function withTimeout<T>(p: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`no answer after ${IPC_TIMEOUT_MS / 1000} s`)), IPC_TIMEOUT_MS); });
  return Promise.race([p, late]).finally(() => { if (timer) clearTimeout(timer); });
}

/** File name, then its folder, so two versions read apart at a glance. */
function splitPath(p: string): { name: string; folder: string } {
  const parts = p.split(/[\\/]/);
  const name = parts.pop() ?? p;
  return { name, folder: parts.slice(-2).join('/') };
}

const rowStyle: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 10, padding: '5px 0' };
const btnStyle = (busy: boolean): React.CSSProperties => ({
  flexShrink: 0, padding: '4px 10px', borderRadius: 6, fontSize: 12,
  cursor: busy ? 'default' : 'pointer', opacity: busy ? 0.6 : 1,
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
});

function FileLine({ path, label, tone }: { path: string; label: string; tone: 'newest' | 'older' | 'broken' }) {
  const { name, folder } = splitPath(path);
  const color = tone === 'newest' ? 'var(--text-primary)' : 'var(--text-secondary)';
  return (
    <div style={{ minWidth: 0, flex: 1 }} title={path}>
      <div style={{ fontSize: 13, color, fontWeight: tone === 'newest' ? 600 : 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</div>
      <div style={{ fontSize: 11, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label} · {folder}</div>
    </div>
  );
}

export default function VersionFamiliesSection() {
  const { t } = useI18n();
  // Re-armed on every mount (aliveRefDrift.test.ts): React may run the cleanup on a
  // hidden subtree and re-run the effect when it shows it again.
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const [families, setFamilies] = useState<Family[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyPath, setBusyPath] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await withTimeout(window.mnemo.governance.getVersionFamilies());
      if (!alive.current) return;
      if (!res.success) { setError(res.error ?? '?'); return; }
      setFamilies(res.data?.families ?? []);
    } catch (err) {
      if (alive.current) setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const setLink = useCallback(async (vaultId: string, filePath: string, linked: boolean) => {
    setBusyPath(filePath);
    setActionError(null);
    try {
      const res = await withTimeout(window.mnemo.governance.setVersionLink(vaultId, filePath, linked));
      if (!alive.current) return;
      if (!res.success) setActionError(t('governance.versions.actionFailed', { error: res.error ?? '?' }));
      await load();
    } catch (err) {
      if (alive.current) setActionError(t('governance.versions.actionFailed', { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      if (alive.current) setBusyPath(null);
    }
  }, [load, t]);

  return (
    <section data-testid="version-families">
      <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 8 }}>
        {t('governance.versions.title')}
      </div>
      {error !== null ? (
        <div role="alert" style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, color: 'var(--accent-error-text)' }}>
          <span>{t('governance.versions.error', { error })}</span>
          <button type="button" style={btnStyle(false)} onClick={() => void load()}>{t('governance.versions.retry')}</button>
        </div>
      ) : families === null ? (
        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('governance.versions.loading')}</div>
      ) : families.length === 0 ? (
        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('governance.versions.empty')}</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {actionError && <div role="alert" style={{ fontSize: 12, color: 'var(--accent-error-text)' }}>{actionError}</div>}
          {families.map(f => (
            <div key={`${f.vaultId}:${f.newest}`} style={{ padding: '8px 12px', borderRadius: 8, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 2 }}>{f.vaultName}</div>
              <div style={rowStyle}><FileLine path={f.newest} label={t('governance.versions.newest')} tone="newest" /></div>
              {f.older.map(p => (
                <div key={p} style={rowStyle}>
                  <FileLine path={p} label={t('governance.versions.older')} tone="older" />
                  <button type="button" style={btnStyle(busyPath === p)} disabled={busyPath !== null}
                    onClick={() => void setLink(f.vaultId, p, false)}>{t('governance.versions.break')}</button>
                </div>
              ))}
              {f.broken.map(p => (
                <div key={p} style={rowStyle}>
                  <FileLine path={p} label={t('governance.versions.broken')} tone="broken" />
                  <button type="button" style={btnStyle(busyPath === p)} disabled={busyPath !== null}
                    onClick={() => void setLink(f.vaultId, p, true)}>{t('governance.versions.restore')}</button>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
