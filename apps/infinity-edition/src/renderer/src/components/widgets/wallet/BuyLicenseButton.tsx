// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BuyLicenseButton — buying the Engramm license, in the app.
 *
 * The license is sold IN THE APP and not on the website, because this is where
 * the buyer already is and where their wallet already exists. A website purchase
 * would have to ask them to paste an address, which is the step people get
 * wrong.
 *
 * Two homes, same component: the wallet (compact), and wherever a locked feature
 * is explaining what the license would unlock — Settings › OCR today. A shop
 * window with no till is a tease; the till belongs next to the window. Reusing
 * this instead of copying the flow is also what keeps the honesty: no offer from
 * the gate → it renders NOTHING, in both places, with no extra thought.
 *
 * Activation is NOT instant, and the confirmation says so rather than letting
 * the buyer discover it: the webhook queues a PAID request that the founder
 * mints from the Console (doc 63 §2). That is a deliberate trade — minting
 * automatically would mean a wallet able to issue Engramms living in a server
 * env var, and that is the one secret whose leak cannot be undone.
 *
 * Remote-activated like the credit tile: the gate decides whether the license
 * is on sale, so pulling STRIPE_PRICE_LICENSE hides this button on every
 * install at once, with no rebuild. Anything unexpected — offline, gate down,
 * no wallet — renders nothing at all rather than a button that leads nowhere.
 */

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../../i18n/useI18n';
import { PurchaseConfirm, formatUsd } from './PurchaseConfirm';
import { stampPurchase, PURCHASE_LICENSE_KEY } from '../../gifts/giftWatchModel';
import { LICENSE_PURCHASE_EVENT, takeLicensePurchaseIntent } from '../../../lib/licensePurchaseIntent';

interface LicenseOffer {
  usdMicro: number;
  /** Built in main, opened as-is. The renderer never assembles a payment URL. */
  url: string;
  /** Cloud credit the gate adds at payment; 0 when it announces none. */
  bonusCreditUsdMicro: number;
}

interface Props {
  /** Wallet sizing (10px, in a stack of action rows) vs. a settings page. */
  compact?: boolean;
  /**
   * Type size in px, overriding the two fixed ones above.
   *
   * For the distance view of the wallet, whose whole layout is driven by one
   * unit taken from its box: a 10px button inside a window rendered at 25% zoom
   * is two and a half pixels of screen, which is a control nobody can aim at.
   * Padding follows it so the button keeps its proportions.
   */
  fontPx?: number;
  /**
   * Where the confirmation appears.
   *
   * `'inline'` (default) replaces the button in place, which is right inside a
   * tall panel that has the room. `'sheet'` puts it in a portal over the whole
   * app — for the wallet's distance view, where the confirmation is taller than
   * the window that raised it and expanding in place pushed it out of its own
   * box (field 2026-08-28). Same content either way: PurchaseConfirm is written
   * as a body whose caller supplies the frame, so this is the frame changing,
   * not a second flow.
   */
  presentation?: 'inline' | 'sheet';
  /**
   * A class that draws the button instead of the built-in inline look.
   *
   * For the compact wallet's licence banner, which colours its button with
   * the banner's own tone and hover from its stylesheet: inline styles would
   * outrank every rule of it. Absent = the usual look, unchanged.
   */
  className?: string;
  /**
   * Whether this instance answers a license wall's purchase request
   * (lib/licensePurchaseIntent). Default true.
   *
   * The request is taken ONCE. The compact wallet's banner holds a Buy
   * button too, and the wallet turns to its full view on the same request,
   * unmounting the banner: had the banner's button taken the flag first, the
   * full view's button would find it spent and the Hub's 🔑 would land on a
   * wallet with no confirmation open. So the banner's instance passes false.
   */
  takesIntent?: boolean;
  /**
   * Told the gate's offer once it is known (null = nothing on sale). The
   * compact wallet's banner reads the licence's bonus credit from it, so the
   * one fetch this button already makes serves both.
   */
  onOffer?: (offer: { usdMicro: number; bonusCreditUsdMicro: number } | null) => void;
}

