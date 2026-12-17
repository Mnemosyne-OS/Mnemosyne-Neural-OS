// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AddCreditModal — the "Add credit" chooser overlay for the wallet widget.
 *
 * The rails, in order:
 *   - Stripe (card)                 — LIVE when the gate says so, dormant otherwise
 *   - USDT via the sovereign wallet — on-chain purchase on Base (shell only)
 *   - "I have a credit code"        — redeem a code minted from the Founders Console
 * More rails will be added later; the tile list is the single place to extend.
 *
 * The card tile is a REMOTE-ACTIVATED capability (doc 63 §7): it ships in the
 * build already able to work, and `credits.purchaseOptions()` decides whether it
 * lights up. Turning the rail on is an env change on the gate — no rebuild, no
 * redistribution. Anything unexpected (offline, gate down, no wallet) reads as
 * "not available", so the failure mode is a tile that stays in its Soon state
 * rather than a button that leads nowhere.
 *
 * Nothing here handles money: it opens a link that main built, in the system
 * browser. The amount, the price and the credit granted are all decided
 * server-side — this component cannot influence any of them.
 *
 * Deliberately separate from the free "ask the founder" path (removed 2026-07-30):
 * this modal is about paying FOR credit, not asking for it.
 */

import { useEffect, useState } from 'react';
import { PurchaseConfirm, formatUsd } from './PurchaseConfirm';
import { CREDIT_CONFIRM_ROWS, openCreditCheckout } from './creditCheckout';
import { CreditPriceTable } from '../../settings/api/CreditPriceTable';
import { openSettingsAt } from '../../../lib/settingsDeepLink';

interface AddCreditModalProps {
  onClose: () => void;
  t: (key: string) => string;
}

/**
 * One buyable pack as the gate advertises it. Declared locally (the same way
 * MnemoCreditsCard declares its balance shape) — global.d.ts types the bridge,
 * components carry their own view of the data.
 */
interface PackOffer {
  id: string;
  usdMicro: number;
  /** Built in main, opened as-is. The renderer never assembles a payment URL. */
  url: string;
}

const TILES = [
  { id: 'stripe', icon: '💳' },
  { id: 'usdt',   icon: '⛓️' },
  { id: 'code',   icon: '🎟️' },
] as const;

