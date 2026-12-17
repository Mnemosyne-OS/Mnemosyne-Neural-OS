// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CreditRequestModal — the form a user fills to ask the founder for cloud credits.
 *
 * Overlay inside the wallet widget, same pattern as LicenseRequestModal: collect
 * a pseudonym and a reason, compose them into the request `note`, hand it to
 * `window.mnemo.credits.request`. The founder reads the whole thing in the
 * Founders Console and grants (or does not) from there.
 *
 * The form IS the point. A bare "ask for credits" button teaches people to beg
 * and gives the founder nothing to decide on; a form is a qualification step —
 * it asks who is writing and why, which is the minimum needed to say yes to one
 * person and not another. Credit is also purchasable now, so a free grant is a
 * judgement call, not a default.
 *
 * Governance: the app ASKS, the human GRANTS. Nothing is credited from here.
 */
import { useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { DiscordIcon, RedditIcon, XTwitterIcon } from './BrandIcons';

type SubmitState = 'idle' | 'sending' | 'sent' | 'queued' | 'cooldown' | 'error';

interface Props {
  onClose: () => void;
  /** Bubble the resulting status up so the wallet button reflects what happened. */
  onSubmitted: (status: 'sent' | 'queued' | 'cooldown', retryAfterMs?: number) => void;
}

const PSEUDO_MAX = 40;
const HANDLE_MAX = 40;
/**
 * Sized so the WHOLE composed note fits the gate's 600-char cap
 * (REQUEST_NOTE_MAX, mirrored in main/license/creditClient.ts):
 *
 *   "Pseudo: " + 40  +  "Why: " + 350  +  three handles + labels  ≈ 551
 *
 * At 500 the worst case reaches 701 and the gate truncates — and since the
 * socials are composed last, they are what would silently vanish. Same figure
 * as LicenseRequestModal's USAGE_MAX, which was sized for the same reason.
 */
const REASON_MAX = 350;

const labelStyle: React.CSSProperties = {
  fontSize: '8.5px', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase',
  color: 'var(--text-muted)', fontFamily: 'var(--font-mono, monospace)',
};
const inputStyle: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', padding: '7px 9px', borderRadius: '8px',
  border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)',
  color: 'var(--text-primary)', fontSize: '11px', outline: 'none',
};

