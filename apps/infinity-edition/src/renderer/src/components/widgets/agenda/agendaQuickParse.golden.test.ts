// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * Characterization of parseQuickEntry: every sentence of the corpus, read at
 * four moments with three option sets, must give exactly what the parser gave
 * on 2026-12-10 (agendaQuickParse.golden.json), before its body was split into
 * named steps. A change of behaviour fails here; a deliberate one regenerates
 * the file with MNEMO_WRITE_GOLDEN=1 and says why in its commit.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parseQuickEntry, type QuickParseOptions } from './agendaQuickParse';

const CORPUS: Array<[string, string]> = [
  // The sentences the unit tests read.
  ['Call at 3.30', 'en'], ['Club el primer martes de cada mes', 'es'], ['Club jeden ersten Dienstag im Monat', 'de'],
  ['Club le dernier vendredi du mois', 'fr'], ['Club le premier mardi du mois', 'fr'], ['Club the last friday of every month', 'en'],
  ['Clube toda primeira terça do mês', 'pt'], ['Dîner 7.12', 'fr'], ['Ioga às segundas e quintas', 'pt'], ['Lunch 12.15', 'en'],
  ['Meeting every fortnight', 'en'], ['Meeting every two weeks', 'en'], ['Reunião de quinze em quinze dias', 'pt'],
  ['Reunión cada quince días', 'es'], ['Réunion tous les 15 jours', 'fr'], ['Réunion tous les huit jours', 'fr'],
  ['Réunion tous les quinze jours', 'fr'], ['Réunion toutes les deux semaines', 'fr'], ['Standup en semaine', 'fr'],
  ['Standup every monday to friday', 'en'], ['Standup every weekday at 9am', 'en'], ['Standup jeden Wochentag', 'de'],
  ['Standup todos los días laborables', 'es'], ['Standup todos os dias úteis', 'pt'], ['Standup tous les jours de la semaine', 'fr'],
  ['Standup tous les jours du lundi au vendredi', 'fr'], ['Standup tous les jours ouvrés à 9h', 'fr'], ['Treffen alle 14 Tage', 'de'],
  ['Yoga every 3 days', 'en'], ['Yoga every other day', 'en'], ['Yoga los lunes y jueves', 'es'], ['Yoga mondays and thursdays', 'en'],
  ['Yoga montags und donnerstags', 'de'], ['Yoga tous les deux jours', 'fr'], ['Yoga tous les lundis et jeudis', 'fr'],
  ['Yoga un jour sur deux', 'fr'], ['Встреча каждые две недели', 'ru'], ['Йога по понедельникам и четвергам', 'ru'],
  ['Клуб каждый первый вторник месяца', 'ru'], ['Планёрка по будням', 'ru'], ['每两周开会', 'zh'], ['每个工作日站会', 'zh'],
  ['每周一和周四瑜伽', 'zh'], ['每月第一个周二俱乐部', 'zh'], ['Acheter 3 pommes', 'fr'], ['Anniversaire Léa 3 novembre', 'fr'],
  ['Appel à 15h pendant 30 min', 'fr'], ['Arzt 23.11.', 'de'], ['Bureau tous les jours ouvrables', 'fr'], ['Call at 3pm', 'en'],
  ['Call at 9am', 'en'], ['Dentiste jeudi à 14h', 'fr'], ['Dinner 7/30 pm', 'en'], ['Dinner at 7.30 pm', 'en'],
  ['Déjeuner avec Sam demain', 'fr'], ['Jeu de société vendredi', 'fr'], ['Loyer tous les mois', 'fr'],
  ['Lunch with Sam tomorrow at noon', 'en'], ['Marché sam 10h', 'fr'], ['Médico mañana a las 16:30', 'es'], ['Rendu 31/02', 'fr'],
  ['Reunião amanhã às 10h', 'pt'], ['Réunion Mai Thai', 'fr'], ['Réunion demain de 9h30 à 11h', 'fr'], ['Réunion en semaine 42', 'fr'],
  ['Soldes 12/01', 'fr'], ['Sport tous les jours', 'fr'], ['Sport toutes les 2 semaines', 'fr'], ['Stage du lundi au vendredi', 'fr'],
  ['Standup du lundi au vendredi à 9h', 'fr'], ['Standup every other week', 'en'], ['Standup monday through friday', 'en'],
  ['Standup werktags', 'de'], ['Sun salutation yoga', 'en'], ['Trip Nov 5', 'en'], ['Vote 11/3', 'en'],
  ['Workshop next friday 2-4pm', 'en'], ['Yoga tous les mardis 18h', 'fr'], ['Zahnarzt Montag um 14.30 Uhr', 'de'],
  ['Врач 23.11', 'ru'], ['Врач завтра в 9:00', 'ru'], ['Планёрка каждый понедельник', 'ru'], ['体检 10月30日', 'zh'],
  ['例会每周一', 'zh'], ['明天下午3点开会', 'zh'], ['du lundi au vendredi', 'fr'], ['с понедельника по пятницу', 'ru'],
  ['周一到周五', 'zh'], ['Point 15h', 'fr'], ['Point 9h', 'fr'], ['Point demain 15h', 'fr'],
  // Variants around the same rules.
  ['Déjeuner à midi', 'fr'], ['Fête à minuit', 'fr'], ['Call at midnight', 'en'], ['Réunion de 14h à 15h30 demain', 'fr'],
  ['Meeting 9:30-11 tomorrow', 'en'], ['Meeting from 10am to 12pm on monday', 'en'], ['Rendez-vous 14h30 pendant 1h', 'fr'],
  ['Call for 2 hours at 4pm', 'en'], ['Treffen 9 Uhr', 'de'], ['Treffen am 3. Dezember 2027', 'de'], ['Concert 25 décembre 2026', 'fr'],
  ['Party December 31st', 'en'], ['Party 12/31/2027', 'en'], ['Rendu 01/03/27', 'fr'], ['Reunión el 5 de marzo', 'es'],
  ['Reunión el lunes que viene', 'es'], ['Встреча в пятницу в 18:00', 'ru'], ['Встреча 5 марта', 'ru'], ['下周一上午10点开会', 'zh'],
  ['后天下午2点半看医生', 'zh'], ['会议12月1日', 'zh'], ['Yoga every week', 'en'], ['Rent every month', 'en'],
  ['Birthday every year', 'en'], ['Yoga toutes les semaines', 'fr'], ['Café', 'fr'], ['   ', 'fr'], ['Hello', 'xx'],
  ['Dentiste après-demain 8h', 'fr'], ['Meeting the day after tomorrow at 8am', 'en'], ['Lun 10h réunion', 'fr'],
  ['Mon 3pm standup', 'en'], ['Lunch tuesday 12:30', 'en'], ['Arzt Dienstag 8:15', 'de'], ['Médico jueves 9h', 'es'],
  ['Médico quinta-feira 9h', 'pt'], ['Rendez-vous vendredi prochain 17h', 'fr'], ['Course le dimanche', 'fr'],
  // Two rules that could both read the words: the order of the steps decides which one does.
  ['Standup en semaine du lundi au jeudi', 'fr'], ['Sport tous les jours du mardi au jeudi', 'fr'],
  ['Standup every weekday monday to thursday', 'en'], ['Treffen jeden Wochentag von Montag bis Donnerstag', 'de'],
  ['Yoga tous les jours en semaine', 'fr'], ['Yoga toutes les deux semaines le lundi et jeudi', 'fr'],
  ['Sport every other day every monday', 'en'], ['每两周周一和周四开会', 'zh'], ['Club le premier mardi du mois tous les mois', 'fr'],
  ['Club every month on the first tuesday of the month', 'en'], ['Réunion demain jeudi 15h', 'fr'], ['Meeting tomorrow friday 9am', 'en'],
  ['Dentiste jeudi 23/10', 'fr'], ['Arzt Dienstag 23.11. 14.30 Uhr', 'de'], ['Réunion 23/10 de 9h à 11h pendant 30 min', 'fr'],
  ['Meeting tomorrow 2-4pm for 1 hour', 'en'], ['Meeting 3pm tomorrow at noon', 'en'], ['周一10月30日下午3点到5点开会', 'zh'],
];

