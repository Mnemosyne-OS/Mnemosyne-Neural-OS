// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CreditPacks — the credit packs on sale, right under a refusal for want of
 * credit, wherever one is shown: the chat (chat/ChatCreditDoors), the voice,
 * the chat's image card, the Image Studio, the credit card in Settings.
 *
 * Tony, 2026-12-10: « on peut pas mettre direct les icônes d'achat de crédit ? »,
 * then « fais pareil pour tous les endroits qui demandent du crédit ». A
 * door that only opened the wallet was one screen too many.
 *
 * With card packs on sale (`credits.purchaseOptions`, the wallet's own door):
 * the amounts. A press shows the same confirmation as the wallet
 * (PurchaseConfirm, same rows), and only « Continue » opens the browser
 * (wallet/creditCheckout). Packs off, unreadable or still loading: one door
 * that fronts the wallet with its « Add credit » sheet open
 * (lib/creditPurchaseIntent), which says why and lists the other rails.
 *
 * @module wallet/CreditPacks
 */
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { requestCreditPurchase } from '../../../lib/creditPurchaseIntent';
import { GateDoor } from '../chat/GateDoor';
import { PurchaseConfirm, formatUsd } from './PurchaseConfirm';
import { CREDIT_CONFIRM_ROWS, openCreditCheckout } from './creditCheckout';

/** One buyable pack, as the gate advertises it. The URL is built in main and opened as-is. */
interface PackOffer { id: string; usdMicro: number; url: string }

type Packs = { state: 'loading' } | { state: 'off' } | { state: 'ready'; packs: PackOffer[] };

/**
 * The buy door. With packs on sale: the amounts, each one press from its
 * confirmation. Without (rail off, gate unreachable, still asking): the door
 * that opens the wallet's sheet, which says why and offers the other rails.
 */
export function CreditPacks(): JSX.Element {
  const { t } = useI18n();
  const [packs, setPacks] = useState<Packs>({ state: 'loading' });
  const [pending, setPending] = useState<PackOffer | null>(null);

  useEffect(() => {
    let alive = true;
    // Called inside the chain: a bridge without `credits` lands in the catch.
    Promise.resolve()
      .then(() => withIpcTimeout(window.mnemo.credits.purchaseOptions(), 'credits.purchaseOptions'))
      .then(res => {
        if (!alive) return;
        setPacks(res.success && res.data?.enabled && res.data.packs.length > 0
          ? { state: 'ready', packs: res.data.packs }
          : { state: 'off' });
      })
      .catch((err: unknown) => {
        console.warn('[CreditPacks] packs unreadable, the wallet door is shown:', err);
        if (alive) setPacks({ state: 'off' });
      });
    return () => { alive = false; };
  }, []);

  if (packs.state !== 'ready') {
    return (
      <GateDoor
        label={t('chat.creditDoors.buy')}
        hint={t('chat.creditDoors.buyHint')}
        onClick={() => requestCreditPurchase()}
      />
    );
  }

  return (
    <div
      data-testid="chat-credit-packs"
      style={{
        display: 'flex', flexDirection: 'column', gap: 8, padding: '8px 10px', borderRadius: 8,
        border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)',
      }}
    >
      {pending ? (
        <PurchaseConfirm
          amount={formatUsd(pending.usdMicro)}
          lead={t('wallet.addCredit.confirm.lead')}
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
          <span style={{ fontSize: '10.5px', fontWeight: 600, color: 'var(--text-primary)' }}>
            💳 {t('chat.creditDoors.buy')}
          </span>
          <div style={{ display: 'flex', gap: 6 }}>
            {packs.packs.map(pack => (
              <button
                key={pack.id}
                type="button"
                onClick={() => setPending(pack)}
                style={{
                  flex: 1, padding: '7px 4px', borderRadius: 8,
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
          {/* The purchase happens in a browser and the balance follows the
              webhook: said, or a returning person thinks it failed. */}
          <span style={{ fontSize: '10px', lineHeight: 1.4, color: 'var(--text-secondary)' }}>
            {t('wallet.addCredit.stripe.hint')}
          </span>
        </>
      )}
    </div>
  );
}

/**
 * The packs under an error line, only when every condition holds (the line is
 * shown AND it was a refusal for want of credit). The condition lives here so
 * the twenty screens that draw it do not each grow a branch (complexity
 * ratchet, CONVENTIONS §4.3). `children` replaces the packs where buying is
 * not done on the spot (onboarding).
 */
export function CreditPacksWhen({ when, testId, style, children }: {
  when: readonly unknown[];
  testId: string;
  style?: CSSProperties;
  children?: ReactNode;
}): JSX.Element | null {
  if (!when.every(Boolean)) return null;
  return <div data-testid={testId} style={style}>{children ?? <CreditPacks />}</div>;
}
