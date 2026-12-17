// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * InfinityLoader — the ∞ (lemniscate) mark, used as boot loader, widget
 * power-down, settings/plugin/neural loading and (parameterized) animated
 * background.
 *
 * Variants:
 *   - 'flow' (default): the multicolor gradient wave that breathes and slowly
 *     hue-rotates — the same "living light" animation as the onboarding hero
 *     (InfinityLogo). This is the app's OFFICIAL loading look: a gradient
 *     segment travels the loop (stroke-dashoffset), the whole sign breathes
 *     (scale + glow) and a 16s hue cycle lands every breath on a new color.
 *     Colors come from CSS vars (--infinity-flow-a/b, --infinity-glow) so both
 *     themes stay coherent; the `color` prop is ignored in this variant.
 *   - 'trail': a brightness wave sweeps a ring of dots hugging the curve.
 *   - 'pulse': every dot breathes in sync.
 *   - 'solid': a static stroked lemniscate (no dots).
 * Opacity/transform-only animation → GPU-friendly. Everything is scoped per
 * instance (useId) so several loaders with different colours/gradients coexist.
 * Honors prefers-reduced-motion (animations off).
 */
import { useEffect, useRef, useId } from 'react';

interface InfinityLoaderProps {
  size?: number;
  color?: string;
  speed?: number;                       // animation speed multiplier (1 = default)
  variant?: 'flow' | 'trail' | 'pulse' | 'solid';
}

// Lemniscate: two lobes crossing at the centre (50,32). viewBox 0 0 100 64.
const INFINITY_PATH =
  'M50,32 C50,16 22,16 22,32 C22,48 50,48 50,32 C50,16 78,16 78,32 C78,48 50,48 50,32 Z';
const DOT_COUNT = 72;
const DURATION_S = 2.0;

export default function InfinityLoader({ size = 150, color = '#8b7bff', speed = 1, variant = 'flow' }: InfinityLoaderProps) {
  const pathRef = useRef<SVGPathElement>(null);
  const dotsRef = useRef<SVGGElement>(null);
  const uid = useId().replace(/:/g, '');
  const cls = `inf-dot-${uid}`;
  const duration = DURATION_S / Math.max(0.1, speed);

  useEffect(() => {
    if (variant === 'solid' || variant === 'flow') return; // no dots in solid/flow mode
    const path = pathRef.current;
    const g = dotsRef.current;
    if (!path || !g) return;

    const total = path.getTotalLength();
    const ns = 'http://www.w3.org/2000/svg';
    const created: SVGCircleElement[] = [];
    for (let i = 0; i < DOT_COUNT; i++) {
      const p = path.getPointAtLength((i / DOT_COUNT) * total);
      const dot = document.createElementNS(ns, 'circle');
      dot.setAttribute('cx', p.x.toFixed(2));
      dot.setAttribute('cy', p.y.toFixed(2));
      dot.setAttribute('r', '1.5');
      dot.setAttribute('class', cls);
      // Trail: negative stagger so the wave is pre-distributed. Pulse: all in sync.
      dot.style.animationDelay = variant === 'pulse' ? '0s' : `${(-(i / DOT_COUNT) * duration).toFixed(3)}s`;
      g.appendChild(dot);
      created.push(dot);
    }

    return () => { created.forEach(d => d.remove()); };
  }, [variant, duration, cls]);

  // ── Flow: the multicolor "living light" loop (onboarding-hero animation) ──
  if (variant === 'flow') {
    const gradId = `inf-flow-${uid}`;
    // Speed multiplier scales all three cycles together (travel/breathe = base,
    // hue = 4× base) so faster loaders still breathe on a fresh color each pulse.
    // Base durations match the onboarding hero (InfinityLogo) exactly — slower is
    // smoother, which is the whole point of adopting that animation.
    const travel = (4.0 / Math.max(0.1, speed)).toFixed(2);
    const hue = (16.0 / Math.max(0.1, speed)).toFixed(2);
    return (
      <div
        className={`inf-hue-${uid}`}
        style={{ width: size, height: size * 0.64, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      >
        <style>{`
          .inf-hue-${uid}    { animation: infFlowHue-${uid} ${hue}s linear infinite; }
          .inf-breathe-${uid} { animation: infFlowBreathe-${uid} ${travel}s ease-in-out infinite; will-change: transform; }
          .inf-seg-${uid}    { animation: infFlowTravel-${uid} ${travel}s linear infinite; }
          @keyframes infFlowHue-${uid}     { from { filter: hue-rotate(0deg); } to { filter: hue-rotate(360deg); } }
          @keyframes infFlowBreathe-${uid} {
            0%, 100% { transform: scale(1);    filter: drop-shadow(0 0 5px var(--infinity-glow)); }
            50%      { transform: scale(1.06); filter: drop-shadow(0 0 15px var(--infinity-glow)); }
          }
          @keyframes infFlowTravel-${uid}  { from { stroke-dashoffset: 0; } to { stroke-dashoffset: -300; } }
          @media (prefers-reduced-motion: reduce) {
            .inf-hue-${uid}, .inf-breathe-${uid}, .inf-seg-${uid} { animation: none; }
          }
        `}</style>
        <div className={`inf-breathe-${uid}`} style={{ display: 'inline-flex', width: '100%', height: '100%' }}>
          <svg viewBox="0 0 100 64" width="100%" height="100%" fill="none" style={{ overflow: 'visible' }} aria-hidden="true">
            <defs>
              <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="var(--infinity-flow-a)" />
                <stop offset="100%" stopColor="var(--infinity-flow-b)" />
              </linearGradient>
            </defs>
            {/* Ghost outline — always visible, anchors the shape. */}
            <path d={INFINITY_PATH} stroke="var(--text-primary)" strokeOpacity="0.14" strokeWidth="4" strokeLinecap="round" />
            {/* Flowing energy segment — travels around the loop forever. */}
            <path
              className={`inf-seg-${uid}`}
              d={INFINITY_PATH}
              stroke={`url(#${gradId})`}
              strokeWidth="4"
              strokeLinecap="round"
              pathLength={300}
              strokeDasharray="140 160"
            />
          </svg>
        </div>
      </div>
    );
  }

  const anim = variant === 'pulse' ? 'infPulse' : 'infTrail';

  return (
    <div style={{ width: size, height: size * 0.64, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <style>{`
        .${cls} { fill: ${color}; opacity: 0.10; animation: ${anim} ${duration}s linear infinite; }
        @keyframes infTrail { 0% { opacity: 1; } 16% { opacity: 0.5; } 36% { opacity: 0.10; } 100% { opacity: 0.10; } }
        @keyframes infPulse { 0%, 100% { opacity: 0.2; } 50% { opacity: 1; } }
      `}</style>
      <svg viewBox="0 0 100 64" width="100%" height="100%" style={{ overflow: 'visible' }}>
        {/* Path: invisible (used to place dots) — or the visible stroke in 'solid'. */}
        <path
          ref={pathRef} d={INFINITY_PATH} fill="none"
          stroke={variant === 'solid' ? color : 'none'}
          strokeWidth={variant === 'solid' ? 2 : undefined}
          opacity={variant === 'solid' ? 0.55 : undefined}
        />
        <g ref={dotsRef} style={{ filter: `drop-shadow(0 0 2.5px ${color})` }} />
      </svg>
    </div>
  );
}
