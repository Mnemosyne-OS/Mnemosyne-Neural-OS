// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * agendaQuickParse.test.ts — the quick entry, phrase by phrase, in the 7 app
 * languages (doc 168 lot 2). The clock is Friday 23 October 2026, 10:00.
 */
import { describe, it, expect } from 'vitest';
import { parseQuickEntry, resolveQuickTimes, type QuickParse } from './agendaQuickParse';

const NOW = new Date(2026, 9, 23, 10, 0, 0, 0).getTime();
const hm = (m: number | null) => (m === null ? null : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
const day = (p: QuickParse | null) => (p?.day ? `${p.day.y}-${String(p.day.m + 1).padStart(2, '0')}-${String(p.day.d).padStart(2, '0')}` : null);
const read = (text: string, lang: string) => parseQuickEntry(text, lang, NOW, { regionHint: lang === 'en' ? 'en-US' : lang });

describe('French', () => {
  it('« Dentiste jeudi à 14h »', () => {
    const p = read('Dentiste jeudi à 14h', 'fr');
    expect(p?.title).toBe('Dentiste');
    expect(day(p)).toBe('2026-10-29');
    expect(hm(p!.startMinute)).toBe('14:00');
  });

  it('« Réunion demain de 9h30 à 11h »', () => {
    const p = read('Réunion demain de 9h30 à 11h', 'fr');
    expect(p?.title).toBe('Réunion');
    expect(day(p)).toBe('2026-10-24');
    expect([hm(p!.startMinute), hm(p!.endMinute)]).toEqual(['09:30', '11:00']);
  });

  it('« Anniversaire Léa 3 novembre » is an all-day date', () => {
    const p = read('Anniversaire Léa 3 novembre', 'fr');
    expect(p?.title).toBe('Anniversaire Léa');
    expect(day(p)).toBe('2026-11-03');
    expect(p!.startMinute).toBeNull();
    expect(resolveQuickTimes(p!, null)).toMatchObject({ allDay: true, startAt: new Date(2026, 10, 3).getTime() });
  });

  it('« Yoga tous les mardis 18h »', () => {
    const p = read('Yoga tous les mardis 18h', 'fr');
    expect(p?.title).toBe('Yoga');
    expect(p?.recurrence).toEqual({ kind: 'weekly', weekdays: [2] });
    expect(day(p)).toBe('2026-10-27');
    expect(hm(p!.startMinute)).toBe('18:00');
  });

  it('« Sport toutes les 2 semaines » becomes a full rule', () => {
    expect(read('Sport toutes les 2 semaines', 'fr')?.rrule).toBe('FREQ=WEEKLY;INTERVAL=2');
  });

  it('a date already past this year is next year, 31/02 is no date', () => {
    expect(day(read('Soldes 12/01', 'fr'))).toBe('2027-01-12');
    expect(day(read('Rendu 31/02', 'fr'))).toBeNull();
  });

  it('« Appel pendant 30 min à 15h »', () => {
    const p = read('Appel à 15h pendant 30 min', 'fr');
    expect(p?.title).toBe('Appel');
    expect([hm(p!.startMinute), hm(p!.endMinute)]).toEqual(['15:00', '15:30']);
  });

  it('nothing to understand returns null, and a bare number is not a time', () => {
    expect(read('Acheter 3 pommes', 'fr')).toBeNull();
    expect(read('Réunion Mai Thai', 'fr')).toBeNull();
  });

  it('a short weekday is an ordinary word unless a number follows it', () => {
    const sam = read('Déjeuner avec Sam demain', 'fr');
    expect(sam?.title).toBe('Déjeuner avec Sam');
    expect(day(sam)).toBe('2026-10-24');
    const jeu = read('Jeu de société vendredi', 'fr');
    expect(jeu?.title).toBe('Jeu de société');
    expect(day(jeu)).toBe('2026-10-30');
    const short = read('Marché sam 10h', 'fr');
    expect(short?.title).toBe('Marché');
    expect(day(short)).toBe('2026-10-24');
    expect(hm(short!.startMinute)).toBe('10:00');
    expect(read('Sun salutation yoga', 'en')).toBeNull();
  });
});

describe('English', () => {
  it('« Lunch with Sam tomorrow at noon »', () => {
    const p = read('Lunch with Sam tomorrow at noon', 'en');
    expect(p?.title).toBe('Lunch with Sam');
    expect(day(p)).toBe('2026-10-24');
    expect(hm(p!.startMinute)).toBe('12:00');
  });

  it('« Standup every other week » and « 2-4pm »', () => {
    expect(read('Standup every other week', 'en')?.rrule).toBe('FREQ=WEEKLY;INTERVAL=2');
    const p = read('Workshop next friday 2-4pm', 'en');
    expect(p?.title).toBe('Workshop');
    expect(day(p)).toBe('2026-10-30');
    expect([hm(p!.startMinute), hm(p!.endMinute)]).toEqual(['14:00', '16:00']);
  });

  it('month first in the US: 11/3 is November 3rd; « Nov 5 »', () => {
    expect(day(read('Vote 11/3', 'en'))).toBe('2026-11-03');
    expect(day(read('Trip Nov 5', 'en'))).toBe('2026-11-05');
  });

  it('a time alone that has passed is tomorrow', () => {
    expect(day(read('Call at 9am', 'en'))).toBe('2026-10-24');
    expect(day(read('Call at 3pm', 'en'))).toBe('2026-10-23');
  });
});

describe('the other languages', () => {
  it('Spanish: « Médico mañana a las 16:30 »', () => {
    const p = read('Médico mañana a las 16:30', 'es');
    expect(p?.title).toBe('Médico');
    expect(day(p)).toBe('2026-10-24');
    expect(hm(p!.startMinute)).toBe('16:30');
  });

  it('German: « Zahnarzt Montag um 14.30 Uhr »', () => {
    const p = read('Zahnarzt Montag um 14.30 Uhr', 'de');
    expect(p?.title).toBe('Zahnarzt');
    expect(day(p)).toBe('2026-10-26');
    expect(hm(p!.startMinute)).toBe('14:30');
  });

  it('a dotted number is a time, never a date, where dates are not written with a dot', () => {
    const dinner = read('Dinner at 7.30 pm', 'en');
    expect(dinner?.title).toBe('Dinner');
    expect(dinner?.daySaid).toBe(false);
    expect(hm(dinner!.startMinute)).toBe('19:30');
    for (const [text, lang] of [['Lunch 12.15', 'en'], ['Call at 3.30', 'en'], ['Dîner 7.12', 'fr']] as const) {
      const p = read(text, lang);
      expect(p?.daySaid, text).toBe(false);
    }
    // A number pair before am/pm is never a date, whatever its separator.
    expect(read('Dinner 7/30 pm', 'en')?.daySaid ?? false).toBe(false);
    // German and Russian write dates with a dot: there it stays a date.
    expect(day(read('Arzt 23.11.', 'de'))).toBe('2026-11-23');
    expect(day(read('Врач 23.11', 'ru'))).toBe('2026-11-23');
  });

  it('Portuguese: « Reunião amanhã às 10h »', () => {
    const p = read('Reunião amanhã às 10h', 'pt');
    expect(p?.title).toBe('Reunião');
    expect(day(p)).toBe('2026-10-24');
    expect(hm(p!.startMinute)).toBe('10:00');
  });

  it('Russian: « Врач завтра в 9:00 » and « каждый понедельник »', () => {
    const p = read('Врач завтра в 9:00', 'ru');
    expect(p?.title).toBe('Врач');
    expect(day(p)).toBe('2026-10-24');
    expect(hm(p!.startMinute)).toBe('09:00');
    expect(read('Планёрка каждый понедельник', 'ru')?.recurrence).toEqual({ kind: 'weekly', weekdays: [1] });
  });

  it('Chinese: « 明天下午3点开会 », « 10月30日 », « 每周一 »', () => {
    const p = read('明天下午3点开会', 'zh');
    expect(p?.title).toBe('开会');
    expect(day(p)).toBe('2026-10-24');
    expect(hm(p!.startMinute)).toBe('15:00');
    expect(day(read('体检 10月30日', 'zh'))).toBe('2026-10-30');
    expect(read('例会每周一', 'zh')?.recurrence).toEqual({ kind: 'weekly', weekdays: [1] });
  });
});

describe('resolveQuickTimes', () => {
  it('a time alone keeps the day already in the form (a slot picked on the grid)', () => {
    // The parse itself, never a hand-made state: it dates a time alone today
    // and says the text named no day.
    const p = parseQuickEntry('Point 15h', 'fr', NOW)!;
    expect(p.daySaid).toBe(false);
    const formStart = new Date(2026, 10, 2, 9, 0).getTime();
    expect(resolveQuickTimes(p, formStart, NOW)).toEqual({ startAt: new Date(2026, 10, 2, 15, 0).getTime(), endAt: null, allDay: false });
  });

  it('a time alone on a form left on today is today, or tomorrow when it has passed', () => {
    const today = new Date(NOW);
    const formStart = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 8, 0).getTime();
    const later = resolveQuickTimes(parseQuickEntry('Point 15h', 'fr', NOW)!, formStart, NOW);
    expect(later?.startAt).toBe(new Date(today.getFullYear(), today.getMonth(), today.getDate(), 15, 0).getTime());
    const passed = resolveQuickTimes(parseQuickEntry('Point 9h', 'fr', NOW)!, formStart, NOW);
    expect(passed?.startAt).toBe(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1, 9, 0).getTime());
  });

  it('a day the text names wins over the form', () => {
    const formStart = new Date(2026, 10, 2, 9, 0).getTime();
    const p = parseQuickEntry('Point demain 15h', 'fr', NOW)!;
    expect(p.daySaid).toBe(true);
    const today = new Date(NOW);
    expect(resolveQuickTimes(p, formStart, NOW)?.startAt).toBe(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1, 15, 0).getTime());
  });

  it('nothing about when leaves the form alone', () => {
    const p = parseQuickEntry('Sport tous les jours', 'fr', NOW)!;
    expect(resolveQuickTimes(p, NOW)).toBeNull();
  });
});

