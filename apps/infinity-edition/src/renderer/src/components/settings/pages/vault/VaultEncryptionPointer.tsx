// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultEncryptionPointer — what Settings › Vaults › Maintenance says about
 * encryption at rest, and the way to where it is set.
 *
 * 2026-11-14 (audit SH-12): the vaults' encryption is armed in Settings ›
 * Backup & Restore › Security, and nothing on the Vaults page said so; the
 * vault's own « Protection » card is about agents, not the disk. This card
 * reads the state the Security tab reads (`vaultEncryption.status`, no new
 * channel) and opens that tab. It arms nothing itself: the 24 words are
 * shown in one place only.
 *
 * @module settings/pages/vault/VaultEncryptionPointer
 */
import { useEffect, useState } from 'react';
import { useI18n } from '../../../../i18n/useI18n';
import { withIpcTimeout } from '../../../../lib/ipcTimeout';
import GuardSettingsLink from '../guard/GuardSettingsLink';

type EncryptionState = 'loading' | 'armed' | 'pending' | 'plain' | 'unread';

export default function VaultEncryptionPointer() {
  const { t } = useI18n();
  const [state, setState] = useState<EncryptionState>('loading');

  useEffect(() => {
    let alive = true;
    withIpcTimeout(window.mnemo.vaultEncryption.status(), 'vaultEncryption.status')
      .then(res => {
        if (!alive) return;
        if (!res?.success || !res.data) {
          console.error('[VaultEncryptionPointer] encryption state unreadable:', res?.error);
          setState('unread');
          return;
        }
        setState(res.data.armed ? 'armed' : res.data.activationPending ? 'pending' : 'plain');
      })
      .catch((err: unknown) => {
        if (!alive) return;
        console.error('[VaultEncryptionPointer] encryption state did not answer:', err instanceof Error ? err.message : err);
        setState('unread');
      });
    return () => { alive = false; };
  }, []);

  const line: Record<Exclude<EncryptionState, 'loading'>, string> = {
    armed: t('vaultEncryption.armedStatus'),
    pending: t('vaultEncryption.pointerPending'),
    plain: t('vaultEncryption.pointerPlain'),
    unread: t('vaultEncryption.pointerUnread'),
  };

  return (
    <div data-testid="vault-encryption-pointer" style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start' }}>
      <div
        data-testid="vault-encryption-state"
        data-state={state}
        role={state === 'unread' ? 'alert' : undefined}
        style={{ fontSize: 12, lineHeight: 1.4, color: state === 'unread' ? 'var(--accent-danger-text)' : 'var(--text-secondary)' }}
      >
        {state === 'loading' ? '…' : line[state]}
      </div>
      <GuardSettingsLink
        testId="vault-encryption-open"
        to={{ page: 'backup', tab: 'security' }}
        label={`${t('nav.backup')} › ${t('backup.tab.security')}`}
      />
    </div>
  );
}
