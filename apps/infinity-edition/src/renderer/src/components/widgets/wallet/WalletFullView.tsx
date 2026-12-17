// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WalletFullView — the complete wallet: network pill, license hero and its help
 * panel, sovereign identity, credit grant, the action rows (buy/ask credit, buy/
 * ask license, community), the discreet key-export and privacy links, and the
 * on-chain balance last of all.
 *
 * It owns every piece of state nothing else in the wallet reads: the three
 * overlays (export key / add credit / privacy ledger), the license help panel,
 * the private-key reveal, and the balance-hidden preference. The parent keeps
 * only what BOTH views need — address, license verdict, credit figures — and
 * hands them down. `bodyRef` comes from the parent because the overlays are
 * positioned inside ITS scroller: opening one has to reset that scroll or the
 * panel renders above the visible area.
 */
import { useState, useEffect, type RefObject, type ReactNode, type CSSProperties } from 'react';
import { motion } from 'framer-motion';
import { useI18n } from '../../../i18n/useI18n';
import { copyToClipboard } from '../../../utils/clipboard';
import { useCreditOptOut } from '../../../lib/creditPreference';
import { ExportKeyModal } from './ExportKeyModal';
import { SovereignIdentityCard } from './SovereignIdentityCard';
import { CreditRequestButton } from './CreditRequestButton';
import { LicenseRequestButton } from './LicenseRequestButton';
import { BuyLicenseButton } from './BuyLicenseButton';
import { AddCreditModal } from './AddCreditModal';
import { useCreditPurchaseIntent } from '../../../lib/creditPurchaseIntent';
import { PrivacyModal } from './PrivacyModal';
import { CallHistorySheet } from './CallHistorySheet';
import { figureText, type Figure } from './walletFarFigures';
import { ACTION_GROUP, ACTION_ROW, rowHover, usd, type LicenseUiState, type CreditsInfo } from './walletShared';

export interface WalletFullViewProps {
  walletAddress: string;
  walletCopied: boolean;
  onCopyAddress: () => void;
  isSepolia: boolean;
  ethBalance: string;
  usdcBalance: string;
  effLicenseState: LicenseUiState;
  isLicenseActive: boolean;
  licenseSimulated: boolean;
  credits: CreditsInfo | null;
  creditsRemaining: number;
  creditsUsedPct: number;
  /** Last call's cost, from the call journal (same as the far view). */
  lastCall: Figure;
  /** Today on credits: what the gate debited. */
  today: Figure;
  /** Today on the person's own key: an estimate from their rate table. */
  keyToday: Figure;
  /** The community links block — identical in both views, built by the parent. */
  communitySection: ReactNode;
  onToggleView: () => void;
  /** The parent's scrolling body, reset to the top when an overlay opens. */
  bodyRef: RefObject<HTMLDivElement | null>;
}

