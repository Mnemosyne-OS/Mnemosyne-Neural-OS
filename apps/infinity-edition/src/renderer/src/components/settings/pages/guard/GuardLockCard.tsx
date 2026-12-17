// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GuardLockCard — Sentinel's lock in Settings (doc 152 §21.6): the code
 * (set, changed, removed; hashed in main and never shown again), the lock
 * switch, the entry delay, and which biometric this machine offers.
 *
 * The switch cannot turn on without a code: a lock nobody can open is no lock.
 * The code changes only while Sentinel is disarmed (main refuses otherwise).
 *
 * @module settings/pages/guard/GuardLockCard
 */
import { useEffect, useState } from 'react';
import { useI18n } from '../../../../i18n/useI18n';
import { HairlineToggle } from '../../../ui/HairlineToggle';
import { panelBtn, panelCard, panelField } from '../../panelStyles';
import { withGuardDeadline } from '../../../../lib/guard/guardState';
// guardModel only: guardLock carries node:crypto, which the renderer cannot load.
import { ENTRY_DELAYS_S, LOCK_CODE_MAX as CODE_MAX, LOCK_CODE_MIN as CODE_MIN } from '../../../../../../shared/guard/guardModel';

const row: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, fontSize: 12, color: 'var(--text-secondary)', minWidth: 0 };
const chip = (on: boolean): React.CSSProperties => ({
  ...panelBtn,
  padding: '3px 10px',
  color: on ? 'var(--text-primary)' : 'var(--text-muted)',
  borderColor: on ? 'var(--accent)' : 'var(--border-subtle)',
});
const muted: React.CSSProperties = { color: 'var(--text-muted)' };

type Info = { kind: 'loading' } | { kind: 'error'; error: string } | { kind: 'ok'; info: GuardLockInfo };

