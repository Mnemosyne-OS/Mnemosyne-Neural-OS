// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * After a meeting (doc 153 §5): the prompt reads relative dates from the day
 * the conversation took place and keeps the speaker tracks; the answer is read
 * defensively — an appointment whose day cannot be read is refused and COUNTED.
 */
import { describe, it, expect } from 'vitest';
import {
  buildMeetingPlanPrompt, followUpStageAfter, ownerMarksFor, parseMeetingPlan, speakerLabelsOf, toAppointment, toPromise,
  transcriptForMeetingPlan, MEETING_PLAN_MAX_CHARS, MAX_APPOINTMENTS, MAX_PROMISES, type MeetingPlanDraft,
} from './meetingPlan';

describe('buildMeetingPlanPrompt', () => {
  it('names the day the conversation took place, keeps the transcript as given, and the meeting only as background', () => {
    const heldAt = new Date(2026, 9, 12, 14, 0).getTime();
    const { systemPrompt, prompt } = buildMeetingPlanPrompt({
      transcript: '[00:01] You: on se revoit mardi prochain', uiLanguage: 'fr', heldAt, meetingTitle: 'Point équipe',
    });
    expect(systemPrompt).toContain('2026-10-12 (Monday)');
    expect(systemPrompt).toMatch(/never give anyone a name/i);
    expect(prompt).toContain('[00:01] You: on se revoit mardi prochain');
    expect(prompt).toContain('background only): Point équipe');
  });
  it('the prompt says nothing of a cut that did not happen', () => {
    const { prompt } = buildMeetingPlanPrompt({ transcript: 'x', uiLanguage: 'fr', heldAt: 0 });
    expect(prompt).not.toContain('NOTE:');
  });
  it('a long transcript is cut from the FRONT: the end of a meeting is where it decides', () => {
    const long = 'a'.repeat(MEETING_PLAN_MAX_CHARS) + 'THE END';
    expect(transcriptForMeetingPlan(long).endsWith('THE END')).toBe(true);
    expect(transcriptForMeetingPlan(long)).toHaveLength(MEETING_PLAN_MAX_CHARS);
  });
});

describe('parseMeetingPlan', () => {
  it('reads tasks and appointments from one fenced answer', () => {
    const text = '```json\n' + JSON.stringify({
      suggestedList: 'Projet X',
      steps: [{ title: '', tasks: ['envoyer le devis', { text: 'relancer Paul' }] }],
      appointments: [
        { title: 'Point de suivi', start: '2026-10-20T10:00', end: '2026-10-20T11:00', allDay: false, location: 'Visio' },
        { title: 'Rendu', start: '2026-10-30', allDay: false },
        { title: 'Quand ?', start: 'mardi prochain' },
        { start: '2026-10-21T10:00' },
      ],
    }) + '\n```';
    const d = parseMeetingPlan(text);
    expect(d?.tasks.suggestedList).toBe('Projet X');
    expect(d?.tasks.steps[0]?.tasks).toEqual(['envoyer le devis', 'relancer Paul']);
    expect(d?.appointments).toHaveLength(2);
    expect(d?.appointments[0]).toEqual({
      title: 'Point de suivi', startAt: new Date(2026, 9, 20, 10, 0).getTime(),
      endAt: new Date(2026, 9, 20, 11, 0).getTime(), allDay: false, location: 'Visio',
    });
    // A date without a time is a whole day, whatever the model said.
    expect(d?.appointments[1]).toMatchObject({ title: 'Rendu', startAt: new Date(2026, 9, 30).getTime(), allDay: true });
    expect(d?.refused).toBe(2);
  });

  it('« nothing decided » is an empty draft, not a failure; prose is a failure', () => {
    expect(parseMeetingPlan('{"suggestedList":"","steps":[],"appointments":[]}')).toEqual({
      tasks: { suggestedList: null, steps: [] }, appointments: [], refused: 0,
      promises: [], refusedPromises: 0, unreadDue: 0, overflowPromises: 0, overflowAppointments: 0,
    });
    expect(parseMeetingPlan('Je ne sais pas.')).toBeNull();
    expect(parseMeetingPlan('{"hello":"world"}')).toBeNull();
  });

  it('an end before the start is dropped, the appointment kept', () => {
    expect(toAppointment({ title: 'x', start: '2026-10-20T10:00', end: '2026-10-20T09:00' })).toEqual({
      title: 'x', startAt: new Date(2026, 9, 20, 10, 0).getTime(), allDay: false,
    });
  });
});

