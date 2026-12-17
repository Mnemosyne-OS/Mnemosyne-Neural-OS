// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * followUpStore.test — the kept analysis comes back whole or not at all, and
 * says what was filed and where (doc 112 §17.3).
 */
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import {
  filedParts, filedPlace, followUpKey, parseFollowUp, readFollowUp, saveFollowUp, type KeptFollowUp,
} from './followUpStore';
import type { MeetingPlanDraft } from './meetingPlan';

const PLAN: MeetingPlanDraft = {
  tasks: { suggestedList: 'Pro', steps: [{ title: 'Devis', tasks: ['envoyer le devis'] }] },
  appointments: [{ title: 'Suivi', startAt: Date.UTC(2026, 10, 20, 9), allDay: false }],
  promises: [{ direction: 'mine', person: 'Léa', what: 'rappeler jeudi', dueAt: Date.UTC(2026, 10, 12), allDay: true }],
  refused: 0, refusedPromises: 1, overflowPromises: 0, overflowAppointments: 0, unreadDue: 0,
};
const KEPT: KeptFollowUp = { draft: PLAN, at: Date.UTC(2026, 10, 10, 14), cut: false, filed: {} };

beforeEach(() => { window.localStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); });

describe('followUpStore', () => {
  it('keeps an analysis per recording and gives it back whole', () => {
    expect(saveFollowUp('r1', KEPT)).toBe(true);
    expect(readFollowUp('r1')).toEqual(KEPT);
    expect(readFollowUp('r2')).toBeNull();
  });

  it('keeps what was filed, and where', () => {
    const filed = { tasks: { at: 5, count: 2, listKey: 'pro', list: 'Pro' }, appointments: { at: 6, count: 1 } };
    saveFollowUp('r1', { ...KEPT, filed });
    expect(readFollowUp('r1')?.filed).toEqual(filed);
  });

  it.each([
    ['nothing', null],
    ['not JSON', '{not json'],
    ['an array', '[]'],
    ['no draft', JSON.stringify({ at: 1 })],
    ['no date', JSON.stringify({ draft: PLAN })],
    ['steps that are not a list', JSON.stringify({ draft: { ...PLAN, tasks: { suggestedList: null, steps: 'x' } }, at: 1 })],
    ['a task that is not text', JSON.stringify({ draft: { ...PLAN, tasks: { suggestedList: null, steps: [{ title: '', tasks: [3] }] } }, at: 1 })],
    ['an appointment with a date in words', JSON.stringify({ draft: { ...PLAN, appointments: [{ title: 'x', startAt: 'mardi', allDay: false }] }, at: 1 })],
    ['a promise with no direction', JSON.stringify({ draft: { ...PLAN, promises: [{ direction: 'ours', what: 'x' }] }, at: 1 })],
    ['a missing count', JSON.stringify({ draft: { ...PLAN, unreadDue: undefined }, at: 1 })],
  ])('🎭 %s is no analysis at all, never half a plan', (_name, raw) => {
    expect(parseFollowUp(raw as string | null)).toBeNull();
  });

  it('a filed record that does not read is dropped, so its dialog is offered again', () => {
    const raw = JSON.stringify({ ...KEPT, filed: { tasks: { at: 'hier', count: 2 }, promises: { at: 3, count: 1, listKey: 'perso' } } });
    expect(parseFollowUp(raw)?.filed).toEqual({ promises: { at: 3, count: 1, listKey: 'perso' } });
  });

  it('🎭 a storage that throws reads as nothing kept and says the save failed', () => {
    vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => { throw new Error('full'); });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(readFollowUp('r1')).toBeNull();
    expect(saveFollowUp('r1', KEPT)).toBe(false);
  });

  it('is keyed per recording', () => {
    expect(followUpKey('abc')).toBe('mnemo:recorder_followup:abc');
  });
});

describe('what was filed', () => {
  it('names the filed dialogs', () => {
    expect([...filedParts(null)]).toEqual([]);
    expect([...filedParts({ ...KEPT, filed: { promises: { at: 1, count: 1 } } })]).toEqual(['promises']);
  });

  it('sees the tasks list first, the promises list next, the Agenda last', () => {
    expect(filedPlace({ ...KEPT, filed: { tasks: { at: 1, count: 1, listKey: 'pro' }, promises: { at: 1, count: 1, listKey: 'perso' } } })).toEqual({ listKey: 'pro' });
    expect(filedPlace({ ...KEPT, filed: { promises: { at: 1, count: 1, listKey: 'perso' }, appointments: { at: 1, count: 1 } } })).toEqual({ listKey: 'perso' });
    expect(filedPlace({ ...KEPT, filed: { appointments: { at: 1, count: 1 } } })).toBe('agenda');
    expect(filedPlace(KEPT)).toBeNull();
  });

  it('🎭 tasks filed in a list nobody kept the name of still open the To-do, never « nothing »', () => {
    expect(filedPlace({ ...KEPT, filed: { tasks: { at: 1, count: 2 }, appointments: { at: 1, count: 1 } } })).toEqual({ listKey: '' });
  });
});
