// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StoreEconomyTeaser — the "coming soon" page for the decentralized store
 * economy, shown as the third segment of the creator flow.
 *
 * Pure announcement UI (nothing here is wired to payments): wallet-native
 * in-app purchases, direct sales for hub-validated devs (15% commission),
 * automated smart-contract split, 5% of sales funding a DAO, bounties, and
 * independent distribution (licensed users adding private cartridges by repo
 * link). Subtle entrance/hover animations; disabled under
 * prefers-reduced-motion.
 *
 * @module widgets/mnemohub/StoreEconomyTeaser
 */
import { type CSSProperties } from 'react';
import { useI18n } from '../../../i18n/useI18n';

interface Props {
  /** Jump back to the "Submit a premium app" segment. */
  onStartPublishing: () => void;
}

/**
 * Scoped keyframes + layout/CTA classes — names are prefixed to avoid collisions
 * with app-level CSS. Injected ONCE by the host (SubmitAppForm) so the sticky
 * layout and the CTA button are shared by every creator-flow segment.
 */
export const ECONOMY_CSS = `
@keyframes mnemoEcoFadeUp {
  from { opacity: 0; transform: translateY(10px); }
  to   { opacity: 1; transform: translateY(0); }
}
@keyframes mnemoEcoFloat {
  0%, 100% { transform: translateY(0); }
  50%      { transform: translateY(-6px); }
}
@keyframes mnemoEcoGlow {
  0%, 100% { box-shadow: 0 0 12px color-mix(in srgb, var(--hub-accent) 25%, transparent); }
  50%      { box-shadow: 0 0 26px color-mix(in srgb, var(--hub-accent) 55%, transparent); }
}
@keyframes mnemoEcoGrow {
  from { transform: scaleX(0); }
  to   { transform: scaleX(1); }
}
.mnemo-eco-card {
  animation: mnemoEcoFadeUp 0.5s ease both;
  transition: transform 0.2s ease, border-color 0.2s ease;
}
.mnemo-eco-card:hover { transform: translateY(-3px); }
.mnemo-eco-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 320px;
  gap: 18px;
  align-items: start;
}
.mnemo-eco-side { position: sticky; top: 10px; }
@media (max-width: 880px) {
  .mnemo-eco-layout { grid-template-columns: 1fr; }
  .mnemo-eco-side { position: static; }
}
@keyframes mnemoEcoSheen {
  0%, 55% { left: -60%; }
  85%, 100% { left: 140%; }
}
.mnemo-eco-cta {
  position: relative;
  width: 100%;
  padding: 12px 18px;
  border: none;
  border-radius: 999px;
  cursor: pointer;
  font-size: 0.84rem;
  font-weight: 700;
  letter-spacing: 0.01em;
  font-family: inherit;
  color: var(--hub-on-accent);
  background: linear-gradient(135deg, var(--hub-accent) 0%, var(--hub-accent-2) 60%, var(--accent-violet) 150%);
  background-size: 170% 170%;
  background-position: 0% 50%;
  box-shadow: 0 4px 18px color-mix(in srgb, var(--hub-accent) 28%, transparent), inset 0 1px 0 rgba(255,255,255,0.35);
  overflow: hidden;
  outline: none;
  transition: transform 0.15s ease, box-shadow 0.2s ease, background-position 0.35s ease;
}
.mnemo-eco-cta::after {
  content: '';
  position: absolute; top: 0; bottom: 0; width: 45%; left: -60%;
  background: linear-gradient(105deg, transparent, rgba(255,255,255,0.45), transparent);
  transform: skewX(-20deg);
  animation: mnemoEcoSheen 4.5s ease-in-out infinite;
}
.mnemo-eco-cta:hover {
  transform: translateY(-1px);
  background-position: 85% 50%;
  box-shadow: 0 6px 26px color-mix(in srgb, var(--hub-accent) 45%, transparent), inset 0 1px 0 rgba(255,255,255,0.35);
}
.mnemo-eco-cta:active {
  transform: translateY(0) scale(0.98);
  box-shadow: 0 2px 10px color-mix(in srgb, var(--hub-accent) 30%, transparent);
}
.mnemo-eco-cta:focus-visible {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--hub-accent) 45%, transparent), 0 4px 18px color-mix(in srgb, var(--hub-accent) 28%, transparent);
}
@media (prefers-reduced-motion: reduce) {
  .mnemo-eco-anim, .mnemo-eco-card { animation: none !important; }
  .mnemo-eco-card, .mnemo-eco-cta { transition: none; }
  .mnemo-eco-cta::after { animation: none; display: none; }
}
`;

