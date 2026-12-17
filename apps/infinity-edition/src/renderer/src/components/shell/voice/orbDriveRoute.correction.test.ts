// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * orbDriveRoute — the gestures done just before, and the short correction that
 * becomes a move of the appointment just written (doc 168 §12.7). Field
 * 2026-10-25 19:03: « rajoute un rendez-vous pour 10h » was written, and « Non,
 * je t'ai dit pour vendredi » ten seconds later went to the chat.
 */
import { afterEach, describe, it, expect } from 'vitest';
import { correctionOf, driveCandidate, forgetRecentGestures, noteRecentGestures, recentDayKey, recentGestures, recentWrites, RECENT_GESTURE_MAX, RECENT_GESTURE_MS } from './orbDriveRoute';
import { AGENDA_CARTRIDGE_ID } from '../../../../../shared/plugins/builtinAppsAgentActions';
import { dayKeyOf } from '../../canvas/builtinApps/voiceDate';

const AGENDA = AGENDA_CARTRIDGE_ID;
// Thursday 29 October 2026, 10:00 local, as the Agenda reports an appointment's start.
const START = new Date(2026, 9, 29, 10, 0).toISOString();
const added = (title: string, start = START, args: Record<string, unknown> = { title, time: '10h' }) =>
  ({ cartridgeId: AGENDA, action: 'add', ok: true, ms: 5, args, out: { title, start, allDay: false } });
const shown = (dayKey: string, day = 'jeudi') => ({ cartridgeId: AGENDA, action: 'showDay', ok: true, ms: 5, args: { day }, out: { day: dayKey } });
const ask = (text: string) => ({ kind: 'ask' as const, text });

afterEach(() => forgetRecentGestures());

describe('the gestures done just before (doc 168 §12.7)', () => {
  it('a step that ran on the Agenda and reported something is retained, with what it ran with and what it wrote', () => {
    noteRecentGestures({ steps: [added('dentiste')] }, 1000);
    expect(recentGestures(1000)).toEqual([{ appId: AGENDA, action: 'add', args: { title: 'dentiste', time: '10h' }, out: { title: 'dentiste', start: START, allDay: false }, at: 1000 }]);
    expect(recentWrites(1000).map((g) => g.out.title)).toEqual(['dentiste']);
  });

  it('a refused step, a step with nothing reported, and another app\'s step retain nothing', () => {
    noteRecentGestures({ steps: [
      { ...added('raté'), ok: false, out: undefined },
      { cartridgeId: AGENDA, action: 'showWeek', ok: true, ms: 1 },
      { cartridgeId: '@x/other', action: 'add', ok: true, ms: 1, out: { title: 'ailleurs', start: START } },
    ] }, 1000);
    expect(recentGestures(1000)).toEqual([]);
    noteRecentGestures(undefined, 1000);
    expect(recentGestures(1000)).toEqual([]);
  });

  it('forgotten after RECENT_GESTURE_MS, kept until then', () => {
    noteRecentGestures({ steps: [added('dentiste')] }, 1000);
    expect(recentWrites(1000 + RECENT_GESTURE_MS)).toHaveLength(1);
    expect(recentWrites(1000 + RECENT_GESTURE_MS + 1)).toEqual([]);
  });

  it('the same title written again replaces the older gesture (the move that corrects an add stands for it); at most RECENT_GESTURE_MAX', () => {
    noteRecentGestures({ steps: [added('dentiste')] }, 1000);
    const moved = { cartridgeId: AGENDA, action: 'move', ok: true, ms: 5, args: { event: 'dentiste', day: 'vendredi' }, out: { title: 'dentiste', start: new Date(2026, 9, 30, 10, 0).toISOString() } };
    noteRecentGestures({ steps: [moved] }, 2000);
    expect(recentWrites(2000)).toHaveLength(1);
    expect(recentWrites(2000)[0]).toMatchObject({ action: 'move', at: 2000 });
    for (let i = 0; i < RECENT_GESTURE_MAX + 2; i++) noteRecentGestures({ steps: [added(`rdv ${i}`)] }, 3000 + i);
    expect(recentGestures(4000)).toHaveLength(RECENT_GESTURE_MAX);
    expect(recentGestures(4000).at(-1)?.out.title).toBe(`rdv ${RECENT_GESTURE_MAX + 1}`);
  });

  it('a show gesture never erases a write: the correction still finds the appointment after « ouvre mon agenda à vendredi »', () => {
    noteRecentGestures({ steps: [added('mécanicien')] }, 1000);
    noteRecentGestures({ steps: [shown('2026-10-30', 'vendredi')] }, 20_000);
    expect(recentWrites(21_000).map((g) => g.out.title)).toEqual(['mécanicien']);
  });
});

