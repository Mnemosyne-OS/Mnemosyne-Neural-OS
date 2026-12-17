// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * providerLogos.tsx — Brand-recognizable marks for the AI providers.
 *
 * Inline SVG (no network, tree-shakeable, a few hundred bytes each). Full-colour
 * so the compact grid can grey unconfigured providers via a CSS filter. These are
 * clean stylized marks keyed by provider id — drop official brand SVGs in here to
 * swap any of them without touching the grid.
 */
import type { SVGProps } from 'react';

const svg = (size: number): SVGProps<SVGSVGElement> => ({
  width: size, height: size, viewBox: '0 0 24 24', xmlns: 'http://www.w3.org/2000/svg',
  'aria-hidden': true,
});

export function ProviderLogo({ id, size = 28 }: { id: string; size?: number }) {
  switch (id) {
    // Google — Gemini spark
    case 'google':
      return (
        <svg {...svg(size)}>
          <defs>
            <linearGradient id="mnl-gemini" x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
              <stop stopColor="#4285F4" /><stop offset="0.5" stopColor="#9B72CB" /><stop offset="1" stopColor="#D96570" />
            </linearGradient>
          </defs>
          <path d="M12 2c.5 5.2 1.4 6.6 8 8-6.6 1.4-7.5 2.8-8 8-.5-5.2-1.4-6.6-8-8 6.6-1.4 7.5-2.8 8-8Z" fill="url(#mnl-gemini)" />
        </svg>
      );

    // Google Cloud / Vertex — layered triangle (matches the ▲ it replaces)
    case 'google-cloud':
      return (
        <svg {...svg(size)}>
          <path d="M12 3 21.5 20H2.5L12 3Z" fill="#4285F4" />
          <path d="M12 9.5 16.7 20H7.3L12 9.5Z" fill="#1A73E8" />
        </svg>
      );

    // OpenAI — six-petal blossom
    case 'openai':
      return (
        <svg {...svg(size)}>
          {[0, 60, 120, 180, 240, 300].map(a => (
            <ellipse key={a} cx="12" cy="7" rx="2.3" ry="4.4" fill="#10A37F" transform={`rotate(${a} 12 12)`} />
          ))}
          <circle cx="12" cy="12" r="2.1" fill="#0D8C6D" />
        </svg>
      );

    // Anthropic / Claude — clay sunburst
    case 'anthropic':
      return (
        <svg {...svg(size)}>
          {[0, 45, 90, 135].map(a => (
            <rect key={a} x="10.9" y="2.5" width="2.2" height="19" rx="1.1" fill="#D97757" transform={`rotate(${a} 12 12)`} />
          ))}
        </svg>
      );

    // Groq — bolt in a rounded square
    case 'groq':
      return (
        <svg {...svg(size)}>
          <rect x="3" y="3" width="18" height="18" rx="5" fill="#F55036" />
          <path d="M13.2 5 7 13.2h3.8l-1 5.8 6.2-8.2h-3.8l1-5.8Z" fill="#fff" />
        </svg>
      );

    // Mistral — stacked tricolour bands
    case 'mistral':
      return (
        <svg {...svg(size)}>
          {['#FFD800', '#FFAF00', '#FF8205', '#FA500F', '#E10500'].map((c, i) => (
            <rect key={c} x="3" y={3.4 + i * 3.5} width="18" height="3.1" fill={c} />
          ))}
        </svg>
      );

    // DeepSeek — blue cetacean wave
    case 'deepseek':
      return (
        <svg {...svg(size)}>
          <path d="M2.5 13.5c4.2.4 5.2-5.5 10-5.5 3.2 0 5.2 2.2 9 1.2-.8 4.4-5 7.3-9.2 7.3-5 0-8-1.4-9.8-3Z" fill="#4D6BFE" />
          <circle cx="9.3" cy="11.4" r="1" fill="#fff" />
        </svg>
      );

    // xAI / Grok — a bold diagonal crossed by a broken one. Drawn in currentColor:
    // the brand mark is black on white, which a black fill would lose on a dark shell.
    case 'xai':
      return (
        <svg {...svg(size)}>
          <path d="M5 4.5 19.5 19.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
          <path d="M19 4.5 13.6 10.1M10.4 13.9 5 19.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );

    // OpenRouter — two crossing routes
    case 'openrouter':
      return (
        <svg {...svg(size)}>
          <rect x="3" y="3" width="18" height="18" rx="5" fill="#6467F2" />
          <path d="M7 9h7.5M12 6.5 14.5 9 12 11.5M17 15H9.5M12 12.5 9.5 15l2.5 2.5" fill="none" stroke="#fff" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    // MiniMax — bold M
    case 'minimax':
      return (
        <svg {...svg(size)}>
          <path d="M4 19V5l5 8 5-8 5 8" fill="none" stroke="#FF5A5F" strokeWidth="2.1" strokeLinejoin="round" strokeLinecap="round" />
          <path d="M19 13v6" fill="none" stroke="#FF5A5F" strokeWidth="2.1" strokeLinecap="round" />
        </svg>
      );

    // Local — sovereign chip
    case 'local':
      return (
        <svg {...svg(size)}>
          <rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="none" stroke="#34D399" strokeWidth="1.7" />
          <rect x="9.5" y="9.5" width="5" height="5" rx="1" fill="#34D399" />
          {[9, 12, 15].map(x => (
            <g key={x}>
              <line x1={x} y1="3.5" x2={x} y2="6.5" stroke="#34D399" strokeWidth="1.5" strokeLinecap="round" />
              <line x1={x} y1="17.5" x2={x} y2="20.5" stroke="#34D399" strokeWidth="1.5" strokeLinecap="round" />
              <line x1="3.5" y1={x} x2="6.5" y2={x} stroke="#34D399" strokeWidth="1.5" strokeLinecap="round" />
              <line x1="17.5" y1={x} x2="20.5" y2={x} stroke="#34D399" strokeWidth="1.5" strokeLinecap="round" />
            </g>
          ))}
        </svg>
      );

    // Self-hosted — a rack, because there is no company mark to draw. Left as the
    // bare fallback circle it read as a broken tile among branded logos.
    case 'selfhosted':
      return (
        <svg {...svg(size)}>
          <rect x="4" y="5" width="16" height="5.5" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <rect x="4" y="13.5" width="16" height="5.5" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <circle cx="7.5" cy="7.75" r="1" fill="currentColor" />
          <circle cx="7.5" cy="16.25" r="1" fill="currentColor" />
        </svg>
      );

    default:
      return (
        <svg {...svg(size)}>
          <circle cx="12" cy="12" r="8" fill="none" stroke="var(--text-muted)" strokeWidth="1.6" />
        </svg>
      );
  }
}
