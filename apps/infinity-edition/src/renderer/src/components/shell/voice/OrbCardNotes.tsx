// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbCardNotes — what every orb card says besides its own content (doc 31
 * §14.14, Tony 2026-10-16): « un petit bandeau alerte : en phase de
 * développement, certaines fonctionnalités peuvent ne pas fonctionner », and at
 * the bottom « clic long sur une icône pour voir les options, avec une petite
 * anim, et la souris qui clic droit pour voir les options », « dans toutes les
 * fenêtres ».
 *
 * Worn by the orb's help card, the apps' « À dire » cards and the orb studio.
 * No hook: a host mounted while the app is edited gains none. The two tips
 * animate in SVG (SMIL), so no stylesheet is touched, and they hold still under
 * prefers-reduced-motion (the host reads it once per render).
 */
import { AlertTriangle } from 'lucide-react';

type T = (key: string, params?: Record<string, string | number>) => string;

/** True when the person asked the system for less motion. */
function reducedMotion(): boolean {
  return typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
}

/** The development notice: one short amber strip. */
export function OrbDevNotice({ t }: { t: T }) {
  return (
    <div
      role="note"
      data-testid="orb-dev-notice"
      style={{
        display: 'flex', alignItems: 'center', gap: 6, padding: '5px 8px', borderRadius: 8,
        fontSize: 11, lineHeight: 1.35, color: 'var(--accent-warning-text)',
        background: 'color-mix(in srgb, var(--accent-warning-text) 12%, transparent)',
        border: '1px solid color-mix(in srgb, var(--accent-warning-text) 35%, transparent)',
      }}
    >
      <AlertTriangle size={12} style={{ flexShrink: 0 }} aria-hidden />
      <span>{t('voice.devNotice')}</span>
    </div>
  );
}

/** A dot pressed long: a ring grows from it and fades, again and again. */
function LongPressGlyph({ still }: { still: boolean }) {
  return (
    <svg width={18} height={18} viewBox="0 0 18 18" aria-hidden style={{ flexShrink: 0 }}>
      <circle cx={9} cy={9} r={3.2} fill="currentColor" />
      <circle cx={9} cy={9} r={4} fill="none" stroke="currentColor" strokeWidth={1.2} opacity={still ? 0.5 : 0}>
        {!still && <animate attributeName="r" values="4;8.2" dur="1.4s" repeatCount="indefinite" />}
        {!still && <animate attributeName="opacity" values="0.9;0" dur="1.4s" repeatCount="indefinite" />}
      </circle>
    </svg>
  );
}

/** A mouse whose right button lights up, again and again. */
function RightClickGlyph({ still }: { still: boolean }) {
  return (
    <svg width={14} height={18} viewBox="0 0 14 18" aria-hidden style={{ flexShrink: 0 }}>
      <rect x={1} y={1} width={12} height={16} rx={6} fill="none" stroke="currentColor" strokeWidth={1.2} />
      <line x1={7} y1={1} x2={7} y2={7} stroke="currentColor" strokeWidth={1.2} />
      <line x1={1.4} y1={7} x2={12.6} y2={7} stroke="currentColor" strokeWidth={1.2} />
      <path d="M 7.6 1.6 A 5.4 5.4 0 0 1 12.4 6.4 L 7.6 6.4 Z" fill="currentColor" opacity={still ? 0.8 : 0.15}>
        {!still && <animate attributeName="opacity" values="0.15;0.95;0.15" dur="1.2s" repeatCount="indefinite" />}
      </path>
    </svg>
  );
}

/** The two ways to reach a control's options, each with its little moving picture. */
export function OrbPressTips({ t }: { t: T }) {
  const still = reducedMotion();
  const tip = { display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-muted)' } as const;
  return (
    <div data-testid="orb-press-tips" style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 14px' }}>
      <span style={tip}><LongPressGlyph still={still} />{t('voice.tipLongPress')}</span>
      <span style={tip}><RightClickGlyph still={still} />{t('voice.tipRightClick')}</span>
    </div>
  );
}
