// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * voiceDate — a day and a time as a person SAYS them (« jeudi », « demain »,
 * « 16 octobre », « 15 h »), read by the app (doc 149 §19).
 *
 * The orb's planner does not know today's date, so it copies the words and
 * the app computes the date here, against the local clock. Anything it cannot
 * read is `null`, never a guessed day: an appointment on the wrong Thursday is
 * worse than a refusal.
 *
 * Pure (the clock is passed in).
 *
 * @module components/canvas/builtinApps/voiceDate
 */
import { words } from '../../../../../shared/orb/orbText';

const WEEKDAYS: Record<string, number> = {
  dimanche: 0, lundi: 1, mardi: 2, mercredi: 3, jeudi: 4, vendredi: 5, samedi: 6,
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
  domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6,
};
const MONTHS: Record<string, number> = {
  janvier: 0, fevrier: 1, mars: 2, avril: 3, mai: 4, juin: 5, juillet: 6, aout: 7, septembre: 8, octobre: 9, novembre: 10, decembre: 11,
  january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6, august: 7, september: 8, october: 9, november: 10, december: 11,
  jan: 0, feb: 1, mar: 2, apr: 3, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11,
  enero: 0, febrero: 1, marzo: 2, abril: 3, mayo: 4, junio: 5, julio: 6, agosto: 7, septiembre: 8, setiembre: 8, octubre: 9, noviembre: 10, diciembre: 11,
};
const NEXT = new Set(['prochain', 'prochaine', 'next', 'proximo', 'proxima', 'viene']);

/** Local midnight of `d` shifted by `days`. */
function dayAt(d: Date, days = 0): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, 0, 0, 0, 0);
}

/** A real calendar day, or null (« 31 février » is not rolled into March). */
function calendarDay(y: number, m: number, day: number): Date | null {
  const at = new Date(y, m, day, 0, 0, 0, 0);
  return at.getFullYear() === y && at.getMonth() === m && at.getDate() === day ? at : null;
}

/**
 * The day said, as local midnight, or null when it cannot be read.
 * A day of the month with no year is the next one to come (today included).
 */
export function parseVoiceDay(said: string, now: Date): Date | null {
  const raw = said.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (iso) return calendarDay(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  const w = words(raw);
  if (!w.length) return null;
  const s = ` ${w.join(' ')} `;
  if (/ (?:apres demain|day after tomorrow|pasado manana) /.test(s)) return dayAt(now, 2);
  if (/ (?:aujourd hui|aujourdhui|today|tonight|ce soir|hoy|esta noche) /.test(s)) return dayAt(now);
  if (/ (?:demain|tomorrow|manana) /.test(s)) return dayAt(now, 1);
  // « 16/10 », « 16/10/2026 » (day first: fr, es).
  const slash = /(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?/.exec(raw);
  if (slash) {
    const year = slash[3] ? (slash[3].length === 2 ? 2000 + Number(slash[3]) : Number(slash[3])) : null;
    return upcoming(now, Number(slash[2]) - 1, Number(slash[1]), year);
  }
  const month = w.map((x) => MONTHS[x]).find((m) => m !== undefined);
  const num = w.map(Number).find((n) => Number.isInteger(n) && n >= 1 && n <= 31);
  const yearWord = w.map(Number).find((n) => Number.isInteger(n) && n >= 2000 && n <= 2100);
  if (month !== undefined && num !== undefined) return upcoming(now, month, num, yearWord ?? null);
  const weekday = w.map((x) => WEEKDAYS[x]).find((d) => d !== undefined);
  if (weekday !== undefined) {
    let ahead = (weekday - now.getDay() + 7) % 7;
    // « jeudi prochain » said on a Thursday is next week's; any other day, the coming one.
    if (ahead === 0 && w.some((x) => NEXT.has(x))) ahead = 7;
    return dayAt(now, ahead);
  }
  // « le 16 »: this month's, else next month's.
  if (num !== undefined && w.length <= 3) {
    const thisMonth = calendarDay(now.getFullYear(), now.getMonth(), num);
    if (thisMonth && thisMonth.getTime() >= dayAt(now).getTime()) return thisMonth;
    const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    return calendarDay(next.getFullYear(), next.getMonth(), num);
  }
  return null;
}

/** That day of that month, this year, or next year once it has passed (unless the year is said). */
function upcoming(now: Date, month: number, day: number, year: number | null): Date | null {
  if (month < 0 || month > 11) return null;
  if (year !== null) return calendarDay(year, month, day);
  const thisYear = calendarDay(now.getFullYear(), month, day);
  if (thisYear && thisYear.getTime() >= dayAt(now).getTime()) return thisYear;
  return calendarDay(now.getFullYear() + 1, month, day);
}

/**
 * The time said, as hours and minutes, `'none'` when nothing was said, null
 * when it cannot be read. « 3 pm », « 3 h de l'après-midi » and « 8 h du
 * soir » are afternoon hours; « midi » is noon.
 */
export function parseVoiceTime(said: string | undefined): { h: number; m: number } | 'none' | null {
  const raw = (said ?? '').trim();
  if (!raw) return 'none';
  const w = words(raw);
  const s = ` ${w.join(' ')} `;
  const m = /(\d{1,2})\s*(?:h|:|\.|heures?)?\s*(\d{2})?/i.exec(raw.toLowerCase());
  // A word alone, never inside « 3 h de l'après-midi ».
  if (!m && / (?:midi|noon|mediodia) /.test(s)) return { h: 12, m: 0 };
  if (!m && / (?:minuit|midnight|medianoche) /.test(s)) return { h: 0, m: 0 };
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : (/ (?:et quart|quarter past) /.test(s) ? 15 : / (?:et demie|half past) /.test(s) ? 30 : 0);
  const pm = / (?:pm|p m|apres midi|soir|de la tarde|de la noche) /.test(s);
  const am = / (?:am|a m|matin|de la manana) /.test(s);
  if (pm && h < 12) h += 12;
  if (am && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return { h, m: min };
}

/**
 * « La semaine prochaine », « next week », « la semana que viene »: a day said
 * RELATIVE to another one (doc 168 §12.7, the correction of an appointment
 * just written), never a date on its own — parseVoiceDay reads none of these.
 * The caller shifts the day it knows by seven.
 */
export function saysNextWeek(said: string): boolean {
  const s = ` ${words(said).join(' ')} `;
  return / (?:semaine prochaine|semaine suivante|semaine d apres|next week|the week after|following week|proxima semana|semana que viene|semana siguiente|semana proxima) /.test(s);
}

/** A local day key (YYYY-MM-DD) of a date. */
export function dayKeyOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
