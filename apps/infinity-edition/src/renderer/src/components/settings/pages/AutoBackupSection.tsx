// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AutoBackupSection — Settings › Backup: the automatic encrypted backup to a
 * folder the person owns (doc 216 §5).
 *
 * Not set up: one sentence on what it does, the cloud folders found on this
 * machine as one-click choices, a folder picker (external disk, USB key), the
 * passphrase twice, the frequency. Set up: where it goes, whether that folder
 * is there right now, the last run in plain words, "back up now".
 *
 * A destination that is missing (USB key unplugged) is said as such, with what
 * to do: plug it in, the backup resumes on its own.
 *
 * Three states (rule 11): loading, error, data. The status is read again every
 * two seconds while a run is going, and stops when it ends (rule 10).
 *
 * 2026-11-14, backup-change-folder-forces-password: « Change folder » and
 * « Change the password » are two buttons. A new USB letter or a move from
 * OneDrive to Google Drive used to require the password twice, and a different
 * one silently became the password of the next sets only. The folder now goes
 * through `backup.update` (main never touches the key for it), and the password
 * can be checked against the key without changing anything.
 *
 * 2026-11-14, backup-status-tiny-and-invisible: the state of the backup (done
 * when, partial, failed, never) sits on the title line at 13 px, and a folder
 * that does not open says so in the card instead of the log alone.
 *
 * 2026-11-14, second pass: a new folder holds nothing until a run writes into
 * it, so « Change folder » starts that run at once (the card used to show the
 * last backup « in the folder » under a folder still empty), and refuses while
 * a run is going (that run writes into the folder it started with). « Add a
 * password » opens the form on the password fields, and says that the sets
 * made without one stay readable in the folder.
 *
 * 2026-11-14, review: the form of « Change the password » offers the folders
 * too, a second door to another folder. It keeps the button's rule: refused
 * while a run goes, a first run started when the folder or the protection
 * changed, and a run that does not start said in the card.
 *
 * @module settings/pages/AutoBackupSection
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { AlertTriangle, Check, Cloud, FolderOpen, HardDrive, KeyRound, Loader2, Play, ShieldAlert } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { formatBytes } from '../../shell/updateDownloadFormat';
import { SettingsLoader } from '../SettingsLoader';

const card: CSSProperties = {
  padding: '20px 22px', borderRadius: 12, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
  display: 'flex', flexDirection: 'column', gap: 14,
};
const input: CSSProperties = {
  width: '100%', padding: '9px 10px', boxSizing: 'border-box',
  background: 'var(--bg-input, rgba(255,255,255,0.03))', border: '1px solid var(--border-subtle)',
  borderRadius: 8, color: 'var(--text-primary)', fontSize: 12, outline: 'none',
};
const button: CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
  padding: '9px 14px', borderRadius: 8, fontSize: 12, fontWeight: 500, cursor: 'pointer',
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
};
const primary: CSSProperties = { ...button, border: '1px solid var(--accent)', color: 'var(--accent)' };
const chip = (on: boolean): CSSProperties => ({
  ...button, padding: '6px 10px', fontSize: 11,
  border: `1px solid ${on ? 'var(--accent)' : 'var(--border-subtle)'}`, color: on ? 'var(--accent)' : 'var(--text-secondary)',
});
// 12 px, not 11: the last run and the folder state are read here (backup-status-tiny-and-invisible).
const muted: CSSProperties = { fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.45 };

const POLL_RUNNING_MS = 2000;
const RUN_ERRORS = ['DESTINATION_MISSING', 'NO_SPACE', 'WRITE_FAILED', 'NOT_SET_UP', 'KEY_UNREADABLE', 'FAILED'];

/**
 * « 2 hours ago », « yesterday », in the language on screen. Falls back to the
 * date when the runtime has no relative formatter for that language.
 */
function ago(iso: string, lang: string, now = Date.now()): string {
  try {
    const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
    const minutes = Math.max(1, Math.round((now - new Date(iso).getTime()) / 60_000));
    if (minutes < 60) return rtf.format(-minutes, 'minute');
    const hours = Math.round(minutes / 60);
    if (hours < 24) return rtf.format(-hours, 'hour');
    const days = Math.round(hours / 24);
    if (days < 30) return rtf.format(-days, 'day');
    return rtf.format(-Math.round(days / 30), 'month');
  } catch (err) {
    console.warn('[AutoBackupSection] no relative time for', lang, err);
    return new Date(iso).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' });
  }
}