export function BuyLicenseButton({ compact = false, fontPx, presentation = 'inline', className, takesIntent = true, onOffer }: Props) {
  const { t } = useI18n();
  const [offer, setOffer] = useState<LicenseOffer | null>(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    let cancelled = false;

    window.mnemo.credits
      .purchaseOptions()
      .then(res => {
        if (cancelled) return;
        const license = res.success && res.data?.enabled ? res.data.license : null;
        if (license) {
          setOffer({ usdMicro: license.usdMicro, url: license.url, bonusCreditUsdMicro: license.bonusCreditUsdMicro ?? 0 });
        }
      })
      .catch(err => {
        // Not being able to sell is not an incident worth shouting about, but a
        // silent nothing is impossible to debug — so it goes to the console only.
        console.error('[BuyLicenseButton] purchase options unavailable:', err);
      });

    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    onOffer?.(offer ? { usdMicro: offer.usdMicro, bonusCreditUsdMicro: offer.bonusCreditUsdMicro } : null);
  }, [offer, onOffer]);

  /**
   * A press elsewhere that hit a license wall asked for the purchase to be
   * ready (lib/licensePurchaseIntent). Taken only once the offer is known:
   * without one there is nothing to confirm, and the flag expires on its own.
   */
  useEffect(() => {
    if (!offer || !takesIntent) return;
    if (takeLicensePurchaseIntent()) setConfirming(true);
    const onIntent = () => { if (takeLicensePurchaseIntent()) setConfirming(true); };
    window.addEventListener(LICENSE_PURCHASE_EVENT, onIntent);
    return () => window.removeEventListener(LICENSE_PURCHASE_EVENT, onIntent);
  }, [offer, takesIntent]);

  if (!offer) return null;

  if (confirming) {
    const body = (
        <PurchaseConfirm
          amount={formatUsd(offer.usdMicro)}
          lead={t('wallet.buyLicense.confirm.lead')}
          // `activation` is the honest one: the buyer would otherwise expect the
          // license to appear instantly and think the payment failed.
          // The bonus line only when the gate announces one (2026-11-12): it is
          // the one good news in a list that otherwise warns about a wait.
          rows={[
            t('wallet.buyLicense.confirm.browser'),
            t('wallet.buyLicense.confirm.stripe'),
            t('wallet.buyLicense.confirm.activation'),
            ...(offer.bonusCreditUsdMicro > 0
              ? [t('wallet.buyLicense.confirm.bonus', { amount: formatUsd(offer.bonusCreditUsdMicro) })]
              : []),
            t('wallet.buyLicense.confirm.privacy'),
          ]}
          cancelLabel={t('wallet.buyLicense.confirm.cancel')}
          goLabel={t('wallet.buyLicense.confirm.go')}
          onBack={() => setConfirming(false)}
          onGo={() => {
            // The only local trace a purchase leaves. Activation is not
            // instant (the founder mints from the Console), so when the licence
            // finally lands, this stamp is the one thing that lets the app
            // thank a buyer instead of stating a bare fact. ⚠️ It records that
            // someone went to PAY, never that they paid: see giftWatchModel.
            stampPurchase(PURCHASE_LICENSE_KEY, Date.now());
            window.mnemo.openExternal(offer.url);
            setConfirming(false);
          }}
        />
    );

    // Over the whole app, not inside the window that raised it: the wallet's
    // distant view is shorter than this content, and expanding in place pushed
    // the sheet out through its own bottom edge.
    if (presentation === 'sheet') {
      return createPortal(
        <div
          onClick={() => setConfirming(false)}
          style={{
            position: 'fixed', inset: 0, zIndex: 13700,
            background: 'rgba(8,8,12,0.55)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            animation: 'mnemoTipFade 160ms ease',
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              width: 'min(380px, 92vw)', maxHeight: '86vh', overflowY: 'auto',
              padding: 24, borderRadius: 12,
              border: '1px solid var(--border-subtle)',
              background: 'var(--bg-panel)',
              boxShadow: 'var(--shadow-widget)',
              fontFamily: 'var(--font-family)',
            }}
          >
            {body}
          </div>
        </div>,
        document.body,
      );
    }

    return (
      <div style={{
        marginTop: '4px', padding: '10px', borderRadius: '10px',
        border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)',
      }}>
        {body}
      </div>
    );
  }

  const label = `${t('wallet.buyLicense.button')} · ${formatUsd(offer.usdMicro)}`;

  if (className) {
    return (
      <button type="button" className={className} onClick={() => setConfirming(true)}>
        {label}
      </button>
    );
  }

  return (
    <button
      onClick={() => setConfirming(true)}
      style={{
        width: compact ? '100%' : 'auto',
        marginTop: '4px',
        padding: fontPx ? `${Math.round(fontPx * 0.7)}px ${Math.round(fontPx * 0.6)}px` : (compact ? '8px 6px' : '9px 16px'),
        borderRadius: '8px',
        border: '1px solid var(--accent-obsidian-border)',
        background: 'var(--accent-obsidian-bg)',
        color: 'var(--accent-obsidian-text)',
        fontSize: `${fontPx ?? (compact ? 10 : 12)}px`, fontWeight: 700, cursor: 'pointer',
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px',
        transition: 'border-color 0.2s',
      }}
      onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--accent-obsidian-glow)'; }}
      onMouseLeave={e => { e.currentTarget.style.borderColor = 'var(--accent-obsidian-border)'; }}
    >
      {label}
    </button>
  );
}
