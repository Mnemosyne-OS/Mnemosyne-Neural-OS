// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BackupSetRestore — bring a backup set back from a folder (doc 216 §3, §6).
 *
 * The same component in Settings › Backup and on the welcome screen of a new
 * PC: pick the folder (the OneDrive folder, the external disk, the USB key),
 * see the sets found there, type the passphrase, and restore everything or
 * only the keys and the licence.
 *
 * What a set carries is read from its manifest WITHOUT the passphrase (names
 * and sizes, never a value), so the person sees what they are about to bring
 * back before typing anything. The passphrase crosses to main once, and is
 * cleared from state after the call.
 *
 * 2026-11-14, backup-legacy-zip-dominates-restore: on the PC whose backup is
 * set up, the folder is known, so its sets are one click away; « Another
 * folder » keeps the picker. 2026-11-14, frozen-spinners-long-restore: a
 * restore reads gigabytes for minutes, and a line says it is under way.
 * Second pass: that folder on a USB key that is not plugged in is said as
 * such, not as « no backup in this folder ». Since the main-side pass (doc 169
 * §11.7) main says it itself (FOLDER_MISSING), for any folder, and says a
 * folder that is there and does not read (FOLDER_UNREADABLE); the backup
 * status is still asked when main only says NOT_A_BACKUP_FOLDER.
 *
 * @module components/backup/BackupSetRestore
 */
import { useState, type CSSProperties } from 'react';
import { FolderOpen, Loader2, KeyRound, ArchiveRestore } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { formatBytes } from '../shell/updateDownloadFormat';

/** A restore reads and verifies gigabytes: the bridge waits for it. */
const RESTORE_TIMEOUT_MS = 60 * 60 * 1000;

const input: CSSProperties = {
  width: '100%', padding: '9px 10px', boxSizing: 'border-box',
  background: 'var(--bg-input, rgba(255,255,255,0.03))', border: '1px solid var(--border-subtle)',
  borderRadius: '8px', color: 'var(--text-primary)', fontSize: '12px', outline: 'none',
};

const button: CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
  padding: '9px 14px', borderRadius: 8, fontSize: 12, fontWeight: 500, cursor: 'pointer',
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
};

const primary: CSSProperties = { ...button, border: '1px solid var(--accent)', color: 'var(--accent)' };

interface Props {
  /** Told when files start coming back (the app will relaunch), for an overlay. */
  onRestoring?: (on: boolean) => void;
  /**
   * The folder this PC's automatic backup writes to, when one is set up: its
   * sets are listed without the folder picker.
   */
  destination?: string | null;
}

type Phase = 'idle' | 'listing' | 'restoring' | 'keysDone' | 'relaunching';