type T = ReturnType<typeof useI18n>['t'];

/** What « Save » reads from the card: the form, the setters it writes, the card's own steps. */
interface SaveInput {
  status: BackupStatusView | null;
  destination: string | null;
  noPassword: boolean;
  pass: string;
  pass2: string;
  frequency: BackupSettingsView['frequency'];
  t: T;
  setFormError: (v: string | null) => void;
  setBusy: (v: boolean) => void;
  setStatus: (v: BackupStatusView) => void;
  onStatusRef: { current: ((status: BackupStatusView) => void) | undefined };
  setPass: (v: string) => void;
  setPass2: (v: string) => void;
  setEditing: (v: boolean) => void;
  load: () => Promise<void>;
  startFirstRun: (notStarted: 'backup.autoFolderNotStarted' | 'backup.autoSavedNotStarted') => Promise<void>;
}

/** What the passphrase fields say before anything goes to main; null when they can be sent. */
function passphraseProblem(input: SaveInput, status: BackupStatusView): string | null {
  const { noPassword, pass, pass2, t } = input;
  if (!noPassword && pass.length < status.minPassphrase) return t('backup.auto.err.PASSPHRASE_TOO_SHORT').replace('{n}', String(status.minPassphrase));
  if (!noPassword && pass !== pass2) return t('backup.auto.err.PASSPHRASE_MISMATCH');
  return null;
}

/** What a refused setup says. */
function setupRefusal(code: string, folderChanged: boolean, status: BackupStatusView, t: T): string {
  if (code === 'ALREADY_RUNNING') {
    return t(folderChanged ? 'backup.autoFolderBusy' : 'backup.autoSaveBusy');
  }
  return code === 'PASSPHRASE_TOO_SHORT' || code === 'DESTINATION_MISSING'
    ? t(`backup.auto.err.${code}`).replace('{n}', String(status.minPassphrase))
    : t('backup.auto.err.generic').replace('{error}', code);
}

/** The setup sent and accepted: the form closes, the card is read, a first run starts when one is owed. */
async function afterSetup(input: SaveInput, current: BackupStatusView, folderChanged: boolean, protectionChanged: boolean): Promise<void> {
  input.setPass('');
  input.setPass2('');
  input.setEditing(false);
  await input.load();
  // A run starts right away whenever the folder does not hold yet what the
  // card is about to show. A new folder holds nothing (the rule of « Change
  // folder »). The first setup has no backup at all. A password added or
  // taken away makes a new key: until it runs, the folder holds only sets of
  // the old kind (review, 2026-11-14). A password changed alone re-wraps the
  // same key, and nothing starts.
  if (folderChanged) await input.startFirstRun('backup.autoFolderNotStarted');
  else if (!current.configured || protectionChanged) await input.startFirstRun('backup.autoSavedNotStarted');
  await input.load();
}

/** « Save » of the form: checked, the run in progress waited for, sent, then the first run. */
async function saveSettings(input: SaveInput): Promise<void> {
  const { status, destination, noPassword, pass, frequency, t, setFormError, setBusy } = input;
  if (!status) return;
  setFormError(null);
  if (!destination) { setFormError(t('backup.auto.err.DESTINATION_MISSING')); return; }
  const problem = passphraseProblem(input, status);
  if (problem) { setFormError(problem); return; }
  setBusy(true);
  try {
    // This form is a second door to another folder, so it keeps the rule of
    // « Change folder » (review, 2026-11-14): the card is not polled at rest,
    // and a scheduled run that started since it was read writes into the
    // folder, with the key, it started with. The save waits for that run to
    // end. Main refuses it too (ALREADY_RUNNING, doc 169 §11.7): a run that
    // starts between this read and the save is caught there.
    const read = await withIpcTimeout(window.mnemo.backup.status(), 'backup.status');
    if (!read.success || !read.data) {
      setFormError(t('backup.auto.err.generic').replace('{error}', read.error ?? 'FAILED'));
      return;
    }
    const current = read.data;
    // Measured against what main holds now, not against the card's last read.
    const folderChanged = current.configured && destination !== current.settings.destination;
    const protectionChanged = current.configured && current.passwordProtected === noPassword;
    if (current.running) {
      input.setStatus(current);
      input.onStatusRef.current?.(current);
      setFormError(t(folderChanged ? 'backup.autoFolderBusy' : 'backup.autoSaveBusy'));
      return;
    }
    const res = await withIpcTimeout(
      window.mnemo.backup.setup(noPassword ? '' : pass, noPassword ? { destination, frequency, noPassword: true } : { destination, frequency }),
      'backup.setup', 60_000,
    );
    if (!res.success) {
      setFormError(setupRefusal(res.error ?? 'FAILED', folderChanged, status, t));
      return;
    }
    await afterSetup(input, current, folderChanged, protectionChanged);
  } catch (err) {
    console.error('[AutoBackupSection] setup failed:', err);
    setFormError(t('backup.auto.err.generic').replace('{error}', String(err)));
  } finally {
    setBusy(false);
  }
}

