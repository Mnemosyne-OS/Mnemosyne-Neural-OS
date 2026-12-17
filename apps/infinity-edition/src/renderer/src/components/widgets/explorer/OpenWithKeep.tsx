// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OpenWithKeep — « Mémoriser », on the file window of a file the OS handed
 * over (« Open with Mnemosyne »).
 *
 * Opening a file this way puts nothing in memory: the window reads it, and a
 * note can be edited in place. Memory is one gesture, this button: a COPY of
 * the file lands in the watched folder of the vault the person picks, and the
 * watcher ingests it there. The original stays where it is, and later edits
 * of it do not follow the copy; the line under the picker says so.
 *
 * Shown only for a handed-over file (`openWith.status` → `opened`). A file
 * already inside a watched folder that reads it is already in memory: the bar
 * says where instead of offering a duplicate.
 *
 * The picker is MailKeep's: vaults whose manifest was READ, no sandbox, a
 * MAXIMUM vault marked and never preselected — nothing is preselected.
 *
 * @module widgets/explorer/OpenWithKeep
 */
import { useEffect, useRef, useState } from 'react';
import { Brain, Loader2 } from 'lucide-react';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { glassBtn, planField } from '../../ui/planDialogStyles';

type Status =
  | { k: 'loading' }
  | { k: 'hidden' }
  | { k: 'inMemory'; vaultName: string | null }
  | { k: 'offer' };
type Vault = { workspaceId: string; name: string; protection: string | null };
type Vaults = { k: 'idle' } | { k: 'loading' } | { k: 'error' } | { k: 'ready'; list: Vault[] };

interface Props {
  path: string;
  t: (key: string, params?: Record<string, string | number>) => string;
}

/**
 * The extension a vault must accept for this file, lower-cased with its dot.
 * Not exported: a component module with a second export breaks Fast Refresh.
 */
function fileExtension(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? '';
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot).toLowerCase() : '';
}

export default function OpenWithKeep({ path, t }: Props) {
  const [status, setStatus] = useState<Status>({ k: 'loading' });
  const [vaults, setVaults] = useState<Vaults>({ k: 'idle' });
  const [picked, setPicked] = useState('');
  const [busy, setBusy] = useState(false);
  const [kept, setKept] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  useEffect(() => {
    const api = window.mnemo?.openWith;
    if (!api) { setStatus({ k: 'hidden' }); return; }
    setStatus({ k: 'loading' });
    withIpcTimeout(api.status({ path }), 'openWith.status').then((res) => {
      if (!alive.current) return;
      const d = res?.success ? res.data : undefined;
      if (!d) { console.warn('[OpenWithKeep] status unreadable:', res?.error); setStatus({ k: 'hidden' }); return; }
      if (!d.opened) setStatus({ k: 'hidden' });
      else if (d.inMemory) setStatus({ k: 'inMemory', vaultName: d.vaultName });
      else setStatus({ k: 'offer' });
    }).catch((err) => {
      console.warn('[OpenWithKeep] status unreadable:', err instanceof Error ? err.message : err);
      if (alive.current) setStatus({ k: 'hidden' });
    });
  }, [path]);

  const openPicker = () => {
    if (vaults.k === 'loading' || vaults.k === 'ready') return;
    setVaults({ k: 'loading' });
    const ext = fileExtension(path);
    withIpcTimeout(window.mnemo.capture.destinations(), 'capture.destinations').then((res) => {
      if (!alive.current) return;
      if (!res?.success || !res.data) { console.warn('[OpenWithKeep] destinations unreadable:', res?.error); setVaults({ k: 'error' }); return; }
      // 🚨 Closed on the unknown: a vault whose manifest could not be read may be a protected one.
      const list = res.data.vaults
        .filter((v) => v.manifestRead === true)
        .filter((v) => v.sandbox !== true && v.extensions.map((x) => x.toLowerCase()).includes(ext))
        .map((v) => ({ workspaceId: v.workspaceId, name: v.name, protection: v.protection ?? null }));
      setVaults({ k: 'ready', list });
    }).catch((err) => {
      console.warn('[OpenWithKeep] destinations unreadable:', err instanceof Error ? err.message : err);
      if (alive.current) setVaults({ k: 'error' });
    });
  };

  const keep = async () => {
    if (!picked || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await withIpcTimeout(window.mnemo.openWith.memorize({ path, workspaceId: picked }), 'openWith.memorize');
      if (!res?.success) { if (alive.current) setError(res?.error ?? 'FILE_FAILED'); return; }
      const name = vaults.k === 'ready' ? vaults.list.find((v) => v.workspaceId === picked)?.name ?? picked : picked;
      if (alive.current) setKept(name);
    } catch (err) {
      if (alive.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const muted = { fontSize: 11, color: 'var(--text-muted)' } as const;
  if (status.k === 'loading' || status.k === 'hidden') return null;
  if (status.k === 'inMemory') {
    return (
      <div data-testid="openwith-in-memory" style={muted}>
        {status.vaultName ? t('explorer.handedOver.inMemory', { vault: status.vaultName }) : t('explorer.handedOver.inMemoryNoName')}
      </div>
    );
  }
  if (kept) return <div data-testid="openwith-kept" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>{t('explorer.handedOver.done', { vault: kept })}</div>;
  return (
    <div data-testid="openwith-keep" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {vaults.k === 'idle' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" data-testid="openwith-memorize" onClick={openPicker} style={glassBtn}>
            <Brain size={12} /> {t('explorer.handedOver.memorize')}
          </button>
          <span style={muted}>{t('explorer.handedOver.readOnlyHint')}</span>
        </div>
      )}
      {vaults.k === 'loading' && <span style={muted}><Loader2 size={11} className="mnemo-spin" /> {t('explorer.handedOver.loading')}</span>}
      {vaults.k === 'error' && <span role="alert" style={{ fontSize: 11, color: 'var(--accent-danger)' }}>{t('explorer.handedOver.unread')}</span>}
      {vaults.k === 'ready' && vaults.list.length === 0 && <span style={muted}>{t('explorer.handedOver.none', { ext: fileExtension(path) })}</span>}
      {vaults.k === 'ready' && vaults.list.length > 0 && (
        <>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <select aria-label={t('explorer.handedOver.pick')} data-testid="openwith-vault" value={picked} onChange={(e) => setPicked(e.target.value)} style={{ ...planField, flex: '1 1 180px' }}>
              <option value="">{t('explorer.handedOver.pick')}</option>
              {vaults.list.map((v) => (
                <option key={v.workspaceId} value={v.workspaceId}>
                  {v.protection === 'MAXIMUM' ? t('explorer.handedOver.protected', { name: v.name })
                    : v.protection === null ? t('explorer.handedOver.unknownLevel', { name: v.name }) : v.name}
                </option>
              ))}
            </select>
            <button type="button" data-testid="openwith-go" disabled={!picked || busy} onClick={() => void keep()} style={{ ...glassBtn, opacity: !picked ? 0.5 : 1 }}>
              {busy ? <Loader2 size={12} className="mnemo-spin" /> : <Brain size={12} />} {t('explorer.handedOver.go')}
            </button>
          </div>
          <span style={muted}>{t('explorer.handedOver.copyHint')}</span>
        </>
      )}
      {error && <span role="alert" data-testid="openwith-error" style={{ fontSize: 11, color: 'var(--accent-danger)' }}>{t('explorer.handedOver.failed', { code: error })}</span>}
    </div>
  );
}
