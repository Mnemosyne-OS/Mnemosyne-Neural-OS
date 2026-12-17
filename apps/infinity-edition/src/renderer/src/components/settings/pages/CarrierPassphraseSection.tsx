// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useState, useEffect, useCallback, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { KeyRound, Loader2, Lock, LockOpen, MonitorX, ShieldCheck, AlertTriangle } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { SettingsLoader } from '../SettingsLoader';

/**
 * CarrierPassphraseSection — the passphrase that lets secrets travel (doc 65 §5.3).
 *
 * A separate section from VaultEncryptionSection on purpose. They answer
 * different questions and the user meets them at different moments:
 *   - vault encryption: "is my memory encrypted on this disk?"
 *   - carrier passphrase: "can I carry my secrets to another machine?"
 *
 * The whole point is that this stays out of the way. On a trusted machine the
 * user never sees a prompt — `machine.key` unlocked the carrier at boot — so
 * this section spends most of its life showing state, not asking for input.
 *
 * All 3 states are handled (CLAUDE rule 11): loading, error, data. No passphrase
 * is kept beyond the submit that uses it, and no key material ever reaches here.
 *
 * 2026-11-14, carrier-lock-now-no-warning: « Lock now » closed the API keys and
 * the connected accounts sealed since the passphrase, in one click and without
 * a word. A line under the buttons says it, and a confirmation window asks
 * before locking. Reversible from this same card, so a window, not a two-step.
 * On a trusted machine the lock lasts until the next start only (main forgets
 * the key in memory and keeps the trust, carrierKey.lockCarrier): both say so,
 * and name « Forget this machine » as the way to be asked at every start.
 *
 * 2026-11-14, security-encryption-blocked-and-stale: `onChanged` tells the page
 * when the passphrase state changed (the vault encryption card depends on it),
 * and `firstFieldRef` lets that card bring the focus to this form.
 */

type Phase = 'loading' | 'ready' | 'working';

/**
 * Mirrors the bridge's CarrierStatus. Declared locally rather than pulled from
 * global.d.ts, whose interfaces live outside `declare global` and so are not
 * visible as bare names here. Holds no secret — by design, the carrier key, the
 * salt and the verifier never leave the main process.
 */
interface CarrierStatus {
  passphraseSet: boolean;
  unlocked: boolean;
  machineTrusted: boolean;
  osKeystoreAvailable: boolean;
}

