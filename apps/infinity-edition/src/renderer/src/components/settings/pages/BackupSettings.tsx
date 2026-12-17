// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BackupSettings — Settings › Backup & Restore.
 *
 * Backup tab (doc 216): the automatic encrypted backup to a folder the person
 * owns, the restore of one of its sets (a new PC included), and, below, the
 * restore of an OLD .zip archive made by earlier versions.
 *
 * The .zip EXPORT is gone from this screen (2026-11-10, Tony: « phrase secrète
 * de la wallet, la plupart des gens vont rien comprendre »). The automatic
 * backup carries everything it carried and more (every key, no 512 MB ceiling),
 * under one passphrase that says what it is for. Archives already made still
 * come back through the card below; `system:exportBackup` stays in main for them
 * and for the tests, unused by any screen.
 *
 * Security tab: the carrier passphrase that lets the secrets travel, then
 * vault encryption, which needs that passphrase first.
 *
 * 2026-11-14, security-encryption-blocked-and-stale: the passphrase card comes
 * FIRST (it is the prerequisite), and setting it refreshes the encryption card,
 * which used to keep « set a carrier passphrase first » until the page was left
 * (the tab panels are never unmounted). The encryption card's button brings
 * the focus to the passphrase form.
 *
 * 2026-11-14, cartridge-prose-pointers-no-links: a deep link may open the
 * Security tab ({ page: 'backup', tab: 'security' }), served for that visit only.
 *
 * @module settings/pages/BackupSettings
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Upload, ShieldAlert, Loader2, KeyRound, Archive, Lock, type LucideIcon } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { OPEN_SETTINGS_EVENT, peekSettingsDeepLink, consumeSettingsDeepLink } from '../../../lib/settingsDeepLink';
import { SettingsPageHeader } from '../SettingsPageHeader';
import { SettingsTabs, SettingsTabPanel } from '../SettingsTabs';
import { readSettingsTab, writeSettingsTab, settingsCardGrid } from '../settingsLayout';
import VaultEncryptionSection from './VaultEncryptionSection';
import CarrierPassphraseSection from './CarrierPassphraseSection';
import AutoBackupSection from './AutoBackupSection';
import BackupSetRestore from '../../backup/BackupSetRestore';

/** Error codes emitted by system:restoreBackup for an archive that holds the licence key
 *  (must match ERR_WALLET_PASSPHRASE_* in main/ipc/systemHandlers.ts). */
const ERR_WALLET_PASSPHRASE_REQUIRED = 'WALLET_PASSPHRASE_REQUIRED';
const ERR_WALLET_PASSPHRASE_INVALID = 'WALLET_PASSPHRASE_INVALID';

const passInputStyle: React.CSSProperties = {
  width: '100%', padding: '9px 10px', boxSizing: 'border-box',
  background: 'var(--bg-input, rgba(255,255,255,0.03))', border: '1px solid var(--border-subtle)',
  borderRadius: '8px', color: 'var(--text-primary)', fontSize: '12px',
  outline: 'none',
};

const cardStyle: React.CSSProperties = {
  padding: '20px 22px', borderRadius: 12, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
  display: 'flex', flexDirection: 'column', gap: 12,
};

/**
 * Two tabs, the shape of the other settings pages: Backup (the automatic
 * backup and the restores) and Security (vault encryption at rest, and whether
 * the secrets may travel).
 */
const BACKUP_TABS = ['backup', 'security'] as const;
type BackupTab = (typeof BACKUP_TABS)[number];
const BACKUP_TAB_KEY = 'mnemo:backup_settings_tab';
const BACKUP_TAB_ICON: Record<BackupTab, LucideIcon> = { backup: Archive, security: Lock };

