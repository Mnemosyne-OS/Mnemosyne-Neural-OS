// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GiftCelebration — the moment something arrived.
 *
 * Two arrivals, two animations, on purpose: an Engramm is singular and lasting,
 * a credit top-up is an amount landing. Drawing them the same way would make
 * the rarer one feel like the routine one.
 *
 *  - **Licence**: a ring that draws itself around the ∞ mark, in the accent,
 *    with slow rings radiating out. One thing, arriving once.
 *  - **Credits**: the amount counts UP from zero while sparks fall and settle.
 *    Quick, plural, and the number is the subject.
 *
 * ⚠️ THE NUMBER IS THE MEASURED DELTA, never the new total (see
 * giftWatchModel). "+$5.00" has to be what actually arrived, or the panel is
 * congratulating someone for money that was already theirs.
 *
 * ⚠️ IT NEVER SAYS "GIFT". The app cannot tell a purchase from a present: the
 * gate deletes the paid row when the founder mints, and nothing on-chain
 * carries "paid". With a recent checkout stamp it thanks a buyer; without one
 * it states the plain fact. Telling a paying customer they were given a present
 * is the failure worth avoiding.
 *
 * ⛔ It does not close itself. The human closes it, like every other outcome
 * panel in this app (doc 92 §14).
 *
 * @module components/gifts/GiftCelebration
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { useI18n } from '../../i18n/useI18n';
import { usd } from '../widgets/wallet/walletShared';
import type { GiftEvent } from './giftWatchModel';

/** Above every other overlay, including the buy sheet (13700). */
const Z = 13800;

/** How long the credit counter takes to reach the amount, in ms. */
const COUNT_MS = 900;

/**
 * How far through the count we are, 0..1, eased so it lands rather than stops.
 *
 * 🚨 CLAMPED AT BOTH ENDS, and that is the whole reason this is a function with
 * a test rather than a line inside the loop. The timestamp a frame receives is
 * the moment that frame STARTED, which can precede the `performance.now()`
 * taken when it was requested. Clamped only at the top, the first tick ran with
 * a negative progress and the panel rendered "+$-166.55": a negative amount, in
 * the one panel whose job is to state a real one.
 *
 * Exported for the test, because the window in which that defect is visible is
 * a single frame and no assertion against the DOM can be trusted to land in it.
 */
export function countProgress(elapsedMs: number, durationMs = COUNT_MS): number {
  if (!Number.isFinite(elapsedMs) || durationMs <= 0) return 1;
  const p = Math.min(1, Math.max(0, elapsedMs / durationMs));
  return 1 - Math.pow(1 - p, 3);
}

interface Props {
  event: GiftEvent;
  onClose: () => void;
}

export default function GiftCelebration({ event, onClose }: Props): React.JSX.Element {
  const { t } = useI18n();

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const isLicense = event.kind === 'license';
  const accent = isLicense ? 'var(--accent-violet, #7c4dff)' : 'var(--accent-teal, #33ffd6)';

  const title = isLicense
    ? t(event.purchased ? 'gift.license.titleBought' : 'gift.license.title')
    : t(event.purchased ? 'gift.credits.titleBought' : 'gift.credits.title');

  return createPortal(
    <div
      data-testid="gift-celebration"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{
        position: 'fixed', inset: 0, zIndex: Z,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(3px)',
      }}
    >
      <motion.div
        role="dialog"
        aria-label={title}
        initial={{ opacity: 0, scale: 0.92, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.34, ease: [0.16, 1, 0.3, 1] }}
        style={{
          width: 'min(360px, 90vw)', overflow: 'hidden',
          display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px',
          padding: '26px 24px 20px', borderRadius: '14px', boxSizing: 'border-box',
          background: 'var(--bg-panel)', border: `1px solid ${accent}`,
          boxShadow: `0 20px 60px -24px rgba(0,0,0,0.8), 0 0 40px -22px ${accent}`,
          textAlign: 'center',
        }}
      >
        {isLicense
          ? <LicenseMark accent={accent} />
          : <CreditsMark accent={accent} amountMicro={event.amountMicro} />}

        <div style={{ fontSize: '15px', fontWeight: 600, color: 'var(--text-primary)' }}>
          {title}
        </div>

        <p style={{
          margin: 0, fontSize: '11.5px', lineHeight: 1.5, color: 'var(--text-secondary)',
        }}>
          {isLicense ? t('gift.license.body') : t('gift.credits.body')}
        </p>

        <button
          onClick={onClose}
          style={{
            marginTop: '6px', padding: '7px 22px', borderRadius: '9px', cursor: 'pointer',
            border: '1px solid transparent', background: accent, color: '#08080c',
            fontSize: '12px', fontWeight: 700, fontFamily: 'var(--font-family)',
          }}
        >
          {t('gift.close')}
        </button>
      </motion.div>
    </div>,
    document.body,
  );
}

