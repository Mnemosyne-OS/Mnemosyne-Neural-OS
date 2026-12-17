// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BrainLoader — animated neural-network / synapse loader (self-contained SVG).
 *
 * Ported into infinity-edition from the bmad app's brain-loader so each app stays
 * autonomous (no cross-app import). Glowing pulsing synapse paths + nodes; the
 * default accent is the Mnemosyne violet (matches the legacy orb-pulse).
 */

interface BrainLoaderProps {
  /** Width and height in pixels. */
  size?: number;
  /** Primary node/path color. */
  color?: string;
}

const ACCENT = '#A78BFA';      // rgba(167,139,250) — Mnemosyne violet
const CORE_ACCENT = '#C9BBFF'; // lighter cortex node

export default function BrainLoader({ size = 24, color = ACCENT }: BrainLoaderProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      style={{ display: 'inline-block', verticalAlign: 'middle', overflow: 'visible' }}
      aria-hidden="true"
    >
      <style>{`
        @keyframes blPulseNode {
          0%, 100% { transform: scale(1);   opacity: 0.35; filter: drop-shadow(0 0 0px ${color}); }
          50%      { transform: scale(1.4); opacity: 1;    filter: drop-shadow(0 0 3px ${color}); }
        }
        @keyframes blPulsePath {
          0%   { stroke-dashoffset: 24; opacity: 0.15; }
          50%  { opacity: 0.6; }
          100% { stroke-dashoffset: 0;  opacity: 0.15; }
        }
        .bl-node { animation: blPulseNode 1.8s infinite ease-in-out; transform-origin: center; fill: ${color}; }
        .bl-path { stroke: ${color}; stroke-width: 1.2px; stroke-linecap: round; stroke-dasharray: 4 12; animation: blPulsePath 1.8s infinite linear; opacity: 0.25; }
      `}</style>

      <path className="bl-path" d="M 24,10 C 17,9 12,13 12,20 C 12,27 17,31 24,38" fill="none" style={{ animationDelay: '0s' }} />
      <path className="bl-path" d="M 24,16 C 19,17 16,21 16,25 C 16,29 19,31 24,33" fill="none" style={{ animationDelay: '0.3s' }} />
      <path className="bl-path" d="M 24,10 C 31,9 36,13 36,20 C 36,27 31,31 24,38" fill="none" style={{ animationDelay: '0.15s' }} />
      <path className="bl-path" d="M 24,16 C 29,17 32,21 32,25 C 32,29 29,31 24,33" fill="none" style={{ animationDelay: '0.45s' }} />
      <line className="bl-path" x1="24" y1="10" x2="24" y2="38" style={{ animationDelay: '0.6s' }} />

      <circle className="bl-node" cx="24" cy="10" r="2.2" style={{ animationDelay: '0s' }} />
      <circle className="bl-node" cx="24" cy="38" r="2.2" style={{ animationDelay: '1.0s' }} />
      <circle className="bl-node" cx="12" cy="20" r="2.2" style={{ animationDelay: '0.25s' }} />
      <circle className="bl-node" cx="16" cy="13" r="1.8" style={{ animationDelay: '0.5s' }} />
      <circle className="bl-node" cx="16" cy="27" r="2.2" style={{ animationDelay: '0.75s' }} />
      <circle className="bl-node" cx="19" cy="33" r="1.8" style={{ animationDelay: '1.25s' }} />
      <circle className="bl-node" cx="36" cy="20" r="2.2" style={{ animationDelay: '0.4s' }} />
      <circle className="bl-node" cx="32" cy="13" r="1.8" style={{ animationDelay: '0.65s' }} />
      <circle className="bl-node" cx="32" cy="27" r="2.2" style={{ animationDelay: '0.9s' }} />
      <circle className="bl-node" cx="29" cy="33" r="1.8" style={{ animationDelay: '1.4s' }} />
      <circle className="bl-node" cx="24" cy="22" r="2.8" style={{ animationDelay: '0.8s', fill: CORE_ACCENT }} />
    </svg>
  );
}