/** The Backup & Restore page. */
export default function BackupSettings() {
  const { t } = useI18n();
  const [tab, setTab] = useState<BackupTab>(() => readSettingsTab(BACKUP_TAB_KEY, BACKUP_TABS));
  const pickTab = (next: BackupTab) => { setTab(next); writeSettingsTab(BACKUP_TAB_KEY, next); };
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [restorePass, setRestorePass] = useState('');
  // The archive password is asked only once main said the archive needs one,
  // as the welcome screen does (BackupRestore.tsx). Most archives have none.
  const [needPass, setNeedPass] = useState(false);
  // The folder this PC's backup writes to, read by the backup card: the restore
  // card lists its sets without the folder picker (backup-legacy-zip-dominates-restore).
  const [backupFolder, setBackupFolder] = useState<string | null>(null);
  const onBackupStatus = useCallback((s: BackupStatusView) => {
    setBackupFolder(s.configured ? s.settings.destination : null);
  }, []);
  // Bumped when the carrier passphrase changes: the encryption card reads its state again.
  const [carrierVersion, setCarrierVersion] = useState(0);
  const onCarrierChanged = useCallback(() => setCarrierVersion(v => v + 1), []);
  const carrierFieldRef = useRef<HTMLInputElement | null>(null);
  const goToCarrierForm = useCallback(() => {
    const field = carrierFieldRef.current;
    if (!field) return;
    field.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    field.focus();
  }, []);

  // A link to a tab of this page (the portable cartridge's « Enable encryption »).
  // Served for this visit: the remembered tab stays the person's own last pick.
  useEffect(() => {
    const serve = () => {
      const link = peekSettingsDeepLink();
      if (link?.page !== 'backup' || !link.tab) return;
      consumeSettingsDeepLink();
      const wanted = BACKUP_TABS.find(x => x === link.tab);
      if (wanted) setTab(wanted);
      else console.warn('[BackupSettings] deep link to an unknown tab, ignored:', link.tab);
    };
    serve();
    window.addEventListener(OPEN_SETTINGS_EVENT, serve);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, serve);
  }, []);

  async function handleRestore() {
    setError(null);
    try {
      const zipPath = await window.mnemo.dialog.selectFile([
        { name: t('welcome.importBackupFilter'), extensions: ['zip'] },
      ]);
      if (!zipPath) return;
      if (!window.confirm(t('backup.confirmRestore'))) return;

      setLoading(true);
      const res = await window.mnemo.system.restoreBackup(zipPath, restorePass.trim() || undefined);
      if (!res.success) {
        if (res.error === ERR_WALLET_PASSPHRASE_REQUIRED) { setNeedPass(true); setError(t('backup.errWalletPassRequired')); }
        else if (res.error === ERR_WALLET_PASSPHRASE_INVALID) { setNeedPass(true); setError(t('backup.errWalletPassInvalid')); }
        else setError(res.error || t('backup.errRestore'));
        setLoading(false);
      }
      // On success main relaunches the app into the restored profile.
    } catch (err) {
      console.error('[BackupSettings] restore of the .zip archive failed:', err);
      setError(err instanceof Error ? err.message : String(err));
      setLoading(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, textAlign: 'left' }}>
      <SettingsPageHeader title={t('backup.title')} subtitle={t('backup.subtitle')} />

      <SettingsTabs
        tabs={BACKUP_TABS}
        active={tab}
        onPick={pickTab}
        idPrefix="backup"
        label={t('backup.tab.label')}
        tabLabel={id => t(`backup.tab.${id}`)}
        icons={BACKUP_TAB_ICON}
      />

      <SettingsTabPanel idPrefix="backup" id="security" active={tab === 'security'}>
        {/* Carrier passphrase — whether the SECRETS can leave this machine at all.
            First: vault encryption cannot be armed before it is set. */}
        <CarrierPassphraseSection onChanged={onCarrierChanged} firstFieldRef={carrierFieldRef} />
        {/* Vault encryption at rest — protecting the data before it is ever backed up */}
        <VaultEncryptionSection carrierVersion={carrierVersion} onSetCarrierPassphrase={goToCarrierForm} />
      </SettingsTabPanel>

      <SettingsTabPanel idPrefix="backup" id="backup" active={tab === 'backup'}>
        <div style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Doc 216: the automatic encrypted backup, and bringing a set back (a new PC included). */}
          <div style={settingsCardGrid}>
            <AutoBackupSection onStatus={onBackupStatus} />
            <div style={cardStyle}>
              <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)' }}>{t('backup.restoreSet.title')}</span>
              <span style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.45 }}>{t('backup.restoreSet.desc')}</span>
              <BackupSetRestore destination={backupFolder} />
            </div>
          </div>

          {/* An archive made by an earlier version: restore only. */}
          <div style={cardStyle} data-testid="backup-legacy-zip">
            <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)' }}>{t('backup.importCardTitle')}</span>
            <span style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.45 }}>{t('backup.importCardDesc')}</span>

            <div style={{
              display: 'flex', gap: 10, padding: '10px 12px', borderRadius: 8, alignItems: 'flex-start',
              background: 'var(--accent-danger-bg)', border: '1px solid var(--accent-danger-border)',
            }}>
              <ShieldAlert size={14} style={{ color: 'var(--accent-danger-text)', flexShrink: 0, marginTop: 1 }} />
              <span style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.45 }}>
                <strong style={{ color: 'var(--accent-danger-text)' }}>{t('backup.warningTitle')}</strong> {t('backup.warningDesc')}
              </span>
            </div>

            {/* Asked only after main said this archive holds the licence
                (WALLET_PASSPHRASE_REQUIRED): the error above it says why. */}
            {needPass && (
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <KeyRound size={12} />
                  {t('backup.walletPassLabel')}
                </span>
                <input
                  type="password"
                  value={restorePass}
                  onChange={e => setRestorePass(e.target.value)}
                  autoComplete="current-password"
                  style={passInputStyle}
                  data-testid="backup-legacy-pass"
                />
              </label>
            )}

            {error && (
              <p role="alert" style={{ margin: 0, fontSize: 12, color: 'var(--accent-danger-text)' }}>{error}</p>
            )}

            <button
              type="button"
              onClick={() => { void handleRestore(); }}
              disabled={loading}
              data-testid="backup-legacy-restore"
              style={{
                width: '100%', padding: '10px', background: 'transparent', border: '1px dashed var(--border-subtle)',
                borderRadius: 8, color: 'var(--text-secondary)', fontSize: 13, fontWeight: 500,
                cursor: loading ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
              }}
            >
              {loading ? <Loader2 size={16} className="mnemo-spin" /> : <Upload size={16} />}
              {t('backup.importBtn')}
            </button>
          </div>
        </div>
      </SettingsTabPanel>
    </div>
  );
}