interface Props {
  /** Told each time the status is read: the restore card offers the backup folder from it. */
  onStatus?: (status: BackupStatusView) => void;
}

/** The backup card. The passphrase goes to main once, at setup; nothing secret ever comes back. */
export default function AutoBackupSection({ onStatus }: Props) {
  const { t, lang } = useI18n();
  const [status, setStatus] = useState<BackupStatusView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [destination, setDestination] = useState<string | null>(null);
  const [frequency, setFrequency] = useState<BackupSettingsView['frequency']>('daily');
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  // The person may choose no password (doc 216 §12): their right, said plainly before they choose.
  const [noPassword, setNoPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // What a button of the set-up card could not do: said in the card, not only in the log.
  const [actionError, setActionError] = useState<string | null>(null);
  const [changingFolder, setChangingFolder] = useState(false);
  const [checkPass, setCheckPass] = useState('');
  const [checkResult, setCheckResult] = useState<'ok' | 'bad' | null>(null);
  const [checking, setChecking] = useState(false);

  // A ref, so a parent that passes a new function at each render does not re-read the status.
  const onStatusRef = useRef(onStatus);
  useEffect(() => { onStatusRef.current = onStatus; }, [onStatus]);

  const load = useCallback(async () => {
    try {
      const res = await withIpcTimeout(window.mnemo.backup.status(), 'backup.status');
      if (!res.success || !res.data) { setLoadError(res.error ?? 'FAILED'); return; }
      setLoadError(null);
      setStatus(res.data);
      onStatusRef.current?.(res.data);
    } catch (err) {
      console.error('[AutoBackupSection] status failed:', err);
      setLoadError(String(err));
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  // Not set up yet: the first cloud folder found is the proposed destination.
  useEffect(() => {
    if (status && !status.configured && destination === null && status.suggestions[0]) setDestination(status.suggestions[0].path);
  }, [status, destination]);

  // While a run goes, follow it; stop when it ends.
  const runningNow = !!status?.running;
  useEffect(() => {
    if (!runningNow) return undefined;
    const timer = setInterval(() => { void load(); }, POLL_RUNNING_MS);
    return () => clearInterval(timer);
  }, [runningNow, load]);

  /** The form, from « Change the password » or « Add a password »: its only door once set up. */
  function startEditing() {
    setDestination(status?.settings.destination ?? status?.suggestions[0]?.path ?? null);
    setFrequency(status?.settings.frequency ?? 'daily');
    setPass('');
    setPass2('');
    // On the password fields, both buttons: « Add a password » used to open with
    // « No password » ticked and no field to type one in.
    setNoPassword(false);
    setFormError(null);
    setActionError(null);
    setCheckResult(null);
    setEditing(true);
  }

  async function pickFolder() {
    try {
      const res = await withIpcTimeout(window.mnemo.backup.pickFolder(), 'backup.pickFolder', 10 * 60 * 1000);
      if (res.success && res.data?.path) setDestination(res.data.path);
    } catch (err) {
      console.error('[AutoBackupSection] folder picker failed:', err);
      setFormError(String(err));
    }
  }

  async function save() {
    await saveSettings({
      status, destination, noPassword, pass, pass2, frequency, t,
      setFormError, setBusy, setStatus, onStatusRef, setPass, setPass2, setEditing, load, startFirstRun,
    });
  }

  /**
   * The folder alone: picked, then saved through `backup.update`, which never
   * touches the key. The new folder holds nothing yet, so a run starts at once
   * and writes every object there, whatever the frequency (« Only when asked »
   * included): until it has run, the memory is in no backup of that folder.
   */
  async function changeFolder() {
    if (!status) return;
    setActionError(null);
    setChangingFolder(true);
    try {
      const picked = await withIpcTimeout(window.mnemo.backup.pickFolder(), 'backup.pickFolder', 10 * 60 * 1000);
      if (!picked.success) { setActionError(t('backup.autoFolderFailed', { error: picked.error ?? 'FAILED' })); return; }
      const path = picked.data?.path;
      // Cancelled, or the folder already in use: nothing to change.
      if (!path || path === status.settings.destination) return;
      // The card is not polled at rest, and the picker may stay open for minutes:
      // a scheduled run that started meanwhile writes into the folder it started
      // with, so the change is refused until that run ends (main refuses it too,
      // ALREADY_RUNNING, for a run that starts between this read and the write).
      const now = await withIpcTimeout(window.mnemo.backup.status(), 'backup.status');
      if (!now.success || !now.data) { setActionError(t('backup.autoFolderFailed', { error: now.error ?? 'FAILED' })); return; }
      if (now.data.running) {
        setStatus(now.data);
        onStatusRef.current?.(now.data);
        setActionError(t('backup.autoFolderBusy'));
        return;
      }
      const res = await withIpcTimeout(window.mnemo.backup.update({ destination: path }), 'backup.update');
      if (!res.success && res.error === 'ALREADY_RUNNING') { setActionError(t('backup.autoFolderBusy')); await load(); return; }
      if (!res.success) { setActionError(t('backup.autoFolderFailed', { error: res.error ?? 'FAILED' })); return; }
      await startFirstRun('backup.autoFolderNotStarted');
      await load();
    } catch (err) {
      console.error('[AutoBackupSection] changing the folder failed:', err);
      setActionError(t('backup.autoFolderFailed', { error: String(err) }));
    } finally {
      setChangingFolder(false);
    }
  }

  /**
   * The run that must start now: into a new folder, with a new key, or the
   * very first. The change is made already, so a run that does not start is
   * said in the card with the button that starts it; `notStarted` is the
   * sentence that names what was changed.
   */
  async function startFirstRun(notStarted: 'backup.autoFolderNotStarted' | 'backup.autoSavedNotStarted') {
    try {
      const run = await withIpcTimeout(window.mnemo.backup.runNow(), 'backup.runNow');
      if (!run.success) {
        console.warn('[AutoBackupSection] the first run was refused:', run.error);
        setActionError(t(notStarted, { error: run.error ?? 'FAILED', runNow: t('backup.auto.runNow') }));
      }
    } catch (err) {
      console.error('[AutoBackupSection] the first run did not start:', err);
      setActionError(t(notStarted, { error: String(err), runNow: t('backup.auto.runNow') }));
    }
  }

  /** Whether the typed password opens this install's backup key. Changes nothing. */
  async function checkPassword() {
    const value = checkPass;
    if (!value) return;
    setActionError(null);
    setCheckResult(null);
    setChecking(true);
    try {
      const res = await withIpcTimeout(window.mnemo.backup.checkPassphrase(value), 'backup.checkPassphrase');
      if (!res.success || !res.data) { setActionError(t('backup.autoCheckFailed', { error: res.error ?? 'FAILED' })); return; }
      setCheckResult(res.data.matches ? 'ok' : 'bad');
    } catch (err) {
      console.error('[AutoBackupSection] password check failed:', err);
      setActionError(t('backup.autoCheckFailed', { error: String(err) }));
    } finally {
      // The password stays in state no longer than the check that used it.
      setCheckPass('');
      setChecking(false);
    }
  }

  async function changeFrequency(next: BackupSettingsView['frequency']) {
    try {
      await withIpcTimeout(window.mnemo.backup.update({ frequency: next }), 'backup.update');
      await load();
    } catch (err) {
      console.error('[AutoBackupSection] update failed:', err);
      setLoadError(String(err));
    }
  }

  async function runNow() {
    try {
      const res = await withIpcTimeout(window.mnemo.backup.runNow(), 'backup.runNow');
      if (!res.success) console.warn('[AutoBackupSection] run refused:', res.error);
      await load();
    } catch (err) {
      console.error('[AutoBackupSection] run failed to start:', err);
      setLoadError(String(err));
    }
  }

  async function openFolder() {
    setActionError(null);
    try {
      const res = await withIpcTimeout(window.mnemo.backup.openFolder(), 'backup.openFolder');
      if (!res.success) {
        // A USB key unplugged: the click did nothing visible, and only the log knew why.
        console.warn('[AutoBackupSection] open folder:', res.error);
        setActionError(t('backup.autoOpenFailed', { error: res.error ?? 'FAILED' }));
      }
    } catch (err) {
      console.error('[AutoBackupSection] open folder failed:', err);
      setActionError(t('backup.autoOpenFailed', { error: String(err) }));
    }
  }

  const date = (iso: string) => new Date(iso).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' });

  if (!status && !loadError) return <SettingsLoader />;
  if (!status) {
    return (
      <div style={card} role="alert">
        <span style={{ ...muted, color: 'var(--accent-danger-text)' }}>{t('backup.auto.err.generic').replace('{error}', loadError ?? '')}</span>
        <button type="button" style={button} onClick={() => { void load(); }}>{t('backup.auto.retry')}</button>
      </div>
    );
  }

  const form = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="auto-backup-form">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)' }}>{t('backup.auto.where')}</span>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {status.suggestions.map((s) => (
            <button key={s.path} type="button" style={chip(destination === s.path)} onClick={() => setDestination(s.path)} title={s.path}>
              <Cloud size={12} />{t(`backup.auto.cloud.${s.kind}`)}
            </button>
          ))}
          <button type="button" style={chip(!!destination && !status.suggestions.some((s) => s.path === destination))} onClick={() => { void pickFolder(); }}>
            <HardDrive size={12} />{t('backup.auto.otherFolder')}
          </button>
        </div>
        {destination && <span style={{ ...muted, wordBreak: 'break-all' }}>{destination}</span>}
        <span style={muted}>{t('backup.auto.usbHint')}</span>
      </div>

      <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 11, color: 'var(--text-secondary)', cursor: 'pointer' }}>
        <input
          type="checkbox" checked={noPassword} onChange={(e) => setNoPassword(e.target.checked)}
          style={{ marginTop: 1, accentColor: 'var(--accent)' }} data-testid="auto-backup-no-password"
        />
        {t('backup.auto.noPassword')}
      </label>

      {noPassword ? (
        <div role="note" data-testid="auto-backup-no-password-warn" style={{ display: 'flex', gap: 8, padding: '8px 10px', borderRadius: 8, alignItems: 'flex-start', background: 'var(--accent-danger-bg)', border: '1px solid var(--accent-danger-border)' }}>
          <ShieldAlert size={13} style={{ color: 'var(--accent-danger-text)', flexShrink: 0, marginTop: 1 }} />
          <span style={muted}>{t('backup.auto.noPasswordWarn')}</span>
        </div>
      ) : (
        <>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><KeyRound size={12} />{t('backup.auto.passLabel')}</span>
            <input type="password" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="new-password" style={input} data-testid="auto-backup-pass" />
            <input type="password" value={pass2} onChange={(e) => setPass2(e.target.value)} autoComplete="new-password" style={input} placeholder={t('backup.auto.passAgain')} data-testid="auto-backup-pass2" />
            <span style={{ ...muted, fontWeight: 400 }}>{t('backup.auto.passHelp').replace('{n}', String(status.minPassphrase))}</span>
          </label>

          {/* A new password re-wraps the SAME key: the sets already written keep
              opening with the password they were made with (backupService.setupBackup). */}
          {status.configured && status.passwordProtected && (
            <span style={muted} data-testid="auto-backup-old-sets">{t('backup.autoOldSetsKeepPassword')}</span>
          )}
          {/* Adding a password changes the protection, so it starts a NEW key. The
              sets made without one stay open to whoever reaches the folder until
              the first set under the password is written; main then removes them
              (backupService.sweepRetiredOpenSets, doc 169 §11.7). */}
          {status.configured && !status.passwordProtected && (
            <span style={{ ...muted, color: 'var(--accent-warning-text)' }} data-testid="auto-backup-open-sets">{t('backup.autoOldSetsStayOpen')}</span>
          )}

          <div style={{ display: 'flex', gap: 8, padding: '8px 10px', borderRadius: 8, alignItems: 'flex-start', background: 'var(--accent-warning-bg)', border: '1px solid var(--accent-warning-border)' }}>
            <ShieldAlert size={13} style={{ color: 'var(--accent-warning)', flexShrink: 0, marginTop: 1 }} />
            <span style={muted}>{t('backup.auto.passWarn')}</span>
          </div>
        </>
      )}

      <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)' }}>
        {t('backup.auto.frequency')}
        <select value={frequency} onChange={(e) => setFrequency(e.target.value as BackupSettingsView['frequency'])} style={input}>
          <option value="daily">{t('backup.auto.freq.daily')}</option>
          <option value="weekly">{t('backup.auto.freq.weekly')}</option>
          <option value="manual">{t('backup.auto.freq.manual')}</option>
        </select>
      </label>

      {formError && <p role="alert" style={{ margin: 0, fontSize: 12, color: 'var(--accent-danger-text)' }}>{formError}</p>}

      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" style={primary} disabled={busy} onClick={() => { void save(); }} data-testid="auto-backup-save">
          {busy && <Loader2 size={14} className="mnemo-spin" />}
          {status.configured ? t('backup.auto.saveChanges') : t('backup.auto.enable')}
        </button>
        {status.configured && <button type="button" style={button} onClick={() => setEditing(false)}>{t('backup.auto.cancel')}</button>}
      </div>
    </div>
  );

  const last = status.lastRun;
  const lastLine = !last
    ? t('backup.auto.never')
    : last.ok
      ? t('backup.auto.lastOk').replace('{date}', date(last.at)).replace('{size}', formatBytes(last.plainBytes)).replace('{new}', formatBytes(last.newBytes))
      : t('backup.auto.lastFailed').replace('{date}', date(last.at))
        .replace('{reason}', RUN_ERRORS.includes(last.error ?? '') ? t(`backup.auto.run.${last.error}`) : (last.detail ?? last.error ?? ''));

  // A run that went through with files or secrets left out is not a green tick:
  // the amber lines further down said it, the title line did not.
  const partial = !!last && last.ok && ((last.failed?.length ?? 0) > 0 || (last.unreadable?.length ?? 0) > 0);

  // The state at a glance, on the title's line (backup-status-tiny-and-invisible).
  const stateChip: { tone: string; icon: ReactNode; text: string } | null = !status.configured ? null
    : status.running ? { tone: 'var(--text-secondary)', icon: <Loader2 size={13} className="mnemo-spin" />, text: t('backup.autoChipRunning') }
    : !last ? { tone: 'var(--text-muted)', icon: null, text: t('backup.autoChipNever') }
    : partial ? { tone: 'var(--accent-warning-text)', icon: <AlertTriangle size={13} />, text: t('backup.autoChipPartial', { ago: ago(last.at, lang) }) }
    : last.ok ? { tone: 'var(--accent-success-text)', icon: <Check size={13} />, text: t('backup.autoChipOk', { ago: ago(last.at, lang) }) }
    : { tone: 'var(--accent-warning-text)', icon: <AlertTriangle size={13} />, text: t('backup.autoChipFailed') };

  return (
    <div style={card} data-testid="auto-backup">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)' }}>{t('backup.auto.title')}</span>
          {stateChip && (
            <span data-testid="auto-backup-chip" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, color: stateChip.tone }}>
              {stateChip.icon}{stateChip.text}
            </span>
          )}
        </div>
        <span style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.45 }}>{t('backup.auto.desc')}</span>
      </div>

      {!status.configured || editing ? form : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <span style={{ fontSize: 12, color: 'var(--text-primary)', wordBreak: 'break-all' }}>
            {t('backup.auto.goesTo').replace('{path}', status.settings.destination ?? '')}
          </span>
          {!status.passwordProtected && (
            <span role="note" data-testid="auto-backup-unprotected" style={{ ...muted, color: 'var(--accent-danger-text)' }}>{t('backup.auto.unprotected')}</span>
          )}
          {!status.destinationPresent && (
            <span role="status" style={{ ...muted, color: 'var(--accent-warning-text)' }}>{t('backup.auto.destinationMissing')}</span>
          )}
          {status.running ? (
            <span role="status" style={{ ...muted, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Loader2 size={12} className="mnemo-spin" />
              {t('backup.auto.running').replace('{done}', String(status.running.done)).replace('{total}', String(status.running.total))}
            </span>
          ) : (
            <span style={{ ...muted, color: last && !last.ok ? 'var(--accent-warning-text)' : 'var(--text-muted)' }} data-testid="auto-backup-last">{lastLine}</span>
          )}
          {last?.ok && (last.failed?.length ?? 0) > 0 && (
            <span role="status" style={{ ...muted, color: 'var(--accent-warning-text)' }} data-testid="auto-backup-partial">
              {t('backup.auto.partial').replace('{names}', (last.failed ?? []).join(', '))}
            </span>
          )}
          {last?.ok && (last.unreadable?.length ?? 0) > 0 && (
            <span style={muted}>{t('backup.auto.unreadable').replace('{names}', (last.unreadable ?? []).join(', '))}</span>
          )}
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-secondary)' }}>
            {t('backup.auto.frequency')}
            <select value={status.settings.frequency} onChange={(e) => { void changeFrequency(e.target.value as BackupSettingsView['frequency']); }} style={{ ...input, width: 'auto' }}>
              <option value="daily">{t('backup.auto.freq.daily')}</option>
              <option value="weekly">{t('backup.auto.freq.weekly')}</option>
              <option value="manual">{t('backup.auto.freq.manual')}</option>
            </select>
          </label>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" style={primary} disabled={!!status.running} onClick={() => { void runNow(); }} data-testid="auto-backup-run">
              <Play size={14} />{t('backup.auto.runNow')}
            </button>
            <button type="button" style={button} onClick={() => { void openFolder(); }} data-testid="auto-backup-open">
              <FolderOpen size={14} />{t('backup.auto.openFolder')}
            </button>
            <button
              type="button" style={button} disabled={changingFolder || !!status.running}
              onClick={() => { void changeFolder(); }} data-testid="auto-backup-change-folder"
            >
              {changingFolder ? <Loader2 size={14} className="mnemo-spin" /> : <HardDrive size={14} />}{t('backup.autoChangeFolder')}
            </button>
            <button type="button" style={button} onClick={startEditing} data-testid="auto-backup-change-password">
              <KeyRound size={14} />{status.passwordProtected ? t('backup.autoChangePassword') : t('backup.autoAddPassword')}
            </button>
          </div>
          {/* The 24 recovery words have their « Check »; the backup password had none. */}
          {status.passwordProtected && (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <input
                type="password" value={checkPass} autoComplete="current-password"
                onChange={(e) => { setCheckPass(e.target.value); setCheckResult(null); }}
                onKeyDown={(e) => { if (e.key === 'Enter' && checkPass && !checking) void checkPassword(); }}
                placeholder={t('backup.autoCheckLabel')} aria-label={t('backup.autoCheckLabel')}
                style={{ ...input, width: 'auto', flex: 1, minWidth: 160 }} data-testid="auto-backup-check-pass"
              />
              <button type="button" style={button} disabled={checking || !checkPass} onClick={() => { void checkPassword(); }} data-testid="auto-backup-check">
                {checking ? <Loader2 size={14} className="mnemo-spin" /> : <KeyRound size={14} />}{t('backup.autoCheck')}
              </button>
            </div>
          )}
          {checkResult && (
            <span
              data-testid="auto-backup-check-result"
              style={{ ...muted, color: checkResult === 'ok' ? 'var(--accent-success-text)' : 'var(--accent-danger-text)' }}
            >
              {checkResult === 'ok' ? t('backup.autoCheckOk') : t('backup.autoCheckBad')}
            </span>
          )}
          {actionError && (
            <p role="alert" data-testid="auto-backup-action-error" style={{ margin: 0, fontSize: 12, color: 'var(--accent-danger-text)' }}>{actionError}</p>
          )}
        </div>
      )}
    </div>
  );
}