describe('promises (doc 154 lot 2)', () => {
  const labels = ['Toi', 'Eux', 'Audio'];

  it('the prompt names the owner by track and by enrolled voice, and forbids a made-up deadline', () => {
    const { systemPrompt } = buildMeetingPlanPrompt({ transcript: 'x', uiLanguage: 'fr', heldAt: 0, owner: { track: 'Toi', voice: 'ta voix enrôlée' } });
    expect(systemPrompt).toContain('begins with "Toi"');
    expect(systemPrompt).toContain('carries "(ta voix enrôlée)"');
    expect(systemPrompt).toMatch(/Never invent a deadline/);
    expect(systemPrompt).toMatch(/name ONLY if it was spoken/);
  });

  it('without an owner, the prompt asks for no promise at all', () => {
    const { systemPrompt } = buildMeetingPlanPrompt({ transcript: 'x', uiLanguage: 'fr', heldAt: 0 });
    expect(systemPrompt).toContain('give "promises": []');
  });

  it('reads both ways, keeps a promise with no deadline WITHOUT one, and counts the refused', () => {
    const d = parseMeetingPlan(JSON.stringify({
      promises: [
        { direction: 'mine', person: 'Léa', what: 'envoyer le devis', due: '2026-10-16T18:00' },
        { direction: 'theirs', person: null, what: 'le contrat signé', due: null },
        { direction: 'both', person: 'Marc', what: 'x' },
        { direction: 'mine', person: 'Marc', what: '   ' },
      ],
    }), labels);
    expect(d?.promises).toEqual([
      { direction: 'mine', person: 'Léa', what: 'envoyer le devis', dueAt: new Date(2026, 9, 16, 18, 0).getTime() },
      { direction: 'theirs', what: 'le contrat signé' },
    ]);
    expect(d?.refusedPromises).toBe(2);
    expect(d?.unreadDue).toBe(0);
  });

  it('a track label is nobody: « Eux » is never filed as a name', () => {
    expect(toPromise({ direction: 'theirs', person: ' eux ', what: 'le devis' }, labels)?.draft).toEqual({ direction: 'theirs', what: 'le devis' });
  });

  it('a deadline that was SAID but cannot be read is counted, never silently « none »', () => {
    const p = toPromise({ direction: 'mine', what: 'rappeler', due: 'quand on pourra' }, labels);
    expect(p?.draft.dueAt).toBeUndefined();
    expect(p?.dueUnread).toBe(true);
    expect(toPromise({ direction: 'mine', what: 'rappeler', due: '' }, labels)?.dueUnread).toBe(false);
  });

  it('an answer with only promises is still a plan', () => {
    expect(parseMeetingPlan('{"promises":[]}')?.promises).toEqual([]);
  });
});

