// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BackupRestore — « bring back an older install » (doc 192, Tony 29/10): a
 * button under the brain, and while the backup is read back the memory is
 * drawn flowing into it (the reinjection).
 *
 * The restore itself is main's (system:restoreBackup): on success main
 * relaunches into the restored profile, so the animation simply runs until the
 * window goes. A backup that carries the wallet key asks for its passphrase
 * here (WALLET_PASSPHRASE_* codes, fail-closed), and a failure is said inline.
 *
 * @module components/onboarding/BackupRestore
 */
import { useState } from 'react';
import { ArchiveRestore } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import BackupSetRestore from '../backup/BackupSetRestore';

/** The streams of light that flow into the brain while the backup is read back. */
const STREAMS = 14;

const REINJECT_CSS = `
@keyframes mnemo-reinject-in {
  0%   { transform: rotate(var(--a)) translateY(-46vh) scaleY(0.4); opacity: 0; }
  25%  { opacity: 1; }
  100% { transform: rotate(var(--a)) translateY(0) scaleY(1); opacity: 0; }
}
@keyframes mnemo-reinject-core {
  0%, 100% { transform: scale(0.85); opacity: 0.5; }
  50%      { transform: scale(1.15); opacity: 1; }
}
.mnemo-reinject-stream { animation: mnemo-reinject-in 1.6s cubic-bezier(0.55, 0, 0.75, 0.2) infinite; }
.mnemo-reinject-core { animation: mnemo-reinject-core 1.2s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) {
  .mnemo-reinject-stream { animation: none; opacity: 0; }
  .mnemo-reinject-core { animation: none; }
}
`;

/** The reinjection drawn over the stage: light flowing from every side into its centre. */
export function ReinjectOverlay({ label }: { label: string }) {
  return (
    <div data-testid="backup-reinject" aria-live="polite" style={{ position: 'absolute', inset: 0, zIndex: 6, pointerEvents: 'none' }}>
      <style>{REINJECT_CSS}</style>
      <div style={{ position: 'absolute', left: '50%', top: '46%', width: 0, height: 0 }}>
        {Array.from({ length: STREAMS }, (_, i) => (
          <span
            key={i}
            className="mnemo-reinject-stream"
            style={{
              position: 'absolute', left: -1, top: 0, width: 2, height: '22vh', borderRadius: 2,
              transformOrigin: '50% 0',
              background: 'linear-gradient(to bottom, transparent, var(--accent))',
              animationDelay: `${(i * 1.6) / STREAMS}s`,
              ['--a' as string]: `${(360 / STREAMS) * i}deg`,
            }}
          />
        ))}
        <span
          className="mnemo-reinject-core"
          style={{
            position: 'absolute', left: -60, top: -60, width: 120, height: 120, borderRadius: '50%',
            background: 'radial-gradient(circle, var(--accent) 0%, transparent 70%)',
          }}
        />
      </div>
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: '18%', textAlign: 'center', fontSize: 13, color: 'var(--text-primary)', letterSpacing: '0.04em' }}>
        {label}
      </div>
    </div>
  );
}

interface Props {
  /** Told when the backup starts being read back, and when it stops (a failure). */
  onRestoring?: (on: boolean) => void;
}

/** The button, the passphrase a wallet-carrying backup asks for, and what went wrong. */
export default function BackupRestore({ onRestoring }: Props) {
  const { t } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const [pass, setPass] = useState('');
  const [needPass, setNeedPass] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showFolder, setShowFolder] = useState(false);

  async function restore() {
    setError(null);
    try {
      const file = await window.mnemo.dialog.selectFile([{ name: t('welcome.importBackupFilter'), extensions: ['zip'] }]);
      if (!file) return;
      setBusy(true);
      onRestoring?.(true);
      // On success main relaunches into the restored profile: nothing more to do here.
      const res = await window.mnemo.system.restoreBackup(file, pass.trim() || undefined);
      if (res.success) return;
      setBusy(false);
      onRestoring?.(false);
      if (res.error === 'WALLET_PASSPHRASE_REQUIRED') { setNeedPass(true); setError(t('backup.errWalletPassRequired')); }
      else if (res.error === 'WALLET_PASSPHRASE_INVALID') { setNeedPass(true); setError(t('backup.errWalletPassInvalid')); }
      else setError(t('welcome.importError').replace('{error}', res.error ?? ''));
    } catch (err) {
      console.error('[BackupRestore] restore failed:', err);
      setBusy(false);
      onRestoring?.(false);
      setError(t('welcome.importError').replace('{error}', String(err)));
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
      <button
        type="button"
        data-testid="welcome-import-backup"
        onClick={() => { void restore(); }}
        disabled={busy}
        style={{
          display: 'flex', alignItems: 'center', gap: 10, padding: '10px 18px', borderRadius: 999,
          cursor: busy ? 'default' : 'pointer', color: 'var(--text-primary)',
          background: 'var(--bg-surface)', border: '1px solid var(--accent)',
          boxShadow: '0 0 18px -6px var(--infinity-glow, var(--accent))',
        }}
      >
        <ArchiveRestore size={16} style={{ color: 'var(--accent)', flexShrink: 0 }} />
        <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 1, textAlign: 'left' }}>
          <span style={{ fontSize: 12.5, fontWeight: 600 }}>{t('welcome.importBackupTitle')}</span>
          <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>{t('welcome.importBackupBody')}</span>
        </span>
      </button>
      {needPass && (
        <input
          type="password"
          value={pass}
          onChange={e => setPass(e.target.value)}
          placeholder={t('backup.walletPassLabel')}
          autoComplete="current-password"
          style={{
            width: 240, padding: '7px 10px', textAlign: 'center', fontSize: 11, outline: 'none',
            background: 'var(--bg-input)', border: '1px solid var(--border-subtle)', borderRadius: 8, color: 'var(--text-primary)',
          }}
        />
      )}
      {error && <p role="alert" style={{ margin: 0, fontSize: 11, lineHeight: 1.4, color: 'var(--accent-danger-hover)', textAlign: 'center' }}>{error}</p>}
      {/* Doc 216: a backup folder (OneDrive, external disk, USB key) brings the memory AND the licence back. */}
      {!busy && (
        showFolder ? (
          <div style={{ width: 300, marginTop: 6 }}><BackupSetRestore onRestoring={onRestoring} /></div>
        ) : (
          <button
            type="button"
            data-testid="welcome-restore-folder"
            onClick={() => setShowFolder(true)}
            style={{ background: 'none', border: 'none', padding: 4, cursor: 'pointer', fontSize: 11, color: 'var(--text-muted)', textDecoration: 'underline' }}
          >
            {t('welcome.restoreFolder')}
          </button>
        )
      )}
    </div>
  );
}