describe('the day named one turn earlier (recentDayKey)', () => {
  it('is the day of the newest gesture whose step ran with a day argument, as the app computed it', () => {
    noteRecentGestures({ steps: [shown('2026-10-29', 'jeudi')] }, 1000);
    expect(recentDayKey(1000)).toBe('2026-10-29');
    // An appointment written on a named day names that day too (from its start).
    noteRecentGestures({ steps: [added('coiffeur', new Date(2026, 9, 30, 14, 0).toISOString(), { title: 'coiffeur', day: 'vendredi', time: '14h' })] }, 2000);
    expect(recentDayKey(2000)).toBe('2026-10-30');
  });

  it('a day the app chose by its own rule (no day argument) names nothing; nothing recent names nothing', () => {
    noteRecentGestures({ steps: [added('dentiste')] }, 1000);
    expect(recentDayKey(1000)).toBeNull();
    noteRecentGestures({ steps: [shown('2026-10-29')] }, 1000);
    expect(recentDayKey(1000 + RECENT_GESTURE_MS + 1)).toBeNull();
  });

  it('rides with a sentence for the Agenda as a default for « add », never with a correction', () => {
    noteRecentGestures({ steps: [shown('2026-10-29')] });
    const c = driveCandidate('rajoute un rendez-vous pour 10h, je dois aller chez le dentiste', ask('rajoute un rendez-vous pour 10h, je dois aller chez le dentiste'));
    expect(c).toMatchObject({ appId: AGENDA, fromAsk: true, defaults: [{ cartridgeId: AGENDA, action: 'add', args: { day: '2026-10-29' } }] });
    forgetRecentGestures();
    noteRecentGestures({ steps: [added('dentiste', START, { title: 'dentiste', day: 'jeudi', time: '10h' })] });
    const fix = driveCandidate('non, je t\'ai dit pour vendredi', ask('non, je t\'ai dit pour vendredi'));
    expect(fix?.corrects?.action).toBe('add');
    expect(fix).not.toHaveProperty('defaults');
  });

  it('today never travels as a default: the app already takes today, and tomorrow once the time has passed', () => {
    const today = dayKeyOf(new Date());
    noteRecentGestures({ steps: [shown(today, 'aujourd\'hui')] });
    const c = driveCandidate('rajoute un rendez-vous pour 10h, le dentiste', ask('rajoute un rendez-vous pour 10h, le dentiste'));
    expect(c).toMatchObject({ appId: AGENDA, fromAsk: true });
    expect(c).not.toHaveProperty('defaults');
    // Another day does.
    forgetRecentGestures();
    noteRecentGestures({ steps: [shown('2031-01-07', 'mardi')] });
    expect(driveCandidate('rajoute un rendez-vous pour 10h, le dentiste', ask('rajoute un rendez-vous pour 10h, le dentiste'))?.defaults?.[0]?.args).toEqual({ day: '2031-01-07' });
  });
});

