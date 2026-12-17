// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LangFlag — the flag of an app language, drawn (doc 181 §13.2).
 *
 * `LANGUAGES[code].flag` is an emoji, and Chromium under Windows has no flag
 * emoji: it writes two letters (« FR », « GB »). These are small SVG flags,
 * simplified to what reads at 18 px. A flag's colours are the flag itself, so
 * they are written here and never themed. Decorative: the language's name sits
 * next to it or in its button's label.
 */
import type { CSSProperties, ReactElement } from 'react';
import type { LangCode } from '../../i18n/useI18n';

/** The points of a five-pointed star, its first point up. */
function star(cx: number, cy: number, r: number, turn = 0): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = turn - Math.PI / 2 + (i * Math.PI) / 5;
    const d = i % 2 === 0 ? r : r * 0.382;
    pts.push(`${(cx + d * Math.cos(a)).toFixed(2)},${(cy + d * Math.sin(a)).toFixed(2)}`);
  }
  return pts.join(' ');
}

const third = 20 / 3;

/** Each flag on a 30 × 20 field. */
const FLAGS: Record<LangCode, ReactElement> = {
  en: (
    <>
      <rect width="30" height="20" fill="#012169" />
      <path d="M0,0 L30,20 M30,0 L0,20" stroke="#fff" strokeWidth="4" />
      <path d="M0,0 L30,20 M30,0 L0,20" stroke="#C8102E" strokeWidth="1.4" />
      <path d="M15,0 V20 M0,10 H30" stroke="#fff" strokeWidth="6" />
      <path d="M15,0 V20 M0,10 H30" stroke="#C8102E" strokeWidth="3.4" />
    </>
  ),
  fr: (
    <>
      <rect width="10" height="20" fill="#0055A4" />
      <rect x="10" width="10" height="20" fill="#fff" />
      <rect x="20" width="10" height="20" fill="#EF4135" />
    </>
  ),
  es: (
    <>
      <rect width="30" height="20" fill="#AA151B" />
      <rect y="5" width="30" height="10" fill="#F1BF00" />
    </>
  ),
  de: (
    <>
      <rect width="30" height={third} fill="#000" />
      <rect y={third} width="30" height={third} fill="#DD0000" />
      <rect y={2 * third} width="30" height={third} fill="#FFCE00" />
    </>
  ),
  pt: (
    <>
      <rect width="30" height="20" fill="#009C3B" />
      <polygon points="15,2.4 27.6,10 15,17.6 2.4,10" fill="#FFDF00" />
      <circle cx="15" cy="10" r="4.4" fill="#002776" />
      <path d="M10.8 9.1 Q15 7.7 19.2 10.4" stroke="#fff" strokeWidth="0.9" fill="none" />
    </>
  ),
  ru: (
    <>
      <rect width="30" height={third} fill="#fff" />
      <rect y={third} width="30" height={third} fill="#0039A6" />
      <rect y={2 * third} width="30" height={third} fill="#D52B1E" />
    </>
  ),
  zh: (
    <>
      <rect width="30" height="20" fill="#DE2910" />
      <polygon points={star(5, 5, 3)} fill="#FFDE00" />
      <polygon points={star(10, 2, 1, 0.9)} fill="#FFDE00" />
      <polygon points={star(12, 4, 1, 0.5)} fill="#FFDE00" />
      <polygon points={star(12, 7, 1, 0)} fill="#FFDE00" />
      <polygon points={star(10, 9, 1, -0.4)} fill="#FFDE00" />
    </>
  ),
};

const frame: CSSProperties = {
  flexShrink: 0, display: 'block', borderRadius: 2,
  boxShadow: '0 0 0 1px color-mix(in srgb, #fff 22%, transparent)',
};

/** An app language's flag, `size` CSS pixels wide (3:2). */
export function LangFlag({ code, size = 18 }: { code: LangCode; size?: number }) {
  return (
    <svg width={size} height={Math.round((size * 2) / 3)} viewBox="0 0 30 20" aria-hidden="true" data-flag={code} style={frame}>
      {FLAGS[code]}
    </svg>
  );
}
