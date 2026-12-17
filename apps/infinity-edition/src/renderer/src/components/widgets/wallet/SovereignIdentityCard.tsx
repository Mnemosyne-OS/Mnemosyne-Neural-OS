// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SovereignIdentityCard — choose your public pseudonym on Mnemosyne OS.
 *
 * The pseudonym (alias) is a permanent display name bound to the sovereign
 * wallet by a signed claim (the wallet stays the cryptographic proof; the alias
 * never signs). GATE: claiming requires an ACTIVE Engramm license — a pseudonym
 * is a citizen's name in the ecosystem, and citizenship is the activated
 * license. Unlicensed wallets see the locked state, not the claim form.
 *
 * The activated-license counter that used to sit here (totalMinted() on the
 * Engramm contract, doc 60 §1) was removed 2026-07-30: it is a global ecosystem
 * metric and this card is about ONE person's identity. It still belongs on the
 * Dev Dashboard, where it renders as a metric tile.
 *
 * @module widgets/wallet/SovereignIdentityCard
 */
import { useEffect, useState, type ReactNode } from 'react';
import { useI18n } from '../../../i18n/useI18n';

interface HubProfileRecord { alias: string; wallet: string; claimedAt: string }
type AliasCheckState = 'idle' | 'checking' | 'ok' | 'taken' | 'invalid';

const mono = 'var(--font-mono, monospace)';

interface CardProps {
  /**
   * `null` = the license has not been read yet. 🎭 Not « inactive »: drawing
   * the locked state while the read is in flight told a licensed person to go
   * activate a license they already hold.
   */
  isLicenseActive: boolean | null;
  /** 'card' (default) = full wallet card; 'inline' = slim single-row strip for
   *  dense surfaces (e.g. the Dev Dashboard header). */
  variant?: 'card' | 'inline';
}

/** Ceiling on the profile read (rule 9). */
const ME_TIMEOUT_MS = 15_000;

