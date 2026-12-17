// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LinkFolderSection — link a folder to a vault: it stays where it is and is
 * watched (ConfigureDocWatchModal, the vault panel's own).
 *
 * The one « link a folder » brick, used by Settings › Vaults › Import and by
 * every folder-based tile of Settings › Connectors (Obsidian, Logseq, watched
 * folders), so there is one linking path and no second copy of it.
 *
 * - `nodes` given: the caller already holds the vault tree (Vaults). Absent,
 *   the section reads it itself (Connectors), with its states: loading, the
 *   tree unreadable, no vault folder set at all (with the way to Vaults), data.
 * - `presetPath` given: the folder is already known (the one a Notion import
 *   just wrote into), the button links THAT folder without a dialog.
 * - No vault is chosen for the person: where a folder goes is their call.
 *
 * @module settings/pages/LinkFolderSection
 */
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { openSettingsAt, type SettingsDeepLink } from '../../../lib/settingsDeepLink';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { panelBtn, panelField } from '../panelStyles';
import { linkableVaults } from './importDoorsModel';
import { isNoVaultRootError, isUnreadableVaultRootError } from './notionToMemory';
import type { VaultManifest, VaultTreeNode } from './vault/vaultTypes';

// A full-screen overlay opened by one press: loaded on that press.
const ConfigureDocWatchModal = lazyWithRetry(() => import('./ConfigureDocWatchModal'), { name: 'ConfigureDocWatchModal' });

/**
 * « Open Vaults » is there to create a vault: the list tab, whose header holds
 * « New vault ». A page-only link landed on the tab remembered last, Maintenance
 * as well (review, 2026-11-14).
 */
const VAULT_LIST_LINK: SettingsDeepLink = { page: 'vaults', tab: 'vaults' };

const hint: React.CSSProperties = { fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.5, margin: 0 };
const row: React.CSSProperties = { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' };

interface Props {
  /** The vault tree when the caller already holds it; read here otherwise. */
  nodes?: VaultTreeNode[];
  /** A folder was linked: the caller re-reads what it shows. */
  onLinked: () => void;
  /** The folder to link, already chosen (no dialog). */
  presetPath?: string;
  /** Styles of the buttons: the HUD page brings its own, Vaults passes none. */
  plainButtons?: boolean;
}

export default function LinkFolderSection({ nodes: given, onLinked, presetPath, plainButtons = false }: Props) {
  const { t } = useI18n();
  // Re-armed on every mount: React can run this cleanup and the effect again
  // for a component still on screen.
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  const [read, setRead] = useState<VaultTreeNode[] | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  useEffect(() => {
    if (given) return;
    void (async () => {
      try {
        const res = await withIpcTimeout(window.mnemo.vault.scanTree(), 'vault.scanTree');
        if (!aliveRef.current) return;
        if (!res.success) setReadError(res.error ?? 'SCAN_FAILED');
        else setRead(res.nodes as VaultTreeNode[]);
      } catch (err) {
        if (aliveRef.current) setReadError(err instanceof Error ? err.message : String(err));
      }
    })();
  }, [given]);
  const nodes = given ?? read;

  const vaults = useMemo(() => linkableVaults(nodes ?? []), [nodes]);
  const [vaultId, setVaultId] = useState('');
  const chosen = vaults.find(v => v.id === vaultId) ?? null;
  /** A latch, never a timeout: the OS dialog stays open as long as the person browses. */
  const [picking, setPicking] = useState(false);
  const [config, setConfig] = useState<{ vault: VaultManifest; path: string } | null>(null);
  const [linkedTo, setLinkedTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const btn = plainButtons ? undefined : panelBtn;

  const pickFolder = async (): Promise<void> => {
    if (!chosen || picking) return;
    setError(null);
    setLinkedTo(null);
    if (presetPath) {
      setConfig({ vault: chosen.manifest, path: presetPath });
      return;
    }
    setPicking(true);
    try {
      const picked = await window.mnemo.dialog.selectFolder({ title: t('importDoors.obsidian.pickTitle') });
      if (aliveRef.current && picked) setConfig({ vault: chosen.manifest, path: picked });
    } catch (err) {
      // An unanswered dialog left the button looking dead: say why.
      console.error('[LinkFolder] folder dialog failed:', err);
      if (aliveRef.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (aliveRef.current) setPicking(false);
    }
  };

  if (!nodes && readError) {
    // 2026-11-14 (connectors-no-vault-pointer): with no vault folder set at
    // all, main refuses the tree with an English sentence. That is not « the
    // vaults could not be read »: it is said plainly, with the way to Vaults.
    if (isNoVaultRootError(readError)) {
      return (
        <div style={row} data-testid="link-folder-no-root">
          <p style={hint}>{t('connectors.notionNoRoot')}</p>
          <button type="button" style={btn} onClick={() => openSettingsAt(VAULT_LIST_LINK)} data-testid="link-folder-open-vaults">
            {t('connectors.openVaults')}
          </button>
        </div>
      );
    }
    // A folder set but not there or not readable (main's own codes): said in words, not as a code.
    if (isUnreadableVaultRootError(readError)) {
      return <p style={{ ...hint, color: 'var(--accent-danger-text)' }} data-testid="link-folder-read-error">{t('connectors.vaultRootUnread')}</p>;
    }
    return <p style={{ ...hint, color: 'var(--accent-danger-text)' }} data-testid="link-folder-read-error">{t('importDoors.vaultsUnread')} {readError}</p>;
  }
  if (!nodes) return <p style={hint} data-testid="link-folder-loading">{t('connectors.loading')}</p>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }} data-testid="link-folder">
      {vaults.length === 0 && given ? (
        // Settings › Vaults: the create button IS at the top of that page.
        <p style={hint} data-testid="import-doors-no-vault">{t('importDoors.obsidian.noVault')}</p>
      ) : vaults.length === 0 ? (
        // 2026-11-14 (connectors-no-vault-pointer): read here means Connectors,
        // whose header has no create button. The sentence pointed at a button
        // that is not there; the way to Vaults is now a button beside it.
        <div style={row}>
          <p style={hint} data-testid="import-doors-no-vault">{t('importDoors.noVaultYet')}</p>
          <button type="button" style={btn} onClick={() => openSettingsAt(VAULT_LIST_LINK)} data-testid="link-folder-open-vaults">
            {t('connectors.openVaults')}
          </button>
        </div>
      ) : (
        <div style={row}>
          <select
            value={vaultId}
            onChange={e => { setVaultId(e.target.value); setLinkedTo(null); }}
            aria-label={t('importDoors.obsidian.vaultLabel')}
            style={{ ...panelField, minWidth: 160 }}
          >
            <option value="" disabled>{t('importDoors.obsidian.vaultPlaceholder')}</option>
            {vaults.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
          <button type="button" style={btn} disabled={!chosen || picking} onClick={() => void pickFolder()} data-testid="link-folder-button">
            {presetPath ? t('importDoors.linkThisFolder') : t('importDoors.obsidian.link')}
          </button>
        </div>
      )}
      {presetPath && <p style={{ ...hint, fontFamily: 'var(--font-mono)' }}>{presetPath}</p>}
      {linkedTo && <p style={hint} data-testid="import-doors-linked">{t('importDoors.obsidian.linked', { vault: linkedTo })}</p>}
      {error && (
        <p style={{ ...hint, color: 'var(--accent-danger-text)' }} data-testid="import-doors-error">
          {t('importDoors.obsidian.pickFailed')} {error}
        </p>
      )}
      {config && (
        <ErrorBoundary fallbackLabel="ConfigureDocWatchModal" surface="settings:link-folder">
          <Suspense fallback={null}>
            <ConfigureDocWatchModal
              vault={config.vault}
              initialPath={config.path}
              onClose={() => setConfig(null)}
              onSuccess={() => {
                setLinkedTo(config.vault.displayName);
                setConfig(null);
                onLinked();
              }}
            />
          </Suspense>
        </ErrorBoundary>
      )}
    </div>
  );
}