/**
 * The Engramm: a ring that draws itself around the ∞ mark, then two rings
 * radiating out. Singular and slow, because it happens once.
 */
function LicenseMark({ accent }: { accent: string }) {
  return (
    <div style={{ position: 'relative', width: 96, height: 96, display: 'grid', placeItems: 'center' }}>
      {[0, 1].map((i) => (
        <motion.span
          key={i}
          aria-hidden
          initial={{ opacity: 0.5, scale: 0.6 }}
          animate={{ opacity: 0, scale: 1.9 }}
          transition={{ duration: 2.2, delay: 0.5 + i * 0.55, ease: 'easeOut', repeat: Infinity, repeatDelay: 0.6 }}
          style={{
            position: 'absolute', width: 76, height: 76, borderRadius: '50%',
            border: `1px solid ${accent}`,
          }}
        />
      ))}

      <svg width="96" height="96" viewBox="0 0 96 96" aria-hidden style={{ position: 'absolute' }}>
        <motion.circle
          cx="48" cy="48" r="38" fill="none" stroke={accent} strokeWidth="2" strokeLinecap="round"
          // A ring that DRAWS itself: the seal being struck, not a spinner.
          initial={{ pathLength: 0, opacity: 0.2, rotate: -90 }}
          animate={{ pathLength: 1, opacity: 1, rotate: -90 }}
          transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1] }}
          style={{ transformOrigin: '48px 48px' }}
        />
      </svg>

      <motion.span
        initial={{ opacity: 0, scale: 0.4 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ delay: 0.55, duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
        style={{
          fontSize: 40, lineHeight: 1, color: accent, fontFamily: 'var(--font-mono, monospace)',
        }}
      >
        ∞
      </motion.span>
    </div>
  );
}

/**
 * Credits: the amount counts up while sparks fall past it. Quick and plural,
 * and the number is the subject rather than the decoration.
 */
function CreditsMark({ accent, amountMicro }: { accent: string; amountMicro: number }) {
  /**
   * 🚨 THE CORRECT NUMBER IS THE DEFAULT, and the count is the enhancement.
   *
   * The first version started at zero and counted up on `requestAnimationFrame`.
   * A window that is minimised, hidden or otherwise not painting gets no frames
   * at all, so the counter froze at "+$0.00" — a fabricated figure, in the one
   * panel that exists to state a real one. Now the amount is right before
   * anything animates, and the animation only ever takes it away and brings it
   * back: no frames, no animation, still the right number.
   */
  const [shown, setShown] = useState(amountMicro);

  useEffect(() => {
    // 🪤 Cancelled on unmount (rule 13): the panel can be closed mid-count, and
    // a loop left running holds the component alive.
    let raf = 0;
    const tick = (at: number, start: number): void => {
      const eased = countProgress(at - start);
      setShown(amountMicro * eased);
      if (eased < 1) raf = requestAnimationFrame((next) => tick(next, start));
    };
    // The count only starts once a frame has actually happened, which is the
    // proof that frames are running at all. The clock is that frame's own
    // timestamp, so the first tick can never be handed a negative elapsed.
    raf = requestAnimationFrame((first) => {
      setShown(0);
      tick(first, first);
    });
    return () => cancelAnimationFrame(raf);
  }, [amountMicro]);

  return (
    <div style={{ position: 'relative', width: 200, height: 84, display: 'grid', placeItems: 'center' }}>
      {SPARK_LEFTS.map((left, i) => (
        <motion.span
          key={left}
          aria-hidden
          initial={{ opacity: 0, y: -34 }}
          animate={{ opacity: [0, 1, 0], y: 40 }}
          transition={{ duration: 1.1, delay: i * 0.08, ease: 'easeIn' }}
          style={{
            position: 'absolute', left: `${left}%`, top: 0,
            width: 4, height: 4, borderRadius: '50%', background: accent,
          }}
        />
      ))}

      <motion.div
        initial={{ opacity: 0, scale: 0.8 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
        style={{
          fontSize: 34, fontWeight: 700, color: accent,
          fontFamily: 'var(--font-mono, monospace)', fontVariantNumeric: 'tabular-nums',
        }}
      >
        {`+${usd(shown)}`}
      </motion.div>
    </div>
  );
}

/** Where the sparks fall from, spread across the width. */
const SPARK_LEFTS = [8, 20, 33, 46, 58, 70, 82, 92];
