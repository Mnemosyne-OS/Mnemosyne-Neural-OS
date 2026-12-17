// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MailSettings — Settings › Mail (doc 154 lot 8): the account the recap mail
 * goes out from, and the inbox the morning briefing may glance at.
 *
 * IMAP + SMTP with an APP PASSWORD the person types here. It goes to main
 * once, is sealed there (doc 35), and never comes back: this page shows
 * « mot de passe enregistré », never the value, and the field stays empty.
 *
 * Presets fill hosts and ports only (Gmail, Outlook, iCloud, Proton Bridge);
 * each field stays editable. « Vérifier » connects to both servers and leaves,
 * sending nothing; it checks what is on screen, saved or not.
 *
 * « Dans le briefing » is OFF until ticked: the briefing reads the unread
 * count and the last five senders' names and subjects, nothing else.
 *
 * Three states: reading, unreadable (said, and a save replaces it on the
 * person's click), and the form.
 *
 * « Enregistrer » is lit only while the form differs from what is saved
 * (values compared, never a « touched » flag), and leaving the page with such
 * a difference asks first (`useSettingsLeaveGuard`, doc 154 §8.1). With the
 * Gmail preset, the six-step guide replaces the one-line hint.
 *
 * @module settings/pages/MailSettings
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Loader2, Mail, ShieldCheck, Trash2, XCircle } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { withDeadlineCode, withIpcTimeout } from '../../../lib/ipcTimeout';
import { panelBtn, panelCard, panelField } from '../panelStyles';
import { SettingsPageHeader } from '../SettingsPageHeader';
import { mailErrorText } from '../../mail/mailErrors';
import { MAIL_PRESETS, type MailAccount, type MailPresetId, type MailSecurity } from '../../../../../shared/mail/mailConfig';
import { useSettingsLeaveGuard } from '../settingsLeaveGuard';
import { gmailGuideDone, mailFormDirty } from './mailFormModel';
import GmailGuide from './GmailGuide';
import { SettingsCard } from '../SettingsCard';
import { settingsCardGrid } from '../settingsLayout';

type Status = { k: 'loading' } | { k: 'error'; code: string } | { k: 'ready'; state: 'none' | 'unreadable' | 'ok'; hasPassword: boolean };
type Verdict = { imap: string; smtp: string } | { error: string } | null;

const PRESET_IDS: Array<MailPresetId | 'custom'> = ['gmail', 'outlook', 'icloud', 'proton', 'custom'];

const EMPTY: MailAccount = {
  preset: 'gmail', imap: { ...MAIL_PRESETS.gmail.imap }, smtp: { ...MAIL_PRESETS.gmail.smtp }, user: '', inBriefing: false,
};

const ROW: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '5px 0' };
const LBL: React.CSSProperties = { fontSize: 11.5, color: 'var(--text-secondary)', minWidth: 110 };
const HINT: React.CSSProperties = { fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.5 };

function chip(on: boolean): React.CSSProperties {
  return {
    ...panelBtn, borderRadius: 999,
    ...(on ? { border: '1px solid var(--accent-green)', color: 'var(--accent-green)', background: 'color-mix(in srgb, var(--accent-green) 12%, transparent)' } : {}),
  };
}

