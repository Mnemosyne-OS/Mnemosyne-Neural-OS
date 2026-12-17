// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MnemoCreditPacks — on the intelligence step, under « Mnemosyne credits »
 * (Tony, 30/10): the packs the gate sells right now, read from the Wallet's own
 * door (`credits.purchaseOptions`), and the box that opens the Wallet when the
 * board opens (walletAfterOnboarding). Nothing is bought here: a fresh install
 * has no wallet yet, the purchase happens in the Wallet.
 *
 * Loading, error, off (no wallet, offline) and the packs are each said.
 *
 * @module components/onboarding/steps/MnemoCreditPacks
 */
import { useEffect, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { isWalletAfterOnboarding, setWalletAfterOnboarding } from '../../../lib/walletAfterOnboarding';
import { formatUsd } from '../../widgets/wallet/PurchaseConfirm';

type Packs = { state: 'loading' } | { state: 'error' } | { state: 'off' } | { state: 'ready'; amounts: number[] };

export default function MnemoCreditPacks() {
  const { t } = useI18n();
  const [packs, setPacks] = useState<Packs>({ state: 'loading' });
  const [openWallet, setOpenWallet] = useState(isWalletAfterOnboarding);
  // What this install already holds (a replayed onboarding): null while unknown,
  // and stays null on a fresh install, which has no wallet to ask about.
  const [leftUsdMicro, setLeftUsdMicro] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.resolve()
      .then(() => withIpcTimeout(window.mnemo.credits.status(), 'credits.status'))
      .then(res => {
        if (!alive || !res.success || !res.data) return;
        setLeftUsdMicro(Math.max(0, res.data.grantedUsdMicro - res.data.usedUsdMicro));
      })
      .catch((err: unknown) => console.warn('[MnemoCreditPacks] balance unreadable, not shown:', err));
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    let alive = true;
    // Called inside the chain: a bridge without `credits` lands in the catch, never in a crash.
    Promise.resolve()
      .then(() => withIpcTimeout(window.mnemo.credits.purchaseOptions(), 'credits.purchaseOptions'))
      .then(res => {
        if (!alive) return;
        if (!res.success || !res.data) { setPacks({ state: 'error' }); return; }
        setPacks(res.data.enabled && res.data.packs.length > 0
          ? { state: 'ready', amounts: res.data.packs.map(p => p.usdMicro) }
          : { state: 'off' });
      })
      .catch((err: unknown) => {
        console.error('[MnemoCreditPacks] packs unreadable:', err);
        if (alive) setPacks({ state: 'error' });
      });
    return () => { alive = false; };
  }, []);

  const muted = { fontSize: '10.5px', color: 'var(--text-muted)', margin: 0 } as const;

  return (
    <div data-testid="llm-mnemo-packs" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      {leftUsdMicro !== null && (
        <p data-testid="llm-mnemo-balance" style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
          {t('llm.creditsLeft', { amount: formatUsd(leftUsdMicro) })}
        </p>
      )}
      <p style={{ fontSize: '9px', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-muted)', margin: 0 }}>
        {t('llm.packsTitle')}
      </p>
      {packs.state === 'loading' && <p style={muted}>{t('llm.packsLoading')}</p>}
      {packs.state === 'error' && <p role="alert" style={{ ...muted, color: 'var(--accent-danger-text)' }}>{t('llm.packsError')}</p>}
      {packs.state === 'off' && <p style={muted}>{t('llm.packsOff')}</p>}
      {packs.state === 'ready' && (
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {packs.amounts.map(usdMicro => (
            <span key={usdMicro} style={{ padding: '6px 12px', borderRadius: '10px', fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', background: 'var(--bg-surface)', border: '1px solid var(--infinity-flow-a)' }}>
              {formatUsd(usdMicro)}
            </span>
          ))}
        </div>
      )}
      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11px', color: 'var(--text-primary)', cursor: 'pointer' }}>
        <input
          type="checkbox"
          data-testid="llm-open-wallet"
          checked={openWallet}
          onChange={() => { const next = !openWallet; setWalletAfterOnboarding(next); setOpenWallet(next); }}
          style={{ accentColor: 'var(--infinity-flow-a)' }}
        />
        {t('llm.openWalletAfter')}
      </label>
    </div>
  );
}