describe('a short correction becomes a move of the appointment just written (correctionOf)', () => {
  const dentiste = () => { noteRecentGestures({ steps: [added('dentiste')] }); };

  it('opens like a correction or is nothing but a day or a time, and carries a day or a time', () => {
    dentiste();
    const yes = ['Non, je t\'ai dit pour vendredi', 'plutôt à 11h', 'la semaine prochaine', 'vendredi', 'pour vendredi à 10 h', 'non, pas jeudi, vendredi', 'c\'est pour le 16', 'no, I said friday', 'rather at 3 pm', 'no, era para el viernes', 'mais je t\'ai dit demain', 'Alors que je viens de te demander de mettre le rendez-vous pour vendredi'];
    const bad: string[] = [];
    for (const s of yes) {
      const c = correctionOf(s, recentWrites());
      if (!c || c.refused || c.corrects?.wrote.title !== 'dentiste') bad.push(`${s} → ${JSON.stringify(c)}`);
    }
    expect(bad).toEqual([]);
    expect(correctionOf('Non, je t\'ai dit pour vendredi', recentWrites())).toEqual({
      text: 'Non, je t\'ai dit pour vendredi', appId: AGENDA, fromAsk: true,
      corrects: { cartridgeId: AGENDA, action: 'add', args: { title: 'dentiste', time: '10h' }, wrote: { title: 'dentiste', start: START, allDay: false }, by: ['move'] },
    });
  });

  it('stays with the chat: no day or time, a refusal of something else, a question, a clause that leaves the machine, nothing written', () => {
    dentiste();
    const no = ['non merci', 'non, raconte-moi une blague', 'non, c\'est pas ça', 'merci c\'est parfait', 'qu\'est-ce que j\'ai vendredi', 'je suis libre vendredi ?', 'non, envoie-le à Léa pour vendredi', 'il fait beau demain'];
    const bad = no.filter((s) => correctionOf(s, recentWrites()) !== null);
    expect(bad).toEqual([]);
    forgetRecentGestures();
    expect(correctionOf('Non, je t\'ai dit pour vendredi', recentWrites())).toBeNull();
  });

  it('the name in front is taken off (« Irina, non, c\'est pour vendredi »)', () => {
    dentiste();
    expect(correctionOf('Irina, non, c\'est pour vendredi', recentWrites(), 'Irina')?.corrects?.wrote.title).toBe('dentiste');
  });

  it('two appointments just written: the one the sentence names by its title; naming none is refused AMBIGUOUS, never a guess', () => {
    noteRecentGestures({ steps: [added('dentiste'), added('mécanicien', new Date(2026, 9, 29, 11, 0).toISOString(), { title: 'mécanicien', time: '11h' })] });
    expect(correctionOf('Non, je t\'ai dit pour vendredi', recentWrites())).toEqual({
      text: 'Non, je t\'ai dit pour vendredi', appId: AGENDA, fromAsk: true, refused: { code: 'AMBIGUOUS', titles: ['dentiste', 'mécanicien'] },
    });
    expect(correctionOf('non, le dentiste c\'est vendredi', recentWrites())?.corrects?.wrote.title).toBe('dentiste');
    expect(correctionOf('Alors que je viens de te demander de mettre le rendez-vous pour vendredi pour le mécanicien', recentWrites())?.corrects?.wrote.title).toBe('mécanicien');
    // « La réunion » names two: the one whose every title word is said, else refused.
    forgetRecentGestures();
    noteRecentGestures({ steps: [added('réunion équipe'), added('réunion client')] });
    expect(correctionOf('non, la réunion c\'est vendredi', recentWrites())?.refused?.code).toBe('AMBIGUOUS');
    expect(correctionOf('non, la réunion client c\'est vendredi', recentWrites())?.corrects?.wrote.title).toBe('réunion client');
  });

  it('through driveCandidate: right after a planner question, before the Agenda\'s own route; nothing written keeps the old route', () => {
    dentiste();
    expect(driveCandidate('Non, je t\'ai dit pour vendredi', ask('Non, je t\'ai dit pour vendredi'))?.corrects?.wrote.title).toBe('dentiste');
    // Said with her name: the words after it.
    expect(driveCandidate('Irina, plutôt à 11h', { kind: 'hermes', text: 'plutôt à 11h' }, 'Irina')?.corrects?.action).toBe('add');
    forgetRecentGestures();
    expect(driveCandidate('Non, je t\'ai dit pour vendredi', ask('Non, je t\'ai dit pour vendredi'))).toBeNull();
  });
});