const cardStyle: React.CSSProperties = {
  padding: '18px 20px', borderRadius: '12px',
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
  display: 'flex', flexDirection: 'column', gap: '14px',
};
const btnPrimary: React.CSSProperties = {
  padding: '9px 16px', borderRadius: '8px', border: '1px solid var(--accent-strong, #6c7cff)',
  background: 'var(--accent-strong, #6c7cff)', color: '#fff', fontSize: '13px', fontWeight: 600,
  cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '8px',
};
const btnGhost: React.CSSProperties = {
  padding: '9px 16px', borderRadius: '8px', border: '1px solid var(--border-subtle)',
  background: 'transparent', color: 'var(--text-primary)', fontSize: '13px', cursor: 'pointer',
  display: 'inline-flex', alignItems: 'center', gap: '8px',
};
const inputStyle: React.CSSProperties = {
  width: '100%', padding: '9px 10px', background: 'rgba(255,255,255,0.03)',
  border: '1px solid var(--border-subtle)', borderRadius: '8px',
  color: 'var(--text-primary)', fontSize: '12px', outline: 'none',
};
const rowStyle: React.CSSProperties = { display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' };

/** Mirrors the main-side minimum. Length beats character classes. */
const MIN_LENGTH = 12;

interface Props {
  /** Told after every action that changed the passphrase state (set, unlock, lock, forget, change). */
  onChanged?: () => void;
  /** Bound to the first field of the form on screen (choose a passphrase, or unlock). */
  firstFieldRef?: Ref<HTMLInputElement>;
}

export default function CarrierPassphraseSection({ onChanged, firstFieldRef }: Props) {
  const { t } = useI18n();
  const [phase, setPhase] = useState<Phase>('loading');
  const [status, setStatus] = useState<CarrierStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmLock, setConfirmLock] = useState(false);

  // Escape closes the lock confirmation; the listener lives only while it is open.
  useEffect(() => {
    if (!confirmLock) return undefined;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setConfirmLock(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmLock]);

  const [newPassphrase, setNewPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [unlockPassphrase, setUnlockPassphrase] = useState('');

  // Change flow — collapsed by default; it is a rare, deliberate action.
  const [changing, setChanging] = useState(false);
  const [oldForChange, setOldForChange] = useState('');
  const [newForChange, setNewForChange] = useState('');
  const [confirmForChange, setConfirmForChange] = useState('');

  const refresh = useCallback(async () => {
    try {
      const res = await window.mnemo.carrier.status();
      if (!res.success || !res.data) {
        setError(msg(res.error));
        setPhase('ready');
        return;
      }
      setStatus(res.data);
      setPhase('ready');
    } catch (err) {
      setError((err as Error).message);
      setPhase('ready');
    }
    // `msg` is derived from t(), which is stable for a given language.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);

  useEffect(() => { void refresh(); }, [refresh]);

  /**
   * Maps a stable main-side code to a translated, human message.
   *
   * 🪤 `t()` answers with the KEY when the locale has no entry, so it is never
   * falsy and `t(k) || generic` never reached its fallback: an unlisted code
   * printed `carrier.err.SOMETHING` at the user — the exact failure mode
   * `lib/ipcErrors` was written to end. Comparing against the key is how
   * `lib/modelErrors` already tells "translated" from "missing".
   */
  function msg(code: string | undefined): string {
    const key = `carrier.err.${code}`;
    const said = t(key);
    return said === key ? t('carrier.err.generic') : said;
  }

  async function run(
    action: () => Promise<{ success: boolean; error?: string; data?: CarrierStatus }>,
    successNotice?: string,
  ): Promise<void> {
    setError(null); setNotice(null); setPhase('working');
    try {
      const res = await action();
      if (!res.success) { setError(msg(res.error)); setPhase('ready'); return; }
      if (res.data) setStatus(res.data);
      if (successNotice) setNotice(successNotice);
      setPhase('ready');
      onChanged?.();
    } catch (err) {
      setError((err as Error).message);
      setPhase('ready');
    }
  }

  function lockNow(): void {
    setConfirmLock(false);
    void run(() => window.mnemo.carrier.lock(), t('carrier.lockedNow'));
  }

  async function onSet(): Promise<void> {
    if (newPassphrase !== confirmPassphrase) { setError(t('carrier.err.MISMATCH')); return; }
    if (newPassphrase.trim().length < MIN_LENGTH) { setError(t('carrier.err.PASSPHRASE_TOO_SHORT')); return; }
    const value = newPassphrase;
    setNewPassphrase(''); setConfirmPassphrase('');
    await run(() => window.mnemo.carrier.setPassphrase(value), t('carrier.setDone'));
  }

  async function onUnlock(): Promise<void> {
    const value = unlockPassphrase;
    setUnlockPassphrase('');
    await run(() => window.mnemo.carrier.unlock(value, true), t('carrier.unlockDone'));
  }

  async function onChange(): Promise<void> {
    if (newForChange !== confirmForChange) { setError(t('carrier.err.MISMATCH')); return; }
    if (newForChange.trim().length < MIN_LENGTH) { setError(t('carrier.err.PASSPHRASE_TOO_SHORT')); return; }
    const oldValue = oldForChange;
    const newValue = newForChange;
    setOldForChange(''); setNewForChange(''); setConfirmForChange('');

    setError(null); setNotice(null); setPhase('working');
    try {
      const res = await window.mnemo.carrier.changePassphrase(oldValue, newValue);
      if (!res.success) { setError(msg(res.error)); setPhase('ready'); return; }
      if (res.data) setStatus(res.data);
      setChanging(false);
      setNotice(t('carrier.changeDone').replace('{count}', String(res.data?.resealed.length ?? 0)));
      setPhase('ready');
      onChanged?.();
    } catch (err) {
      setError((err as Error).message);
      setPhase('ready');
    }
  }

  const busy = phase === 'working';
  // What « Lock now » closes, and for how long: a trusted machine opens the
  // secrets again at its next start, without the passphrase.
  const lockExplain = status?.machineTrusted
    ? t('carrier.lockExplainTrusted', { forget: t('carrier.forgetBtn') })
    : t('carrier.lockExplain');

  if (phase === 'loading') {
    return (
      <div style={cardStyle}>
        <SettingsLoader compact label={t('carrier.loading')} />
      </div>
    );
  }

  return (
    <div style={cardStyle}>
      <div>
        <h3 style={{ margin: 0, fontSize: '15px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <KeyRound size={16} />
          {t('carrier.title')}
        </h3>
        <p style={{ margin: '6px 0 0', fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
          {t('carrier.subtitle')}
        </p>
      </div>

      {error && (
        <div style={{ ...rowStyle, color: 'var(--danger, #ff6b6b)', fontSize: '12px' }}>
          <AlertTriangle size={14} />{error}
        </div>
      )}
      {notice && (
        <div style={{ ...rowStyle, color: 'var(--text-muted)', fontSize: '12px' }}>
          <ShieldCheck size={14} />{notice}
        </div>
      )}

      {/* ── No passphrase yet — secrets are sealed to this machine ───────────── */}
      {status && !status.passphraseSet && (
        <>
          <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.6 }}>
            {t('carrier.idleExplain')}
          </p>
          {!status.osKeystoreAvailable && (
            <div style={{ ...rowStyle, color: 'var(--warning, #f0b429)', fontSize: '12px' }}>
              <AlertTriangle size={14} />{t('carrier.noKeystore')}
            </div>
          )}
          <input
            ref={firstFieldRef}
            type="password" style={inputStyle} value={newPassphrase} disabled={busy}
            placeholder={t('carrier.newPlaceholder')} autoComplete="new-password"
            onChange={(e) => setNewPassphrase(e.target.value)}
          />
          <input
            type="password" style={inputStyle} value={confirmPassphrase} disabled={busy}
            placeholder={t('carrier.confirmPlaceholder')} autoComplete="new-password"
            onChange={(e) => setConfirmPassphrase(e.target.value)}
          />
          <p style={{ margin: 0, fontSize: '11px', color: 'var(--text-muted)' }}>
            {t('carrier.lengthHint')}
          </p>
          <div style={rowStyle}>
            <button style={btnPrimary} onClick={() => void onSet()} disabled={busy || !newPassphrase}>
              {busy ? <Loader2 size={14} className="mnemo-spin" /> : <Lock size={14} />}
              {t('carrier.setBtn')}
            </button>
          </div>
          <p style={{ margin: 0, fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.6 }}>
            {t('carrier.noRecoveryWarning')}
          </p>
        </>
      )}

      {/* ── Passphrase set, session locked — ask ─────────────────────────────── */}
      {status?.passphraseSet && !status.unlocked && (
        <>
          <div style={{ ...rowStyle, fontSize: '13px' }}>
            <Lock size={15} />{t('carrier.lockedTitle')}
          </div>
          <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.6 }}>
            {t('carrier.lockedExplain')}
          </p>
          <input
            ref={firstFieldRef}
            type="password" style={inputStyle} value={unlockPassphrase} disabled={busy}
            placeholder={t('carrier.passphrasePlaceholder')} autoComplete="current-password"
            onChange={(e) => setUnlockPassphrase(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && unlockPassphrase) void onUnlock(); }}
          />
          <div style={rowStyle}>
            <button style={btnPrimary} onClick={() => void onUnlock()} disabled={busy || !unlockPassphrase}>
              {busy ? <Loader2 size={14} className="mnemo-spin" /> : <LockOpen size={14} />}
              {t('carrier.unlockBtn')}
            </button>
          </div>
        </>
      )}

      {/* ── Passphrase set and unlocked — state, and the one escape hatch ────── */}
      {status?.passphraseSet && status.unlocked && (
        <>
          <div style={{ ...rowStyle, fontSize: '13px' }}>
            <ShieldCheck size={15} />
            {status.machineTrusted ? t('carrier.trustedTitle') : t('carrier.untrustedTitle')}
          </div>
          <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.6 }}>
            {status.machineTrusted ? t('carrier.trustedExplain') : t('carrier.untrustedExplain')}
          </p>
          <div style={rowStyle}>
            {status.machineTrusted && (
              <button
                style={btnGhost} disabled={busy}
                onClick={() => void run(
                  () => window.mnemo.carrier.forgetThisMachine(),
                  t('carrier.forgotten'),
                )}
              >
                <MonitorX size={14} />{t('carrier.forgetBtn')}
              </button>
            )}
            <button
              style={btnGhost} disabled={busy} data-testid="carrier-lock"
              onClick={() => setConfirmLock(true)}
            >
              <Lock size={14} />{t('carrier.lockBtn')}
            </button>
            {!changing && (
              <button style={btnGhost} disabled={busy} onClick={() => { setChanging(true); setError(null); }}>
                <KeyRound size={14} />{t('carrier.changeBtn')}
              </button>
            )}
          </div>

          {/* ── Change the passphrase ────────────────────────────────────────
              Re-seals every secret under a new key in one journalled pass, so
              an interruption is finished (or rolled back) at the next start
              rather than leaving half the secrets unreadable. */}
          {changing && (
            <>
              <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.6 }}>
                {t('carrier.changeExplain')}
              </p>
              <input
                type="password" style={inputStyle} value={oldForChange} disabled={busy}
                placeholder={t('carrier.oldPlaceholder')} autoComplete="current-password"
                onChange={(e) => setOldForChange(e.target.value)}
              />
              <input
                type="password" style={inputStyle} value={newForChange} disabled={busy}
                placeholder={t('carrier.newPlaceholder')} autoComplete="new-password"
                onChange={(e) => setNewForChange(e.target.value)}
              />
              <input
                type="password" style={inputStyle} value={confirmForChange} disabled={busy}
                placeholder={t('carrier.confirmPlaceholder')} autoComplete="new-password"
                onChange={(e) => setConfirmForChange(e.target.value)}
              />
              <div style={rowStyle}>
                <button
                  style={btnPrimary} disabled={busy || !oldForChange || !newForChange}
                  onClick={() => void onChange()}
                >
                  {busy ? <Loader2 size={14} className="mnemo-spin" /> : <KeyRound size={14} />}
                  {t('carrier.changeConfirmBtn')}
                </button>
                <button
                  style={btnGhost} disabled={busy}
                  onClick={() => {
                    setChanging(false); setError(null);
                    setOldForChange(''); setNewForChange(''); setConfirmForChange('');
                  }}
                >
                  {t('carrier.cancelBtn')}
                </button>
              </div>
            </>
          )}
          <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.6 }}>
            {t('carrier.forgetExplain')}
          </p>
          <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.6 }} data-testid="carrier-lock-explain">
            {lockExplain}
          </p>
        </>
      )}

      {/* « Lock now » asks first: what it closes is said before it closes it.
          Portaled to body, as ResetSettings does: a transformed ancestor on the
          canvas plane would turn `position: fixed` into plane-relative placement. */}
      {confirmLock && createPortal(
        <div
          onClick={() => setConfirmLock(false)}
          style={{
            position: 'fixed', inset: 0, zIndex: 9999,
            background: 'color-mix(in srgb, var(--bg-panel) 72%, transparent)', backdropFilter: 'blur(6px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}
        >
          <div
            role="dialog" aria-modal="true" aria-labelledby="carrier-lock-title"
            onClick={(e) => e.stopPropagation()}
            style={{
              background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
              borderRadius: '12px', padding: '24px', width: '420px', maxWidth: '90vw',
              boxShadow: 'var(--shadow-panel)', display: 'flex', flexDirection: 'column', gap: '14px',
            }}
          >
            <h3 id="carrier-lock-title" style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: 'var(--text-primary)' }}>
              {t('carrier.lockConfirmTitle')}
            </h3>
            <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
              {lockExplain}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button type="button" style={btnGhost} onClick={() => setConfirmLock(false)} autoFocus>
                {t('carrier.cancelBtn')}
              </button>
              <button type="button" style={btnPrimary} onClick={lockNow} data-testid="carrier-lock-confirm">
                <Lock size={14} />{t('carrier.lockBtn')}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