const SPLIT = [
  { key: 'dev', pct: 80, color: 'var(--hub-accent)' },
  { key: 'hub', pct: 15, color: 'var(--accent-violet)' },
  { key: 'dao', pct: 5, color: 'var(--hub-green)' },
] as const;

/** ids map to `hub.economy.f.<id>.title/.desc` locale keys. */
const FEATURES = [
  { id: 'wallet', icon: '💳', accent: 'var(--hub-accent)' },
  { id: 'sell', icon: '🏪', accent: 'var(--accent-violet)' },
  { id: 'contract', icon: '⚖️', accent: 'var(--hub-accent-2)' },
  { id: 'dao', icon: '🏛️', accent: 'var(--hub-green)' },
  { id: 'bounty', icon: '🎯', accent: 'var(--hub-amber)' },
  { id: 'indie', icon: '🔓', accent: 'var(--hub-pink)' },
] as const;

const featureCardStyle = (i: number, accent: string): CSSProperties => ({
  background: 'var(--bg-surface)',
  border: '1px solid var(--border-subtle)',
  borderRadius: '12px',
  padding: '16px',
  animationDelay: `${0.08 * i + 0.15}s`,
  borderTop: `2px solid color-mix(in srgb, ${accent} 33%, transparent)`,
});

export function StoreEconomyTeaser({ onStartPublishing }: Props) {
  const { t } = useI18n();

  return (
    <div className="mnemo-eco-layout" style={{ marginTop: '18px' }}>
      {/* Left column — the pitch */}
      <div>
      {/* Hero (compact — the CTA lives in the side panel, above the fold) */}
      <div
        className="mnemo-eco-card"
        style={{
          position: 'relative', textAlign: 'center', padding: '22px 24px 20px',
          borderRadius: '16px', border: '1px solid var(--border-subtle)', overflow: 'hidden',
          background: 'radial-gradient(120% 140% at 50% 0%, color-mix(in srgb, var(--accent-violet, #7c4dff) 12%, transparent) 0%, color-mix(in srgb, var(--hub-accent) 5%, transparent) 45%, transparent 75%)',
        }}
      >
        <span
          className="mnemo-eco-anim"
          style={{
            display: 'inline-block', padding: '3px 12px', borderRadius: '999px',
            fontSize: '0.66rem', fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase',
            color: 'var(--hub-accent)', background: 'color-mix(in srgb, var(--hub-accent) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--hub-accent) 35%, transparent)',
            animation: 'mnemoEcoGlow 3.2s ease-in-out infinite',
          }}
        >
          {t('hub.economy.eyebrow')}
        </span>
        <h2 style={{ margin: '10px auto 6px', fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-primary)', maxWidth: '560px' }}>
          {t('hub.economy.title')}
        </h2>
        <p style={{ margin: '0 auto', maxWidth: '560px', fontSize: '0.8rem', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
          {t('hub.economy.subtitle')}
        </p>
      </div>

      {/* Revenue split bar */}
      <div className="mnemo-eco-card" style={{ marginTop: '18px', padding: '16px', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '12px', animationDelay: '0.1s' }}>
        <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '10px' }}>
          {t('hub.economy.splitTitle')}
        </div>
        <div style={{ display: 'flex', height: '14px', borderRadius: '999px', overflow: 'hidden', gap: '2px' }}>
          {SPLIT.map((s, i) => (
            <div
              key={s.key}
              className="mnemo-eco-anim"
              style={{
                width: `${s.pct}%`, background: `linear-gradient(90deg, ${s.color}cc, ${s.color}88)`,
                transformOrigin: 'left', animation: 'mnemoEcoGrow 0.9s ease both', animationDelay: `${0.25 + i * 0.15}s`,
              }}
            />
          ))}
        </div>
        <div style={{ display: 'flex', gap: '16px', marginTop: '10px', flexWrap: 'wrap' }}>
          {SPLIT.map((s) => (
            <div key={s.key} style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
              <span style={{ width: '9px', height: '9px', borderRadius: '3px', background: s.color, display: 'inline-block' }} />
              <strong style={{ color: 'var(--text-primary)' }}>{s.pct}%</strong> {t(`hub.economy.split.${s.key}`)}
            </div>
          ))}
        </div>
      </div>

      {/* Feature cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: '12px', marginTop: '18px' }}>
        {FEATURES.map((f, i) => (
          <div key={f.id} className="mnemo-eco-card" style={featureCardStyle(i, f.accent)}>
            <div style={{ fontSize: '1.4rem', marginBottom: '8px' }}>{f.icon}</div>
            <div style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '5px' }}>
              {t(`hub.economy.f.${f.id}.title`)}
            </div>
            <div style={{ fontSize: '0.74rem', lineHeight: 1.5, color: 'var(--text-muted)' }}>
              {t(`hub.economy.f.${f.id}.desc`)}
            </div>
          </div>
        ))}
      </div>

      </div>

      {/* Right column — sticky call-to-action panel (visible without scrolling) */}
      <div className="mnemo-eco-side">
        <div
          className="mnemo-eco-card"
          style={{
            padding: '22px 20px', borderRadius: '16px', textAlign: 'center', overflow: 'hidden',
            border: '1px solid color-mix(in srgb, var(--hub-accent) 30%, transparent)',
            background: 'linear-gradient(180deg, color-mix(in srgb, var(--hub-accent) 10%, transparent) 0%, color-mix(in srgb, var(--accent-violet, #7c4dff) 8%, transparent) 60%, transparent 100%), var(--bg-surface)',
            animationDelay: '0.15s',
          }}
        >
          <div
            className="mnemo-eco-anim"
            style={{
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              width: '54px', height: '54px', borderRadius: '16px', fontSize: '1.6rem',
              background: 'color-mix(in srgb, var(--hub-accent) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--hub-accent) 30%, transparent)',
              animation: 'mnemoEcoFloat 4s ease-in-out infinite',
            }}
          >∞</div>
          <div style={{ fontSize: '1.02rem', fontWeight: 700, color: 'var(--text-primary)', marginTop: '12px', lineHeight: 1.35 }}>
            {t('hub.economy.side.title')}
          </div>
          <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: '6px', lineHeight: 1.5 }}>
            {t('hub.economy.side.subtitle')}
          </div>

          <div style={{ textAlign: 'left', margin: '14px 0 16px', display: 'flex', flexDirection: 'column', gap: '7px' }}>
            {(['p1', 'p2', 'p3'] as const).map((k) => (
              <div key={k} style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', fontSize: '0.72rem', lineHeight: 1.45, color: 'var(--text-secondary)' }}>
                <span style={{ color: 'var(--hub-accent-2)', flexShrink: 0 }}>✓</span>
                <span>{t(`hub.economy.side.${k}`)}</span>
              </div>
            ))}
          </div>

          <button onClick={onStartPublishing} className="mnemo-eco-cta">
            {t('hub.economy.cta')}
          </button>
          <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', marginTop: '10px', lineHeight: 1.45 }}>
            {t('hub.economy.side.note')}
          </div>
        </div>

        {/* Zero-trust strip — right under the publish panel */}
        <div
          className="mnemo-eco-card"
          style={{
            display: 'flex', alignItems: 'flex-start', gap: '10px', marginTop: '14px', padding: '12px 14px',
            background: 'color-mix(in srgb, var(--hub-green) 6%, transparent)', border: '1px solid color-mix(in srgb, var(--hub-green) 25%, transparent)', borderRadius: '10px',
            animationDelay: '0.35s',
          }}
        >
          <span style={{ fontSize: '1.1rem', flexShrink: 0 }}>🛡️</span>
          <span style={{ fontSize: '0.7rem', lineHeight: 1.55, color: 'var(--text-secondary)' }}>
            {t('hub.economy.zeroTrust')}
          </span>
        </div>
      </div>
    </div>
  );
}
