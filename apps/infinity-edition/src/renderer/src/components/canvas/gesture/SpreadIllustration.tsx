// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SpreadIllustration — the full-screen gesture shown as an example hand, on
 * the tutorial's « Full screen » step.
 *
 * Field reports 2026-10-01: « faut mettre une illustration du mouvement »,
 * « montre un exemple de main : main de face caméra, doigts », then « mets
 * ça en haut à gauche, là ça prend tout l'écran, et fais-le animé ». One
 * small hand in the stage's top-left corner, palm to the camera, whose four
 * fingers go from close together to spread as wide as they go, in a loop.
 * Decoration: no pointer events, spread and still for someone who asked the
 * system for less motion.
 *
 * @module components/canvas/gesture/SpreadIllustration
 */
import { useI18n } from '../../../i18n/useI18n';

/** The four fingers, index to pinky: base x, length, and angle once spread. */
const FINGERS = [
  { x: 30, len: 46, fan: -22 },
  { x: 42, len: 52, fan: -7 },
  { x: 54, len: 49, fan: 8 },
  { x: 66, len: 40, fan: 22 },
];

const CSS = `
@keyframes mnemo-spread-finger { 0%, 25% { transform: rotate(0deg); } 50%, 80% { transform: rotate(var(--fan)); } 100% { transform: rotate(0deg); } }
.mnemo-spread-finger { transform-box: view-box; animation: mnemo-spread-finger 2.2s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) { .mnemo-spread-finger { animation: none; transform: rotate(var(--fan)); } }`;

/** The animated example hand, in the stage's top-left corner. */
export default function SpreadIllustration() {
  const { t } = useI18n();
  const colour = 'hsl(265, 85%, 72%)';
  return (
    <div
      data-testid="gesture-spread-illustration"
      aria-hidden="true"
      style={{
        position: 'absolute', left: 26, top: 96, zIndex: 2, width: 150, pointerEvents: 'none',
        padding: '10px 12px', borderRadius: 14,
        background: 'rgba(14,14,22,0.72)', border: '1px solid rgba(255,255,255,0.12)',
      }}
    >
      <svg width={126} height={120} viewBox="0 0 110 118" style={{ display: 'block', margin: '0 auto', overflow: 'visible' }}>
        <style>{CSS}</style>
        <g fill="hsla(265, 85%, 72%, 0.28)" stroke={colour} strokeWidth={2.5} strokeLinejoin="round">
          {FINGERS.map((f, i) => (
            <rect
              key={i}
              className="mnemo-spread-finger"
              style={{ ['--fan' as string]: `${f.fan}deg`, transformOrigin: `${f.x + 5.5}px 74px` } as React.CSSProperties}
              x={f.x} y={70 - f.len} width={11} height={f.len + 6} rx={5.5}
            />
          ))}
          {/* The palm, and the thumb out to the side. */}
          <rect x={27} y={66} width={53} height={46} rx={14} />
          <rect x={6} y={78} width={30} height={12} rx={6} transform="rotate(35 30 84)" />
        </g>
      </svg>
      <p style={{ margin: '6px 0 0', fontSize: 11.5, lineHeight: 1.4, color: 'rgba(255,255,255,0.75)', textAlign: 'center' }}>
        {t('gestures.tutorial.fullDemo.caption')}
      </p>
    </div>
  );
}
