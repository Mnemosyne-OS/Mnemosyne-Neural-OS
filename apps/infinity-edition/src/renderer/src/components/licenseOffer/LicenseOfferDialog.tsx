// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LicenseOfferDialog — "licence offered", shown once (after an update, or
 * after the onboarding of a new profile).
 *
 * Three steps in one dialog:
 *  1. the thank-you, the offer and what a licence unlocks;
 *  2. the wallet's own licence request form (reused, not copied: two forms
 *     would drift into two notes the founder reads differently). The note
 *     starts with {@link offerSource} so the Console queue tells these
 *     apart, and an early tester from a newcomer;
 *  3. the confirmation, which says what the gate actually answered (sent,
 *     queued offline, or already asked today) and how to support the project.
 *
 * A "not interested" box on the offer step tells the host to count the
 * close as a decline (an empty ping to the gate, nothing identifying).
 *
 * Closes on the cross, the "later" button, or Escape (on an unsent form,
 * Escape steps back to the offer instead). Never on a click outside: a stray
 * press on the backdrop would lose a half-written form.
 *
 * Lazy: the host is in the boot graph, this dialog and the form are not.
 *
 * @module components/licenseOffer/LicenseOfferDialog
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Check, Clock, Gift, Heart, X } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { LicenseRequestModal } from '../widgets/wallet/LicenseRequestModal';
import { DiscordIcon, GitHubIcon, XTwitterIcon } from '../widgets/wallet/BrandIcons';
import { COMMUNITY_LINKS } from '../widgets/wallet/walletShared';
import { GITHUB_URL } from '../feedback/feedbackNudgeModel';
import { LICENSE_OFFER_COUNT, offerSource, type OfferOrigin } from './licenseOfferModel';

/** Same layer as the "what's new" modal it follows. */
const DIALOG_Z = 9999;

/**
 * What a licence unlocks, as the offer lists them. No voice line: the local
 * voice and its cloning are free since 2026-10-29 (feature.localTts).
 */
const PERKS = ['pdf', 'p2p', 'cartridges', 'more'] as const;

type SentStatus = 'sent' | 'queued' | 'cooldown';

interface Props {
  /** The running version, written into the request note. Null when unread. */
  version: string | null;
  /** How the install became eligible, written into the request note. */
  origin: OfferOrigin;
  /** The request went out (sent, queued or on cooldown): the offer is answered. */
  onAnswered: () => void;
  /**
   * The dialog is closed, answered or not. `declined` = "not interested" was
   * ticked on the offer step (never on the confirmation: that one answered).
   */
  onClose: (opts?: { declined: boolean }) => void;
}

function openExternal(url: string): void {
  try {
    void window.mnemo?.openExternal?.(url);
  } catch (err) {
    console.error('[license-offer] openExternal failed:', err);
  }
}

/** One press = a little burst of hearts. Nothing is sent anywhere: it is a thank-you. */
function HeartButton({ label }: { label: string }) {
  const reduced = useReducedMotion();
  const [bursts, setBursts] = useState<number[]>([]);
  const [filled, setFilled] = useState(false);
  const nextId = useRef(0);

  const press = (): void => {
    setFilled(true);
    if (reduced) return;
    const id = nextId.current++;
    setBursts(b => [...b, id]);
  };

  return (
    <button
      onClick={press}
      data-testid="license-offer-heart"
      aria-label={label}
      title={label}
      style={{
        position: 'relative', flex: '0 0 auto', padding: '8px 12px', borderRadius: 9, cursor: 'pointer',
        border: '1px solid var(--accent-error-border)', background: 'var(--accent-error-bg)',
        color: 'var(--accent-error-text)', fontSize: 11.5, fontWeight: 600,
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
      }}
    >
      <motion.span
        key={filled ? 'on' : 'off'}
        initial={reduced ? false : { scale: 0.6 }}
        animate={{ scale: 1 }}
        transition={{ type: 'spring', stiffness: 500, damping: 12 }}
        style={{ display: 'inline-flex' }}
      >
        <Heart size={15} fill={filled ? 'currentColor' : 'none'} />
      </motion.span>
      <AnimatePresence>
        {bursts.map(id => (
          <span key={id} aria-hidden style={{ position: 'absolute', left: '50%', top: '50%', pointerEvents: 'none' }}>
            {[-40, -20, 0, 20, 40].map((dx, i) => (
              <motion.span
                key={i}
                initial={{ opacity: 1, x: 0, y: 0, scale: 0.6 }}
                animate={{ opacity: 0, x: dx, y: -46 - (i % 2) * 14, scale: 1.1 }}
                transition={{ duration: 0.9, ease: 'easeOut', delay: i * 0.04 }}
                onAnimationComplete={() => { if (i === 4) setBursts(b => b.filter(x => x !== id)); }}
                style={{ position: 'absolute', display: 'inline-flex', color: 'var(--accent-error-text)' }}
              >
                <Heart size={12} fill="currentColor" />
              </motion.span>
            ))}
          </span>
        ))}
      </AnimatePresence>
    </button>
  );
}