const MOMENTS: Array<[string, number]> = [
  ['thu-morning', new Date(2026, 9, 23, 10, 0).getTime()],
  ['thu-late', new Date(2026, 9, 23, 23, 30).getTime()],
  ['dec-31', new Date(2026, 11, 31, 16, 0).getTime()],
  ['sunday', new Date(2026, 10, 1, 8, 0).getTime()],
];

const OPTIONS: Array<[string, QuickParseOptions]> = [
  ['plain', {}],
  ['repeat', { asRepeat: true }],
  ['region-us', { regionHint: 'en-US' }],
];

const GOLDEN = path.join(__dirname, 'agendaQuickParse.golden.json');

function runCorpus(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [text, lang] of CORPUS) {
    for (const [moment, now] of MOMENTS) {
      for (const [optName, opts] of OPTIONS) {
        out[`${lang} | ${text} | ${moment} | ${optName}`] = parseQuickEntry(text, lang, now, opts);
      }
    }
  }
  return out;
}

describe('parseQuickEntry characterization', () => {
  it('reads the whole corpus exactly as it did when the golden file was written', () => {
    const actual = runCorpus();
    if (process.env.MNEMO_WRITE_GOLDEN === '1') {
      fs.writeFileSync(GOLDEN, `${JSON.stringify(actual, null, 1)}\n`);
    }
    const expected = JSON.parse(fs.readFileSync(GOLDEN, 'utf8')) as Record<string, unknown>;
    expect(Object.keys(actual).length).toBe(Object.keys(expected).length);
    expect(JSON.parse(JSON.stringify(actual))).toEqual(expected);
  });
});