export function WalletFullView({
  walletAddress, walletCopied, onCopyAddress, isSepolia, ethBalance, usdcBalance,
  effLicenseState, isLicenseActive, licenseSimulated,
  credits, creditsRemaining, creditsUsedPct, lastCall, today, keyToday,
  communitySection, onToggleView, bodyRef,
}: WalletFullViewProps) {
  const { t } = useI18n();
  // "I have my own APIs" — the declaration lives in the quest HUD and in
  // Settings › Intelligence, where an intelligence preference belongs. The wallet
  // only READS it, to stop soliciting someone who asked not to be.
  const creditOptOut = useCreditOptOut()[0];
  const [showLicenseHelp, setShowLicenseHelp] = useState<boolean>(false);
  // "Add credit" chooser overlay (Stripe / USDT / redeem code) — shell only.
  const [showAddCredit, setShowAddCredit] = useState<boolean>(false);
  // The chat's « Buy credits » door after a credit refusal (lib/creditPurchaseIntent).
  useCreditPurchaseIntent(() => setShowAddCredit(true));
  const [showPrivacy, setShowPrivacy] = useState<boolean>(false);
  /** The per-call cost sheet (portaled over the whole app, like from the far view). */
  const [showHistory, setShowHistory] = useState<boolean>(false);

  // Balance is secondary here (this is a license wallet) — hidden by default,
  // toggled by the user, preference persisted.
  const [balanceHidden, setBalanceHidden] = useState<boolean>(
    () => localStorage.getItem('mnemo:wallet_hide_balance') !== 'false'
  );
  const toggleBalance = () => setBalanceHidden(h => {
    const next = !h;
    localStorage.setItem('mnemo:wallet_hide_balance', String(next));
    return next;
  });

  // Export Private Key States
  const [showExportModal, setShowExportModal] = useState<boolean>(false);
  const [privateKey, setPrivateKey] = useState<string>('');
  const [isKeyRevealed, setIsKeyRevealed] = useState<boolean>(false);
  const [keyCopied, setKeyCopied] = useState<boolean>(false);

  /**
   * The overlays are absolutely positioned inside the scrolling body, so their
   * top is the CONTENT's top, not the visible one. Open one after scrolling down
   * and it renders above the viewport — the panel is there, you just cannot see
   * it. Resetting the scroll is what puts the two back in agreement.
   */
  const anyOverlayOpen = showAddCredit || showPrivacy || showExportModal;
  useEffect(() => {
    if (anyOverlayOpen) bodyRef.current?.scrollTo({ top: 0 });
  }, [anyOverlayOpen, bodyRef]);

  const handleRevealKey = async () => {
    if (!privateKey) {
      try {
        const res = await window.mnemo.wallet.exportPrivateKey();
        if (res && res.privateKey) {
          setPrivateKey(res.privateKey);
        }
      } catch (err) {
        console.error('[WalletWidget] Error exporting key:', err);
      }
    }
    setIsKeyRevealed(true);
  };

  const handleCopyKey = async () => {
    if (!privateKey) return;
    if (!(await copyToClipboard(privateKey))) return;
    setKeyCopied(true);
    setTimeout(() => setKeyCopied(false), 2000);
  };

  const handleCloseExport = () => {
    setShowExportModal(false);
    setIsKeyRevealed(false);
    setPrivateKey('');
  };

  return (
    <>
      {/* Network Pill & Connect Status */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
          <div style={{
            width: '6px',
            height: '6px',
            borderRadius: '50%',
            background: 'var(--accent)',
            boxShadow: '0 0 6px var(--accent)'
          }} />
          <span style={{ fontSize: '10px', fontWeight: 600, color: 'var(--text-secondary)', fontFamily: 'var(--font-mono, monospace)' }}>
            {t('wallet.networkBaseL2')}
          </span>
          <span
            onClick={onCopyAddress}
            style={{
              fontSize: '9px',
              fontFamily: 'var(--font-mono, monospace)',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              padding: '1px 5px',
              borderRadius: '3px',
              background: 'var(--bg-void)',
              border: '1px solid var(--border-subtle)',
              marginLeft: '4px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '3px',
              transition: 'color 0.2s, border-color 0.2s'
            }}
            onMouseEnter={e => {
              e.currentTarget.style.color = 'var(--text-primary)';
              e.currentTarget.style.borderColor = 'var(--accent)';
            }}
            onMouseLeave={e => {
              e.currentTarget.style.color = 'var(--text-muted)';
              e.currentTarget.style.borderColor = 'var(--border-subtle)';
            }}
            title={t('wallet.copyAddress')}
          >
            {walletAddress.slice(0, 6)}...{walletAddress.slice(-4)} {walletCopied ? '✓' : '⎘'}
          </span>
        </div>
        <span style={{
          fontSize: '8px',
          fontFamily: 'var(--font-mono, monospace)',
          color: 'var(--text-muted)',
          background: 'var(--bg-void)',
          padding: '2px 6px',
          borderRadius: '10px',
          border: '1px solid var(--border-subtle)'
        }}>
          {isSepolia ? t('wallet.testnet') : t('wallet.mainnet')}
        </span>
      </div>

      {/* License hero — the focal point of the sovereign wallet */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: '10px',
        padding: '10px 12px', borderRadius: '10px',
        background: isLicenseActive ? 'rgba(0,255,136,0.07)' : 'var(--bg-surface)',
        border: `1px solid ${isLicenseActive ? 'rgba(0,255,136,0.35)' : 'var(--border-subtle)'}`,
        boxShadow: isLicenseActive ? '0 0 18px rgba(0,255,136,0.12)' : 'none',
      }}>
        {effLicenseState === 'checking' ? (
          <motion.span
            animate={{ opacity: [1, 0.25, 1] }}
            transition={{ duration: 1.4, repeat: Infinity }}
            style={{ fontSize: '20px', lineHeight: 1, color: 'var(--text-secondary)', letterSpacing: '0.05em' }}
          >∞</motion.span>
        ) : (
          <span style={{ fontSize: '20px', lineHeight: 1 }}>{isLicenseActive ? '✦' : '◇'}</span>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', flex: 1, minWidth: 0 }}>
          <span style={{ fontSize: '8px', letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-muted)', fontFamily: 'var(--font-mono, monospace)' }}>
            {t('wallet.licenceStatus')}
          </span>
          <span style={{
            fontSize: '14px', fontWeight: 800, letterSpacing: '0.04em',
            color: isLicenseActive ? 'var(--accent)' : 'var(--text-secondary)',
            fontFamily: 'var(--font-mono, monospace)',
          }}>
            {effLicenseState === 'checking'
              ? t('wallet.licenseChecking')
              : isLicenseActive ? 'INFINITY EDITION' : t('wallet.licenseNo')}
          </span>
          <span style={{ fontSize: '8.5px', color: 'var(--text-muted)', lineHeight: 1.3 }}>
            {effLicenseState === 'checking'
              ? t('wallet.licenseCheckingDesc')
              : isLicenseActive ? t('wallet.licenseActiveDesc') : t('wallet.licenseInactiveDesc')}
          </span>
        </div>
        {isLicenseActive && (
          <span style={{
            flexShrink: 0, fontSize: '8px', fontWeight: 700, letterSpacing: '0.06em',
            color: 'var(--accent)', fontFamily: 'var(--font-mono, monospace)',
            border: '1px solid rgba(0,255,136,0.4)', borderRadius: '20px', padding: '3px 8px',
            display: 'flex', alignItems: 'center', gap: '4px', whiteSpace: 'nowrap',
          }}>✓ {t('wallet.licenseLifetime')}</span>
        )}
        {/* Dev-mode "this is simulated" chip — makes clear the NO-LICENCE
            state comes from the Developer toggle, not a real check. */}
        {licenseSimulated && (
          <span
            title={t('wallet.devSim.title')}
            style={{
              flexShrink: 0, fontSize: '8px', fontWeight: 700, letterSpacing: '0.06em',
              color: '#ff9f0a', fontFamily: 'var(--font-mono, monospace)',
              border: '1px solid rgba(255,159,10,0.4)', borderRadius: '20px', padding: '3px 8px',
              whiteSpace: 'nowrap',
            }}
          >🧪 {t('wallet.devSim.chip')}</span>
        )}
        <button
          onClick={() => setShowLicenseHelp(v => !v)}
          title={t('wallet.help.title')}
          aria-label={t('wallet.help.title')}
          style={{ flexShrink: 0, width: '22px', height: '22px', borderRadius: '50%', border: '1px solid var(--border-subtle)', background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer', outline: 'none', fontSize: '11px', lineHeight: 1 }}
        >?</button>
      </div>

      {showLicenseHelp && (
        <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '10px', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <span style={{ fontSize: '9px', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-secondary)', fontFamily: 'var(--font-mono, monospace)' }}>
            {t('wallet.help.title')}
          </span>
          {[t('wallet.help.online'), t('wallet.help.offline'), t('wallet.help.machine'), t('wallet.help.first')].map((line, i) => (
            <span key={i} style={{ fontSize: '10px', color: 'var(--text-muted)', lineHeight: 1.45 }}>• {line}</span>
          ))}
          {/* What is an Engramm? — neuroscience meaning of the term behind
              the license (an engram = the physical trace of a memory). */}
          <div style={{ marginTop: '4px', paddingTop: '8px', borderTop: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span style={{ fontSize: '9px', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--accent)', fontFamily: 'var(--font-mono, monospace)', display: 'flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '14px', height: '14px', borderRadius: '50%', border: '1px solid var(--accent)', fontSize: '9px', lineHeight: 1 }}>?</span>
              {t('wallet.help.engrammTitle')}
            </span>
            <span style={{ fontSize: '10px', color: 'var(--text-muted)', lineHeight: 1.45 }}>{t('wallet.help.engramm')}</span>
          </div>
        </div>
      )}

      {/* Sovereign identity — choose your public pseudonym (license-gated).
          Placed right under the license hero: your name in the ecosystem is
          the citizen's badge that the activated license unlocks. */}
      <SovereignIdentityCard isLicenseActive={effLicenseState === 'checking' ? null : isLicenseActive} />

      {/* Founder-granted Infinity credits — visible only when the gate
          reports a grant for this wallet (hidden on no_account/error) */}
      {credits && (
        <div style={{
          display: 'flex', flexDirection: 'column', gap: '4px',
          padding: '8px 10px', borderRadius: '8px',
          background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
          boxSizing: 'border-box',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '9px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', fontFamily: 'var(--font-mono, monospace)' }}>
              ☁️ {t('wallet.creditsTitle')}
            </span>
            {credits.status === 'suspended' && (
              <span style={{
                fontSize: '8px', fontWeight: 700, color: '#ff9f0a',
                background: 'rgba(255, 159, 10, 0.1)', padding: '2px 8px',
                borderRadius: '10px', fontFamily: 'var(--font-mono, monospace)',
              }}>
                {t('api.credits.suspended')}
              </span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '5px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)', letterSpacing: '-0.02em' }}>
              {usd(creditsRemaining)}
            </span>
            <span style={{ fontSize: '9px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono, monospace)' }}>
              {t('api.credits.remaining')} · {usd(credits.usedUsdMicro)} {t('api.credits.used')} / {usd(credits.grantedUsdMicro)}
            </span>
          </div>
          <div style={{ height: '3px', borderRadius: '2px', background: 'var(--border-subtle)', overflow: 'hidden' }}>
            <div style={{
              width: `${creditsUsedPct}%`, height: '100%',
              background: creditsUsedPct > 90 ? '#ff5555' : 'var(--accent)',
              transition: 'width 300ms ease-out',
            }} />
          </div>
        </div>
      )}

      {/* Spending: the far view's two figures, and the way into the per-call
          sheet. Shown with or without a grant — a BYOK key has costs too. */}
      <button
        type="button"
        onClick={() => setShowHistory(true)}
        title={t('wallet.far.openHistory')}
        data-testid="wallet-full-costs"
        style={{
          display: 'flex', flexDirection: 'column', gap: '4px', textAlign: 'left',
          padding: '8px 10px', borderRadius: '8px', cursor: 'pointer',
          background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
          color: 'var(--text-primary)', fontFamily: 'inherit', boxSizing: 'border-box',
        }}
        onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--border-active)'; }}
        onMouseLeave={e => { e.currentTarget.style.borderColor = 'var(--border-subtle)'; }}
      >
        <span style={{ display: 'flex', justifyContent: 'space-between', width: '100%', fontSize: '9px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', fontFamily: 'var(--font-mono, monospace)' }}>
          <span>📊 {t('wallet.history.title')}</span>
          <span aria-hidden>↗</span>
        </span>
        <span style={{ display: 'flex', gap: '16px', fontSize: '11px', color: 'var(--text-secondary)' }}>
          <span>{t('wallet.far.lastCall')} <strong style={figureStyle}>{figureText(lastCall)}</strong></span>
        </span>
        {/* Today, one figure per route. A route with no call today is left out
            (absent is not "$0.00"); with neither, the line says "—". */}
        <span style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', fontSize: '11px', color: 'var(--text-secondary)' }}>
          <span>{t('wallet.far.today')}</span>
          {today.kind === 'absent' && keyToday.kind === 'absent' && <strong style={figureStyle}>—</strong>}
          {today.kind !== 'absent' && (
            <span data-testid="wallet-today-credits">{t('wallet.history.routes.sponsored')} <strong style={figureStyle}>{figureText(today)}</strong></span>
          )}
          {keyToday.kind !== 'absent' && (
            <span data-testid="wallet-today-key">{t('wallet.history.routes.byok')} <strong style={figureStyle}>{figureText(keyToday)}</strong></span>
          )}
        </span>
      </button>
      {showHistory && <CallHistorySheet onClose={() => setShowHistory(false)} />}

      {/* Add credit (purchase / redeem — shell only) + the isolated free-ask. */}
      {/* Credit: buying it and asking for it are the same category. The
          ask is a form, not a bare button — it asks who and why, which is
          what makes a free grant coexist with a paid rail. */}
      <div style={ACTION_GROUP}>
        <button onClick={() => setShowAddCredit(true)} style={ACTION_ROW} {...rowHover}>
          ➕ {t('wallet.addCredit.button')}
        </button>
        {/* Hidden, not disabled: an opted-out human asked not to be solicited. */}
        {!creditOptOut && <CreditRequestButton />}
      </div>
      {/* Ask for a gifted license — only for an unlicensed wallet (a holder
          has nothing to ask for). Mirrors the credit ask; the founder
          activates it (on-chain airdrop) from the Founders Console queue. */}
      {/* License: buying it and asking for a gifted one are the same
          category, so they share a line like the credit pair above. */}
      {effLicenseState === 'inactive' && (
        <div style={ACTION_GROUP}>
          <BuyLicenseButton compact />
          <LicenseRequestButton />
        </div>
      )}


      {/* Community links. Same block whatever the license state: these
          buttons open Discord and Reddit, nothing more. */}
      {communitySection}

      {/* Private key export — intentionally discreet (not a one-tap primary action) */}
      <button
        onClick={() => setShowExportModal(true)}
        style={{
          marginTop: '2px', background: 'none', border: 'none', cursor: 'pointer',
          color: 'var(--text-muted)', fontSize: '8.5px', fontFamily: 'var(--font-mono, monospace)',
          padding: '4px', opacity: 0.65,
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px',
          transition: 'opacity 0.2s',
        }}
        onMouseEnter={e => (e.currentTarget.style.opacity = '1')}
        onMouseLeave={e => (e.currentTarget.style.opacity = '0.65')}
      >
        🔑 {t('wallet.exportKey')}
      </button>

      {/* Privacy ledger — sits next to the key export because both answer
          "what is actually mine here", and neither deserves a primary slot. */}
      <button
        onClick={() => setShowPrivacy(true)}
        style={{
          background: 'none', border: 'none', cursor: 'pointer',
          color: 'var(--text-muted)', fontSize: '8.5px', fontFamily: 'var(--font-mono, monospace)',
          padding: '4px', opacity: 0.65,
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px',
          transition: 'opacity 0.2s',
        }}
        onMouseEnter={e => (e.currentTarget.style.opacity = '1')}
        onMouseLeave={e => (e.currentTarget.style.opacity = '0.65')}
      >
        🛡️ {t('wallet.privacyLink')}
      </button>

      {/* ── On-chain wallet ──────────────────────────────────────────
          Last, and deliberately so: this is a LICENSE wallet. The ETH/USDC
          balance and the block explorer are what a crypto wallet is for,
          and nobody uses this one that way — the daily surface is credit,
          license and community, which now sit above.
          Kept rather than removed: it holds the Engramm, so being able to
          look it up on-chain is the one thing that makes the license
          verifiable by its owner. */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '2px', opacity: 0.75 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{
            fontSize: '8px', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase',
            color: 'var(--text-muted)', fontFamily: 'var(--font-mono, monospace)',
          }}>
            {t('wallet.onchainSection')}
          </span>
          <button
            onClick={toggleBalance}
            title={balanceHidden ? t('wallet.showBalance') : t('wallet.hideBalance')}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: '10px', padding: '2px' }}
          >{balanceHidden ? '🙈' : '👁'}</button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
          <span style={{ fontSize: '11px', color: 'var(--text-secondary)', fontFamily: 'var(--font-mono, monospace)' }}>
            {balanceHidden ? '••••' : `${usdcBalance} USDC · ${ethBalance} ETH`}
          </span>
          {/* An icon, not a row: opening a block explorer is a rare, technical
              detour and should not weigh as much as buying credit. */}
          <button
            onClick={() => {
              if (!walletAddress) return;
              const base = isSepolia ? 'https://sepolia.basescan.org' : 'https://basescan.org';
              window.mnemo.openExternal(`${base}/address/${walletAddress}`);
            }}
            title={t('wallet.explorer')}
            style={{
              flexShrink: 0, padding: '4px 8px', borderRadius: '6px',
              border: '1px solid var(--border-subtle)', background: 'transparent',
              color: 'var(--text-muted)', fontSize: '9px', cursor: 'pointer',
              display: 'flex', alignItems: 'center', gap: '4px',
            }}
            onMouseEnter={e => { e.currentTarget.style.background = 'var(--bg-surface-hover)'; }}
            onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}
          >
            🔍 ↗
          </button>
        </div>
      </div>

      {/* Collapse back to the compact dashboard. The header carries a ⤡
          too, but it is a 20px icon among the window controls — the
          compact view has had a full-width counterpart for expanding
          since the start, and the expanded one was missing its twin. */}
      <button
        onClick={onToggleView}
        style={{
          width: '100%', marginTop: '4px', padding: '8px', borderRadius: '8px',
          border: '1px solid var(--border-subtle)', background: 'transparent',
          color: 'var(--text-muted)', fontSize: '9.5px', fontWeight: 600, cursor: 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
          boxSizing: 'border-box', transition: 'background 0.2s',
        }}
        onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-surface-hover)')}
        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
      >
        ⤡ {t('wallet.collapse')}
      </button>

      {/* Export Private Key Modal Overlay */}
      {showExportModal && (
        <ExportKeyModal
          privateKey={privateKey}
          isKeyRevealed={isKeyRevealed}
          keyCopied={keyCopied}
          onReveal={handleRevealKey}
          onCopyKey={handleCopyKey}
          onClose={handleCloseExport}
          t={t}
        />
      )}

      {/* Add-credit chooser — live: the card rail lights up when the gate
          says a pack is purchasable, and opens Stripe in the browser. */}
      {showAddCredit && (
        <AddCreditModal onClose={() => setShowAddCredit(false)} t={t} />
      )}

      {/* Privacy ledger overlay */}
      {showPrivacy && (
        <PrivacyModal onClose={() => setShowPrivacy(false)} t={t} />
      )}
    </>
  );
}

/** A money figure inside the spending card. */
const figureStyle: CSSProperties = {
  color: 'var(--text-primary)', fontFamily: 'var(--font-mono, monospace)',
};
