// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WalletPromoRotator — the animated banner in the compact wallet's empty band.
 *
 * Without a licence it says what the licence brings, one benefit at a time,
 * with the purchase under it. With one it rotates small banners: free credit,
 * a feature in focus, the team offer, the community. The deck itself (which
 * slides, which colour role, which action) is data in ./walletPromoDeck.
 *
 * How it turns: the active dot's progress bar is a CSS animation, and its end
 * moves to the next slide. One clock, so the bar and the slide cannot drift,
 * and every pause is CSS: hover and keyboard focus pause the bar (and so the
 * rotation), reduced motion removes the animation (and so the rotation, the
 * dots still turn the slides by hand), and a hidden window does not run it.
 *
 * Nothing stateful rides inside the rotating track. The Buy button is mounted
 * once, outside it, so its confirmation sheet survives a slide change; the
 * credit slide hands off to the full wallet, where the ask button keeps its
 * own sent / queued / cooldown state.
 *
 * @module components/widgets/wallet/WalletPromoRotator
 */
import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import {
  ArrowRight, Boxes, Building2, Clapperboard, Code, Gift, Infinity as InfinityGlyph,
  LifeBuoy, ScanFace, ScanText, Sparkles, Store, Users, type LucideIcon,
} from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { useCreditOptOut } from '../../../lib/creditPreference';
import { openHub } from '../../../lib/hubDeepLink';
import { BuyLicenseButton } from './BuyLicenseButton';
import { formatUsd } from './PurchaseConfirm';
import { COMMUNITY_LINKS, TEAM_CONTACT_URL, type LicenseUiState } from './walletShared';
import {
  promoDeck, PROMO_EXIT_MS, PROMO_SLIDE_MS,
  type PromoAction, type PromoDeck, type PromoIcon, type PromoSlide,
} from './walletPromoDeck';
import './walletPromo.css';

const ICONS: Record<PromoIcon, LucideIcon> = {
  cartridges: Boxes,
  face: ScanFace,
  scan: ScanText,
  code: Code,
  clapper: Clapperboard,
  support: LifeBuoy,
  lifetime: InfinityGlyph,
  gift: Gift,
  store: Store,
  team: Building2,
  community: Users,
};

/** Where each spark flies when a slide arrives, in px from the icon's centre. */
const SPARKS: ReadonlyArray<readonly [number, number]> = [
  [-26, -18], [24, -22], [30, 6], [-30, 8], [-8, -30], [12, 26],
];

/** Opens an outside page, and says so in the console when the shell refuses. */
function openOutside(url: string): void {
  window.mnemo.openExternal(url).catch((err: unknown) => {
    console.error('[WalletPromoRotator] external link failed:', err);
  });
}

interface Props {
  /** The wallet's verdict, the dev « simulate unlicensed » flag already applied. */
  license: LicenseUiState;
  /** Shows the full wallet, where the free-credit ask lives with its state. */
  onOpenFull: () => void;
}