export function AddCreditModal({ onClose, t }: AddCreditModalProps) {
  const [packs, setPacks] = useState<PackOffer[] | null>(null);
  const [failed, setFailed] = useState(false);
  /** Pack awaiting confirmation. Non-null swaps the chooser for the confirm step. */
  const [pending, setPending] = useState<PackOffer | null>(null);

  useEffect(() => {
    // Guard against a state write after unmount — the modal is closeable while
    // the gate call is still in flight.
    let cancelled = false;

    window.mnemo.credits
      .purchaseOptions()
      .then(res => {
        if (cancelled) return;
        if (res.success && res.data?.enabled) setPacks(res.data.packs);
        else setPacks([]);
      })
      .catch(err => {
        if (cancelled) return;
        console.error('[AddCreditModal] purchase options unavailable:', err);
        setPacks([]);
        setFailed(true);
      });

    return () => { cancelled = true; };
  }, []);

  const stripeReady = packs !== null && packs.length > 0;

  return (
    <div role="dialog" aria-modal="true" aria-label={t('wallet.addCredit.title')} style={{
      position: 'absolute',
      inset: 0,
      zIndex: 100,
      background: 'var(--bg-panel)',
      borderRadius: '12px',
      padding: '12px',
      display: 'flex',
      flexDirection: 'column',
      gap: '10px',
      boxShadow: 'var(--shadow-widget)',
      boxSizing: 'border-box',
      overflowY: 'auto',
    }}>
      {/* Header */}
      <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-primary)', fontFamily: 'var(--font-mono, monospace)', textTransform: 'uppercase' }}>
          ➕ {t(pending ? 'wallet.addCredit.confirm.title' : 'wallet.addCredit.title')}
        </span>
        <button
          onClick={onClose}
          style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '12px', padding: '2px' }}
        >
          ✕
        </button>
      </div>

      {pending ? (
        <PurchaseConfirm
          amount={formatUsd(pending.usdMicro)}
          lead={t('wallet.addCredit.confirm.lead')}
          // `privacy` is scoped to the APP on purpose. A broader "we collect
          // nothing" would be false one click later: Stripe collects, and the
          // sponsored rail this credit buys relays prompts through the gate.
          rows={CREDIT_CONFIRM_ROWS.map(r => t(`wallet.addCredit.confirm.${r}`))}
          cancelLabel={t('wallet.addCredit.confirm.cancel')}
          goLabel={t('wallet.addCredit.confirm.go')}
          onBack={() => setPending(null)}
          onGo={() => {
            // Only this branch ever reaches the browser. Backing out is inert.
            openCreditCheckout(pending.url);
            setPending(null);
          }}
        />
      ) : (
      <>
      <span style={{ fontSize: '9px', color: 'var(--text-muted)', lineHeight: 1.4 }}>
        {t('wallet.addCredit.subtitle')}
      </span>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {TILES.map(tile => {
          const live = tile.id === 'stripe' && stripeReady;

          return (
            <div
              key={tile.id}
              aria-disabled={live ? undefined : 'true'}
              style={{
                display: 'flex', flexDirection: 'column', gap: '8px',
                padding: '10px 12px', borderRadius: '10px',
                background: 'var(--bg-surface)',
                border: `1px solid ${live ? 'var(--accent-violet)' : 'var(--border-subtle)'}`,
                opacity: live ? 1 : 0.65,
                cursor: live ? 'default' : 'not-allowed',
                boxSizing: 'border-box',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ fontSize: '20px', lineHeight: 1 }}>{tile.icon}</span>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', flex: 1, minWidth: 0 }}>
                  <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {t(`wallet.addCredit.${tile.id}.title`)}
                  </span>
                  <span style={{ fontSize: '9px', color: 'var(--text-muted)', lineHeight: 1.3 }}>
                    {t(`wallet.addCredit.${tile.id}.desc`)}
                  </span>
                </div>
                {!live && (
                  <span style={{
                    flexShrink: 0, fontSize: '8px', fontWeight: 700, letterSpacing: '0.05em',
                    textTransform: 'uppercase', color: '#ff9f0a',
                    background: 'rgba(255,159,10,0.1)', border: '1px solid rgba(255,159,10,0.3)',
                    borderRadius: '20px', padding: '3px 8px', whiteSpace: 'nowrap',
                    fontFamily: 'var(--font-mono, monospace)',
                  }}>
                    {/* Still checking with the gate vs. genuinely unavailable. */}
                    {tile.id === 'stripe' && packs === null
                      ? t('wallet.addCredit.checking')
                      : t('wallet.addCredit.soon')}
                  </span>
                )}
              </div>

              {/* Pack buttons — only the card rail has them, only once it is live. */}
              {/* `packs &&` rather than `packs!`: `live` folds in `stripeReady`,
                  which already implies a non-null list — but through a boolean,
                  so the compiler cannot follow it. Narrowing here proves the
                  same thing instead of asserting it. */}
              {live && packs && (
                <div style={{ display: 'flex', gap: '6px' }}>
                  {packs.map(pack => (
                    <button
                      key={pack.id}
                      onClick={() => setPending(pack)}
                      style={{
                        flex: 1, padding: '7px 4px', borderRadius: '8px',
                        border: '1px solid var(--border-subtle)',
                        background: 'var(--bg-panel)', color: 'var(--text-primary)',
                        fontSize: '11px', fontWeight: 700, cursor: 'pointer',
                        fontFamily: 'var(--font-mono, monospace)',
                      }}
                      onMouseEnter={e => { e.currentTarget.style.background = 'var(--nav-btn-hover)'; }}
                      onMouseLeave={e => { e.currentTarget.style.background = 'var(--bg-panel)'; }}
                    >
                      {formatUsd(pack.usdMicro)}
                    </button>
                  ))}
                </div>
              )}

              {/* The purchase happens in a browser, and the balance follows the
                  webhook — say both, or a returning user thinks it failed. */}
              {live && (
                <span style={{ fontSize: '8px', color: 'var(--text-muted)', lineHeight: 1.3 }}>
                  {t('wallet.addCredit.stripe.hint')}
                </span>
              )}
            </div>
          );
        })}
      </div>

      {failed && (
        <span style={{ fontSize: '8px', color: 'var(--text-muted)', lineHeight: 1.3 }}>
          {t('wallet.addCredit.offline')}
        </span>
      )}

      {/* What a message costs, read BEFORE buying (credits are spent per call,
          so the price per million tokens is the price). The full list, with
          the providers to choose, is one click away in Settings. */}
      <div style={{
        display: 'flex', flexDirection: 'column', gap: '6px', padding: '10px 12px', borderRadius: '10px',
        background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
      }}>
        <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-primary)' }}>
          {t('wallet.addCredit.pricesTitle')}
        </span>
        <CreditPriceTable compact />
        <button
          type="button"
          onClick={() => openSettingsAt({ page: 'api', tab: 'credits' })}
          style={{
            alignSelf: 'flex-start', background: 'transparent', border: 'none', padding: 0,
            color: 'var(--accent-info-text)', fontSize: '11px', cursor: 'pointer', textDecoration: 'underline',
          }}
        >{t('wallet.addCredit.pricesMore')}</button>
      </div>
      </>
      )}
    </div>
  );
}
