// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaQuickVocab — the closed vocabulary of the quick entry (doc 168 lot 2),
 * one entry per app language. Written lower-case and WITHOUT accents: the
 * parser folds the typed text the same way before matching.
 *
 * Weekday and month NAMES are not here: they come from `Intl` in each language
 * (agendaQuickParse), so they cannot drift from the calendar's own headers.
 * Only what `Intl` does not say is listed: relative days, the words around a
 * time, and the recurrence phrases.
 *
 * @module widgets/agenda/agendaQuickVocab
 */

export interface QuickVocab {
  /** Day offsets from today: 0 today, 1 tomorrow, 2 the day after. */
  relative: Array<[string, number]>;
  /** Words that may stand before a date or a time and go with it (« à », « at », « um »). */
  preps: string[];
  /** Range joiners between two times (« à », « to », « bis »). */
  rangeJoin: string[];
  /** A range's opening word (« de », « from », « von »). */
  rangeOpen: string[];
  /** Words for a duration (« pendant 2h »). */
  durationWords: string[];
  /** Hour, minute words for a duration (« 2 heures », « 30 min »). */
  hourWords: string[];
  minuteWords: string[];
  /** 12:00 and 00:00 by name. */
  noon: string[];
  midnight: string[];
  /** Every day / week / month / year. */
  daily: string[];
  weekly: string[];
  monthly: string[];
  yearly: string[];
  /** « every N weeks », as a pattern with `N` for the number (digits or a word from `numbers`). */
  everyNWeeks: string[];
  /** « every other week ». */
  everyOtherWeek: string[];
  /** « every N days », as a pattern with `N` (every `N` in it is the number). */
  everyNDays: string[];
  /** « every other day ». */
  everyOtherDay: string[];
  /** Number words that may stand for `N`: « toutes les deux semaines », « 每两周 ». */
  numbers: Array<[string, number]>;
  /**
   * Days that people say for weeks (fr/es/pt: « tous les quinze jours » is
   * every two weeks, « tous les huit jours » every week). A count of days
   * divisible by 7 is weeks in every language anyway.
   */
  daysAsWeeks: Array<[number, number]>;
  /**
   * Monday to Friday, worded the way each language's own calendar apps label
   * it (Google Calendar: « Tous les jours de la semaine (du lundi au
   * vendredi) », « Jeden Wochentag », « Todos os dias úteis », « По будним
   * дням », « 每个工作日 »).
   */
  workdays: string[];
  /**
   * Repetitions whose common meaning is unsettled (« jours ouvrables » and
   * « werktags » include Saturday by law): never read, and no other rule may
   * read a part of them either. The words stay in the title.
   */
  ambiguousRepeat: string[];
  /** A weekday range, « du lundi au vendredi »: its opening and joining words. */
  weekdayRangeOpen: string[];
  weekdayRangeJoin: string[];
  /** Weekday spellings that only occur inside a range (Russian genitive « с понедельника »). */
  rangeWeekdays: Array<[string, number]>;
  /** « le premier mardi du mois »: the ordinals (-1 = the last), what may lead them, and « of the month ». */
  ordinals: Array<[string, number]>;
  ordinalLead: string[];
  /** After the weekday; before the ordinal in Chinese (« 每月第一个周二 »). */
  ofMonth: string[];
  /** « tous les lundis ET jeudis »: what joins weekdays in a list, and an article that may follow it. */
  listJoin: string[];
  listArticles: string[];
  /** Before a weekday name: « tous les » + lundis, « every » + monday. */
  everyWeekday: string[];
  /** Extra weekday spellings `Intl` does not give (plurals, Russian accusative), 0 = Sunday. */
  weekdayExtra: Array<[string, number]>;
  /** Morning / afternoon markers that turn « 3 » into 3:00 or 15:00 (Chinese). */
  am: string[];
  pm: string[];
  /** Words a time may end with: « 14 uhr », « 15 点 ». */
  hourSuffix: string[];
}

