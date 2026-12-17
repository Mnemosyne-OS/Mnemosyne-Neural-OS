// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The journal's publisher (doc 154 lot 6), on the REAL cockpit store: one card
 * a day carrying the day only, the person's removal holds, yesterday's card
 * leaves, the journal block survives only on the host's own card, the status
 * says where it was written, and the agents and recordings are read, dated by
 * what the host measured.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { journalCard, listRecordings, publishJournal, readFinishedAgents, restatusJournal, retireOldJournals } from './journalPublish';
import { buildJournal, journalLines, journalSourceId } from './journalModel';
import { getCockpitState, publishCards, resetCockpitForTests, unpinCard } from '../../canvas/cockpit/cockpitStore';
import { __resetRetire } from '../../canvas/cockpit/cockpitRetire';
import { saveDraft } from '../recorder/summaryStore';
import { readJournalDraft, saveJournalDraft } from './journalDraft';
import { emptyTodoData } from '../todo/todoShared';
import { mockMnemo } from '../../../../../test/setup';

const t = (k: string, p?: Record<string, string | number>) => (p ? `${k}(${Object.values(p).join('|')})` : k);
const NOW = new Date(2026, 9, 14, 21, 0).getTime();

function card(): { day: string; payload: Record<string, unknown> } {
  const j = buildJournal({ now: NOW, lang: 'fr', agenda: { status: 'ready', data: [] }, todo: { status: 'ready', data: emptyTodoData() }, recordings: { status: 'ready', data: [] }, agents: ['A'] }, t);
  return { day: j.day, payload: journalCard(j, journalLines(j, t), 'journal.status.proposed', NOW) };
}

beforeEach(() => {
  localStorage.clear();
  resetCockpitForTests();
  __resetRetire();
  vi.clearAllMocks();
});

describe('publishJournal', () => {
  it('places today\'s card on the plane, carrying the day only', () => {
    const { day, payload } = card();
    expect(publishJournal(day, payload)).toBe('placed');
    const c = getCockpitState().sources[journalSourceId(day)]?.cards[0];
    expect(c?.journal).toEqual({ day });
    expect(c?.lines[0]).toMatch(/^briefing\.src\.agents — /);
  });

  it('a card the person removed stays removed', () => {
    const { day, payload } = card();
    publishJournal(day, payload);
    unpinCard(journalSourceId(day), day);
    expect(publishJournal(day, payload)).toBe('dismissed');
  });

  it('🚨 a cartridge publishing a journal block loses it (its button writes into a vault)', () => {
    publishCards('some-cartridge', [card().payload]);
    expect(getCockpitState().sources['some-cartridge']?.cards[0]?.journal).toBeUndefined();
  });

  it('the status says where it was written', () => {
    const { day, payload } = card();
    publishJournal(day, payload);
    restatusJournal(day, 'journal.status.filed(NOTES|21:40)');
    expect(getCockpitState().sources[journalSourceId(day)]?.cards[0]?.status).toBe('journal.status.filed(NOTES|21:40)');
    expect(getCockpitState().sources[journalSourceId(day)]?.cards[0]?.journal).toEqual({ day });
  });

  it('the drafts of the days before go with their cards; today\'s stays', () => {
    saveJournalDraft('2026-10-12', 'old');
    saveJournalDraft('2026-10-14', 'today');
    localStorage.setItem('other-key', 'x');
    retireOldJournals('2026-10-14');
    expect(readJournalDraft('2026-10-12')).toBeNull();
    expect(readJournalDraft('2026-10-14')).toBe('today');
    expect(localStorage.getItem('other-key')).toBe('x');
  });

  it('yesterday\'s card leaves when today\'s goes up', () => {
    vi.useFakeTimers();
    try {
      publishCards(journalSourceId('2026-10-13'), [{ id: '2026-10-13', title: 'old' }]);
      const { day, payload } = card();
      publishJournal(day, payload);
      retireOldJournals(day);
      vi.advanceTimersByTime(2_000);
      expect(getCockpitState().sources[journalSourceId('2026-10-13')]).toBeUndefined();
      expect(getCockpitState().sources[journalSourceId(day)]).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('what the journal reads', () => {
  it('agents: cards in state done published TODAY, by the host\'s clock', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 9, 13, 18));
      publishCards('agent:old', [{ id: 'o', title: 'Hier', state: 'done' }]);
      vi.setSystemTime(new Date(2026, 9, 14, 18));
      publishCards('agent:a', [{ id: 'a', title: 'Fini', state: 'done' }, { id: 'b', title: 'En cours', state: 'working' }]);
      expect(readFinishedAgents(NOW)).toEqual(['Fini']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('recordings: the title (name, else the appointment) and the first line of their note', async () => {
    saveDraft('s1', { note: '# Devis vendredi\nsuite' });
    mockMnemo.recorder.list.mockResolvedValueOnce({ success: true, data: { sessions: [
      { id: 's1', startedAt: '2026-10-14T12:00:00.000Z', endedAt: null, systemAudio: true, tracks: {}, dir: '', meeting: { eventId: 'e', title: 'Point Léa' } },
      { id: 's2', startedAt: '2026-10-14T13:00:00.000Z', endedAt: null, systemAudio: true, tracks: {}, dir: '', label: 'Appel' },
    ], active: null, transcribing: null, readiness: {}, live: null } });
    expect(await listRecordings()).toEqual({ status: 'ready', data: [
      { id: 's1', startedAt: '2026-10-14T12:00:00.000Z', title: 'Point Léa', summary: 'Devis vendredi' },
      { id: 's2', startedAt: '2026-10-14T13:00:00.000Z', title: 'Appel' },
    ] });
  });

  it('a music take is not a conversation of the day: it stays out of the journal (doc 249 §6)', async () => {
    mockMnemo.recorder.list.mockResolvedValueOnce({ success: true, data: { sessions: [
      { id: 'take1', kind: 'music', startedAt: '2026-10-14T11:00:00.000Z', endedAt: '2026-10-14T11:01:00.000Z', systemAudio: true, tracks: { mix: { file: 'mix.wav', bytes: 1, durationMs: 60_000 } }, dir: '', label: 'Loop' },
      { id: 's2', kind: 'conversation', startedAt: '2026-10-14T13:00:00.000Z', endedAt: null, systemAudio: true, tracks: {}, dir: '', label: 'Appel' },
    ], active: null, transcribing: null, readiness: {}, live: null } });
    expect(await listRecordings()).toEqual({ status: 'ready', data: [
      { id: 's2', startedAt: '2026-10-14T13:00:00.000Z', title: 'Appel' },
    ] });
  });

  it('🎭 a list that could not be read is UNREAD, never empty', async () => {
    mockMnemo.recorder.list.mockResolvedValueOnce({ success: false, error: 'BOOM' });
    expect(await listRecordings()).toEqual({ status: 'unread' });
  });
});
