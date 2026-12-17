// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * InfinityLogo — animated "breathing" infinity sigil for the onboarding hero
 * (Proposition 01: Continuous 3D Möbius Ribbon).
 *
 * Uses the same Bernoulli lemniscate and masked ambient-occlusion crossing as
 * build/icon.svg and scripts/brand-mark.cjs, plus a flowing energy segment
 * along the loop.
 */

interface Props {
  /** Rendered width in px (height follows the 120:64 viewBox ratio). */
  size?: number;
}

export default function InfinityLogo({ size = 96 }: Props) {
  const LEMNISCATE =
    'M88 32 C88 47.2 71.5 43.5 60 32 C48.5 20.5 32 16.8 32 32 C32 47.2 48.5 43.5 60 32 C71.5 20.5 88 16.8 88 32 Z';

  return (
    <div className="infinity-logo-hue" style={{ display: 'inline-flex' }}>
      <div className="infinity-logo-breathe" style={{ display: 'inline-flex' }}>
        <svg
          width={size}
          height={(size * 64) / 120}
          viewBox="0 0 120 64"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="infinityFlow" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="var(--infinity-flow-a)" />
              <stop offset="100%" stopColor="var(--infinity-flow-b)" />
            </linearGradient>
            <radialGradient id="infinityAo" cx="60" cy="32" r="11.5" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#100B20" stopOpacity="0.82" />
              <stop offset="35%" stopColor="#100B20" stopOpacity="0.62" />
              <stop offset="62%" stopColor="#100B20" stopOpacity="0.26" />
              <stop offset="84%" stopColor="#100B20" stopOpacity="0.06" />
              <stop offset="100%" stopColor="#100B20" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="infinityCrest" cx="60" cy="32" r="13" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.36" />
              <stop offset="45%" stopColor="#F5EEFF" stopOpacity="0.20" />
              <stop offset="78%" stopColor="#F5EEFF" stopOpacity="0.04" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
            </radialGradient>
            <mask id="infinityUnderMask" maskUnits="userSpaceOnUse" x="0" y="0" width="120" height="64">
              <rect x="0" y="0" width="120" height="64" fill="white" />
              <path
                d={LEMNISCATE}
                fill="none"
                stroke="black"
                strokeWidth="5.4"
                strokeLinecap="round"
                pathLength={300}
                strokeDasharray="150 150"
                strokeDashoffset={-150}
              />
            </mask>
          </defs>

          {/* Base continuous Bernoulli lemniscate */}
          <path
            d={LEMNISCATE}
            stroke="url(#infinityFlow)"
            strokeOpacity="0.35"
            strokeWidth="5.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Flowing energy segment — travels around the loop forever */}
          <path
            className="infinity-logo-flow"
            d={LEMNISCATE}
            stroke="url(#infinityFlow)"
            strokeWidth="5.2"
            strokeLinecap="round"
            pathLength={300}
            strokeDasharray="160 140"
          />

          {/* Under-strand smooth 3D ambient occlusion */}
          <path
            d={LEMNISCATE}
            stroke="url(#infinityAo)"
            strokeWidth="5.3"
            strokeLinecap="butt"
            mask="url(#infinityUnderMask)"
            pathLength={300}
            strokeDasharray="150 150"
            strokeDashoffset={0}
          />

          {/* Subtle 3D specular crest along the over-strand */}
          <path
            d={LEMNISCATE}
            stroke="url(#infinityCrest)"
            strokeWidth="1.2"
            strokeLinecap="round"
            pathLength={300}
            strokeDasharray="150 150"
            strokeDashoffset={-150}
          />
        </svg>
      </div>

      <style>{`
        .infinity-logo-hue {
          animation: infinityHue 16s linear infinite;
        }
        .infinity-logo-breathe {
          animation: infinityBreathe 4s ease-in-out infinite;
        }
        .infinity-logo-flow {
          animation: infinityTravel 4s linear infinite;
        }
        @keyframes infinityHue {
          from { filter: hue-rotate(0deg); }
          to   { filter: hue-rotate(360deg); }
        }
        @keyframes infinityBreathe {
          0%, 100% {
            transform: scale(1);
            filter: drop-shadow(0 0 6px var(--infinity-glow));
          }
          50% {
            transform: scale(1.08);
            filter: drop-shadow(0 0 18px var(--infinity-glow));
          }
        }
        @keyframes infinityTravel {
          from { stroke-dashoffset: 0; }
          to   { stroke-dashoffset: -300; }
        }
        @media (prefers-reduced-motion: reduce) {
          .infinity-logo-hue,
          .infinity-logo-breathe,
          .infinity-logo-flow {
            animation: none;
          }
        }
      `}</style>
    </div>
  );
}