/** Folder → sets → passphrase → restore. A different wallet here is replaced only after a confirmation. */
export default function BackupSetRestore({ onRestoring, destination }: Props) {
  const { t, lang } = useI18n();
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<string | null>(null);
  const [sets, setSets] = useState<BackupSetView[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [pass, setPass] = useState('');
  // Which restore is running: everything (the app restarts) or the keys only.
  const [restoringAll, setRestoringAll] = useState(false);

  /**
   * The sets found in `folder`, or why there are none. `ownFolder`: the folder
   * of this PC's own backup, whose absence (a USB key unplugged) can be told.
   */
  async function listFrom(folder: string, ownFolder = false) {
    setPhase('listing');
    const res = await withIpcTimeout(window.mnemo.backup.listSets(folder), 'backup.listSets');
    if (!res.success || !res.data || res.data.sets.length === 0) {
      const absent = res.error === 'FOLDER_MISSING'
        || (ownFolder && !res.success && res.error !== 'FOLDER_UNREADABLE' && await ownFolderAbsent());
      setPhase('idle');
      setSets(null);
      setError(t(absent ? 'backup.restoreDestinationMissing'
        : res.error === 'FOLDER_UNREADABLE' ? 'backup.restoreSet.unreadable'
        : 'backup.restoreSet.notFound'));
      return;
    }
    setPhase('idle');
    setSets(res.data.sets);
    setChosen(res.data.sets[0]?.path ?? null);
  }

  /** Whether this PC's backup folder is missing right now. Unknown reads as present. */
  async function ownFolderAbsent(): Promise<boolean> {
    try {
      const res = await withIpcTimeout(window.mnemo.backup.status(), 'backup.status');
      if (res.success && res.data) return !res.data.destinationPresent;
      console.warn('[BackupSetRestore] backup status unread, the folder is taken as present:', res.error);
      return false;
    } catch (err) {
      console.warn('[BackupSetRestore] backup status unread, the folder is taken as present:', err);
      return false;
    }
  }

  async function pick() {
    setError(null);
    try {
      const picked = await withIpcTimeout(window.mnemo.backup.pickFolder(), 'backup.pickFolder', 10 * 60 * 1000);
      const folder = picked.data?.path;
      if (!picked.success || !folder) return;
      await listFrom(folder);
    } catch (err) {
      console.error('[BackupSetRestore] listing failed:', err);
      setPhase('idle');
      setError(t('backup.restoreSet.error').replace('{error}', String(err)));
    }
  }

  /** The folder of this PC's own backup: no picker to dig through. */
  async function fromDestination() {
    if (!destination) return;
    setError(null);
    try {
      await listFrom(destination, true);
    } catch (err) {
      console.error('[BackupSetRestore] listing the backup folder failed:', err);
      setPhase('idle');
      setError(t('backup.restoreSet.error').replace('{error}', String(err)));
    }
  }

  async function restore(keysOnly: boolean, replaceWallets = false) {
    if (!chosen) return;
    if (needsPassword && !pass) return;
    if (!keysOnly && !replaceWallets && !window.confirm(t('backup.restoreSet.confirmAll'))) return;
    setError(null);
    setRestoringAll(!keysOnly);
    setPhase('restoring');
    if (!keysOnly) onRestoring?.(true);
    try {
      const res = await withIpcTimeout(window.mnemo.backup.restore(chosen, pass, keysOnly, replaceWallets), 'backup.restore', RESTORE_TIMEOUT_MS);
      if (res.success && res.data) {
        setPass('');
        setPhase(res.data.relaunching ? 'relaunching' : 'keysDone');
        return;
      }
      onRestoring?.(false);
      setPhase('idle');
      const code = res.error ?? 'FAILED';
      // Another wallet lives here (a new install makes its own): replacing it is the person's call.
      if (code === 'WALLET_CONFLICT' && !replaceWallets) {
        const roles = (res.detail ?? '').split(' ').filter(Boolean).map((d) => t(`backup.restoreSet.role.${d.split(':')[0]}`)).join(', ');
        if (window.confirm(t('backup.restoreSet.confirmWallets').replace('{roles}', roles))) {
          await restore(keysOnly, true);
          return;
        }
        setPass('');
        setError(t('backup.restoreSet.err.WALLET_CONFLICT'));
        return;
      }
      setPass('');
      const known = ['PASSPHRASE_INVALID', 'VAULT_KEY_CONFLICT', 'KIT_FAILED', 'OBJECT_DAMAGED', 'NOT_A_BACKUP', 'UNSAFE_PATH', 'WRITE_FAILED'];
      setError(known.includes(code) ? t(`backup.restoreSet.err.${code}`) : t('backup.restoreSet.error').replace('{error}', code));
    } catch (err) {
      console.error('[BackupSetRestore] restore failed:', err);
      onRestoring?.(false);
      setPhase('idle');
      setError(t('backup.restoreSet.error').replace('{error}', String(err)));
    }
  }

  const busy = phase === 'listing' || phase === 'restoring' || phase === 'relaunching';
  const current = sets?.find((s) => s.path === chosen) ?? null;
  // A set made without a password asks for none.
  const needsPassword = current?.needsPassword !== false;
  const date = (iso: string) => new Date(iso).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' });

  if (phase === 'keysDone') {
    return <div role="status" style={{ fontSize: 12, color: 'var(--accent-success-text)' }}>{t('backup.restoreSet.keysDone')}</div>;
  }
  if (phase === 'relaunching') {
    return <div role="status" style={{ fontSize: 12, color: 'var(--text-primary)' }}>{t('backup.restoreSet.relaunching')}</div>;
  }

  return (
    <div data-testid="backup-set-restore" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {destination ? (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" style={primary} onClick={() => { void fromDestination(); }} disabled={busy} data-testid="backup-restore-destination" title={destination}>
            {phase === 'listing' ? <Loader2 size={14} className="mnemo-spin" /> : <ArchiveRestore size={14} />}
            {t('backup.restoreFromDestination')}
          </button>
          <button type="button" style={button} onClick={() => { void pick(); }} disabled={busy} data-testid="backup-restore-pick">
            <FolderOpen size={14} />
            {t('backup.restoreOtherFolder')}
          </button>
        </div>
      ) : (
        <button type="button" style={button} onClick={() => { void pick(); }} disabled={busy} data-testid="backup-restore-pick">
          {phase === 'listing' ? <Loader2 size={14} className="mnemo-spin" /> : <FolderOpen size={14} />}
          {t('backup.restoreSet.pick')}
        </button>
      )}

      {sets && (
        <>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: 'var(--text-secondary)' }}>
            {t('backup.restoreSet.which')}
            <select value={chosen ?? ''} onChange={(e) => setChosen(e.target.value)} style={input} disabled={busy}>
              {sets.map((s) => (
                <option key={s.path} value={s.path}>
                  {t('backup.restoreSet.option').replace('{date}', date(s.createdAt)).replace('{size}', formatBytes(s.plainBytes))}
                </option>
              ))}
            </select>
          </label>
          {current && (
            <span style={{ fontSize: 10.5, color: 'var(--text-muted)', lineHeight: 1.45 }}>
              {t('backup.restoreSet.carries')
                .replace('{files}', String(current.files))
                .replace('{secrets}', String(current.secrets.length + current.sealedFiles.length + (current.vaultKey ? 1 : 0)))}
              {current.secrets.includes('licenceEncryptedPrivateKey') ? ` ${t('backup.restoreSet.hasLicence')}` : ''}
              {current.failed > 0 ? ` ${t('backup.restoreSet.partial').replace('{n}', String(current.failed))}` : ''}
            </span>
          )}
          {needsPassword ? (
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: 'var(--text-secondary)' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><KeyRound size={12} />{t('backup.auto.passLabel')}</span>
              <input
                type="password" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="current-password"
                style={input} disabled={busy} data-testid="backup-restore-pass"
              />
            </label>
          ) : (
            <span role="note" style={{ fontSize: 10.5, color: 'var(--text-muted)', lineHeight: 1.45 }} data-testid="backup-restore-no-password">
              {t('backup.restoreSet.noPassword')}
            </span>
          )}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" style={primary} disabled={busy || (needsPassword && !pass)} onClick={() => { void restore(false); }} data-testid="backup-restore-all">
              {phase === 'restoring' && restoringAll ? <Loader2 size={14} className="mnemo-spin" /> : <ArchiveRestore size={14} />}
              {t('backup.restoreSet.all')}
            </button>
            <button type="button" style={button} disabled={busy || (needsPassword && !pass)} onClick={() => { void restore(true); }} data-testid="backup-restore-keys">
              {phase === 'restoring' && !restoringAll ? <Loader2 size={14} className="mnemo-spin" /> : <KeyRound size={14} />}
              {t('backup.restoreSet.keysOnly')}
            </button>
          </div>
          {/* Minutes of reading and verifying: a line says it is under way, and
              that the app restarts at the end (no role="status": the result
              line that replaces it carries that role). */}
          {phase === 'restoring' && (
            <span aria-live="polite" data-testid="backup-restore-progress" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              <Loader2 size={12} className="mnemo-spin" />
              {restoringAll ? t('backup.restoreProgressAll') : t('backup.restoreProgressKeys')}
            </span>
          )}
        </>
      )}

      {error && <p role="alert" style={{ margin: 0, fontSize: 11, lineHeight: 1.4, color: 'var(--accent-danger-text)' }}>{error}</p>}
    </div>
  );
}
