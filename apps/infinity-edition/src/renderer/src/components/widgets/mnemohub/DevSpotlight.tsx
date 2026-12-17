// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DevSpotlight — the rotating tile beside the agent setup in the Hub's Dev
 * section: the store economy, building your own cartridge or app, and use
 * cases of what an agent plugged into memory already does here.
 *
 * Every use case names a feature that exists and was seen running (Ariadne's
 * collision warning, doc 93; the cockpit mailbox, doc 110). Every command is
 * the one the package README documents.
 *
 * Rotates every 8 s, pauses while hovered or focused, and never rotates on its
 * own under `prefers-reduced-motion`: a moving tile is a movement nobody asked
 * for, so the person who said so keeps the arrows only.
 *
 * @module widgets/mnemohub/DevSpotlight
 */
import { useEffect, useState } from 'react';

type T = (key: string, vars?: Record<string, string | number>) => string;

export interface DevSlide {
  id: string;
  icon: string;
  /** A CSS colour token (rule 12). */
  accent: string;
  eyebrowKey: string;
  titleKey: string;
  bodyKey: string;
  /** A command shown in a code line, as-is (shown, not copied: no button copies it). */
  code?: string;
  cta?: { labelKey: string; onClick: () => void };
}

const ROTATE_MS = 8_000;

function prefersReducedMotion(): boolean {
  try {
    return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch (err) {
    console.warn('[DevSpotlight] could not read prefers-reduced-motion, rotating:', err);
    return false;
  }
}

/** The rotating tile. Holds on hover and focus; never rotates on its own under reduced motion. */
export function DevSpotlight({ t, slides }: { t: T; slides: DevSlide[] }) {
  const [index, setIndex] = useState(0);
  const [held, setHeld] = useState(false);
  const [still, setStill] = useState(prefersReducedMotion);

  // The setting can change while the Hub is open: follow it, not only its first value.
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    let mq: MediaQueryList;
    try { mq = window.matchMedia('(prefers-reduced-motion: reduce)'); } catch (err) {
      console.warn('[DevSpotlight] could not watch prefers-reduced-motion:', err);
      return;
    }
    const onChange = () => setStill(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    if (held || still || slides.length <= 1) return;
    const id = setInterval(() => setIndex(i => (i + 1) % slides.length), ROTATE_MS);
    return () => clearInterval(id);
  }, [held, still, slides.length]);

  // A screen reader hears a slide change the person made, not one every 8 s.
  const rotating = !held && !still && slides.length > 1;
  if (slides.length === 0) return null;
  const safe = index % slides.length;
  const s = slides[safe];
  if (!s) return null;
  const go = (i: number) => setIndex((i + slides.length) % slides.length);

  const arrow: React.CSSProperties = {
    width: 26, height: 26, borderRadius: '50%', display: 'grid', placeItems: 'center',
    background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
    cursor: 'pointer', outline: 'none', fontSize: '0.9rem', lineHeight: 1, padding: 0,
  };

  return (
    <aside
      aria-roledescription="carousel"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      style={{
        display: 'flex', flexDirection: 'column', minHeight: 0, height: '100%',
        borderRadius: '12px', overflow: 'hidden',
        border: `1px solid color-mix(in srgb, ${s.accent} 35%, transparent)`,
        background: `linear-gradient(160deg, color-mix(in srgb, ${s.accent} 14%, transparent), color-mix(in srgb, ${s.accent} 3%, transparent) 70%)`,
        transition: 'border-color 300ms ease, background 300ms ease',
      }}
    >
      <style>{`@keyframes devSpotIn { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) { .dev-spot-slide { animation: none !important; } }`}</style>

      <div key={s.id} className="dev-spot-slide" aria-live={rotating ? 'off' : 'polite'} style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '10px', padding: '18px', animation: 'devSpotIn 350ms ease' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span aria-hidden style={{
            width: 40, height: 40, borderRadius: 10, display: 'grid', placeItems: 'center', fontSize: '1.3rem', flexShrink: 0,
            background: `color-mix(in srgb, ${s.accent} 16%, transparent)`, border: `1px solid color-mix(in srgb, ${s.accent} 35%, transparent)`,
          }}>{s.icon}</span>
          <span style={{ fontSize: '0.64rem', fontWeight: 600, letterSpacing: '0.1em', textTransform: 'uppercase', color: s.accent }}>{t(s.eyebrowKey)}</span>
        </div>
        <div style={{ fontSize: '1rem', fontWeight: 600, lineHeight: 1.3, color: 'var(--text-primary)' }}>{t(s.titleKey)}</div>
        <div style={{ fontSize: '0.78rem', lineHeight: 1.55, color: 'var(--text-secondary)' }}>{t(s.bodyKey)}</div>
        {s.code && (
          <code style={{
            display: 'block', padding: '8px 10px', borderRadius: '8px', overflowX: 'auto', whiteSpace: 'nowrap',
            background: 'var(--bg-input)', border: '1px solid var(--border-subtle)',
            fontFamily: 'var(--font-mono)', fontSize: '0.72rem', color: 'var(--text-primary)',
          }}>{s.code}</code>
        )}
        <div style={{ flex: 1 }} />
        {s.cta && (
          <button type="button" className="hub-action-btn" onClick={s.cta.onClick}
            style={{
              alignSelf: 'flex-start', padding: '8px 16px', borderRadius: '999px', cursor: 'pointer', outline: 'none',
              fontSize: '0.8rem', fontWeight: 600, color: s.accent,
              background: `color-mix(in srgb, ${s.accent} 14%, transparent)`, border: `1px solid color-mix(in srgb, ${s.accent} 45%, transparent)`,
            }}>{t(s.cta.labelKey)}</button>
        )}
      </div>

      {slides.length > 1 && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '10px 14px', borderTop: '1px solid var(--border-subtle)' }}>
          <button type="button" className="hub-action-btn" aria-label={t('hub.banner.prev')} onClick={() => go(safe - 1)} style={arrow}>‹</button>
          <div style={{ display: 'flex', gap: '6px' }}>
            {slides.map((sl, i) => (
              <button key={sl.id} type="button" aria-label={t('hub.banner.goTo', { n: i + 1 })} aria-current={i === safe}
                onClick={() => setIndex(i)}
                style={{ width: i === safe ? 18 : 7, height: 7, borderRadius: 999, padding: 0, cursor: 'pointer', outline: 'none', border: 'none',
                  background: i === safe ? s.accent : 'var(--border-subtle)', transition: 'width 200ms ease' }} />
            ))}
          </div>
          <button type="button" className="hub-action-btn" aria-label={t('hub.banner.next')} onClick={() => go(safe + 1)} style={arrow}>›</button>
        </div>
      )}
    </aside>
  );
}
