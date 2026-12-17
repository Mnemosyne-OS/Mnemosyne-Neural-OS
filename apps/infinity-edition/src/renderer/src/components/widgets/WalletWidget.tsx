// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useState, useEffect, useRef, type RefObject } from 'react';
import WidgetShell from './WidgetShell';
import WalletFar from './wallet/WalletFar';
import { lastCallFigure, todayFigure, remainingFigure, type Figure, type TodaySpend } from './wallet/walletFarFigures';
import { useFarView } from '../../hooks/useFarView';
import { useI18n } from '../../i18n/useI18n';
import type { WidgetRect } from '../../utils/snapUtils';
import { copyToClipboard } from '../../utils/clipboard';
import type { WidgetId } from '../canvas/SpatialCanvas';
import { DiscordIcon, RedditIcon, XTwitterIcon } from './wallet/BrandIcons';
import { useDevMode, useDevFlag, DEV_FLAG_UNLICENSED } from '../../lib/devMode';
import { WalletFullView } from './wallet/WalletFullView';
import WalletPromoRotator from './wallet/WalletPromoRotator';
import { LICENSE_PURCHASE_EVENT, hasLicensePurchaseIntent } from '../../lib/licensePurchaseIntent';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { useCreditBalance } from '../../hooks/useCreditBalance';
// The action-row styles, the community links, the license display state and the
// money formatter live in ./wallet/walletShared, so a view extracted from here
// can reach them without importing this widget back.
import {
  ACTION_GROUP, ACTION_ROW, rowHover, COMMUNITY_LINKS,
  LICENSE_STATUS_KEY, usd, type LicenseUiState, type CreditsInfo,
} from './wallet/walletShared';

interface Props {
  id: WidgetId;
  initialX: number;
  initialY: number;
  zIndex: number;
  canvasRef: RefObject<HTMLDivElement | null>;
  others: WidgetRect[];
  onFocus: () => void;
  onClose: () => void;
  onDragEnd: (x: number, y: number) => void;
  onResizeEnd: (w: number, h: number) => void;
  onGuide: (gx: number | null, gy: number | null) => void;
}

