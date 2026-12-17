// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MailKeep — « Garder dans un coffre »: ONE open mail written as a `.md`
 * (its headers, then its text) into the vault the person picks, through the
 * capture door (doc 87, `capture:toVault`): the file lands in that vault's
 * watched folder and the watcher ingests it.
 *
 * One gesture per mail, never automatic. Offered vaults are those that take
 * Markdown and whose manifest was READ; a sandbox never; a MAXIMUM vault is
 * offered and marked, never preselected — nothing is preselected (the journal's
 * rule, doc 154 lot 6).
 *
 * @module widgets/mail/MailKeep
 */
import { useEffect, useRef, useState } from 'react';
import { Archive, Loader2 } from 'lucide-react';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { toBase64Utf8 } from '../../../lib/utf8Base64';
import { glassBtn, planField } from '../../ui/planDialogStyles';

type Vault = { workspaceId: string; name: string; protection: string | null };
type Vaults = { k: 'loading' } | { k: 'error' } | { k: 'ready'; list: Vault[] };

interface Props {
  /** The Markdown to write. */
  markdown: string;
  fileName: string;
  t: (key: string, params?: Record<string, string | number>) => string;
}

/** The vault picker and the one write. */
export default function MailKeep({ markdown, fileName, t }: Props) {
  const [vaults, setVaults] = useState<Vaults>({ k: 'loading' });
  const [picked, setPicked] = useState('');
  const [busy, setBusy] = useState(false);
  const [kept, setKept] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  useEffect(() => {
    withIpcTimeout(window.mnemo.capture.destinations(), 'capture.destinations').then((res) => {
      if (!alive.current) return;
      if (!res?.success || !res.data) { console.warn('[Mail] destinations unreadable:', res?.error); setVaults({ k: 'error' }); return; }
      // 🚨 Closed on the unknown: a vault whose manifest could not be read may be a protected one.
      const list = res.data.vaults
        .filter((v) => v.manifestRead === true)
        .filter((v) => v.sandbox !== true && v.extensions.includes('.md'))
        .map((v) => ({ workspaceId: v.workspaceId, name: v.name, protection: v.protection ?? null }));
      setVaults({ k: 'ready', list });
    }).catch((err) => {
      console.warn('[Mail] destinations unreadable:', err instanceof Error ? err.message : err);
      if (alive.current) setVaults({ k: 'error' });
    });
  }, []);

  const keep = async () => {
    if (!picked || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await withIpcTimeout(window.mnemo.capture.toVault({
        workspaceId: picked,
        items: [{ bytesBase64: toBase64Utf8(markdown), suggestedName: fileName, mime: 'text/markdown' }],
      }), 'capture.toVault');
      const saved = res?.data;
      if (!res?.success || !saved || saved.saved < 1) {
        if (alive.current) setError(res?.error ?? saved?.failed?.[0]?.error ?? 'FILE_FAILED');
        return;
      }
      const name = vaults.k === 'ready' ? vaults.list.find((v) => v.workspaceId === picked)?.name ?? picked : picked;
      if (alive.current) setKept(name);
    } catch (err) {
      if (alive.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const muted = { fontSize: 11, color: 'var(--text-muted)' } as const;
  if (kept) return <span data-testid="mail-kept" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>{t('mailbox.keep.done', { vault: kept })}</span>;
  return (
    <div data-testid="mail-keep" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {vaults.k === 'loading' && <span style={muted}><Loader2 size={11} className="mnemo-spin" /> {t('mailbox.keep.loading')}</span>}
      {vaults.k === 'error' && <span role="alert" style={{ fontSize: 11, color: 'var(--accent-danger)' }}>{t('mailbox.keep.unread')}</span>}
      {vaults.k === 'ready' && vaults.list.length === 0 && <span style={muted}>{t('mailbox.keep.none')}</span>}
      {vaults.k === 'ready' && vaults.list.length > 0 && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <select aria-label={t('mailbox.keep.pick')} data-testid="mail-keep-vault" value={picked} onChange={(e) => setPicked(e.target.value)} style={{ ...planField, flex: '1 1 180px' }}>
            <option value="">{t('mailbox.keep.pick')}</option>
            {vaults.list.map((v) => (
              <option key={v.workspaceId} value={v.workspaceId}>
                {v.protection === 'MAXIMUM' ? t('mailbox.keep.protected', { name: v.name })
                  : v.protection === null ? t('mailbox.keep.unknownLevel', { name: v.name }) : v.name}
              </option>
            ))}
          </select>
          <button type="button" data-testid="mail-keep-go" disabled={!picked || busy} onClick={() => void keep()} style={{ ...glassBtn, opacity: !picked ? 0.5 : 1 }}>
            {busy ? <Loader2 size={12} className="mnemo-spin" /> : <Archive size={12} />} {t('mailbox.keep.go')}
          </button>
        </div>
      )}
      {error && <span role="alert" data-testid="mail-keep-error" style={{ fontSize: 11, color: 'var(--accent-danger)' }}>{t('mailbox.keep.failed', { code: error })}</span>}
    </div>
  );
}