export function SovereignIdentityCard({ isLicenseActive, variant = 'card' }: CardProps) {
  const { t } = useI18n();
  /**
   * The answer of the profile read, for the license that is in force. Derived
   * into `loading` rather than set by the effect, so the first render after
   * the license turns true already says « checking » instead of flashing the
   * claim form for a frame.
   */
  const [read, setRead] = useState<'pending' | 'ok' | 'failed'>('pending');
  const loading = isLicenseActive === true && read === 'pending';
  const [profile, setProfile] = useState<HubProfileRecord | null>(null);
  const [alias, setAlias] = useState('');
  const [check, setCheck] = useState<AliasCheckState>('idle');
  const [claiming, setClaiming] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);

  // Resolve my own pseudonym — only meaningful once licensed (needs the signer).
  useEffect(function resolveOwnPseudonym() {
    setRead('pending');
    if (isLicenseActive !== true) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    (async () => {
      try {
        // 🎭 A read that never answers must not leave « checking » up forever.
        const res = await Promise.race([
          window.mnemo.hubProfile.me(),
          new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('TIMEOUT')), ME_TIMEOUT_MS); }),
        ]);
        if (!alive) return;
        if (res.success && res.data) {
          setProfile(res.data.profile);
          setRead('ok');
        } else {
          console.warn('[SovereignIdentityCard] hubProfile.me refused:', res.error);
          setRead('failed');
        }
      } catch (err) {
        console.error('[SovereignIdentityCard] hubProfile.me failed:', err);
        if (alive) setRead('failed');
      } finally {
        clearTimeout(timer);
      }
    })();
    return () => { alive = false; clearTimeout(timer); };
  }, [isLicenseActive]);

  // Debounced live availability check while typing.
  useEffect(function checkAliasAvailability() {
    const candidate = alias.trim().toLowerCase();
    if (!candidate) { setCheck('idle'); return; }
    let alive = true;
    setCheck('checking');
    const timer = setTimeout(async () => {
      try {
        const res = await window.mnemo.hubProfile.check(candidate);
        if (!alive) return;
        if (!res.success || !res.data) setCheck('invalid');
        else setCheck(!res.data.valid ? 'invalid' : res.data.available ? 'ok' : 'taken');
      } catch (err) {
        console.error('[SovereignIdentityCard] hubProfile.check failed:', err);
        if (alive) setCheck('invalid');
      }
    }, 450);
    return () => { alive = false; clearTimeout(timer); };
  }, [alias]);

  const claim = async () => {
    setClaiming(true);
    setClaimError(null);
    try {
      const res = await window.mnemo.hubProfile.claim(alias.trim());
      if (res.success && res.data) setProfile(res.data.profile);
      else if (res.data?.profile) setProfile(res.data.profile); // wallet_has_alias
      else if (res.error === 'WALLET_LOCKED') setClaimError(t('hub.submit.walletLockedNotice'));
      // The gate now enforces the license server-side too (this card only HIDES
      // the form for unlicensed wallets — hiding is not enforcing). Its two new
      // verdicts must not fall through to "invalid alias", which would blame the
      // name for a problem that has nothing to do with it.
      else if (res.error === 'license_unavailable') setClaimError(t('hub.profile.claimChainUnavailable'));
      else if (res.error === 'license_required') setClaimError(t('hub.profile.claimNeedsLicense'));
      else setCheck(res.error === 'alias_taken' ? 'taken' : 'invalid');
    } catch (err) {
      console.error('[SovereignIdentityCard] hubProfile.claim failed:', err);
      setClaimError(t('hub.profile.loadFailed'));
    } finally {
      setClaiming(false);
    }
  };

  const checkLine: Record<AliasCheckState, { text: string; color: string } | null> = {
    idle: null,
    checking: { text: t('hub.profile.checking'), color: 'var(--text-muted)' },
    ok: { text: `✓ ${t('hub.profile.available')}`, color: 'var(--success)' },
    taken: { text: `✗ ${t('hub.profile.taken')}`, color: 'var(--danger)' },
    invalid: { text: t('hub.profile.invalid'), color: 'var(--warning)' },
  };
  const line = checkLine[check];
  const readFailed = isLicenseActive === true && read === 'failed';

  // ── Inline strip: a single dense row for the Dev Dashboard header. Shares all
  // the state/logic above; the counter is surfaced as a metric tile there. ──
  if (variant === 'inline') {
    const strip = (children: ReactNode) => (
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', padding: '9px 14px', borderRadius: '10px', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
        <span style={{ fontSize: '13px' }}>🪪</span>
        <span style={{ fontSize: '9px', letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-muted)', fontFamily: mono }}>{t('wallet.identity.title')}</span>
        {children}
      </div>
    );
    if (isLicenseActive && profile) return strip(<>
      <span style={{ fontSize: '15px', fontWeight: 700, color: 'var(--hub-accent-2)' }}>@{profile.alias}</span>
      <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{t('hub.profile.claimedNote')}</span>
    </>);
    if (isLicenseActive && !profile && read === 'ok') return strip(<>
      <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)' }}>{t('wallet.identity.chooseTitle')}</span>
      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', background: 'var(--bg-input)', border: '1px solid var(--border-subtle)', borderRadius: '6px', padding: '0 8px' }}>
        <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>@</span>
        <input
          value={alias} onChange={e => setAlias(e.target.value)}
          placeholder={t('hub.profile.aliasPlaceholder')} maxLength={20} spellCheck={false} autoCapitalize="none"
          style={{ width: '140px', background: 'transparent', border: 'none', padding: '6px 0', fontSize: '12px', color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none' }}
        />
      </div>
      <button
        onClick={() => { void claim(); }} disabled={check !== 'ok' || claiming}
        style={{ borderRadius: '6px', fontSize: '12px', fontWeight: 600, padding: '6px 12px', outline: 'none', cursor: check === 'ok' && !claiming ? 'pointer' : 'default', background: check === 'ok' && !claiming ? 'var(--accent)' : 'transparent', border: '1px solid ' + (check === 'ok' && !claiming ? 'var(--accent)' : 'var(--border-subtle)'), color: check === 'ok' && !claiming ? 'var(--text-on-accent, #04140d)' : 'var(--text-muted)' }}
      >{claiming ? t('hub.profile.claiming') : t('hub.profile.claim')}</button>
      {line && <span style={{ fontSize: '10px', color: line.color }}>{line.text}</span>}
      {claimError && <span style={{ fontSize: '10px', color: 'var(--danger)' }}>{claimError}</span>}
    </>);
    if (isLicenseActive === false) return strip(<>
      <span style={{ fontSize: '12px' }}>🔒</span>
      <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)' }}>{t('wallet.identity.lockedTitle')}</span>
      <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{t('wallet.identity.lockedDesc')}</span>
    </>);
    if (readFailed) return strip(<span style={{ fontSize: '10px', color: 'var(--danger)' }}>{t('hub.profile.loadFailed')}</span>);
    return strip(<span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{t('hub.profile.checking')}</span>);
  }

  return (
    <div style={{
      display: 'flex', flexDirection: 'column', gap: '2px',
      padding: '10px 12px', borderRadius: '10px',
      background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', boxSizing: 'border-box',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <span style={{ fontSize: '13px' }}>🪪</span>
        <span style={{ fontSize: '9px', letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-muted)', fontFamily: mono }}>
          {t('wallet.identity.title')}
        </span>
      </div>

      {/* Claimed — the proud @pseudonym */}
      {isLicenseActive && profile && (
        <>
          <div style={{ fontSize: '17px', fontWeight: 700, color: 'var(--hub-accent-2)', marginTop: '4px' }}>@{profile.alias}</div>
          <div style={{ fontSize: '9px', color: 'var(--text-muted)', lineHeight: 1.4 }}>{t('hub.profile.claimedNote')}</div>
        </>
      )}

      {/* Licensed, no pseudonym yet — the prominent claim form */}
      {isLicenseActive && !profile && read === 'ok' && (
        <>
          <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)', marginTop: '4px' }}>
            {t('wallet.identity.chooseTitle')}
          </div>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', lineHeight: 1.45, marginBottom: '8px' }}>
            {t('wallet.identity.chooseDesc')}
          </div>
          <div style={{ display: 'flex', gap: '6px' }}>
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: '4px', background: 'var(--bg-input)', border: '1px solid var(--border-subtle)', borderRadius: '6px', padding: '0 8px' }}>
              <span style={{ fontSize: '13px', color: 'var(--text-muted)' }}>@</span>
              <input
                style={{ flex: 1, minWidth: 0, background: 'transparent', border: 'none', padding: '7px 0', fontSize: '13px', color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none' }}
                value={alias}
                onChange={e => setAlias(e.target.value)}
                placeholder={t('hub.profile.aliasPlaceholder')}
                maxLength={20}
                spellCheck={false}
                autoCapitalize="none"
              />
            </div>
            <button
              onClick={() => { void claim(); }}
              disabled={check !== 'ok' || claiming}
              style={{
                flexShrink: 0, borderRadius: '6px', fontSize: '12px', fontWeight: 600, padding: '7px 14px', outline: 'none',
                cursor: check === 'ok' && !claiming ? 'pointer' : 'default',
                background: check === 'ok' && !claiming ? 'var(--accent)' : 'transparent',
                border: '1px solid ' + (check === 'ok' && !claiming ? 'var(--accent)' : 'var(--border-subtle)'),
                color: check === 'ok' && !claiming ? 'var(--text-on-accent, #04140d)' : 'var(--text-muted)',
              }}
            >
              {claiming ? t('hub.profile.claiming') : t('hub.profile.claim')}
            </button>
          </div>
          {line && <div style={{ fontSize: '10px', color: line.color, marginTop: '5px' }}>{line.text}</div>}
          {claimError && <div style={{ fontSize: '10px', color: 'var(--danger)', marginTop: '5px' }}>{claimError}</div>}
        </>
      )}

      {/* Locked — a pseudonym is a citizen's name; activate the license first */}
      {isLicenseActive === false && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px' }}>
            <span style={{ fontSize: '13px' }}>🔒</span>
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)' }}>{t('wallet.identity.lockedTitle')}</span>
          </div>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', lineHeight: 1.45, marginTop: '4px' }}>
            {t('wallet.identity.lockedDesc')}
          </div>
        </>
      )}

      {readFailed && (
        <div style={{ fontSize: '10px', color: 'var(--danger)', marginTop: '4px' }}>{t('hub.profile.loadFailed')}</div>
      )}

      {(isLicenseActive === null || loading) && (
        <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '4px' }}>{t('hub.profile.checking')}</div>
      )}
    </div>
  );
}