export default function WalletWidget(props: Props) {
  const { t } = useI18n();
  const [walletAddress, setWalletAddress] = useState<string>('');
  const [ethBalance, setEthBalance] = useState<string>('0.0000');
  const [usdcBalance, setUsdcBalance] = useState<string>('0.00');
  const [licenseState, setLicenseState] = useState<LicenseUiState>(
    // Trust the persisted 'active' verdict immediately (offline boot, slow
    // network); anything else re-checks visibly before claiming a status.
    () => (localStorage.getItem(LICENSE_STATUS_KEY) === 'active' ? 'active' : 'checking')
  );
  // 🧪 DEV MODE — the "simulate unlicensed" flag, controlled from Settings →
  // Developer (unlocked by tapping the version in About 8×). DISPLAY-ONLY: it does
  // NOT touch the real on-chain Engramm or the stored token, and entitlements stay
  // gated main-side (the app keeps every feature). Both must be on to take effect,
  // so turning dev mode off instantly restores the true license display and real
  // users never see it. Read live via useDevFlag → toggling on the Developer page
  // updates the wallet immediately. See lib/devMode.
  const devMode = useDevMode();
  const simUnlicensed = useDevFlag(DEV_FLAG_UNLICENSED);
  const licenseSimulated = devMode && simUnlicensed;
  const effLicenseState: LicenseUiState = licenseSimulated ? 'inactive' : licenseState;
  const isLicenseActive = effLicenseState === 'active';

  // Founder-granted cloud credits — null hides the section (no grant, or the
  // gate is unreachable and we have nothing trustworthy to show). Main owns
  // the balance and pushes it: this widget no longer asks on its own timer
  // (doc 284 §10 line 3). `no_account` or any gate error keeps the section
  // hidden — the wallet is not the place to surface credit onboarding errors.
  const credits: CreditsInfo | null = useCreditBalance().data;
  const [walletCopied, setWalletCopied] = useState<boolean>(false);
  const [rpcUrl, setRpcUrl] = useState<string>('');
  /**
   * The overlays are absolutely positioned inside the scrolling body, so their
   * top is the CONTENT's top, not the visible one. Open one after scrolling down
   * and it renders above the viewport — the panel is there, you just cannot see
   * it. Resetting the scroll is what puts the two back in agreement.
   */
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);

  /**
   * Distance turns the wallet into three numbers — see WalletFar. Same
   * threshold and hysteresis as every other window, so the board does not
   * change its mind in pieces as you scroll.
   */
  const far = useFarView(props.id);
  /** The last call's cost and today's, read from the call journal. */
  const [lastCall, setLastCall] = useState<Figure>({ kind: 'absent' });
  const [today, setToday] = useState<Figure>({ kind: 'absent' });
  /** Today's own-key spend, estimated with the person's rates (full view only). */
  const [keyToday, setKeyToday] = useState<Figure>({ kind: 'absent' });
  // Wallet view: 'compact' = a small at-a-glance dashboard (default), 'full' = the
  // complete wallet with every action. Toggled from the header; the widget resizes
  // to fit (WidgetShell resizes when initW/initH change). Persisted. Distinct from
  // WidgetShell's own mini/max window modes.
  const [walletView, setWalletView] = useState<'compact' | 'full'>(() => {
    try { return localStorage.getItem('mnemo:wallet_view') === 'full' ? 'full' : 'compact'; } catch { return 'compact'; }
  });
  /**
   * A license wall elsewhere asked for the purchase to be ready: the Buy button
   * lives in the full view only, so the wallet opens it for this visit (not
   * persisted — the compact choice stays the person's). The button itself takes
   * the request once the gate's offer is known (lib/licensePurchaseIntent).
   */
  useEffect(() => {
    const onIntent = () => setWalletView('full');
    if (hasLicensePurchaseIntent()) onIntent();
    window.addEventListener(LICENSE_PURCHASE_EVENT, onIntent);
    return () => window.removeEventListener(LICENSE_PURCHASE_EVENT, onIntent);
  }, []);
  const toggleWalletView = () => {
    setWalletView(prev => {
      const next = prev === 'compact' ? 'full' : 'compact';
      try { localStorage.setItem('mnemo:wallet_view', next); } catch { /* ignore */ }
      return next;
    });
  };

  // An inconclusive check (IPC failure) keeps the last known status — the main
  // process already exhausted token + on-chain + offline-grace fallbacks, so a
  // definitive verified=false really means "no license".
  const applyLicenseResult = (lic: { success?: boolean; verified?: boolean } | null | undefined) => {
    if (!lic || lic.success === false) return;
    const next: LicenseUiState = lic.verified ? 'active' : 'inactive';
    setLicenseState(next);
    localStorage.setItem(LICENSE_STATUS_KEY, next);
  };

  const fetchWalletData = async () => {
    try {
      if (window.mnemo) {
        // Fetch config first to set RPC
        const cfg = await window.mnemo.getGlobalConfig();
        if (cfg && cfg.licenceRpcUrl) {
          setRpcUrl(cfg.licenceRpcUrl as string);
        }

        const w = await window.mnemo.wallet.get();
        if (w && w.address) {
          setWalletAddress(w.address);

          // License and balance run in parallel: the license verdict must
          // never wait behind the two balance RPC round-trips (that wait was
          // the "NO LICENCE" flash at boot). The credit balance is not here:
          // it comes from useCreditBalance above.
          const results = await Promise.allSettled([
            window.mnemo.wallet.verifyLicense().then(applyLicenseResult),
            window.mnemo.wallet.getBalance().then(bal => {
              // Offline / RPC unreachable: show "—", never a fake 0.0000 that
              // reads as "my funds are gone" (same lesson as the vault tiles:
              // a failure must not map to a displayable neutral value).
              setEthBalance(bal.offline ? '—' : bal.ethBalance);
              setUsdcBalance(bal.offline ? '—' : bal.usdcBalance);
            }),
          ]);
          for (const r of results) {
            if (r.status === 'rejected') {
              console.error('[WalletWidget] Wallet data fetch failed:', r.reason);
            }
          }
        } else {
          setWalletAddress('');
        }
      }
    } catch (err) {
      console.error('[WalletWidget] Error loading wallet info:', err);
    }
  };

  useEffect(function pollWalletData() {
    fetchWalletData();
    // A lifetime license + slow-moving balance don't need a tight poll; 2 min
    // keeps the RPC load (and any rate-limit pressure) low.
    const interval = setInterval(fetchWalletData, 120_000);
    // Safety net (15s): if no definitive verdict landed, settle the UI on a
    // persisted 'active'; a late verdict still applies through
    // applyLicenseResult when it eventually resolves.
    // 🚨 No persisted verdict is NOT "no licence". On 02/11 a main busy at boot
    // answered late and the cache had been wiped with localStorage: settling to
    // 'inactive' showed a licence holder NO LICENCE for two minutes. Without a
    // verdict the hero stays « checking » and the question is asked again every
    // 15 s until main answers.
    // One re-check at a time, each with its deadline: a blocked main must not
    // pile up a call every 15 s.
    let retry: ReturnType<typeof setInterval> | undefined;
    let inFlight = false;
    const settle = setTimeout(() => {
      const cached = localStorage.getItem(LICENSE_STATUS_KEY);
      setLicenseState(prev => (prev === 'checking' && cached === 'active' ? 'active' : prev));
      if (cached === 'active' || cached === 'inactive') return;
      retry = setInterval(() => {
        if (localStorage.getItem(LICENSE_STATUS_KEY)) { clearInterval(retry); return; }
        if (inFlight) return;
        inFlight = true;
        void withIpcTimeout(window.mnemo.wallet.verifyLicense(), 'wallet.verifyLicense')
          .then(applyLicenseResult)
          .catch((err: unknown) => console.warn('[WalletWidget] licence re-check failed:', err))
          .finally(() => { inFlight = false; });
      }, 15_000);
    }, 15_000);
    return () => {
      clearInterval(interval);
      clearTimeout(settle);
      clearInterval(retry);
    };
    // Mount-only by design: fetchWalletData is recreated every render, and the
    // 2-min interval must not be torn down/re-armed on each state change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * The two cost figures, read only while a view that shows them is on screen
   * (the far view, or the full near view).
   *
   * Gated because the journal read walks the whole file to total the day, and
   * the compact view has no place to show either number — polling it behind a
   * panel that cannot display it is work nobody asked for.
   */
  useEffect(function pollRoutingFigures() {
    // The full near view shows the same two figures since 2026-10-04; the
    // compact one still has no place for them, so it does not poll.
    if (!far && walletView !== 'full') return;
    let cancelled = false;
    const read = async () => {
      try {
        const res = await window.mnemo.model.getCallLog(1);
        if (cancelled) return;
        if (!res?.success || !res.data) {
          // A failed read is UNKNOWN, not "nothing spent". The zero would be
          // the most confident-looking lie on a screen read from a distance.
          setLastCall({ kind: 'unknown' });
          setToday({ kind: 'unknown' });
          setKeyToday({ kind: 'unknown' });
          return;
        }
        setLastCall(lastCallFigure(res.data.entries[0]));
        setToday(todayFigure(res.data.sponsoredToday as TodaySpend | undefined));
        const key = res.data.keyToday;
        // Same honesty rule as the credits line: no own-key call today is ABSENT,
        // none priced is UNKNOWN, some unpriced makes the sum a floor.
        setKeyToday(todayFigure(key ? { spentUsdMicro: key.spentUsdMicro, pricedCalls: key.pricedCalls, sponsoredCalls: key.calls } : undefined));
      } catch (err) {
        if (cancelled) return;
        console.error('[WalletWidget] call journal read failed:', err);
        setLastCall({ kind: 'unknown' });
        setToday({ kind: 'unknown' });
        setKeyToday({ kind: 'unknown' });
      }
    };
    void read();
    const id = setInterval(() => { void read(); }, 20_000);
    return () => { cancelled = true; clearInterval(id); };
  }, [far, walletView]);

  const handleGenerateWallet = async () => {
    setIsGenerating(true);
    try {
      if (window.mnemo) {
        const result = await window.mnemo.wallet.generate();
        if (result && result.address) {
          setWalletAddress(result.address);
          await fetchWalletData();
        }
      }
    } catch (err) {
      console.error('[WalletWidget] Error generating wallet:', err);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCopyWallet = async () => {
    if (!walletAddress) return;
    if (!(await copyToClipboard(walletAddress))) return;
    setWalletCopied(true);
    setTimeout(() => setWalletCopied(false), 2000);
  };

  const isSepolia = rpcUrl.toLowerCase().includes('sepolia');
  const creditsRemaining = credits ? Math.max(0, credits.grantedUsdMicro - credits.usedUsdMicro) : 0;
  const creditsUsedPct = credits && credits.grantedUsdMicro > 0
    ? Math.min(100, (credits.usedUsdMicro / credits.grantedUsdMicro) * 100)
    : 0;
  const activeCommunitySection = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      <span style={{
        fontSize: '8px', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase',
        color: 'var(--text-muted)', fontFamily: 'var(--font-mono, monospace)',
      }}>
        {t('wallet.community')}
      </span>
      <div style={ACTION_GROUP}>
        <button onClick={() => window.mnemo.openExternal(COMMUNITY_LINKS.discord)} style={ACTION_ROW} {...rowHover}>
          <DiscordIcon /> {t('wallet.discord')}
        </button>
        {COMMUNITY_LINKS.reddit && (
          <button onClick={() => window.mnemo.openExternal(COMMUNITY_LINKS.reddit)} style={ACTION_ROW} {...rowHover}>
            <RedditIcon /> {t('wallet.reddit')}
          </button>
        )}
        {COMMUNITY_LINKS.twitter && (
          <button onClick={() => window.mnemo.openExternal(COMMUNITY_LINKS.twitter)} style={ACTION_ROW} {...rowHover}>
            <XTwitterIcon /> {t('wallet.twitter')}
          </button>
        )}
      </div>
    </div>
  );

  const shell = walletView === 'full'
    ? { initW: 440, initH: 660, minW: 340, minH: 420 }
    // 440, not 300: the compact view carries the promo banner since 2026-11-12,
    // and at 300 its band was too short to show it. A remembered size still
    // wins at mount (WidgetShell); the banner leaves a band too short to read.
    : { initW: 320, initH: 440, minW: 280, minH: 220 };
  const viewToggle = (
    <button
      onClick={toggleWalletView}
      title={walletView === 'compact' ? t('wallet.expand') : t('wallet.collapse')}
      aria-label={walletView === 'compact' ? t('wallet.expand') : t('wallet.collapse')}
      style={{
        width: '20px', height: '20px', borderRadius: '4px', border: 'none',
        background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer',
        display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '12px',
        transition: 'color 150ms',
      }}
      onMouseEnter={e => (e.currentTarget.style.color = 'var(--text-primary)')}
      onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-muted)')}
    >
      {walletView === 'compact' ? '⤢' : '⤡'}
    </button>
  );

  return (
    <WidgetShell
      {...props}
      icon="⟠"
      title={t('wallet.title')}
      initW={shell.initW}
      initH={shell.initH}
      minW={shell.minW}
      minH={shell.minH}
      headerActions={viewToggle}
      canMaximize={false}
      canResize={true}
      // Its body becomes three numbers past the threshold — the shell keeps its
      // identity glyph to itself, because that view already says what it is.
      hasFarView
      // And it drops its frame with them: a window drawn around a readout is a
      // box around a box. The frame moves INWARD instead — each figure carries
      // its own card, so nothing is left lying unreadable on the plane.
      bareFarView
    >
      {far ? (
        <WalletFar
          remaining={remainingFigure(credits)}
          lastCall={lastCall}
          today={today}
          grantedUsdMicro={credits?.grantedUsdMicro ?? null}
          license={effLicenseState}
          t={t}
        />
      ) : (
      <div ref={bodyRef} style={{
        padding: '12px',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        height: '100%',
        boxSizing: 'border-box',
        overflowY: 'auto',
        position: 'relative',
        background: 'var(--bg-panel)',
        color: 'var(--text-primary)',
        fontFamily: 'system-ui, -apple-system, sans-serif'
      }}>
        {!walletAddress ? (
          <div style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '12px',
            height: '100%',
            textAlign: 'center',
            padding: '12px 16px',
            boxSizing: 'border-box'
          }}>
            <div style={{ fontSize: '32px' }}>💳</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-primary)' }}>
                ⚠️ {t('wallet.activationRequired')}
              </span>
              <span style={{ fontSize: '9px', color: 'var(--text-muted)', lineHeight: 1.4 }}>
                {t('wallet.activationDesc')}
              </span>
            </div>
            <button
              onClick={handleGenerateWallet}
              disabled={isGenerating}
              style={{
                width: '100%',
                padding: '8px 12px',
                borderRadius: '8px',
                border: 'none',
                background: isGenerating ? 'var(--bg-surface)' : 'var(--accent-violet, #7c4dff)',
                color: isGenerating ? 'var(--text-muted)' : '#FFFFFF',
                fontSize: '10px',
                fontWeight: 700,
                cursor: isGenerating ? 'not-allowed' : 'pointer',
                transition: 'background 0.2s',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px'
              }}
              onMouseEnter={e => {
                if (!isGenerating) e.currentTarget.style.background = '#6b5ce6';
              }}
              onMouseLeave={e => {
                if (!isGenerating) e.currentTarget.style.background = 'var(--accent-violet, #7c4dff)';
              }}
            >
              {isGenerating ? t('wallet.generating') : t('wallet.generateWallet')}
            </button>
            {activeCommunitySection}
          </div>
        ) : walletView === 'compact' ? (
          /* ── COMPACT dashboard — at-a-glance essentials; the ⤢ header button
                (or the one below) expands to the full wallet. ─────────────────── */
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', height: '100%' }}>
            {/* Network + address */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                <div style={{ width: '6px', height: '6px', borderRadius: '50%', background: 'var(--accent)', boxShadow: '0 0 6px var(--accent)' }} />
                <span style={{ fontSize: '10px', fontWeight: 600, color: 'var(--text-secondary)', fontFamily: 'var(--font-mono, monospace)' }}>{t('wallet.networkBaseL2')}</span>
              </div>
              <span
                onClick={handleCopyWallet}
                title={t('wallet.copyAddress')}
                style={{ fontSize: '9px', fontFamily: 'var(--font-mono, monospace)', color: 'var(--text-muted)', cursor: 'pointer', padding: '1px 5px', borderRadius: '3px', background: 'var(--bg-void)', border: '1px solid var(--border-subtle)' }}
              >
                {walletAddress.slice(0, 6)}...{walletAddress.slice(-4)} {walletCopied ? '✓' : '⎘'}
              </span>
            </div>

            {/* License status — one compact line */}
            <div style={{
              display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 12px', borderRadius: '10px',
              background: isLicenseActive ? 'rgba(0,255,136,0.07)' : 'var(--bg-surface)',
              border: `1px solid ${isLicenseActive ? 'rgba(0,255,136,0.35)' : 'var(--border-subtle)'}`,
            }}>
              <span style={{ fontSize: '18px', lineHeight: 1 }}>{effLicenseState === 'checking' ? '∞' : isLicenseActive ? '✦' : '◇'}</span>
              <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 }}>
                <span style={{ fontSize: '8px', letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-muted)', fontFamily: 'var(--font-mono, monospace)' }}>{t('wallet.licenceStatus')}</span>
                <span style={{ fontSize: '13px', fontWeight: 800, letterSpacing: '0.03em', color: isLicenseActive ? 'var(--accent)' : 'var(--text-secondary)', fontFamily: 'var(--font-mono, monospace)' }}>
                  {effLicenseState === 'checking' ? t('wallet.licenseChecking') : isLicenseActive ? 'INFINITY' : t('wallet.licenseNo')}
                </span>
              </div>
            </div>

            {/* Credits balance (only when a grant exists) */}
            {credits && (
              <div style={{ padding: '10px 12px', borderRadius: '10px', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <span style={{ fontSize: '9px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', fontFamily: 'var(--font-mono, monospace)' }}>☁️ {t('wallet.creditsTitle')}</span>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
                  <span style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)', letterSpacing: '-0.02em' }}>{usd(creditsRemaining)}</span>
                  <span style={{ fontSize: '9px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono, monospace)' }}>/ {usd(credits.grantedUsdMicro)}</span>
                </div>
                <div style={{ height: '4px', borderRadius: '999px', background: 'var(--bg-void)', overflow: 'hidden' }}>
                  <div style={{ width: `${Math.max(0, 100 - creditsUsedPct)}%`, height: '100%', background: 'var(--accent)', transition: 'width 0.3s' }} />
                </div>
              </div>
            )}

            {/* The band before « Expand »: the licence's benefits with the
                purchase when there is none, rotating banners when there is one,
                nothing while the verdict is unknown (WalletPromoRotator). The
                credit slide opens the full view for this visit only, like a
                licence wall does: the compact choice stays the person's. */}
            <WalletPromoRotator license={effLicenseState} onOpenFull={() => setWalletView('full')} />

            {/* Expand to the full wallet */}
            <button
              onClick={toggleWalletView}
              style={{ marginTop: 'auto', width: '100%', padding: '9px', borderRadius: '8px', border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '10px', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', transition: 'background 0.2s' }}
              onMouseEnter={e => (e.currentTarget.style.background = 'var(--nav-btn-hover)')}
              onMouseLeave={e => (e.currentTarget.style.background = 'var(--bg-surface)')}
            >
              ⤢ {t('wallet.expand')}
            </button>
          </div>
        ) : (
          <WalletFullView
            walletAddress={walletAddress}
            walletCopied={walletCopied}
            onCopyAddress={handleCopyWallet}
            isSepolia={isSepolia}
            ethBalance={ethBalance}
            usdcBalance={usdcBalance}
            effLicenseState={effLicenseState}
            isLicenseActive={isLicenseActive}
            licenseSimulated={licenseSimulated}
            credits={credits}
            creditsRemaining={creditsRemaining}
            creditsUsedPct={creditsUsedPct}
            lastCall={lastCall}
            today={today}
            keyToday={keyToday}
            communitySection={activeCommunitySection}
            onToggleView={toggleWalletView}
            bodyRef={bodyRef}
          />
        )}
      </div>
      )}
    </WidgetShell>
  );
}
