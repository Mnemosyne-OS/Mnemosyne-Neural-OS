// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LicenseRequestModal — the form a user fills to request a gifted Engramm license.
 *
 * Overlay inside the wallet widget (same pattern as AddCreditModal). Collects a
 * pseudonym, an intended-use note, an optional feature wish, an optional
 * "contact me" consent with ONE channel and its address, and optional social
 * handles (Reddit / X / Discord — the founder uses these to recognise a real
 * community member), then composes them into the request `note` and sends it
 * to the gate queue via `window.mnemo.licenseRequest.request`. The founder sees
 * the whole form in the Founders Console and activates on-chain.
 *
 * The contact line goes FIRST in the note: it is the one line that must survive
 * any truncation (the Discord alert keeps only the head of the note). Unticked,
 * no contact line is written even if the field was filled.
 *
 * Governance: the app ASKS, the human GRANTS. Nothing is minted from here.
 */
import { useState, useEffect } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { isDevMode, getDevFlag, DEV_FLAG_UNLICENSED } from '../../../lib/devMode';
import { DiscordIcon, RedditIcon, XTwitterIcon } from './BrandIcons';
import { withDeadlineCode } from '../../../lib/ipcTimeout';

type SubmitState = 'idle' | 'sending' | 'sent' | 'queued' | 'cooldown' | 'error';

interface Props {
  onClose: () => void;
  /** Bubble the resulting status up so the wallet button reflects what happened. */
  onSubmitted: (status: 'sent' | 'queued' | 'cooldown', retryAfterMs?: number) => void;
  /**
   * First line of the note, when the form is opened from somewhere other than
   * the wallet (the early-tester offer), so the founder sees where it came from.
   */
  notePrefix?: string;
  /**
   * `wide`: two columns and a root that sizes to its content, for a desktop
   * dialog with room (the early-tester offer) — no scroll inside the modal.
   * Default `overlay`: one column filling the wallet widget, as before.
   */
  layout?: 'overlay' | 'wide';
}

const PSEUDO_MAX = 40;
const USAGE_MAX = 350;
/** Floors against throwaway spam: a real pseudonym and a real sentence. */
const PSEUDO_MIN = 4;
const USAGE_MIN = 50;

/** Who is asking: the founder sorts developers and businesses out of the queue. */
const PROFILES = ['user', 'developer', 'business'] as const;
type Profile = typeof PROFILES[number];
const WISH_MAX = 200;
const CONTACT_MAX = 80;
const HANDLE_MAX = 40;
/** What the gate stores (`note` ≤ 1200, apps/license-gate). */
const NOTE_MAX = 1200;

/** The channels someone can be called back on. Names are proper nouns, not translated. */
const CONTACT_CHANNELS = ['email', 'whatsapp', 'telegram', 'signal'] as const;
type ContactChannel = typeof CONTACT_CHANNELS[number];
const CHANNEL_NAME: Record<ContactChannel, string> = {
  email: 'Email', whatsapp: 'WhatsApp', telegram: 'Telegram', signal: 'Signal',
};

/** A contact is usable when it is there; an email must at least carry an "@". */
function contactUsable(channel: ContactChannel, value: string): boolean {
  const v = value.trim();
  if (!v) return false;
  return channel === 'email' ? /^[^\s@]+@[^\s@]+$/.test(v) : true;
}

const labelStyle: React.CSSProperties = {
  fontSize: '8.5px', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase',
  color: 'var(--text-muted)', fontFamily: 'var(--font-mono, monospace)',
};
const inputStyle: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', padding: '7px 9px', borderRadius: '8px',
  border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)',
  color: 'var(--text-primary)', fontSize: '11px', outline: 'none',
};