/** The page. */
export default function MailSettings(): JSX.Element {
  const { t } = useI18n();
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const [status, setStatus] = useState<Status>({ k: 'loading' });
  const [acc, setAcc] = useState<MailAccount>(EMPTY);
  // What is saved, as the form would show it: the comparison point of the
  // Save button and of the leave guard.
  const [baseline, setBaseline] = useState<MailAccount>(EMPTY);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<'save' | 'verify' | 'forget' | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [verdict, setVerdict] = useState<Verdict>(null);
  const [armedForget, setArmedForget] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await withIpcTimeout(window.mnemo.mail.status(), 'mail.status');
      if (!alive.current) return;
      if (!res?.success || !res.data) { setStatus({ k: 'error', code: res?.error ?? 'MAIL_FAILED' }); return; }
      const stored = res.data.account ?? EMPTY;
      setAcc(stored);
      setBaseline(stored);
      setStatus({ k: 'ready', state: res.data.state, hasPassword: res.data.hasPassword });
    } catch (err) {
      console.warn('[MAIL] status unreadable:', err instanceof Error ? err.message : err);
      if (alive.current) setStatus({ k: 'error', code: 'TIMEOUT' });
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const pickPreset = (id: MailPresetId | 'custom') => {
    setVerdict(null);
    setAcc((a) => (id === 'custom' ? { ...a, preset: 'custom' } : { ...a, preset: id, imap: { ...MAIL_PRESETS[id].imap }, smtp: { ...MAIL_PRESETS[id].smtp } }));
  };
  const setServer = (which: 'imap' | 'smtp', patch: Partial<MailAccount['imap']>) => {
    setVerdict(null);
    setAcc((a) => ({ ...a, preset: 'custom', [which]: { ...a[which], ...patch } }));
  };

  /** Save what is on screen. `true` = saved (the leave guard then lets the person go). */
  const save = async (): Promise<boolean> => {
    setBusy('save'); setSaved(null);
    try {
      const res = await withDeadlineCode(window.mnemo.mail.save({ account: acc, ...(password ? { password } : {}) }), 'TIMEOUT');
      if (!alive.current) return res?.success === true;
      if (!res?.success) { setSaved(mailErrorText(res?.error ?? 'MAIL_FAILED', t)); return false; }
      // The baseline moves BEFORE the reload, so the button does not flash on
      // between the save and the stored account coming back.
      setBaseline(acc);
      setPassword('');
      setSaved(t('mail.settings.saved'));
      await load();
      return true;
    } catch (err) {
      // The bridge's own deadline rejects with the bare code; anything else is a bridge that threw.
      if (alive.current) setSaved(mailErrorText(err instanceof Error && err.message === 'TIMEOUT' ? 'TIMEOUT' : 'MAIL_FAILED', t));
      return false;
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  const dirty = status.k === 'ready' && mailFormDirty(acc, baseline, password);
  useSettingsLeaveGuard(dirty, save);

  const verify = async () => {
    setBusy('verify'); setVerdict(null);
    try {
      // The deadline is main's (15 s per server); this one only guards a bridge that never answers.
      const res = await withIpcTimeout(window.mnemo.mail.verify({ account: acc, ...(password ? { password } : {}) }), 'mail.verify', 40_000);
      if (!alive.current) return;
      setVerdict(res?.success && res.data ? res.data : { error: res?.error ?? 'MAIL_FAILED' });
    } catch (err) {
      console.warn('[MAIL] verify not served:', err instanceof Error ? err.message : err);
      if (alive.current) setVerdict({ error: 'TIMEOUT' });
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  const forget = async () => {
    if (!armedForget) { setArmedForget(true); return; }
    setBusy('forget'); setArmedForget(false);
    try {
      const res = await withIpcTimeout(window.mnemo.mail.save({ forget: true }), 'mail.save');
      if (!alive.current) return;
      if (!res?.success) { setSaved(mailErrorText(res?.error ?? 'MAIL_FAILED', t)); return; }
      setAcc(EMPTY); setBaseline(EMPTY); setPassword(''); setVerdict(null); setSaved(t('mail.settings.forgotten'));
      await load();
    } catch (err) {
      console.warn('[MAIL] forget not served:', err instanceof Error ? err.message : err);
      if (alive.current) setSaved(mailErrorText('TIMEOUT', t));
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  const leg = (name: 'IMAP' | 'SMTP', code: string) => (
    <span data-testid={`mail-verdict-${name.toLowerCase()}`} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: code === 'ok' ? 'var(--accent-green)' : 'var(--accent-danger)' }}>
      {code === 'ok' ? <CheckCircle2 size={13} /> : <XCircle size={13} />} {name} · {code === 'ok' ? t('mail.settings.legOk') : mailErrorText(code, t)}
    </span>
  );

  const server = (which: 'imap' | 'smtp') => (
    <div style={ROW}>
      <span style={LBL}>{which.toUpperCase()}</span>
      <input data-testid={`mail-${which}-host`} aria-label={t(`mail.settings.${which}Host`)} value={acc[which].host} onChange={(e) => setServer(which, { host: e.target.value })} style={{ ...panelField, flex: '1 1 200px' }} />
      <input data-testid={`mail-${which}-port`} aria-label={t('mail.settings.port')} type="number" min={1} max={65535} value={acc[which].port} onChange={(e) => setServer(which, { port: Number(e.target.value) })} style={{ ...panelField, width: 80 }} />
      <select data-testid={`mail-${which}-security`} aria-label={t('mail.settings.security')} value={acc[which].security} onChange={(e) => setServer(which, { security: e.target.value as MailSecurity })} style={panelField}>
        <option value="tls">{t('mail.settings.tls')}</option>
        <option value="starttls">{t('mail.settings.starttls')}</option>
      </select>
    </div>
  );

  const note = acc.preset !== 'custom' ? MAIL_PRESETS[acc.preset].note : undefined;
  const verifiedOk = verdict !== null && !('error' in verdict) && verdict.imap === 'ok' && verdict.smtp === 'ok';
  const guideDone = useMemo(() => gmailGuideDone({
    user: acc.user,
    typedPassword: password,
    hasStoredPassword: status.k === 'ready' && status.hasPassword,
    verifiedOk,
    savedAndClean: status.k === 'ready' && status.state === 'ok' && status.hasPassword && !dirty,
  }), [acc.user, password, status, verifiedOk, dirty]);
  const canSave = dirty && busy === null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }} data-testid="mail-settings">
      <SettingsPageHeader icon={<Mail size={18} />} title={t('mail.settings.title')} subtitle={t('mail.settings.subtitle')} />

      {status.k === 'loading' && <span style={HINT}><Loader2 size={12} className="mnemo-spin" /> {t('mail.settings.loading')}</span>}
      {status.k === 'error' && <span role="alert" style={{ fontSize: 12, color: 'var(--accent-danger)' }}>{mailErrorText(status.code, t)}</span>}

      {/* 2026-10-23, the shape of the other settings pages: the account and the
          servers side by side, one Save under both (it saves the whole form). */}
      {status.k === 'ready' && (
        <>
          {status.state === 'unreadable' && (
            <p role="alert" data-testid="mail-unreadable" style={{ fontSize: 12, color: 'var(--accent-danger)', margin: 0 }}>{t('mail.settings.unreadable')}</p>
          )}
        <div style={settingsCardGrid}>
        <SettingsCard title={t('mail.settings.card.account')}>
        <div>

          <div style={{ ...ROW, paddingTop: 0 }}>
            {PRESET_IDS.map((id) => (
              <button key={id} type="button" data-testid={`mail-preset-${id}`} aria-pressed={acc.preset === id} onClick={() => pickPreset(id)} style={chip(acc.preset === id)}>
                {t(`mail.preset.${id}`)}
              </button>
            ))}
          </div>
          {acc.preset === 'gmail' && <GmailGuide done={guideDone} />}
          {note === 'oauth-only-personal' && <p data-testid="mail-note-outlook" style={{ ...HINT, color: 'var(--accent-danger)' }}>{t('mail.settings.outlookHint')}</p>}
          {note === 'bridge-loopback' && <p style={HINT}>{t('mail.settings.protonHint')}</p>}

          <div style={ROW}>
            <span style={LBL}>{t('mail.settings.user')}</span>
            <input data-testid="mail-user" type="email" autoComplete="off" value={acc.user} onChange={(e) => { setVerdict(null); setAcc((a) => ({ ...a, user: e.target.value })); }} style={{ ...panelField, flex: '1 1 220px' }} />
          </div>
          <div style={ROW}>
            <span style={LBL}>{t('mail.settings.fromName')}</span>
            <input data-testid="mail-from-name" value={acc.fromName ?? ''} onChange={(e) => setAcc((a) => ({ ...a, fromName: e.target.value }))} style={{ ...panelField, flex: '1 1 220px' }} />
          </div>
          <div style={ROW}>
            <span style={LBL}>{t('mail.settings.password')}</span>
            <input
              data-testid="mail-password"
              type="password"
              autoComplete="new-password"
              value={password}
              placeholder={status.hasPassword ? t('mail.settings.passwordStored') : t('mail.settings.passwordPlaceholder')}
              onChange={(e) => { setVerdict(null); setPassword(e.target.value); }}
              style={{ ...panelField, flex: '1 1 220px' }}
            />
            <span style={{ ...HINT, display: 'flex', alignItems: 'center', gap: 4 }}><ShieldCheck size={12} /> {t('mail.settings.sealed')}</span>
          </div>
        </div>
        </SettingsCard>

        <SettingsCard title={t('mail.settings.card.servers')}>
        <div>
          {server('imap')}
          {server('smtp')}
        </div>
        </SettingsCard>

        {/* 2026-11-14 (MAIL-1): the briefing box has a card of its own, titled
            like the briefing's card in Settings › Notifications. Under the
            IMAP and SMTP ports, nobody looking for the briefing found it. Still
            saved by « Save » with the rest of the form. */}
        <SettingsCard title={t('settings.briefing.title')}>
          <label style={{ ...ROW, cursor: 'pointer', paddingTop: 0 }}>
            <input type="checkbox" data-testid="mail-in-briefing" checked={acc.inBriefing} onChange={(e) => setAcc((a) => ({ ...a, inBriefing: e.target.checked }))} style={{ accentColor: 'var(--accent-green)' }} />
            <span>
              <span style={{ fontSize: 12.5 }}>{t('mail.settings.inBriefing')}</span>
              <span style={{ ...HINT, display: 'block' }}>{t('mail.settings.inBriefingHint')}</span>
            </span>
          </label>
        </SettingsCard>
        </div>

        <div style={panelCard}>
          <div style={{ ...ROW, paddingTop: 0 }}>
            <button
              type="button"
              data-testid="mail-save"
              disabled={!canSave}
              onClick={() => void save()}
              // Lit = green-tinted glass; off = the quiet button, faded, so « nothing to save » reads at a glance.
              style={canSave
                ? { ...panelBtn, color: 'var(--accent-green)', border: '1px solid var(--accent-green)', background: 'color-mix(in srgb, var(--accent-green) 14%, var(--bg-surface))' }
                : { ...panelBtn, color: 'var(--text-muted)', opacity: 0.55, cursor: 'default' }}
            >
              {busy === 'save' ? <Loader2 size={12} className="mnemo-spin" /> : null} {t('mail.settings.save')}
            </button>
            <button type="button" data-testid="mail-verify" disabled={busy !== null} onClick={() => void verify()} style={panelBtn}>
              {busy === 'verify' ? <Loader2 size={12} className="mnemo-spin" /> : null} {t('mail.settings.verify')}
            </button>
            {status.state !== 'none' && (
              <button type="button" data-testid="mail-forget" disabled={busy !== null} onClick={() => void forget()} style={{ ...panelBtn, color: 'var(--accent-danger)' }}>
                <Trash2 size={12} /> {t(armedForget ? 'mail.settings.forgetConfirm' : 'mail.settings.forget')}
              </button>
            )}
          </div>
          <p style={HINT}>{t('mail.settings.verifyHint')}</p>
          {saved && <p data-testid="mail-saved" style={{ ...HINT, color: 'var(--text-secondary)' }}>{saved}</p>}
          {verdict && ('error' in verdict
            ? <p role="alert" data-testid="mail-verdict-error" style={{ fontSize: 12, color: 'var(--accent-danger)' }}>{mailErrorText(verdict.error, t)}</p>
            : <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>{leg('IMAP', verdict.imap)}{leg('SMTP', verdict.smtp)}</div>)}
        </div>
        </>
      )}
    </div>
  );
}