const linkButton: React.CSSProperties = {
  flex: 1, minWidth: 0, padding: '8px 10px', borderRadius: 9, cursor: 'pointer',
  border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)',
  color: 'var(--text-primary)', fontSize: 11.5, fontWeight: 600, whiteSpace: 'nowrap',
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
};

export default function LicenseOfferDialog({ version, origin, onAnswered, onClose }: Props) {
  const { t } = useI18n();
  const [step, setStep] = useState<'offer' | 'form' | 'thanks'>('offer');
  const [sent, setSent] = useState<SentStatus | null>(null);
  const [notInterested, setNotInterested] = useState(false);
  /** Every close path goes through here, so the box counts whichever is used. */
  const dismiss = (): void => onClose({ declined: step === 'offer' && notInterested });
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      // On an unsent form Escape steps back: closing would retire the offer for
      // good and lose what was typed, for a key pressed by reflex.
      if (step === 'form') setStep('offer');
      else onClose({ declined: step === 'offer' && notInterested });
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [onClose, step, notInterested]);

  useEffect(() => { panelRef.current?.focus(); }, [step]);

  const source = offerSource(origin);
  const notePrefix = version ? `${source} (${version})` : source;

  const header = (icon: React.ReactNode, title: string, tone: 'success' | 'info') => (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
      <span style={{
        flexShrink: 0, width: 36, height: 36, borderRadius: 10,
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        background: `var(--accent-${tone}-bg)`, border: `1px solid var(--accent-${tone}-border)`,
        color: `var(--accent-${tone}-text)`,
      }}>
        {icon}
      </span>
      <div id="license-offer-title" style={{ flex: 1, minWidth: 0, fontSize: 15, fontWeight: 700, lineHeight: 1.3, paddingTop: 7 }}>
        {title}
      </div>
      <button
        onClick={dismiss}
        aria-label={t('licenseOffer.close')}
        style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 2 }}
      >
        <X size={16} />
      </button>
    </div>
  );

  let body: React.ReactNode;
  if (step === 'form') {
    // Wide layout: two columns, sized to its content, so the dialog never scrolls on a desktop.
    body = (
      <LicenseRequestModal
        layout="wide"
        notePrefix={notePrefix}
        onClose={() => setStep('offer')}
        onSubmitted={status => { setSent(status); setStep('thanks'); onAnswered(); }}
      />
    );
  } else if (step === 'thanks') {
    const tone = sent === 'sent' ? 'success' : 'info';
    body = (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '18px 20px 16px' }}>
        {header(sent === 'sent' ? <Check size={18} /> : <Clock size={18} />, t(`licenseOffer.done.${sent ?? 'sent'}.title`), tone)}
        <p data-testid="license-offer-done" style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
          {t(`licenseOffer.done.${sent ?? 'sent'}.desc`)}
        </p>
        {/* The 24 h promise has a limit: the offer is the first N requests. */}
        <span style={{ fontSize: 10, color: 'var(--text-muted)', lineHeight: 1.4 }}>
          {t('licenseOffer.footnote', { count: LICENSE_OFFER_COUNT })}
        </span>

        <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span style={{ fontSize: 12, fontWeight: 700 }}>{t('licenseOffer.support.title')}</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button onClick={() => openExternal(GITHUB_URL)} style={linkButton} data-testid="license-offer-star" title="GitHub">
              <GitHubIcon size={14} /> {t('licenseOffer.support.star')}
            </button>
            <button onClick={() => openExternal(COMMUNITY_LINKS.twitter)} style={linkButton} data-testid="license-offer-follow" title="X">
              <XTwitterIcon size={12} /> {t('licenseOffer.support.follow')}
            </button>
            <button onClick={() => openExternal(COMMUNITY_LINKS.discord)} style={linkButton} data-testid="license-offer-discord" title="Discord">
              <DiscordIcon size={14} /> {t('licenseOffer.support.join')}
            </button>
            <HeartButton label={t('licenseOffer.support.heart')} />
          </div>
        </div>

        <button
          onClick={dismiss}
          style={{
            padding: '8px 12px', borderRadius: 9, cursor: 'pointer',
            border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)',
            color: 'var(--text-secondary)', fontSize: 12, fontWeight: 600,
          }}
        >
          {t('licenseOffer.close')}
        </button>
      </div>
    );
  } else {
    body = (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: '20px 20px 18px' }}>
        {header(<Gift size={18} />, t('licenseOffer.title'), 'success')}

        <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.55, color: 'var(--text-secondary)' }}>
          {t('licenseOffer.thanks')}
        </p>
        <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.55, color: 'var(--text-primary)', fontWeight: 600 }}>
          {t('licenseOffer.offer', { count: LICENSE_OFFER_COUNT })}
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={{
            fontSize: 9.5, fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase',
            color: 'var(--text-muted)', fontFamily: 'var(--font-mono, monospace)',
          }}>
            {t('licenseOffer.perks.title')}
          </span>
          {PERKS.map(p => (
            <span key={p} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-primary)' }}>
              <Check size={13} style={{ color: 'var(--accent-success-text)', flexShrink: 0 }} />
              {t(`licenseOffer.perks.${p}`)}
            </span>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
          <button
            onClick={() => setStep('form')}
            data-testid="license-offer-request"
            style={{
              flex: 1, padding: '10px 12px', borderRadius: 9, cursor: 'pointer',
              border: '1px solid var(--accent)', background: 'var(--accent-success-bg)',
              color: 'var(--accent)', fontSize: 12, fontWeight: 700,
            }}
          >
            {t('licenseOffer.request')}
          </button>
          <button
            onClick={dismiss}
            data-testid="license-offer-later"
            style={{
              padding: '10px 12px', borderRadius: 9, cursor: 'pointer',
              border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)',
              color: 'var(--text-secondary)', fontSize: 12, fontWeight: 600,
            }}
          >
            {t('licenseOffer.later')}
          </button>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5, color: 'var(--text-secondary)', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={notInterested}
            onChange={e => setNotInterested(e.target.checked)}
            data-testid="license-offer-not-interested"
            style={{ accentColor: 'var(--accent)', cursor: 'pointer', margin: 0 }}
          />
          {t('licenseOffer.notInterested')}
        </label>
        <span data-testid="license-offer-footnote" style={{ fontSize: 10.5, color: 'var(--text-muted)', lineHeight: 1.45 }}>
          {t('licenseOffer.footnote', { count: LICENSE_OFFER_COUNT })}
        </span>
        <span style={{ fontSize: 10.5, color: 'var(--text-muted)', lineHeight: 1.45 }}>
          {t('licenseOffer.laterHint')}
        </span>
      </div>
    );
  }

  return createPortal(
    <div
      data-testid="license-offer-backdrop"
      // The canvas pan would otherwise take this press as the start of a drag.
      onPointerDown={e => e.stopPropagation()}
      style={{
        position: 'fixed', inset: 0, zIndex: DIALOG_Z,
        background: 'rgba(0, 0, 0, 0.5)', backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="license-offer-title"
        tabIndex={-1}
        data-testid="license-offer-dialog"
        style={{
          position: 'relative',
          width: step === 'form' ? 'min(820px, calc(100vw - 32px))' : 'min(440px, calc(100vw - 32px))',
          maxHeight: 'calc(100vh - 48px)',
          overflowY: 'auto',
          boxSizing: 'border-box',
          background: 'var(--bg-panel)',
          border: '1px solid var(--border-subtle)',
          borderRadius: 14,
          boxShadow: 'var(--shadow-widget)',
          fontFamily: 'var(--font-family)',
          color: 'var(--text-primary)',
          outline: 'none',
        }}
      >
        {body}
      </div>
    </div>,
    document.body,
  );
}
