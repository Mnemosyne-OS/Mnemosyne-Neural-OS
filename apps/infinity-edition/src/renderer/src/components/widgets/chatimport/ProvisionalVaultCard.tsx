// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ProvisionalVaultCard — after an import into a PROVISIONAL vault: keep it for
 * good, or drop it. Doc 118 §19.
 *
 * The vault an assisted import creates is born provisional (doc 58): out of
 * the chat's « all » and of the dream until the person keeps it. This card is
 * where that choice is made, right after the import, with the same two-step
 * confirmation as the vault panel (`VaultStatusCard`), never a native dialog.
 *
 *  - Keep: `vault.promoteProvisional`, the vault becomes ordinary memory.
 *  - Drop: `vault.delete` with its files. Irreversible, and only ever offered
 *    for a vault that is STILL provisional: what the import created and
 *    nothing the person had kept.
 *
 * @module widgets/chatimport/ProvisionalVaultCard
 */
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { emitVaultTreeChanged } from '../../../lib/vaultEvents';
import type { DestVault } from './destinationModel';

/** How long a first click stays armed before the second one is needed again. */
const CONFIRM_MS = 4000;

export default function ProvisionalVaultCard({ vault, onChanged }: {
  vault: DestVault;
  /** After a keep or a drop: the caller reads the vault list again. */
  onChanged: (outcome: 'kept' | 'dropped') => void;
}): JSX.Element | null {
  const { t } = useI18n();
  const [arming, setArming] = useState<'keep' | 'drop' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  if (!vault.sandbox || !vault.path) return null;
  const vaultPath = vault.path;

  const act = async (what: 'keep' | 'drop') => {
    if (arming !== what) {
      setArming(what);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setArming(null), CONFIRM_MS);
      return;
    }
    if (timer.current) clearTimeout(timer.current);
    setArming(null);
    setBusy(true);
    setError(null);
    try {
      const res = what === 'keep'
        ? await withIpcTimeout(window.mnemo.vault.promoteProvisional(vaultPath), 'vault.promoteProvisional')
        : await withIpcTimeout(window.mnemo.vault.delete({ path: vaultPath, deleteDocs: true }), 'vault.delete');
      if (!res?.success) {
        console.error('[chat-import] provisional vault action failed:', what, res?.error);
        setError(res?.error ?? 'FAILED');
        return;
      }
      emitVaultTreeChanged({ reason: what === 'keep' ? 'promoted' : 'deleted', vaultId: vault.workspaceId });
      onChanged(what === 'keep' ? 'kept' : 'dropped');
    } catch (err) {
      console.error('[chat-import] provisional vault action error:', err);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="cib-provisional" data-testid="chat-import-provisional">
      <div style={{ fontSize: 12, color: 'var(--text-primary)' }}>
        {t('chatImport.provisional.title', { name: vault.name })}
      </div>
      <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{t('chatImport.provisional.hint')}</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="cib-btn primary" disabled={busy} onClick={() => void act('keep')} data-testid="chat-import-keep-vault">
          {arming === 'keep' ? t('chatImport.provisional.keepConfirm') : t('chatImport.provisional.keep')}
        </button>
        <button type="button" className="cib-btn danger" disabled={busy} onClick={() => void act('drop')} data-testid="chat-import-drop-vault">
          {arming === 'drop' ? t('chatImport.provisional.dropConfirm') : t('chatImport.provisional.drop')}
        </button>
      </div>
      {error ? <div style={{ fontSize: 11, color: 'var(--accent-danger-text)' }}>{t('chatImport.provisional.failed')} <code>{error}</code></div> : null}
    </div>
  );
}