export function CreditRequestModal({ onClose, onSubmitted }: Props) {
  const { t } = useI18n();
  const [pseudo, setPseudo] = useState('');
  const [reason, setReason] = useState('');
  const [reddit, setReddit] = useState('');
  const [twitter, setTwitter] = useState('');
  const [discord, setDiscord] = useState('');
  const [state, setState] = useState<SubmitState>('idle');

  const canSubmit = pseudo.trim().length > 0 && reason.trim().length > 0 && state !== 'sending';

  /**
   * Pack the form into the single note the gate stores (≤600 chars).
   *
   * Field labels in English like LicenseRequestModal's: this string is read by
   * the founder in the Console, not by the user, and the two queues sit next to
   * each other there.
   */
  const composeNote = (): string => {
    const lines = [`Pseudo: ${pseudo.trim()}`, `Why: ${reason.trim()}`];
    const socials = [
      reddit.trim() && `Reddit: ${reddit.trim()}`,
      twitter.trim() && `X: ${twitter.trim()}`,
      discord.trim() && `Discord: ${discord.trim()}`,
    ].filter(Boolean);
    if (socials.length) lines.push(socials.join(' · '));
    // The field caps above already guarantee this fits; the slice is the last
    // line of defence, not the mechanism.
    return lines.join('\n').slice(0, 600);
  };

  const submit = async () => {
    // In-flight or already resolved → nothing (this is the double-submit guard).
    if (!canSubmit) return;
    setState('sending');
    try {
      const res = await window.mnemo.credits.request({ note: composeNote() });
      if (res?.success) {
        // 'queued' when offline (persisted in main, replayed by the flush loop);
        // 'cooldown' when the daily cap is already spent — one ask per 24 h.
        const raw = res.data?.status;
        const status = raw === 'queued' ? 'queued' : raw === 'cooldown' ? 'cooldown' : 'sent';
        setState(status);
        onSubmitted(status, res.data?.retryAfterMs);
      } else {
        console.error('[CreditRequestModal] credit request rejected:', res?.error);
        setState('error');
      }
    } catch (err) {
      console.error('[CreditRequestModal] credit request failed:', err);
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
    <div role="dialog" aria-modal="true" aria-label={t('wallet.creditRequest.form.title')} style={{
      position: 'absolute', inset: 0, zIndex: 100, background: 'var(--bg-panel)',
      borderRadius: '12px', padding: '12px', display: 'flex', flexDirection: 'column',
      gap: '10px', boxShadow: 'var(--shadow-widget)', boxSizing: 'border-box', overflowY: 'auto',
    }}>
      {/* Header */}
      <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-primary)', fontFamily: 'var(--font-mono, monospace)', textTransform: 'uppercase' }}>
          ☁️ {t('wallet.creditRequest.form.title')}
        </span>
        <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '12px', padding: '2px' }}>✕</button>
      </div>

      {done ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '8px 4px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '22px', lineHeight: 1 }}>{state === 'queued' ? '⏳' : '✓'}</span>
            <span style={{ fontSize: '12px', fontWeight: 700, color: state === 'queued' ? '#ff9f0a' : 'var(--accent)' }}>
              {state === 'queued' ? t('wallet.requestQueued') : t('wallet.requestSent')}
            </span>
          </div>
          <span style={{ fontSize: '10px', color: 'var(--text-muted)', lineHeight: 1.45 }}>
            {state === 'queued' ? t('wallet.requestQueuedDesc') : t('wallet.creditRequest.form.sentDesc')}
          </span>
          <button onClick={onClose} style={{ ...inputStyle, cursor: 'pointer', fontWeight: 600, textAlign: 'center' }}>
            {t('wallet.creditRequest.form.close')}
          </button>
        </div>
      ) : (
        <>
          <span style={{ fontSize: '9px', color: 'var(--text-muted)', lineHeight: 1.4 }}>
            {t('wallet.creditRequest.form.subtitle')}
          </span>

          {/* Pseudonym — free text. NOT the sovereign pseudonym registry, which
              belongs to the license flow; the founder just wants a name to read. */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <label style={labelStyle}>{t('wallet.creditRequest.form.pseudoLabel')}</label>
            <input
              value={pseudo}
              onChange={e => setPseudo(e.target.value.slice(0, PSEUDO_MAX))}
              placeholder={t('wallet.creditRequest.form.pseudoPlaceholder')}
              disabled={state === 'sending'}
              style={inputStyle}
            />
          </div>

          {/* Why */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <label style={labelStyle}>{t('wallet.creditRequest.form.reasonLabel')}</label>
            <textarea
              value={reason}
              onChange={e => setReason(e.target.value.slice(0, REASON_MAX))}
              placeholder={t('wallet.creditRequest.form.reasonPlaceholder')}
              disabled={state === 'sending'}
              rows={4}
              style={{ ...inputStyle, resize: 'vertical', minHeight: '60px', fontFamily: 'inherit' }}
            />
            {/* Visible ceiling: the input stops at REASON_MAX, so the count is
                the warning rather than a surprise at submit time. */}
            <span style={{ fontSize: '8px', color: 'var(--text-muted)', textAlign: 'right' }}>
              {reason.length}/{REASON_MAX}
            </span>
          </div>

          {/* Social handles (optional) — how the founder recognises a real
              community member rather than a fresh install with a good story. */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={labelStyle}>{t('wallet.creditRequest.form.socialLabel')}</label>
            {socialRow(<RedditIcon size={13} />, reddit, setReddit, t('wallet.creditRequest.form.redditPlaceholder'))}
            {socialRow(<XTwitterIcon size={12} />, twitter, setTwitter, t('wallet.creditRequest.form.twitterPlaceholder'))}
            {socialRow(<DiscordIcon size={13} />, discord, setDiscord, t('wallet.creditRequest.form.discordPlaceholder'))}
          </div>

          {state === 'error' && (
            <span style={{ fontSize: '9.5px', color: '#ff6b6b', lineHeight: 1.4 }}>
              ⚠️ {t('wallet.requestFailed')}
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
            {state === 'sending' ? `☁️ ${t('wallet.requesting')}` : `☁️ ${t('wallet.creditRequest.form.submit')}`}
          </button>
        </>
      )}
    </div>
  );
}
