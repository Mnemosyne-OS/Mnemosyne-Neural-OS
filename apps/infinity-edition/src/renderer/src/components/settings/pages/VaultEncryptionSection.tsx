// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useState, useEffect, useCallback, useRef } from 'react';
import { Lock, LockOpen, ShieldCheck, Loader2, Copy, Check, AlertTriangle, KeyRound } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { copyToClipboard } from '../../../utils/clipboard';

/**
 * VaultEncryptionSection — opt-in activation of SQLCipher at-rest encryption.
 *
 * The flow is deliberately a small state machine so the UI can never arm without
 * the user having seen AND confirmed the recovery phrase:
 *   idle → phrase (shown once) → confirm (spot-check quiz) → armed
 * plus a `restore` branch for a fresh machine, and a `verify` affordance once armed.
 *
 * The 3 loading/error/data states are all handled (CLAUDE rule 11). No key or
 * phrase is ever stored in the renderer beyond the single activation flow.
 *
 * 2026-11-14, security-encryption-blocked-and-stale: the state was read at
 * mount only, and the Security tab is never unmounted, so « set a carrier
 * passphrase first » stayed on screen after the passphrase was set in the card
 * next to it. `carrierVersion` changes when that card changes something, and
 * the state is read again (only at rest: never in the middle of the 24 words).
 * The « set a passphrase first » branch gets a button to the passphrase form.
 *
 * Second pass: a status read that FAILS moves the card back to the state it
 * last read, never to « idle » by default. Each passphrase action reads it
 * again now, and an armed install whose read failed used to show « the memory
 * is stored in cleartext » and « Enable encryption ».
 */

type Phase = 'loading' | 'idle' | 'armed' | 'phrase' | 'confirm' | 'restoring' | 'working';

interface Status {
  armed: boolean;
  /** Stores still in cleartext: armed, migrated at the next start. */
  cleartextStores?: number;
  envelope: 'os-keystore' | null;
  createdAt: string | null;
  osKeystoreAvailable: boolean;
  activationPending: boolean;
  /**
   * False while the only envelope is machine-bound. The activation flow is then
   * withheld entirely — see the NOT YET PORTABLE block below and doc 65 §3 F10.
   * Absent from an older main process, so it is treated as false.
   */
  portableEnvelopeAvailable?: boolean;
  /**
   * Whether arming RIGHT NOW would produce a key that can leave this machine —
   * i.e. a portable build AND a carrier passphrase actually set. This is the
   * real gate; `portableEnvelopeAvailable` only explains which sentence to show.
   * Absent from an older main process, so it is treated as false.
   */
  portableArmingPossible?: boolean;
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
};
const inputStyle: React.CSSProperties = {
  width: '100%', padding: '9px 10px', background: 'rgba(255,255,255,0.03)',
  border: '1px solid var(--border-subtle)', borderRadius: '8px',
  color: 'var(--text-primary)', fontSize: '12px', outline: 'none',
};

interface Props {
  /** Changes each time the carrier passphrase card changed something: the state is read again. */
  carrierVersion?: number;
  /** Brings the focus to the carrier passphrase form (the prerequisite of arming). */
  onSetCarrierPassphrase?: () => void;
}

