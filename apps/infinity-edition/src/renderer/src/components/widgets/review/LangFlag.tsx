// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LangFlag — the flag of a film's language (doc 196 §22).
 *
 *  - Drawn in SVG: Windows has no flag emoji (🇫🇷 shows as the letters "FR").
 *  - 🎨 The colours are the flags' own, written here on purpose: a national
 *    flag is content, not a theme colour, and it reads the same under every
 *    theme. Everything around it follows the app's variables.
 *  - English is the Union flag, simplified to read at 18 px.
 *  - `missing`: a translation the film's family does not have yet, shown
 *    greyed and crossed (review.css), its name saying so.
 *
 * @module widgets/review/LangFlag
 */
import type { FilmLang } from './reviewPanelModel';

function Stripes({ colors, vertical }: { colors: string[]; vertical: boolean }) {
  const n = colors.length;
  return (
    <>
      {colors.map((c, i) => (vertical
        ? <rect key={i} x={(i * 30) / n} y={0} width={30 / n} height={20} fill={c} />
        : <rect key={i} x={0} y={(i * 20) / n} width={30} height={20 / n} fill={c} />))}
    </>
  );
}

function FlagBody({ lang }: { lang: FilmLang }) {
  switch (lang) {
    case 'fr': return <Stripes vertical colors={['#0055A4', '#FFFFFF', '#EF4135']} />;
    case 'it': return <Stripes vertical colors={['#009246', '#FFFFFF', '#CE2B37']} />;
    case 'de': return <Stripes vertical={false} colors={['#000000', '#DD0000', '#FFCE00']} />;
    case 'ru': return <Stripes vertical={false} colors={['#FFFFFF', '#0039A6', '#D52B1E']} />;
    case 'es': return (
      <>
        <rect x={0} y={0} width={30} height={20} fill="#AA151B" />
        <rect x={0} y={5} width={30} height={10} fill="#F1BF00" />
      </>
    );
    case 'pt': return (
      <>
        <rect x={0} y={0} width={30} height={20} fill="#FF0000" />
        <rect x={0} y={0} width={12} height={20} fill="#006600" />
      </>
    );
    case 'zh': return (
      <>
        <rect x={0} y={0} width={30} height={20} fill="#DE2910" />
        <polygon points="5,2.5 6.2,6 9.8,6 6.9,8.1 8,11.6 5,9.4 2,11.6 3.1,8.1 0.2,6 3.8,6" fill="#FFDE00" />
      </>
    );
    case 'en': return (
      <>
        <rect x={0} y={0} width={30} height={20} fill="#012169" />
        <path d="M0,0 L30,20 M30,0 L0,20" stroke="#FFFFFF" strokeWidth={4} />
        <path d="M0,0 L30,20 M30,0 L0,20" stroke="#C8102E" strokeWidth={1.5} />
        <path d="M15,0 V20 M0,10 H30" stroke="#FFFFFF" strokeWidth={6} />
        <path d="M15,0 V20 M0,10 H30" stroke="#C8102E" strokeWidth={3.5} />
      </>
    );
  }
}

/** One flag, 18 × 12, with the language's name for a screen reader and a tooltip. */
export function LangFlag({ lang, label, missing = false }: { lang: FilmLang; label: string; missing?: boolean }) {
  return (
    <span className={`rv-flag-lang${missing ? ' missing' : ''}`} role="img" aria-label={label} title={label} data-lang={lang}>
      <svg width={18} height={12} viewBox="0 0 30 20" aria-hidden>
        <FlagBody lang={lang} />
      </svg>
    </span>
  );
}