describe('followUpStageAfter', () => {
  const draft = (over: Partial<MeetingPlanDraft>): MeetingPlanDraft => ({
    tasks: { suggestedList: null, steps: [] }, appointments: [], refused: 0, promises: [], refusedPromises: 0, unreadDue: 0,
    overflowPromises: 0, overflowAppointments: 0, ...over,
  });
  it('opens tasks, then promises, then appointments, skipping the empty ones', () => {
    const full = draft({ tasks: { suggestedList: null, steps: [{ title: '', tasks: ['a'] }] }, promises: [{ direction: 'mine', what: 'b' }], refused: 1 });
    expect(followUpStageAfter('idle', full)).toBe('tasks');
    expect(followUpStageAfter('tasks', full)).toBe('promises');
    expect(followUpStageAfter('promises', full)).toBe('appointments');
    expect(followUpStageAfter('appointments', full)).toBe('idle');
    expect(followUpStageAfter('idle', draft({ refusedPromises: 1 }))).toBe('promises');
    expect(followUpStageAfter('tasks', draft({}))).toBe('idle');
  });

  it('🚨 skips the dialogs already filed from the same analysis (doc 112 §17.3)', () => {
    const full = draft({ tasks: { suggestedList: null, steps: [{ title: '', tasks: ['a'] }] }, promises: [{ direction: 'mine', what: 'b' }], refused: 1 });
    expect(followUpStageAfter('idle', full, new Set(['tasks']))).toBe('promises');
    expect(followUpStageAfter('idle', full, new Set(['tasks', 'promises']))).toBe('appointments');
    expect(followUpStageAfter('idle', full, new Set(['tasks', 'promises', 'appointments']))).toBe('idle');
    expect(followUpStageAfter('tasks', full, new Set(['promises']))).toBe('appointments');
  });
});

describe('lot 2 corrections (verification pass)', () => {
  const labels = { me: 'Toi', them: 'Eux', solo: 'Audio' };
  const voices = { owner: 'ta voix enrôlée', other: 'une autre voix' };

  it('a deadline said as a DAY is that day, flagged; a time stays a time', () => {
    expect(toPromise({ direction: 'mine', what: 'devis', due: '2026-10-16' })?.draft).toEqual({
      direction: 'mine', what: 'devis', dueAt: new Date(2026, 9, 16).getTime(), allDay: true,
    });
    expect(toPromise({ direction: 'mine', what: 'devis', due: '2026-10-16T18:00' })?.draft.allDay).toBeUndefined();
  });

  it('past the cap, promises and appointments are COUNTED, never dropped in silence', () => {
    const promises = Array.from({ length: MAX_PROMISES + 5 }, (_, i) => ({ direction: 'mine', what: `p${i}`, due: null }));
    const appointments = Array.from({ length: MAX_APPOINTMENTS + 3 }, (_, i) => ({ title: `a${i}`, start: '2026-10-20T10:00' }));
    const d = parseMeetingPlan(JSON.stringify({ promises, appointments }));
    expect(d?.promises).toHaveLength(MAX_PROMISES);
    expect(d?.overflowPromises).toBe(5);
    expect(d?.refusedPromises).toBe(0);
    expect(d?.overflowAppointments).toBe(3);
    expect(followUpStageAfter('tasks', { ...d!, promises: [], appointments: [] })).toBe('promises');
  });

  it('the voice verdicts are labels too: never filed as a name', () => {
    const all = speakerLabelsOf(labels, voices);
    expect(toPromise({ direction: 'theirs', person: 'une autre voix', what: 'x' }, all)?.draft.person).toBeUndefined();
    expect(toPromise({ direction: 'theirs', person: 'Eux (une autre voix)', what: 'x' }, all)?.draft.person).toBeUndefined();
    expect(toPromise({ direction: 'mine', person: 'Ta voix enrôlée', what: 'x' }, all)?.draft.person).toBeUndefined();
    expect(toPromise({ direction: 'mine', person: 'Léa', what: 'x' }, all)?.draft.person).toBe('Léa');
    expect(speakerLabelsOf(labels)).toEqual(['Toi', 'Eux', 'Audio']);
  });

  it('no line of the owner = no owner, so the prompt asks for no promise', () => {
    expect(ownerMarksFor([{ track: 'solo' }, { track: 'solo', speaker: 'near' }], labels, voices)).toBeUndefined();
    expect(ownerMarksFor([{ track: 'solo', speaker: 'owner' }], labels)).toBeUndefined();
    expect(ownerMarksFor([{ track: 'solo', speaker: 'owner' }], labels, voices)).toEqual({ track: 'Toi', voice: 'ta voix enrôlée' });
    expect(ownerMarksFor([{ track: 'me' }, { track: 'them' }], labels, voices)).toEqual({ track: 'Toi' });
  });
});