// Doc 168 §12.5: the repetitions the reader used to drop or misread. Each row
// is checked whole and every wrong row is reported (an expect inside the loop
// would hide the rows after the first one that fails).
describe('repetitions, in the 7 languages (doc 168 §12.5)', () => {
  const WORK = { kind: 'weekly', weekdays: [1, 2, 3, 4, 5] };
  const MON_THU = { kind: 'weekly', weekdays: [1, 4] };
  const BIWEEKLY = 'FREQ=WEEKLY;INTERVAL=2';
  const FIRST_TUE = 'FREQ=MONTHLY;BYDAY=1TU';
  const LAST_FRI = 'FREQ=MONTHLY;BYDAY=-1FR';
  const EVERY_2_DAYS = 'FREQ=DAILY;INTERVAL=2';
  type Row = [text: string, lang: string, series: object | string, title: string, firstDay?: string];
  const rows: Row[] = [
    ['Standup tous les jours ouvrés à 9h', 'fr', WORK, 'Standup', '2026-10-23'],
    ['Standup tous les jours de la semaine', 'fr', WORK, 'Standup'],
    ['Standup en semaine', 'fr', WORK, 'Standup'],
    ['Standup tous les jours du lundi au vendredi', 'fr', WORK, 'Standup'],
    ['Réunion tous les 15 jours', 'fr', BIWEEKLY, 'Réunion'],
    ['Réunion tous les quinze jours', 'fr', BIWEEKLY, 'Réunion'],
    ['Réunion toutes les deux semaines', 'fr', BIWEEKLY, 'Réunion'],
    ['Réunion tous les huit jours', 'fr', { kind: 'weekly', weekdays: [] }, 'Réunion'],
    ['Yoga tous les deux jours', 'fr', EVERY_2_DAYS, 'Yoga'],
    ['Yoga un jour sur deux', 'fr', EVERY_2_DAYS, 'Yoga'],
    ['Club le premier mardi du mois', 'fr', FIRST_TUE, 'Club', '2026-11-03'],
    ['Club le dernier vendredi du mois', 'fr', LAST_FRI, 'Club', '2026-10-30'],
    ['Yoga tous les lundis et jeudis', 'fr', MON_THU, 'Yoga', '2026-10-26'],
    ['Standup every weekday at 9am', 'en', WORK, 'Standup'],
    ['Standup every monday to friday', 'en', WORK, 'Standup'],
    ['Meeting every two weeks', 'en', BIWEEKLY, 'Meeting'],
    ['Meeting every fortnight', 'en', BIWEEKLY, 'Meeting'],
    ['Club the last friday of every month', 'en', LAST_FRI, 'Club'],
    ['Yoga every other day', 'en', EVERY_2_DAYS, 'Yoga'],
    ['Yoga every 3 days', 'en', 'FREQ=DAILY;INTERVAL=3', 'Yoga'],
    ['Yoga mondays and thursdays', 'en', MON_THU, 'Yoga'],
    ['Standup todos los días laborables', 'es', WORK, 'Standup'],
    ['Reunión cada quince días', 'es', BIWEEKLY, 'Reunión'],
    ['Club el primer martes de cada mes', 'es', FIRST_TUE, 'Club'],
    ['Yoga los lunes y jueves', 'es', MON_THU, 'Yoga'],
    ['Standup jeden Wochentag', 'de', WORK, 'Standup'],
    ['Treffen alle 14 Tage', 'de', BIWEEKLY, 'Treffen'],
    ['Club jeden ersten Dienstag im Monat', 'de', FIRST_TUE, 'Club'],
    ['Yoga montags und donnerstags', 'de', MON_THU, 'Yoga'],
    ['Standup todos os dias úteis', 'pt', WORK, 'Standup'],
    ['Reunião de quinze em quinze dias', 'pt', BIWEEKLY, 'Reunião'],
    ['Clube toda primeira terça do mês', 'pt', FIRST_TUE, 'Clube'],
    ['Ioga às segundas e quintas', 'pt', MON_THU, 'Ioga'],
    ['Планёрка по будням', 'ru', WORK, 'Планёрка'],
    ['Встреча каждые две недели', 'ru', BIWEEKLY, 'Встреча'],
    ['Клуб каждый первый вторник месяца', 'ru', FIRST_TUE, 'Клуб'],
    ['Йога по понедельникам и четвергам', 'ru', MON_THU, 'Йога'],
    ['每个工作日站会', 'zh', WORK, '站会'],
    ['每两周开会', 'zh', BIWEEKLY, '开会'],
    ['每月第一个周二俱乐部', 'zh', FIRST_TUE, '俱乐部'],
    ['每周一和周四瑜伽', 'zh', MON_THU, '瑜伽'],
  ];

  it('each is read whole: the series, the title left, the first day', () => {
    const wrong: string[] = [];
    for (const [text, lang, series, title, firstDay] of rows) {
      const p = read(text, lang);
      const got = p?.rrule ?? p?.recurrence ?? null;
      const ok = JSON.stringify(got) === JSON.stringify(series) && p?.title === title && (firstDay === undefined || day(p) === firstDay);
      if (!ok) wrong.push(`${lang} « ${text} » → ${JSON.stringify(got)} « ${p?.title} » ${day(p)}`);
    }
    expect(wrong).toEqual([]);
  });

  it('a weekday range alone may be one week: kept as words, Monday is not read from it', () => {
    expect(read('Stage du lundi au vendredi', 'fr')).toBeNull();
    expect(read('Standup monday through friday', 'en')).toBeNull();
    const p = read('Standup du lundi au vendredi à 9h', 'fr');
    expect(p?.recurrence).toBeNull();
    expect(p?.title).toBe('Standup du lundi au vendredi');
    expect(day(p)).toBe('2026-10-24');
  });

  it('in a repetition slot the same range is the series of its days', () => {
    expect(parseQuickEntry('du lundi au vendredi', 'fr', NOW, { asRepeat: true })?.recurrence).toEqual(WORK);
    expect(parseQuickEntry('с понедельника по пятницу', 'ru', NOW, { asRepeat: true })?.recurrence).toEqual(WORK);
    expect(parseQuickEntry('周一到周五', 'zh', NOW, { asRepeat: true })?.recurrence).toEqual(WORK);
  });

  it('a repetition that includes Saturday by law is never read, nor any part of it', () => {
    expect(read('Bureau tous les jours ouvrables', 'fr')).toBeNull();
    expect(read('Standup werktags', 'de')).toBeNull();
  });

  it('what was read before still reads the same', () => {
    expect(read('Yoga tous les mardis 18h', 'fr')?.recurrence).toEqual({ kind: 'weekly', weekdays: [2] });
    expect(read('Sport toutes les 2 semaines', 'fr')?.rrule).toBe(BIWEEKLY);
    expect(read('Sport tous les jours', 'fr')?.recurrence).toEqual({ kind: 'daily' });
    expect(read('Loyer tous les mois', 'fr')?.recurrence).toEqual({ kind: 'monthly' });
    expect(read('Dentiste jeudi à 14h', 'fr')?.recurrence).toBeNull();
    expect(read('Réunion en semaine 42', 'fr')?.recurrence ?? null).toBeNull();
  });
});
