// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * spokenClock — clock times and ISO dates rewritten the way a person says
 * them, just before the text reaches a voice engine.
 *
 * 🎤 Field 2026-12-11: reading the agenda, Irina said « dix heures zéro zéro »
 * and read dates digit by digit. The day block gives the model `2026-12-14
 * 10:00`, the model copies it, and the engine reads what it is given. The text
 * on screen keeps the model's writing: only the spoken copy changes.
 */

const TIME_RE = /(?<![\d:.,])([01]?\d|2[0-3])\s?(?::|h|H)\s?([0-5]\d)(?![\d:])(\s*(?:[ap]\.?m\.?|Uhr)\b)?/giu;
const ISO_DATE_RE = /\b(\d{4})-(\d{2})-(\d{2})\b/g;

/** One time, in the words of the language; null = leave it as written. */
function sayTime(h: number, m: number, suffix: string, lang: string): string | null {
  const mm = String(m).padStart(2, '0');
  switch (lang) {
    case 'fr':
      if (m === 0 && h === 0) return 'minuit';
      if (m === 0 && h === 12) return 'midi';
      return `${h} ${h <= 1 ? 'heure' : 'heures'}${m === 0 ? '' : ` ${mm}`}`;
    case 'es':
    case 'pt':
      return m === 0 ? `${h}` : `${h}:${mm}`;
    case 'de':
      return m === 0 ? `${h} Uhr` : `${h} Uhr ${mm}`;
    case 'en': {
      if (suffix) return m === 0 ? `${h}${suffix}` : `${h}:${mm}${suffix}`;
      const pm = h > 12;
      const h12 = pm ? h - 12 : h === 0 ? 12 : h;
      const tail = pm ? ' pm' : h === 0 ? ' am' : '';
      if (m === 0) return tail ? `${h12}${tail}` : `${h12} o'clock`;
      return `${h12}:${mm}${tail}`;
    }
    default:
      return null;
  }
}

/**
 * The text as a voice should say it: `10:00` → « 10 heures » (fr), « 10 » (es),
 * « 10 o'clock » (en); `2026-12-14` → « 14 décembre » through Intl, the year
 * kept only when it is not the current one.
 *
 * @param text - One chunk about to be synthesized
 * @param lang - The language the text is written in; unknown = times untouched
 * @param now - Injected for the « current year » test
 */
export function spokenClock(text: string, lang: string | undefined, now: number = Date.now()): string {
  const base = (lang ?? '').slice(0, 2).toLowerCase();
  const year = new Date(now).getFullYear();
  let out = text.replace(ISO_DATE_RE, (whole, y: string, mo: string, d: string) => {
    const date = new Date(Number(y), Number(mo) - 1, Number(d));
    if (Number.isNaN(date.getTime()) || date.getMonth() !== Number(mo) - 1 || !base) return whole;
    try {
      return date.toLocaleDateString(base, Number(y) === year
        ? { day: 'numeric', month: 'long' }
        : { day: 'numeric', month: 'long', year: 'numeric' });
    } catch (err) {
      console.warn('[tts] a date could not be spoken in', base, err);
      return whole;
    }
  });
  out = out.replace(TIME_RE, (whole, h: string, m: string, suffix: string | undefined) => {
    const said = sayTime(Number(h), Number(m), suffix ?? '', base);
    if (said === null) return whole;
    // « 10:00 Uhr » must not become « 10 Uhr Uhr »; any other suffix is kept as written.
    return base === 'de' && suffix && /uhr/i.test(suffix) ? said : base === 'en' ? said : `${said}${suffix ?? ''}`;
  });
  return out;
}