export default function WalletPromoRotator({ license, onOpenFull }: Props) {
  const { t } = useI18n();
  const [creditOptOut] = useCreditOptOut();
  /** The licence's bonus credit, as the Buy button's offer reports it (0 = none). */
  const [bonus, setBonus] = useState(0);
  const onOffer = useCallback((o: { bonusCreditUsdMicro: number } | null) => setBonus(o?.bonusCreditUsdMicro ?? 0), []);
  const deck = promoDeck(license, creditOptOut, bonus);
  const count = deck.slides.length;
  const [index, setIndex] = useState(0);
  /** Bumped on every change, so the one-shot effects (halo, shine, sparks) replay. */
  const [turn, setTurn] = useState(0);
  const [leaving, setLeaving] = useState<PromoSlide | null>(null);

  // A different deck (licence verdict landed, opt-out flipped, the bonus
  // announced) starts at its first slide, with its entrance.
  useEffect(() => {
    setIndex(0);
    setLeaving(null);
    setTurn(n => n + 1);
  }, [deck.kind, count]);

  // The leaving slide is drawn only for its exit animation.
  useEffect(() => {
    if (!leaving) return;
    const id = setTimeout(() => setLeaving(null), PROMO_EXIT_MS);
    return () => clearTimeout(id);
  }, [leaving]);

  const current = count ? index % count : 0;
  const slide = deck.slides[current];
  if (deck.kind === 'none' || !slide) return null;

  const goTo = (next: number) => {
    const target = ((next % count) + count) % count;
    if (target === current) return;
    setLeaving(slide);
    setIndex(target);
    setTurn(n => n + 1);
  };

  const run = (action: PromoAction | undefined) => {
    switch (action) {
      case 'askCredit': onOpenFull(); break;
      case 'avatarStudio': window.dispatchEvent(new CustomEvent('mnemo:open-avatar-studio')); break;
      case 'hub': openHub(); break;
      case 'team': openOutside(TEAM_CONTACT_URL); break;
      case 'community': openOutside(COMMUNITY_LINKS.discord); break;
      default: break;
    }
  };

  return (
    <div className="wpr-slot">
      <section
        className="wpr"
        data-tone={slide.tone}
        data-deck={deck.kind}
        data-testid="wallet-promo"
        role="region"
        aria-roledescription="carousel"
        aria-label={t('wallet.promo.label')}
        style={{ '--wpr-slide-ms': `${PROMO_SLIDE_MS}ms` } as CSSProperties}
      >
        <span className="wpr-ring" aria-hidden="true">
          <span className="wpr-halo" key={`halo-${turn}`} />
        </span>
        <span className="wpr-shine" key={`shine-${turn}`} aria-hidden="true" />

        {deck.kind === 'licence' && (
          <div className="wpr-eyebrow">
            <Sparkles size={11} strokeWidth={2.2} aria-hidden="true" />
            <span>{t('wallet.promo.licence.eyebrow')}</span>
            <span className="wpr-chip">
              <InfinityGlyph size={10} strokeWidth={2.4} aria-hidden="true" />
              {t('wallet.promo.licence.chip')}
            </span>
          </div>
        )}

        <div className="wpr-stage" aria-live="off">
          {leaving && leaving.id !== slide.id && (
            <SlideBody key={`out-${turn}`} slide={leaving} deck={deck.kind} out t={t} amount={formatUsd(bonus)} />
          )}
          <SlideBody key={`in-${turn}`} slide={slide} deck={deck.kind} t={t} amount={formatUsd(bonus)} />
        </div>

        <div className="wpr-foot">
          {count > 1 && (
            <div className="wpr-dots">
              {deck.slides.map((s, i) => (
                <button
                  key={s.id}
                  type="button"
                  className="wpr-dot"
                  aria-label={t('wallet.promo.goTo', { n: i + 1, count })}
                  aria-current={i === current ? 'true' : undefined}
                  onClick={() => goTo(i)}
                >
                  <span className="wpr-pill">
                    {i === current && (
                      <span
                        key={`fill-${turn}`}
                        className="wpr-fill"
                        data-testid="wallet-promo-progress"
                        onAnimationEnd={() => goTo(current + 1)}
                      />
                    )}
                  </span>
                </button>
              ))}
            </div>
          )}
          {deck.kind === 'licence' ? (
            // Mounted once, outside the track: its confirmation sheet must
            // outlive a slide change. No offer from the gate → renders nothing.
            // takesIntent=false: a licence wall's request belongs to the full
            // view's button, which the wallet opens for it (BuyLicenseButton).
            <BuyLicenseButton className="wpr-cta" presentation="sheet" takesIntent={false} onOffer={onOffer} />
          ) : (
            // One element whose label changes, never one per slide: a keyboard
            // focus on it survives the rotation.
            <button type="button" className="wpr-cta" onClick={() => run(slide.action)}>
              {t(`wallet.promo.perks.${slide.id}.cta`)}
              <ArrowRight size={12} strokeWidth={2.4} aria-hidden="true" />
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

interface SlideBodyProps {
  slide: PromoSlide;
  deck: PromoDeck['kind'];
  /** The slide on its way out: drawn for its exit, hidden from assistive tech. */
  out?: boolean;
  t: (key: string, params?: Record<string, string | number>) => string;
  /** The bonus credit, formatted, for the slide that names it. */
  amount: string;
}

function SlideBody({ slide, deck, out = false, t, amount }: SlideBodyProps) {
  const Icon = ICONS[slide.icon];
  const base = `wallet.promo.${deck}.${slide.id}`;
  return (
    <div
      className={out ? 'wpr-slide wpr-out' : 'wpr-slide wpr-in'}
      data-tone={slide.tone}
      aria-hidden={out ? 'true' : undefined}
    >
      <div className="wpr-icon">
        <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
        {!out && SPARKS.map(([dx, dy], i) => (
          <span
            key={i}
            className="wpr-spark"
            style={{ '--dx': `${dx}px`, '--dy': `${dy}px`, '--delay': `${120 + i * 35}ms` } as CSSProperties}
          />
        ))}
      </div>
      <div className="wpr-text">
        {deck === 'perks' && <span className="wpr-tag">{t(`${base}.tag`)}</span>}
        <span className="wpr-title">{t(`${base}.title`, { amount })}</span>
        <span className="wpr-line">{t(`${base}.line`, { amount })}</span>
      </div>
    </div>
  );
}