/** Settings › Sentinel › Avatar: the lock code, the lock switch, the entry delay, the biometric. */
export default function GuardLockCard({ settings, onSave, armed }: {
  settings: GuardSettings;
  onSave: (next: GuardSettings) => void;
  armed: boolean;
}) {
  const { t } = useI18n();
  const [info, setInfo] = useState<Info>({ kind: 'loading' });
  const [code, setCode] = useState('');
  const [confirm, setConfirm] = useState('');
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const s = settings;

  useEffect(() => {
    const api = window.mnemo?.guard;
    if (!api?.lockInfo) { setInfo({ kind: 'error', error: 'NO_BRIDGE' }); return; }
    let cancelled = false;
    void withGuardDeadline('guard:lockInfo', api.lockInfo())
      .then(r => { if (!cancelled) setInfo(r.success && r.data ? { kind: 'ok', info: r.data } : { kind: 'error', error: r.error ?? '—' }); })
      .catch(err => { if (!cancelled) setInfo({ kind: 'error', error: err instanceof Error ? err.message : String(err) }); });
    return () => { cancelled = true; };
  }, []);

  const codeSet = info.kind === 'ok' && info.info.codeSet;

  const saveCode = async (clear: boolean) => {
    const api = window.mnemo?.guard;
    if (!api?.setCode) return;
    setMsg(null);
    if (!clear) {
      const n = [...code].length;
      if (n < CODE_MIN || n > CODE_MAX) { setMsg({ text: t('guard.lock.codeBad'), bad: true }); return; }
      if (code !== confirm) { setMsg({ text: t('guard.lock.codeMismatch'), bad: true }); return; }
    }
    setBusy(true);
    try {
      const r = await withGuardDeadline('guard:setCode', api.setCode(clear ? { clear: true } : { code }));
      if (r.success && r.data) {
        setInfo({ kind: 'ok', info: r.data });
        setCode('');
        setConfirm('');
        setMsg({ text: t(clear ? 'guard.lock.codeCleared' : 'guard.lock.codeSaved'), bad: false });
        // Main turned the lock off with the code; the page follows.
        if (clear && s.lock) onSave({ ...s, lock: false });
      } else {
        setMsg({ text: r.error === 'ARMED' ? t('guard.lock.codeArmed') : r.error === 'BAD_CODE' ? t('guard.lock.codeBad') : t('guard.set.saveError', { error: r.error ?? '—' }), bad: true });
      }
    } catch (err) {
      setMsg({ text: t('guard.set.saveError', { error: err instanceof Error ? err.message : String(err) }), bad: true });
    } finally {
      setBusy(false);
    }
  };

  const bioLine = info.kind === 'loading'
    ? t('guard.lock.bioChecking')
    : info.kind === 'error'
      ? t('guard.lock.bio.none')
      : t(`guard.lock.bio.${info.info.biometric ?? 'none'}`);

  return (
    <div style={{ ...panelCard, display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="guard-lock-card">
      <p style={{ fontSize: 12, margin: 0, ...muted }}>{t('guard.lock.cardHint')}</p>
      <p style={{ fontSize: 12, margin: 0, color: 'var(--accent-warning)' }}>{t('guard.lock.limits')}</p>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12, color: 'var(--text-secondary)' }}>
        <span>{t('guard.lock.code')}</span>
        <span style={muted}>{t('guard.lock.codeHint')}</span>
        <span data-testid="guard-lock-code-state" style={{ color: codeSet ? 'var(--accent-success-text)' : 'var(--text-muted)' }}>
          {codeSet ? t('guard.lock.codeSet') : t('guard.lock.codeNone')}
        </span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <input type="password" autoComplete="new-password" maxLength={CODE_MAX} value={code} disabled={armed || busy}
            aria-label={t('guard.lock.codeNew')} placeholder={t('guard.lock.codeNew')}
            style={{ ...panelField, flex: '1 1 160px' }} onChange={e => setCode(e.target.value)} data-testid="guard-lock-code" />
          <input type="password" autoComplete="new-password" maxLength={CODE_MAX} value={confirm} disabled={armed || busy}
            aria-label={t('guard.lock.codeConfirm')} placeholder={t('guard.lock.codeConfirm')}
            style={{ ...panelField, flex: '1 1 160px' }} onChange={e => setConfirm(e.target.value)} data-testid="guard-lock-confirm"
            onKeyDown={e => { if (e.key === 'Enter') void saveCode(false); }} />
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button type="button" style={panelBtn} disabled={armed || busy || !code} onClick={() => { void saveCode(false); }} data-testid="guard-lock-save">
            {t('guard.lock.codeSave')}
          </button>
          {codeSet && (
            <button type="button" style={panelBtn} disabled={armed || busy} onClick={() => { void saveCode(true); }} data-testid="guard-lock-clear">
              {t('guard.lock.codeClear')}
            </button>
          )}
        </div>
        {armed && <span style={muted}>{t('guard.lock.codeArmed')}</span>}
        {msg && <span role={msg.bad ? 'alert' : 'status'} style={{ color: msg.bad ? 'var(--accent-warning)' : 'var(--accent-success-text)' }} data-testid="guard-lock-msg">{msg.text}</span>}
      </div>

      <div style={{ ...row, borderTop: '1px solid var(--border-subtle)', paddingTop: 12 }}>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span>{t('guard.lock.lock')}</span>
          <span style={muted}>{t('guard.lock.lockHint')}</span>
        </span>
        <HairlineToggle on={s.lock && codeSet} disabled={!codeSet || armed} onToggle={() => onSave({ ...s, lock: !s.lock })} />
      </div>

      <div style={row}>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span>{t('guard.lock.entryDelay')}</span>
          <span style={muted}>{t('guard.lock.entryDelayHint')}</span>
        </span>
        <span style={{ display: 'flex', gap: 6 }}>
          {ENTRY_DELAYS_S.map(d => (
            <button key={d} type="button" style={chip(s.entryDelayS === d)} aria-pressed={s.entryDelayS === d} disabled={armed}
              onClick={() => onSave({ ...s, entryDelayS: d })}>
              {t('guard.set.seconds', { n: String(d) })}
            </button>
          ))}
        </span>
      </div>

      <p style={{ fontSize: 12, margin: 0, ...muted }} data-testid="guard-lock-bio">{bioLine}</p>
    </div>
  );
}