export const QUICK_VOCAB: Record<string, QuickVocab> = {
  fr: {
    relative: [["apres-demain", 2], ["apres demain", 2], ["aujourd'hui", 0], ['aujourdhui', 0], ['demain', 1], ["ce soir", 0]],
    preps: ['a', 'le', 'ce', 'pour', 'des'],
    rangeJoin: ['a', '-', 'jusqu\'a'],
    rangeOpen: ['de', 'entre'],
    durationWords: ['pendant', 'pour'],
    hourWords: ['h', 'heure', 'heures'],
    minuteWords: ['min', 'mn', 'minute', 'minutes'],
    noon: ['midi'], midnight: ['minuit'],
    daily: ['tous les jours', 'chaque jour', 'quotidien'],
    weekly: ['toutes les semaines', 'chaque semaine', 'hebdomadaire'],
    monthly: ['tous les mois', 'chaque mois', 'mensuel'],
    yearly: ['tous les ans', 'chaque annee', 'chaque an', 'annuel'],
    everyNWeeks: ['toutes les N semaines'],
    everyOtherWeek: ['une semaine sur deux'],
    everyNDays: ['tous les N jours'],
    everyOtherDay: ['un jour sur deux'],
    numbers: [['deux', 2], ['trois', 3], ['quatre', 4], ['cinq', 5], ['six', 6], ['huit', 8], ['quinze', 15]],
    daysAsWeeks: [[8, 1], [15, 2]],
    workdays: ['tous les jours de la semaine', 'chaque jour de la semaine', 'tous les jours ouvres', 'les jours ouvres', 'chaque jour ouvre', 'en semaine'],
    ambiguousRepeat: ['tous les jours ouvrables', 'les jours ouvrables', 'jours ouvrables'],
    weekdayRangeOpen: ['du', 'de'],
    weekdayRangeJoin: ["jusqu'au", 'au', 'a'],
    rangeWeekdays: [],
    ordinals: [
      ['premier', 1], ['premiere', 1], ['premiers', 1], ['premieres', 1], ['1er', 1], ['1re', 1],
      ['deuxieme', 2], ['deuxiemes', 2], ['second', 2], ['seconde', 2], ['2e', 2], ['2eme', 2],
      ['troisieme', 3], ['troisiemes', 3], ['3e', 3], ['3eme', 3],
      ['quatrieme', 4], ['quatriemes', 4], ['4e', 4], ['4eme', 4],
      ['dernier', -1], ['derniere', -1], ['derniers', -1], ['dernieres', -1],
    ],
    ordinalLead: ['tous les', 'chaque', 'le', 'les'],
    ofMonth: ['de chaque mois', 'de tous les mois', 'du mois'],
    listJoin: ['et'],
    listArticles: ['le', 'les'],
    everyWeekday: ['tous les', 'chaque'],
    weekdayExtra: [['dimanches', 0], ['lundis', 1], ['mardis', 2], ['mercredis', 3], ['jeudis', 4], ['vendredis', 5], ['samedis', 6]],
    am: [], pm: [], hourSuffix: [],
  },
  en: {
    relative: [['day after tomorrow', 2], ['today', 0], ['tonight', 0], ['tomorrow', 1], ['tmrw', 1]],
    preps: ['at', 'on', 'by', 'this'],
    rangeJoin: ['to', '-', 'until', 'till'],
    rangeOpen: ['from', 'between'],
    durationWords: ['for'],
    hourWords: ['h', 'hr', 'hrs', 'hour', 'hours'],
    minuteWords: ['min', 'mins', 'minute', 'minutes'],
    noon: ['noon', 'midday'], midnight: ['midnight'],
    daily: ['every day', 'daily'],
    weekly: ['every week', 'weekly'],
    monthly: ['every month', 'monthly'],
    yearly: ['every year', 'yearly', 'annually'],
    everyNWeeks: ['every N weeks'],
    everyOtherWeek: ['every other week', 'every second week', 'biweekly', 'every fortnight', 'fortnightly'],
    everyNDays: ['every N days'],
    everyOtherDay: ['every other day', 'every second day'],
    numbers: [['two', 2], ['three', 3], ['four', 4], ['five', 5], ['six', 6]],
    daysAsWeeks: [],
    workdays: ['every weekday', 'on weekdays', 'weekdays', 'every workday', 'every working day', 'every business day', 'on workdays', 'workdays', 'working days', 'business days'],
    ambiguousRepeat: [],
    weekdayRangeOpen: ['from'],
    weekdayRangeJoin: ['through', 'thru', 'until', 'till', 'to'],
    rangeWeekdays: [],
    ordinals: [['first', 1], ['1st', 1], ['second', 2], ['2nd', 2], ['third', 3], ['3rd', 3], ['fourth', 4], ['4th', 4], ['last', -1]],
    ordinalLead: ['on every', 'on the', 'every', 'each', 'the'],
    ofMonth: ['of the month', 'of each month', 'of every month', 'each month', 'every month'],
    listJoin: ['and'],
    listArticles: ['on'],
    everyWeekday: ['every'],
    weekdayExtra: [['sundays', 0], ['mondays', 1], ['tuesdays', 2], ['wednesdays', 3], ['thursdays', 4], ['fridays', 5], ['saturdays', 6]],
    am: [], pm: [], hourSuffix: [],
  },
  es: {
    relative: [['pasado manana', 2], ['hoy', 0], ['esta noche', 0], ['manana', 1]],
    preps: ['a las', 'a la', 'el', 'para', 'a'],
    rangeJoin: ['a', '-', 'hasta'],
    rangeOpen: ['de', 'desde', 'entre'],
    durationWords: ['durante'],
    hourWords: ['h', 'hora', 'horas'],
    minuteWords: ['min', 'minuto', 'minutos'],
    noon: ['mediodia'], midnight: ['medianoche'],
    daily: ['todos los dias', 'cada dia', 'diario'],
    weekly: ['todas las semanas', 'cada semana', 'semanal'],
    monthly: ['todos los meses', 'cada mes', 'mensual'],
    yearly: ['todos los anos', 'cada ano', 'anual'],
    everyNWeeks: ['cada N semanas'],
    everyOtherWeek: ['una semana si y otra no', 'semana por medio'],
    everyNDays: ['cada N dias'],
    everyOtherDay: ['dia por medio', 'un dia si y otro no'],
    numbers: [['dos', 2], ['tres', 3], ['cuatro', 4], ['cinco', 5], ['seis', 6], ['ocho', 8], ['quince', 15]],
    daysAsWeeks: [[8, 1], [15, 2]],
    workdays: ['todos los dias laborables', 'cada dia laborable', 'los dias laborables', 'dias laborables', 'todos los dias habiles', 'dias habiles', 'entre semana'],
    ambiguousRepeat: [],
    weekdayRangeOpen: ['desde', 'de'],
    weekdayRangeJoin: ['hasta', 'a'],
    rangeWeekdays: [],
    ordinals: [
      ['primer', 1], ['primero', 1], ['primera', 1], ['1er', 1], ['segundo', 2], ['segunda', 2],
      ['tercer', 3], ['tercero', 3], ['tercera', 3], ['cuarto', 4], ['cuarta', 4], ['ultimo', -1], ['ultima', -1],
    ],
    ordinalLead: ['todos los', 'cada', 'el', 'los'],
    ofMonth: ['de cada mes', 'de todos los meses', 'del mes', 'cada mes'],
    listJoin: ['y', 'e'],
    listArticles: ['los', 'el'],
    // « los lunes » is every Monday (« el lunes » is one).
    everyWeekday: ['todos los', 'cada', 'los'],
    weekdayExtra: [['sabados', 6], ['domingos', 0]],
    am: [], pm: [], hourSuffix: [],
  },
  de: {
    relative: [['ubermorgen', 2], ['heute', 0], ['heute abend', 0], ['morgen', 1]],
    preps: ['um', 'am', 'ab', 'fur'],
    rangeJoin: ['bis', '-'],
    rangeOpen: ['von', 'zwischen'],
    durationWords: ['fur'],
    hourWords: ['h', 'std', 'stunde', 'stunden'],
    minuteWords: ['min', 'minute', 'minuten'],
    noon: ['mittag'], midnight: ['mitternacht'],
    daily: ['jeden tag', 'taglich'],
    weekly: ['jede woche', 'wochentlich'],
    monthly: ['jeden monat', 'monatlich'],
    yearly: ['jedes jahr', 'jahrlich'],
    everyNWeeks: ['alle N wochen'],
    everyOtherWeek: ['jede zweite woche', 'alle vierzehn tage', 'vierzehntagig', 'vierzehntaglich'],
    everyNDays: ['alle N tage'],
    everyOtherDay: ['jeden zweiten tag'],
    numbers: [['zwei', 2], ['drei', 3], ['vier', 4], ['funf', 5], ['sechs', 6]],
    daysAsWeeks: [],
    workdays: ['jeden wochentag', 'an wochentagen', 'wochentags', 'jeden arbeitstag', 'an arbeitstagen', 'arbeitstags'],
    ambiguousRepeat: ['jeden werktag', 'an werktagen', 'werktags'],
    weekdayRangeOpen: ['von'],
    weekdayRangeJoin: ['bis'],
    rangeWeekdays: [],
    ordinals: [
      ['erste', 1], ['ersten', 1], ['erster', 1], ['zweite', 2], ['zweiten', 2], ['dritte', 3], ['dritten', 3],
      ['vierte', 4], ['vierten', 4], ['letzte', -1], ['letzten', -1],
    ],
    ordinalLead: ['an jedem', 'jeden', 'jedem', 'am'],
    ofMonth: ['eines jeden monats', 'jedes monats', 'des monats', 'im monat', 'jeden monat'],
    listJoin: ['und'],
    listArticles: ['am'],
    everyWeekday: ['jeden'],
    weekdayExtra: [['sonntags', 0], ['montags', 1], ['dienstags', 2], ['mittwochs', 3], ['donnerstags', 4], ['freitags', 5], ['samstags', 6]],
    am: [], pm: [], hourSuffix: ['uhr'],
  },
  pt: {
    relative: [['depois de amanha', 2], ['hoje', 0], ['hoje a noite', 0], ['amanha', 1]],
    preps: ['as', 'a', 'na', 'no', 'para'],
    rangeJoin: ['as', 'a', '-', 'ate'],
    rangeOpen: ['das', 'de', 'entre'],
    durationWords: ['durante', 'por'],
    hourWords: ['h', 'hora', 'horas'],
    minuteWords: ['min', 'minuto', 'minutos'],
    noon: ['meio-dia', 'meio dia'], midnight: ['meia-noite', 'meia noite'],
    daily: ['todos os dias', 'todo dia', 'diariamente'],
    weekly: ['todas as semanas', 'toda semana', 'semanalmente'],
    monthly: ['todos os meses', 'todo mes', 'mensalmente'],
    yearly: ['todos os anos', 'todo ano', 'anualmente'],
    everyNWeeks: ['a cada N semanas', 'cada N semanas'],
    everyOtherWeek: ['semana sim semana nao', 'semana sim, semana nao', 'quinzenalmente'],
    everyNDays: ['a cada N dias', 'cada N dias', 'de N em N dias'],
    everyOtherDay: ['dia sim dia nao', 'dia sim, dia nao'],
    numbers: [['dois', 2], ['duas', 2], ['tres', 3], ['quatro', 4], ['cinco', 5], ['seis', 6], ['oito', 8], ['quinze', 15]],
    daysAsWeeks: [[8, 1], [15, 2]],
    workdays: ['todos os dias uteis', 'nos dias uteis', 'todo dia util', 'dias uteis', 'durante a semana'],
    ambiguousRepeat: [],
    weekdayRangeOpen: ['de', 'da'],
    weekdayRangeJoin: ['ate', 'a'],
    rangeWeekdays: [],
    // 🪤 « segunda » and « quarta » are weekdays AND ordinals: the ordinal is read before the weekday, never the other way.
    ordinals: [
      ['primeira', 1], ['primeiro', 1], ['segunda', 2], ['segundo', 2], ['terceira', 3], ['terceiro', 3],
      ['quarta', 4], ['quarto', 4], ['ultima', -1], ['ultimo', -1],
    ],
    ordinalLead: ['todas as', 'todos os', 'a cada', 'cada', 'toda', 'todo', 'na', 'no'],
    ofMonth: ['de cada mes', 'de todo mes', 'do mes', 'todo mes'],
    listJoin: ['e'],
    listArticles: ['aos', 'as', 'a', 'o'],
    // « às segundas », « aos sábados »: the plural with its article is every one.
    everyWeekday: ['todas as', 'todos os', 'toda', 'todo', 'aos', 'as'],
    weekdayExtra: [['segunda', 1], ['segundas', 1], ['terca', 2], ['tercas', 2], ['quarta', 3], ['quartas', 3], ['quinta', 4], ['quintas', 4], ['sexta', 5], ['sextas', 5], ['sabados', 6], ['domingos', 0]],
    am: [], pm: [], hourSuffix: [],
  },
  ru: {
    relative: [['послезавтра', 2], ['сегодня', 0], ['вечером', 0], ['завтра', 1]],
    preps: ['в', 'во', 'на'],
    rangeJoin: ['до', '-'],
    rangeOpen: ['с', 'со'],
    durationWords: ['на'],
    hourWords: ['ч', 'час', 'часа', 'часов'],
    minuteWords: ['мин', 'минут', 'минуты', 'минуту'],
    noon: ['полдень'], midnight: ['полночь'],
    daily: ['каждый день', 'ежедневно'],
    weekly: ['каждую неделю', 'еженедельно'],
    monthly: ['каждый месяц', 'ежемесячно'],
    yearly: ['каждый год', 'ежегодно'],
    everyNWeeks: ['каждые N недели', 'каждые N недель'],
    everyOtherWeek: ['через неделю'],
    everyNDays: ['каждые N дня', 'каждые N дней'],
    everyOtherDay: ['через день'],
    numbers: [['два', 2], ['две', 2], ['три', 3], ['четыре', 4], ['пять', 5], ['шесть', 6]],
    daysAsWeeks: [],
    workdays: ['каждый будний день', 'по будним дням', 'по рабочим дням', 'в рабочие дни', 'по будням', 'в будни'],
    ambiguousRepeat: [],
    weekdayRangeOpen: ['со', 'с'],
    weekdayRangeJoin: ['по', 'до'],
    rangeWeekdays: [['понедельника', 1], ['вторника', 2], ['среды', 3], ['четверга', 4], ['пятницы', 5], ['субботы', 6], ['воскресенья', 0]],
    ordinals: [
      ['первый', 1], ['первую', 1], ['первое', 1], ['первая', 1], ['второй', 2], ['вторую', 2], ['второе', 2],
      ['третий', 3], ['третью', 3], ['третье', 3], ['четвертый', 4], ['четвертую', 4], ['четвертое', 4],
      ['четвёртый', 4], ['четвёртую', 4], ['четвёртое', 4], ['последний', -1], ['последнюю', -1], ['последнее', -1],
    ],
    ordinalLead: ['каждый', 'каждую', 'каждое', 'во', 'в'],
    ofMonth: ['каждого месяца', 'месяца'],
    listJoin: ['и'],
    listArticles: ['по', 'во', 'в'],
    everyWeekday: ['каждый', 'каждую', 'каждое', 'по'],
    weekdayExtra: [['среду', 3], ['пятницу', 5], ['субботу', 6], ['понедельникам', 1], ['вторникам', 2], ['средам', 3], ['четвергам', 4], ['пятницам', 5], ['субботам', 6], ['воскресеньям', 0]],
    am: [], pm: [], hourSuffix: [],
  },
  zh: {
    relative: [['后天', 2], ['今天', 0], ['今晚', 0], ['明天', 1]],
    preps: ['在'],
    rangeJoin: ['到', '至', '-'],
    rangeOpen: ['从'],
    durationWords: ['持续'],
    hourWords: ['小时', '个小时'],
    minuteWords: ['分钟'],
    noon: ['中午'], midnight: ['午夜'],
    daily: ['每天', '每日'],
    weekly: ['每周', '每星期'],
    monthly: ['每月', '每个月'],
    yearly: ['每年'],
    everyNWeeks: ['每N周', '每N个星期'],
    everyOtherWeek: ['每隔一周', '隔周'],
    everyNDays: ['每N天', '每N日'],
    everyOtherDay: ['每隔一天', '隔天'],
    numbers: [['两', 2], ['二', 2], ['三', 3], ['四', 4], ['五', 5], ['六', 6]],
    daysAsWeeks: [],
    workdays: ['每个工作日', '每工作日', '工作日'],
    ambiguousRepeat: [],
    weekdayRangeOpen: ['从'],
    weekdayRangeJoin: ['到', '至'],
    rangeWeekdays: [],
    ordinals: [
      ['第一个', 1], ['第1个', 1], ['第二个', 2], ['第2个', 2], ['第三个', 3], ['第3个', 3],
      ['第四个', 4], ['第4个', 4], ['最后一个', -1],
    ],
    ordinalLead: [],
    // Chinese says the month FIRST: « 每月第一个周二 ».
    ofMonth: ['每个月', '每月'],
    listJoin: ['和', '、', '及', '与', '跟'],
    listArticles: [],
    everyWeekday: ['每'],
    weekdayExtra: [
      ['周日', 0], ['周一', 1], ['周二', 2], ['周三', 3], ['周四', 4], ['周五', 5], ['周六', 6],
      ['星期天', 0], ['星期日', 0], ['星期一', 1], ['星期二', 2], ['星期三', 3], ['星期四', 4], ['星期五', 5], ['星期六', 6],
    ],
    am: ['上午', '早上'], pm: ['下午', '晚上'], hourSuffix: ['点', '時', '时'],
  },
};