export default function VaultEncryptionSection({ carrierVersion = 0, onSetCarrierPassphrase }: Props) {
  const { t } = useI18n();
  const [phase, setPhase] = useState<Phase>('loading');
  // Read by the carrier refresh below without making it re-run on each phase change.
  const phaseRef = useRef<Phase>(phase);
  useEffect(() => { phaseRef.current = phase; }, [phase]);
  const [status, setStatus] = useState<Status | null>(null);
  // The status last READ from main, for a refresh that fails (it has no answer of its own).
  const statusRef = useRef<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Activation flow state
  const [words, setWords] = useState<string[]>([]);
  const [phrase, setPhrase] = useState('');
  const [copied, setCopied] = useState(false);
  const [confirmPositions, setConfirmPositions] = useState<number[]>([]);
  const [answers, setAnswers] = useState<Record<number, string>>({});

  // Restore + verify
  const [restorePhrase, setRestorePhrase] = useState('');
  const [verifyPhrase, setVerifyPhraseInput] = useState('');
  const [verifyResult, setVerifyResult] = useState<'ok' | 'bad' | null>(null);

  const refresh = useCallback(async () => {
    // A failed read changes nothing it did not read: the card goes back to the
    // state it last read (armed stays armed), with the error above it. Not the
    // current phase as is: a read is also the way out of `working` and `restoring`.
    const failed = (message: string) => {
      console.warn('[ENCRYPTION] status did not read:', message);
      setError(message);
      setPhase(statusRef.current?.armed ? 'armed' : 'idle');
    };
    try {
      const res = await window.mnemo.vaultEncryption.status();
      if (!res.success || !res.data) { failed(res.error ?? 'status failed'); return; }
      statusRef.current = res.data;
      setStatus(res.data);
      // No caller sets an error and then reads: an error still on screen is a
      // failed read's, and this read answered.
      setError(null);
      setPhase(res.data.armed ? 'armed' : 'idle');
    } catch (err) {
      failed((err as Error).message);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  // The carrier passphrase decides whether arming is possible: read the state
  // again when it changed. At rest only: a refresh in the middle of the phrase
  // or the quiz would throw away the words on screen.
  useEffect(() => {
    if (carrierVersion === 0) return;
    if (phaseRef.current === 'idle' || phaseRef.current === 'armed') void refresh();
  }, [carrierVersion, refresh]);

  /**
   * Maps a main-side error code to a translated, human message.
   *
   * 🪤 `t()` answers with the KEY when the locale has no entry, so it is never
   * falsy and the old `t(k) || generic` never reached its fallback: an unlisted
   * code printed `vaultEncryption.err.SOMETHING` at the user. Comparing against
   * the key is how `lib/modelErrors` already tells "translated" from "missing".
   */
  const msg = (code: string | undefined): string => {
    const key = `vaultEncryption.err.${code}`;
    const said = t(key);
    return said === key ? t('vaultEncryption.err.generic') : said;
  };

  async function begin() {
    setError(null); setNotice(null);
    setPhase('working');
    try {
      const res = await window.mnemo.vaultEncryption.begin();
      if (!res.success || !res.data) { setError(msg(res.error)); setPhase('idle'); return; }
      setWords(res.data.words);
      setPhrase(res.data.phrase);
      setConfirmPositions(res.data.confirmPositions);
      setAnswers({});
      setPhase('phrase');
    } catch (err) { setError((err as Error).message); setPhase('idle'); }
  }

  async function cancel() {
    try { await window.mnemo.vaultEncryption.cancel(); } catch { /* best effort */ }
    setWords([]); setPhrase(''); setConfirmPositions([]); setAnswers({});
    setPhase('idle');
  }

  async function confirm() {
    setError(null);
    setPhase('working');
    try {
      const res = await window.mnemo.vaultEncryption.confirm(answers);
      if (!res.success) {
        if (res.error === 'MIGRATION_INCOMPLETE' && res.data) {
          // Key IS armed; some vaults were busy. Tell the user a restart finishes it.
          setNotice(t('vaultEncryption.migrationIncomplete'));
          await refresh();
          return;
        }
        setError(msg(res.error));
        setPhase('confirm');
        return;
      }
      // The button arms only; the next start migrates the vaults (C02).
      const migrated = res.data?.migrated ?? 0;
      setNotice(res.data?.restartRecommended
        ? t('vaultEncryption.armedAtRestart')
        : migrated > 0
          ? t('vaultEncryption.armedMigrated').replace('{count}', String(migrated))
          : t('vaultEncryption.armedNoData'));
      setPhrase(''); setWords([]); setAnswers({});
      await refresh();
    } catch (err) { setError((err as Error).message); setPhase('confirm'); }
  }

  async function restore() {
    setError(null); setNotice(null);
    setPhase('restoring');
    try {
      const res = await window.mnemo.vaultEncryption.restore(restorePhrase);
      if (!res.success) { setError(msg(res.error)); setPhase('idle'); return; }
      setRestorePhrase('');
      setNotice(t('vaultEncryption.restored'));
      await refresh();
    } catch (err) { setError((err as Error).message); setPhase('idle'); }
  }

  async function runVerify() {
    setVerifyResult(null);
    try {
      const res = await window.mnemo.vaultEncryption.verifyPhrase(verifyPhrase);
      setVerifyResult(res.success && res.data?.matches ? 'ok' : 'bad');
    } catch { setVerifyResult('bad'); }
  }

  /**
   * 🪤 NOT `navigator.clipboard`: it rejects whenever this window lacks focus,
   * so this button did nothing at all — on the recovery phrase, of all things,
   * where the old catch even excused it with "the words are visible anyway".
   * The house helper tries the host's own clipboard first and reports whether
   * anything actually landed.
   */
  function copyPhrase() {
    void copyToClipboard(phrase).then(ok => {
      if (!ok) { console.warn('[ENCRYPTION] the phrase did not reach the clipboard'); return; }
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  const allAnswered = confirmPositions.length > 0 && confirmPositions.every(p => (answers[p] ?? '').trim().length > 0);

  // ── Header (always shown) ───────────────────────────────────────────────────
  const header = (
    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
      {status?.armed ? <Lock size={18} color="var(--accent-strong, #6c7cff)" /> : <LockOpen size={18} color="var(--text-muted)" />}
      <div>
        <h3 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--text-primary)', margin: 0 }}>
          {t('vaultEncryption.title')}
        </h3>
        <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '2px 0 0' }}>
          {t('vaultEncryption.subtitle')}
        </p>
      </div>
    </div>
  );

  if (phase === 'loading') {
    return (
      <div style={cardStyle}>
        {header}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-muted)', fontSize: '13px' }}>
          <Loader2 size={16} className="mnemo-spin" /> {t('common.loading')}
        </div>
      </div>
    );
  }

  return (
    <div style={cardStyle}>
      {header}

      {error && (
        <div style={{ padding: '10px 12px', borderRadius: '8px', background: 'rgba(220,80,80,0.06)', border: '1px solid rgba(220,80,80,0.2)', fontSize: '12px', color: 'rgba(240,120,120,1)', display: 'flex', gap: '8px', alignItems: 'center' }}>
          <AlertTriangle size={14} /> {error}
        </div>
      )}
      {notice && (
        <div style={{ padding: '10px 12px', borderRadius: '8px', background: 'rgba(50,220,130,0.06)', border: '1px solid rgba(50,220,130,0.2)', fontSize: '12px', color: 'rgba(100,240,160,1)', display: 'flex', gap: '8px', alignItems: 'center' }}>
          <ShieldCheck size={14} /> {notice}
        </div>
      )}

      {/* ── ARMED ─────────────────────────────────────────────────────────── */}
      {phase === 'armed' && status && (
        <>
          <div style={{ fontSize: '13px', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ShieldCheck size={15} color="var(--accent-strong, #6c7cff)" />
            {(status.cleartextStores ?? 0) > 0
              ? t('vaultEncryption.armedPendingStatus')
              : t('vaultEncryption.armedStatus')}
            {status.createdAt && (
              <span style={{ color: 'var(--text-muted)' }}>
                · {new Date(status.createdAt).toLocaleDateString()}
              </span>
            )}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
            {t('vaultEncryption.verifyHint')}
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <input
              style={inputStyle}
              placeholder={t('vaultEncryption.verifyPlaceholder')}
              value={verifyPhrase}
              onChange={e => { setVerifyPhraseInput(e.target.value); setVerifyResult(null); }}
            />
            <button style={btnGhost} onClick={runVerify} disabled={!verifyPhrase.trim()}>
              {t('vaultEncryption.verifyBtn')}
            </button>
          </div>
          {verifyResult === 'ok' && (
            <div style={{ fontSize: '12px', color: 'rgba(100,240,160,1)', display: 'flex', gap: '6px', alignItems: 'center' }}>
              <Check size={13} /> {t('vaultEncryption.verifyOk')}
            </div>
          )}
          {verifyResult === 'bad' && (
            <div style={{ fontSize: '12px', color: 'rgba(240,120,120,1)', display: 'flex', gap: '6px', alignItems: 'center' }}>
              <AlertTriangle size={13} /> {t('vaultEncryption.verifyBad')}
            </div>
          )}
        </>
      )}

      {/* ── NOT YET PORTABLE — no way to arm ───────────────────────────────
          [DOC-65-F10] The only envelope on offer is machine-bound: a key armed
          today cannot be decrypted anywhere else, and migrating a live one later
          is the single unrecoverable step in the storage plan. So the flow is
          withheld rather than offered with a warning nobody reads. `restore`
          stays available — it needs a phrase the user already holds, and blocking
          a legitimate recovery would be the worse failure.
          Self-releasing: the main process derives this from the envelopes the
          build can actually produce (vaultKeyStore.SUPPORTED_ENVELOPES). */}
      {phase === 'idle' && status && !status.portableEnvelopeAvailable && (
        <>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.6 }}>
            {t('vaultEncryption.notPortableYet')}
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button style={btnGhost} onClick={() => setPhase('restoring')}>
              {t('vaultEncryption.restoreLink')}
            </button>
          </div>
        </>
      )}

      {/* ── PORTABLE BUILD, BUT NO CARRIER PASSPHRASE ─────────────────────────
          [DOC-65-F10] The build can seal portably, yet arming right now would
          still machine-bind the key: sealedFile picks the envelope from whether
          a carrier passphrase is set, not from what the build supports. Unlike
          the block above, this one the user can fix — so it says how, and points
          at the section that does it, rather than just withholding the flow. */}
      {phase === 'idle' && status?.portableEnvelopeAvailable && !status.portableArmingPossible && (
        <>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.6 }}>
            {t('vaultEncryption.err.CARRIER_PASSPHRASE_REQUIRED')}
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {onSetCarrierPassphrase && (
              <button style={btnPrimary} onClick={onSetCarrierPassphrase} data-testid="vault-encryption-set-carrier">
                <KeyRound size={14} /> {t('carrier.setBtn')}
              </button>
            )}
            <button style={btnGhost} onClick={() => setPhase('restoring')}>
              {t('vaultEncryption.restoreLink')}
            </button>
          </div>
        </>
      )}

      {/* ── IDLE (not armed) ──────────────────────────────────────────────── */}
      {phase === 'idle' && status?.portableEnvelopeAvailable && status.portableArmingPossible && (
        <>
          {status && !status.osKeystoreAvailable && (
            <div style={{ fontSize: '12px', color: 'rgba(240,180,100,1)', display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
              <AlertTriangle size={14} style={{ marginTop: 1 }} />
              {t('vaultEncryption.noKeystore')}
            </div>
          )}
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.6 }}>
            {t('vaultEncryption.idleExplain')}
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              style={{ ...btnPrimary, opacity: status?.osKeystoreAvailable ? 1 : 0.5, cursor: status?.osKeystoreAvailable ? 'pointer' : 'not-allowed' }}
              onClick={begin}
              disabled={!status?.osKeystoreAvailable}
            >
              <Lock size={14} /> {t('vaultEncryption.enableBtn')}
            </button>
            <button style={btnGhost} onClick={() => setPhase('restoring')}>
              {t('vaultEncryption.restoreLink')}
            </button>
          </div>
        </>
      )}

      {/* ── PHRASE (shown once) ───────────────────────────────────────────── */}
      {phase === 'phrase' && (
        <>
          <div style={{ fontSize: '12px', color: 'rgba(240,180,100,1)', lineHeight: 1.6, display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
            <AlertTriangle size={15} style={{ marginTop: 1, flexShrink: 0 }} />
            <span>{t('vaultEncryption.phraseWarning')}</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
            {words.map((w, i) => (
              <div key={i} style={{ display: 'flex', gap: '6px', alignItems: 'baseline', padding: '6px 8px', background: 'rgba(255,255,255,0.03)', borderRadius: '6px', border: '1px solid var(--border-subtle)' }}>
                <span style={{ fontSize: '10px', color: 'var(--text-muted)', minWidth: '16px', textAlign: 'right' }}>{i + 1}</span>
                <span style={{ fontSize: '12px', color: 'var(--text-primary)', fontFamily: 'monospace' }}>{w}</span>
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button style={btnGhost} onClick={copyPhrase}>
              {copied ? <><Check size={13} /> {t('vaultEncryption.copied')}</> : <><Copy size={13} /> {t('vaultEncryption.copy')}</>}
            </button>
            <button style={btnPrimary} onClick={() => setPhase('confirm')}>
              {t('vaultEncryption.wroteItDown')}
            </button>
            <button style={btnGhost} onClick={cancel}>{t('common.cancel')}</button>
          </div>
        </>
      )}

      {/* ── CONFIRM (spot-check quiz) ─────────────────────────────────────── */}
      {phase === 'confirm' && (
        <>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.6 }}>
            {t('vaultEncryption.confirmExplain')}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {confirmPositions.map(pos => (
              <div key={pos} style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)', minWidth: '84px' }}>
                  {t('vaultEncryption.wordN').replace('{n}', String(pos))}
                </span>
                <input
                  style={inputStyle}
                  value={answers[pos] ?? ''}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={e => setAnswers(a => ({ ...a, [pos]: e.target.value }))}
                />
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button style={{ ...btnPrimary, opacity: allAnswered ? 1 : 0.5, cursor: allAnswered ? 'pointer' : 'not-allowed' }} onClick={confirm} disabled={!allAnswered}>
              <Lock size={14} /> {t('vaultEncryption.confirmBtn')}
            </button>
            <button style={btnGhost} onClick={() => setPhase('phrase')}>{t('vaultEncryption.backToPhrase')}</button>
            <button style={btnGhost} onClick={cancel}>{t('common.cancel')}</button>
          </div>
        </>
      )}

      {/* ── RESTORE (fresh machine) ───────────────────────────────────────── */}
      {phase === 'restoring' && (
        <>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.6 }}>
            {t('vaultEncryption.restoreExplain')}
          </div>
          <textarea
            style={{ ...inputStyle, minHeight: '64px', resize: 'vertical', fontFamily: 'monospace' }}
            placeholder={t('vaultEncryption.restorePlaceholder')}
            value={restorePhrase}
            onChange={e => setRestorePhrase(e.target.value)}
          />
          <div style={{ display: 'flex', gap: '8px' }}>
            <button style={{ ...btnPrimary, opacity: restorePhrase.trim() ? 1 : 0.5, cursor: restorePhrase.trim() ? 'pointer' : 'not-allowed' }} onClick={restore} disabled={!restorePhrase.trim()}>
              {t('vaultEncryption.restoreBtn')}
            </button>
            <button style={btnGhost} onClick={() => { setRestorePhrase(''); setError(null); void refresh(); }}>
              {t('common.cancel')}
            </button>
          </div>
        </>
      )}

      {/* ── WORKING ───────────────────────────────────────────────────────── */}
      {phase === 'working' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-muted)', fontSize: '13px' }}>
          <Loader2 size={16} className="mnemo-spin" /> {t('common.loading')}
        </div>
      )}
    </div>
  );
}
