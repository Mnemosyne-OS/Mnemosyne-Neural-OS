// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * HomeBanners — a rotating marketing carousel for the MnemoHub home (Apps tab).
 *
 * Auto-advances through promo slides; pauses on hover; manual prev/next arrows and
 * clickable dots. The auto-rotate interval is cleared on unmount / dependency change
 * (no dangling timers).
 *
 * @module widgets/mnemohub/HomeBanners
 */
import { useEffect, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';

export interface HomeBanner {
  id: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  icon: string;
  /** Accent colour, a token or a hex, e.g. 'var(--hub-accent)'. */
  accent: string;
  ctaLabel: string;
  onCta: () => void;
  /** Optional short pill shown next to the eyebrow, e.g. a selling point. */
  badge?: string;
}

const ROTATE_MS = 6000;

/** The accent at opacity `a`. Takes a token (`var(--hub-accent)`) as well
 *  as a hex, which is what lets a banner follow the theme. */
function tint(accent: string, a: number): string {
  return `color-mix(in srgb, ${accent} ${Math.round(a * 100)}%, transparent)`;
}

export function HomeBanners({ banners }: { banners: HomeBanner[] }) {
  const { t } = useI18n();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || banners.length <= 1) return;
    const id = setInterval(() => setIndex(i => (i + 1) % banners.length), ROTATE_MS);
    return () => clearInterval(id);
  }, [paused, banners.length]);

  if (banners.length === 0) return null;
  const safe = index % banners.length;
  const b = banners[safe];
  if (!b) return null;
  const go = (i: number) => setIndex((i + banners.length) % banners.length);

  const arrowStyle = (side: 'left' | 'right') => ({
    position: 'absolute' as const, top: '50%', [side]: '8px', transform: 'translateY(-50%)',
    width: '26px', height: '26px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
    background: 'rgba(0,0,0,0.25)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
    cursor: 'pointer', outline: 'none', fontSize: '0.9rem', lineHeight: 1,
  });

  return (
    <div
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      style={{
        position: 'relative', marginBottom: '20px', borderRadius: '10px', overflow: 'hidden',
        border: '1px solid var(--border-subtle)',
        background: `linear-gradient(135deg, ${tint(b.accent, 0.08)}, rgba(255,255,255,0.02))`,
      }}
    >
      <style>{`@keyframes mhBannerIn { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }`}</style>

      <div key={b.id} style={{ display: 'flex', alignItems: 'center', gap: '18px', padding: '18px 44px', minHeight: '94px', animation: 'mhBannerIn 350ms ease' }}>
        <div style={{ width: '52px', height: '52px', borderRadius: '12px', background: tint(b.accent, 0.1), border: `1px solid ${tint(b.accent, 0.3)}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.6rem', flexShrink: 0, color: 'var(--text-primary)' }}>
          {b.icon}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '0.62rem', letterSpacing: '0.08em', textTransform: 'uppercase', color: b.accent, fontWeight: 500 }}>{b.eyebrow}</span>
            {b.badge && (
              <span data-testid="home-banner-badge" style={{ fontSize: '0.62rem', fontWeight: 500, color: b.accent, background: tint(b.accent, 0.14), border: `1px solid ${tint(b.accent, 0.4)}`, borderRadius: '999px', padding: '1px 8px', whiteSpace: 'nowrap' }}>
                {b.badge}
              </span>
            )}
          </div>
          <div style={{ fontSize: '1rem', fontWeight: 500, color: 'var(--text-primary)', marginTop: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{b.title}</div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{b.subtitle}</div>
        </div>
        <button
          className="hub-action-btn"
          onClick={b.onCta}
          style={{ flexShrink: 0, background: tint(b.accent, 0.12), border: `1px solid ${tint(b.accent, 0.35)}`, color: b.accent, borderRadius: '999px', padding: '8px 18px', fontSize: '0.8rem', fontWeight: 500, cursor: 'pointer', outline: 'none', whiteSpace: 'nowrap' }}
        >
          {b.ctaLabel}
        </button>
      </div>

      {banners.length > 1 && (
        <>
          <button className="hub-action-btn" aria-label={t('hub.banner.prev')} onClick={() => go(safe - 1)} style={arrowStyle('left')}>‹</button>
          <button className="hub-action-btn" aria-label={t('hub.banner.next')} onClick={() => go(safe + 1)} style={arrowStyle('right')}>›</button>
          <div style={{ position: 'absolute', bottom: '10px', right: '16px', display: 'flex', gap: '6px' }}>
            {banners.map((bn, i) => (
              <button
                key={bn.id}
                aria-label={t('hub.banner.goTo', { n: i + 1 })}
                onClick={() => setIndex(i)}
                style={{ width: '7px', height: '7px', borderRadius: '50%', padding: 0, cursor: 'pointer', outline: 'none', border: 'none', background: i === safe ? b.accent : 'var(--border-subtle)' }}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