export function LicenseRequestModal({ onClose, onSubmitted, notePrefix, layout = 'overlay' }: Props) {
  const wide = layout === 'wide';
  const { t } = useI18n();
  const [pseudo, setPseudo] = useState('');
  const [usage, setUsage] = useState('');
  const [reddit, setReddit] = useState('');
  const [twitter, setTwitter] = useState('');
  const [discord, setDiscord] = useState('');
  const [wish, setWish] = useState('');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [wantsContact, setWantsContact] = useState(false);
  const [channel, setChannel] = useState<ContactChannel>('email');
  const [contact, setContact] = useState('');
  const [state, setState] = useState<SubmitState>('idle');
  const [error, setError] = useState<string | null>(null);

  // If a request is already queued offline (from a prior attempt), reflect it so
  // the form opens straight into the "queued" confirmation instead of a blank form.
  useEffect(function reflectQueuedRequest() {
    let cancelled = false;
    (async () => {
      try {
        const res = await withDeadlineCode(window.mnemo.licenseRequest.requestStatus(), 'IPC_TIMEOUT');
        if (cancelled) return;
        if (res?.success && res.data?.status === 'queued') setState('queued');
      } catch (err) {
        if (!cancelled) console.error('[LicenseRequestModal] status check failed:', err);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // 🧪 DEV MODE — when dev mode's "simulate unlicensed" toggle is on, the submit
  // shows the full flow (sending → sent ✓) WITHOUT hitting the gate. Real users
  // (dev mode off) always take the real path below.
  const isDemo = isDevMode() && getDevFlag(DEV_FLAG_UNLICENSED);

  const contactOk = !wantsContact || contactUsable(channel, contact);
  const pseudoOk = pseudo.trim().length >= PSEUDO_MIN;
  const usageOk = usage.trim().length >= USAGE_MIN;
  const canSubmit = pseudoOk && usageOk && profile !== null && contactOk && state !== 'sending';

  /** Pack the form into a single capped note, the contact line first. */
  const composeNote = (): string => {
    const lines: string[] = [];
    if (notePrefix) lines.push(notePrefix);
    if (wantsContact && contact.trim()) lines.push(`Contact (${CHANNEL_NAME[channel]}): ${contact.trim()}`);
    if (profile) lines.push(`Profile: ${profile}`);
    lines.push(`Pseudo: ${pseudo.trim()}`, `Usage: ${usage.trim()}`);
    if (wish.trim()) lines.push(`Wish: ${wish.trim()}`);
    const socials = [
      reddit.trim() && `Reddit: ${reddit.trim()}`,
      twitter.trim() && `X: ${twitter.trim()}`,
      discord.trim() && `Discord: ${discord.trim()}`,
    ].filter(Boolean);
    if (socials.length) lines.push(socials.join(' · '));
    return lines.join('\n').slice(0, NOTE_MAX);
  };

  const submit = async () => {
    if (!canSubmit) return;
    setState('sending');
    setError(null);
    if (isDemo) {
      // Simulate a successful send so the whole flow is visible offline / pre-deploy.
      setTimeout(() => { setState('sent'); onSubmitted('sent'); }, 600);
      return;
    }
    try {
      // 30 s: main talks to the gate over the network. Without a ceiling a bridge
      // that never answers leaves the form on « sending » for good.
      const res = await withDeadlineCode(window.mnemo.licenseRequest.request({ note: composeNote() }), 'IPC_TIMEOUT', 30_000);
      if (res?.success) {
        // 'cooldown' when the daily cap is already spent — one ask per 24 h.
        const raw = res.data?.status;
        const status = raw === 'queued' ? 'queued' : raw === 'cooldown' ? 'cooldown' : 'sent';
        setState(status);
        onSubmitted(status, res.data?.retryAfterMs);
      } else {
        console.error('[LicenseRequestModal] request rejected:', res?.error);
        setError(res?.error ?? 'error');
        setState('error');
      }
    } catch (err) {
      console.error('[LicenseRequestModal] request failed:', err);
      setError(err instanceof Error ? err.message : String(err));
      setState('error');
    }
  };

  const socialRow = (
    icon: React.ReactNode,
    value: string,
    setValue: (v: string) => void,
    placeholder: string,
  ) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 9px', borderRadius: '8px', border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)' }}>
      <span style={{ flexShrink: 0, color: 'var(--text-muted)', display: 'inline-flex' }}>{icon}</span>
      <input
        value={value}
        onChange={e => setValue(e.target.value.slice(0, HANDLE_MAX))}
        placeholder={placeholder}
        disabled={state === 'sending'}
        style={{ ...inputStyle, border: 'none', background: 'transparent', padding: 0 }}
      />
    </div>
  );

  const done = state === 'sent' || state === 'queued';

  return (
    <div role="dialog" aria-modal={wide ? undefined : true} aria-label={t('wallet.licenseRequest.form.title')} style={wide ? {
      position: 'relative', background: 'var(--bg-panel)', borderRadius: '12px',
      padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '12px', boxSizing: 'border-box',
    } : {
      position: 'absolute', inset: 0, zIndex: 100, background: 'var(--bg-panel)',
      borderRadius: '12px', padding: '12px', display: 'flex', flexDirection: 'column',
      gap: '10px', boxShadow: 'var(--shadow-widget)', boxSizing: 'border-box', overflowY: 'auto',
    }}>
      {/* Header */}
      <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-primary)', fontFamily: 'var(--font-mono, monospace)', textTransform: 'uppercase' }}>
          🪪 {t('wallet.licenseRequest.form.title')}
        </span>
        <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '12px', padding: '2px' }}>✕</button>
      </div>

      {done ? (
        // Success / queued confirmation.
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '8px 4px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '22px', lineHeight: 1 }}>{state === 'queued' ? '⏳' : '✓'}</span>
            <span style={{ fontSize: '12px', fontWeight: 700, color: state === 'queued' ? '#ff9f0a' : 'var(--accent)' }}>
              {state === 'queued' ? t('wallet.licenseRequest.queued') : t('wallet.licenseRequest.sent')}
            </span>
          </div>
          <span style={{ fontSize: '10px', color: 'var(--text-muted)', lineHeight: 1.45 }}>
            {state === 'queued' ? t('wallet.licenseRequest.queuedDesc') : t('wallet.licenseRequest.form.sentDesc')}
          </span>
          <button onClick={onClose} style={{ ...inputStyle, cursor: 'pointer', fontWeight: 600, textAlign: 'center', width: '100%' }}>
            {t('wallet.licenseRequest.form.close')}
          </button>
        </div>
      ) : (
        <>
          <span style={{ fontSize: '9px', color: 'var(--text-muted)', lineHeight: 1.4 }}>
            {t('wallet.licenseRequest.form.subtitle')}
          </span>

          <div style={{
            display: 'grid', gap: wide ? '12px 18px' : '10px',
            gridTemplateColumns: wide ? 'minmax(0, 1fr) minmax(0, 1fr)' : 'minmax(0, 1fr)',
            alignItems: 'start',
          }}>
          {/* Left column: who you are and why. */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', minWidth: 0 }}>
          {/* Pseudonym */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <label style={labelStyle}>{t('wallet.licenseRequest.form.pseudoLabel')}</label>
            <input
              value={pseudo}
              onChange={e => setPseudo(e.target.value.slice(0, PSEUDO_MAX))}
              placeholder={t('wallet.licenseRequest.form.pseudoPlaceholder')}
              disabled={state === 'sending'}
              style={inputStyle}
            />
            {pseudo.trim().length > 0 && !pseudoOk && (
              <span style={{ fontSize: '8.5px', color: 'var(--accent-warning-text)' }}>
                {t('wallet.licenseRequest.form.pseudoMin', { count: PSEUDO_MIN })}
              </span>
            )}
          </div>

          {/* Profile: required, one choice. */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <label style={labelStyle}>{t('wallet.licenseRequest.form.profileLabel')}</label>
            <div role="radiogroup" aria-label={t('wallet.licenseRequest.form.profileLabel')} style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {PROFILES.map(pr => {
                const on = pr === profile;
                return (
                  <button
                    key={pr}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setProfile(pr)}
                    disabled={state === 'sending'}
                    data-testid={`license-request-profile-${pr}`}
                    title={t(`wallet.licenseRequest.form.profileHint.${pr}`)}
                    style={{
                      padding: '5px 10px', borderRadius: '999px', cursor: 'pointer', fontSize: '10.5px', fontWeight: 600,
                      border: `1px solid ${on ? 'var(--accent)' : 'var(--border-subtle)'}`,
                      background: on ? 'var(--accent-success-bg)' : 'var(--bg-surface)',
                      color: on ? 'var(--accent)' : 'var(--text-secondary)',
                    }}
                  >
                    {t(`wallet.licenseRequest.form.profile.${pr}`)}
                  </button>
                );
              })}
            </div>
            {profile && (
              <span style={{ fontSize: '8.5px', color: 'var(--text-muted)', lineHeight: 1.4 }}>
                {t(`wallet.licenseRequest.form.profileHint.${profile}`)}
              </span>
            )}
          </div>

          {/* Intended use */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <label style={labelStyle}>{t('wallet.licenseRequest.form.usageLabel')}</label>
            <textarea
              value={usage}
              onChange={e => setUsage(e.target.value.slice(0, USAGE_MAX))}
              placeholder={t('wallet.licenseRequest.form.usagePlaceholder')}
              disabled={state === 'sending'}
              rows={4}
              style={{ ...inputStyle, resize: 'vertical', minHeight: '60px', fontFamily: 'inherit' }}
            />
            <span style={{
              fontSize: '8px', textAlign: 'right',
              color: usage.trim().length > 0 && !usageOk ? 'var(--accent-warning-text)' : 'var(--text-muted)',
            }}>
              {usageOk
                ? `${usage.length}/${USAGE_MAX}`
                : t('wallet.licenseRequest.form.usageMin', { count: USAGE_MIN, have: usage.trim().length })}
            </span>
          </div>

          {/* Feature wish (optional) */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <label style={labelStyle}>{t('wallet.licenseRequest.form.wishLabel')}</label>
            <textarea
              value={wish}
              onChange={e => setWish(e.target.value.slice(0, WISH_MAX))}
              placeholder={t('wallet.licenseRequest.form.wishPlaceholder')}
              disabled={state === 'sending'}
              rows={2}
              data-testid="license-request-wish"
              style={{ ...inputStyle, resize: 'vertical', minHeight: '40px', fontFamily: 'inherit' }}
            />
          </div>

          </div>
          {/* Right column: how to reach you. */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', minWidth: 0 }}>
          {/* Follow-up consent: default OFF, the channel and address only once ticked. */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', cursor: 'pointer', fontSize: '10.5px', color: 'var(--text-primary)', lineHeight: 1.4 }}>
              <input
                type="checkbox"
                checked={wantsContact}
                onChange={e => setWantsContact(e.target.checked)}
                disabled={state === 'sending'}
                data-testid="license-request-contact-optin"
                style={{ marginTop: '2px', accentColor: 'var(--accent)' }}
              />
              <span>{t('wallet.licenseRequest.form.contactOptIn')}</span>
            </label>
            {wantsContact && (
              <>
                <div role="radiogroup" aria-label={t('wallet.licenseRequest.form.contactChannel')} style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {CONTACT_CHANNELS.map(c => {
                    const on = c === channel;
                    return (
                      <button
                        key={c}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => setChannel(c)}
                        disabled={state === 'sending'}
                        data-testid={`license-request-channel-${c}`}
                        style={{
                          padding: '5px 10px', borderRadius: '999px', cursor: 'pointer', fontSize: '10.5px', fontWeight: 600,
                          border: `1px solid ${on ? 'var(--accent)' : 'var(--border-subtle)'}`,
                          background: on ? 'var(--accent-success-bg)' : 'var(--bg-surface)',
                          color: on ? 'var(--accent)' : 'var(--text-secondary)',
                        }}
                      >
                        {CHANNEL_NAME[c]}
                      </button>
                    );
                  })}
                </div>
                <input
                  value={contact}
                  onChange={e => setContact(e.target.value.slice(0, CONTACT_MAX))}
                  placeholder={t(`wallet.licenseRequest.form.contactPlaceholder.${channel}`)}
                  disabled={state === 'sending'}
                  type={channel === 'email' ? 'email' : 'text'}
                  data-testid="license-request-contact"
                  style={inputStyle}
                />
                <span style={{ fontSize: '8.5px', color: wantsContact && contact.trim() && !contactOk ? 'var(--accent-warning-text)' : 'var(--text-muted)', lineHeight: 1.4 }}>
                  {wantsContact && contact.trim() && !contactOk
                    ? t('wallet.licenseRequest.form.contactInvalid')
                    : t('wallet.licenseRequest.form.contactHint')}
                </span>
              </>
            )}
          </div>

          {/* Social handles (optional) */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={labelStyle}>{t('wallet.licenseRequest.form.socialLabel')}</label>
            {socialRow(<RedditIcon size={13} />, reddit, setReddit, t('wallet.licenseRequest.form.redditPlaceholder'))}
            {socialRow(<XTwitterIcon size={12} />, twitter, setTwitter, t('wallet.licenseRequest.form.twitterPlaceholder'))}
            {socialRow(<DiscordIcon size={13} />, discord, setDiscord, t('wallet.licenseRequest.form.discordPlaceholder'))}
          </div>

          </div>
          </div>

          {error && (
            <span style={{ fontSize: '9.5px', color: '#ff6b6b', lineHeight: 1.4 }}>
              ⚠️ {t('wallet.licenseRequest.failed')}
            </span>
          )}

          <button
            onClick={submit}
            disabled={!canSubmit}
            style={{
              width: '100%', padding: '9px 10px', borderRadius: '8px', marginTop: '2px',
              border: `1px solid ${canSubmit ? 'var(--accent)' : 'var(--border-subtle)'}`,
              background: canSubmit ? 'rgba(0,255,136,0.08)' : 'var(--bg-surface)',
              color: canSubmit ? 'var(--accent)' : 'var(--text-muted)',
              fontSize: '11px', fontWeight: 700, cursor: canSubmit ? 'pointer' : 'not-allowed',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
              transition: 'background 0.2s, border-color 0.2s',
            }}
          >
            {state === 'sending' ? `🪪 ${t('wallet.licenseRequest.requesting')}` : `🪪 ${t('wallet.licenseRequest.form.submit')}`}
          </button>
        </>
      )}
    </div>
  );
}
