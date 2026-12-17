// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MnemoCreditsCard.tsx — live balance card for the "Mnemosyne Cloud" provider.
 *
 * Shown in the LLM accordion instead of an API-key input: Mnemosyne Cloud is
 * keyless — the main process signs with the sovereign wallet and the gate
 * meters founder-granted credit. This card just reads `credits:status`.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useI18n } from '../../../i18n/useI18n';
import { CreditPacks } from '../../widgets/wallet/CreditPacks';

/**
 * Codes the gate returns ABOUT THE ACCOUNT — a verdict somebody actually
 * reached the gate to obtain. Anything not in this table is an UNKNOWN: the
 * probe did not complete, which says nothing whatsoever about the account, and
 * `api.credits.error` words it as "credit service unreachable".
 */
const ERROR_KEYS: Record<string, string> = {
  no_account: 'api.credits.no_account',
  suspended: 'api.credits.suspended',
  // Restored from the Wallet widget: there is no unlock in Settings.
  WALLET_LOCKED: 'hub.err.walletLocked',
};

/** Shape of `credits:status` data (mirrors the preload contract). */
interface CreditBalanceInfo {
  wallet: string;
  status: 'active' | 'suspended';
  grantedUsdMicro: number;
  usedUsdMicro: number;
}

function usd(micro: number): string {
  return `$${(micro / 1_000_000).toFixed(2)}`;
}

type CardState =
  | { phase: 'loading' }
  | { phase: 'error'; code: string }
  | { phase: 'data'; balance: CreditBalanceInfo };

/**
 * Whether the packs on sale show in the card. No grant, or nothing left of it:
 * always. With a balance: only where the card is the place to buy (the Credits
 * tab, `packs="always"`), not under the model picker. A suspension never:
 * buying does not lift it.
 */
function showsPacks(state: CardState, remaining: number, packs: 'always' | 'whenEmpty'): boolean {
  if (state.phase === 'error') return state.code === 'no_account';
  if (state.phase !== 'data') return false;
  return packs === 'always' || remaining <= 0;
}

export function MnemoCreditsCard({ packs = 'whenEmpty' }: { packs?: 'always' | 'whenEmpty' } = {}) {
  const { t } = useI18n();
  const [state, setState] = useState<CardState>({ phase: 'loading' });
  /**
   * The refresh button called `load()` with no guard, so its answer could land
   * after the accordion collapsed this card away. The effect's own guard covered
   * only the first read.
   */
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const load = useCallback(async (guard?: { cancelled: boolean }, opts?: { fresh?: boolean }): Promise<void> => {
    setState({ phase: 'loading' });
    try {
      const res = await window.mnemo.credits.status(opts);
      if (guard?.cancelled || !mounted.current) return;
      if (res.success && res.data) {
        setState(res.data.status === 'suspended'
          ? { phase: 'error', code: 'suspended' }
          : { phase: 'data', balance: res.data });
      } else {
        setState({ phase: 'error', code: res.error ?? 'unknown' });
      }
    } catch (err) {
      if (guard?.cancelled || !mounted.current) return;
      console.error('[MnemoCreditsCard] status failed:', err);
      setState({ phase: 'error', code: 'unreachable' });
    }
  }, []);

  useEffect(() => {
    const guard = { cancelled: false };
    void load(guard);
    return () => { guard.cancelled = true; };
  }, [load]);

  const errorKey = state.phase === 'error' ? ERROR_KEYS[state.code] : undefined;
  const remaining = state.phase === 'data'
    ? Math.max(0, state.balance.grantedUsdMicro - state.balance.usedUsdMicro)
    : 0;
  const canBuy = showsPacks(state, remaining, packs);
  const usedPct = state.phase === 'data' && state.balance.grantedUsdMicro > 0
    ? Math.min(100, (state.balance.usedUsdMicro / state.balance.grantedUsdMicro) * 100)
    : 0;

  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      style={{ overflow: 'hidden' }}
    >
      <div style={{
        margin: '4px 0 2px',
        padding: '10px 12px',
        background: 'var(--bg-surface)',
        border: '1px solid var(--border-focus)',
        borderRadius: '8px',
        display: 'flex', flexDirection: 'column', gap: '7px',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
          {/* INT-17, 2026-11-14: the title reads as written, and the refresh is a
              worded button at 12px. A lone 11px ⟳ was found by nobody. */}
          <label style={{ fontSize: '12px', fontWeight: 500, color: 'var(--text-secondary)' }}>
            {t('api.credits.title')}
          </label>
          <button
            type="button"
            onClick={() => { void load(undefined, { fresh: true }); }}
            disabled={state.phase === 'loading'}
            style={{
              background: 'transparent', border: '1px solid var(--border-subtle)', borderRadius: '6px',
              cursor: state.phase === 'loading' ? 'default' : 'pointer',
              color: 'var(--text-secondary)', fontSize: '12px', padding: '3px 9px',
              opacity: state.phase === 'loading' ? 0.5 : 1,
            }}
          >{t('api.credits.refresh')}</button>
        </div>

        {state.phase === 'loading' && (
          <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: 0 }}>{t('api.credits.loading')}</p>
        )}

        {state.phase === 'error' && (
          // An unreachable gate and a suspended account were painted the same
          // alarming red. They are not the same claim: one is a fact about the
          // person's account, the other is a fact about this laptop's network,
          // and a laptop on a plane should not be told in red that something is
          // wrong with what they paid for. Only a verdict the gate actually
          // returned gets the danger colour.
          <p style={{
            fontSize: '11px', margin: 0,
            color: errorKey ? 'var(--accent-danger-text, #ff5555)' : 'var(--text-muted)',
          }}>
            {errorKey ? t(errorKey) : `${t('api.credits.error')} (${state.code})`}
          </p>
        )}

        {state.phase === 'data' && (
          <>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
              <span style={{ fontSize: '18px', fontWeight: 600, color: 'var(--text-primary)' }}>{usd(remaining)}</span>
              <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                {t('api.credits.remaining')} · {usd(state.balance.usedUsdMicro)} {t('api.credits.used')} / {usd(state.balance.grantedUsdMicro)}
              </span>
            </div>
            <div style={{ height: '4px', borderRadius: '2px', background: 'var(--border-subtle)', overflow: 'hidden' }}>
              <div style={{
                width: `${usedPct}%`, height: '100%',
                background: usedPct > 90 ? 'var(--accent-danger-text, #ff5555)' : 'var(--accent-info-text)',
                transition: 'width 300ms ease-out',
              }} />
            </div>
            <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: 0 }}>{t('api.credits.hint')}</p>
          </>
        )}

        {canBuy && <div data-testid="credits-card-packs"><CreditPacks /></div>}
      </div>
    </motion.div>
  );
}
