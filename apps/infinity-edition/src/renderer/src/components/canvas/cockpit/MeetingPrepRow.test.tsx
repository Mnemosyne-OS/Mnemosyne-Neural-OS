// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The hands of a meeting card (doc 154 lot 1): « Rejoindre » opens the link
 * the APPOINTMENT holds, through openExternal; « Enregistrer » asks the
 * Recorder for a recording of THAT appointment, by id; a participant chip
 * opens their sheet; and a card whose appointment is gone draws no button.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import MeetingPrepRow from './MeetingPrepRow';
import { loadAgenda, resetAgendaStore } from '../../widgets/agenda/agendaStore';
import { OPEN_RECORDER_EVENT, consumeRecordRequest } from '../../../lib/recorderDeepLink';
import { OPEN_PERSON_EVENT } from '../../../lib/personDeepLink';
import { stripMeetingUnlessHost } from './cockpitStore';
import { sanitizeCard } from './cockpitModel';

const meeting = { eventId: 'ev1', startAt: 1, people: [{ name: 'Marie Dupont', email: 'marie@acme.fr' }] };

async function seed(events: unknown[]) {
  resetAgendaStore();
  vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' } as never);
  vi.mocked(window.mnemo.dialog.readFile).mockResolvedValue({ success: true, content: JSON.stringify({ events }) } as never);
  await loadAgenda();
}

beforeEach(() => { vi.clearAllMocks(); consumeRecordRequest(); });

describe('MeetingPrepRow', () => {
  it('« Rejoindre » opens the appointment\'s own link', async () => {
    await seed([{ id: 'ev1', title: 'Point', startAt: Date.now(), meetUrl: 'https://meet.google.com/a-b-c' }]);
    vi.mocked(window.mnemo.openExternal).mockResolvedValue({ success: true } as never);
    render(<MeetingPrepRow meeting={meeting} title="Point" />);
    fireEvent.click(await screen.findByTestId('meeting-prep-join'));
    await waitFor(() => expect(window.mnemo.openExternal).toHaveBeenCalledWith('https://meet.google.com/a-b-c'));
  });

  it('« Enregistrer » asks for a recording of THIS appointment, by id', async () => {
    await seed([{ id: 'ev1', title: 'Point', startAt: Date.now(), sourceId: 'google:primary:x' }]);
    const heard = vi.fn();
    window.addEventListener(OPEN_RECORDER_EVENT, heard);
    render(<MeetingPrepRow meeting={meeting} title="Point" />);
    expect(screen.queryByTestId('meeting-prep-join')).toBeNull();
    fireEvent.click(await screen.findByTestId('meeting-prep-record'));
    expect(heard).toHaveBeenCalledTimes(1);
    expect(consumeRecordRequest()).toEqual({ eventId: 'ev1', title: 'Point', sourceId: 'google:primary:x' });
    window.removeEventListener(OPEN_RECORDER_EVENT, heard);
  });

  it('a participant chip opens their sheet', async () => {
    await seed([{ id: 'ev1', title: 'Point', startAt: Date.now() }]);
    const heard = vi.fn();
    window.addEventListener(OPEN_PERSON_EVENT, heard);
    render(<MeetingPrepRow meeting={meeting} title="Point" />);
    fireEvent.click(screen.getByTestId('people-chip'));
    expect((heard.mock.calls[0]![0] as CustomEvent).detail).toEqual({ name: 'Marie Dupont', email: 'marie@acme.fr' });
    window.removeEventListener(OPEN_PERSON_EVENT, heard);
  });

  it('🎭 an appointment no longer in the agenda draws no button', async () => {
    await seed([]);
    render(<MeetingPrepRow meeting={meeting} title="Point" />);
    await new Promise((r) => setTimeout(r, 10));
    expect(screen.queryByTestId('meeting-prep-record')).toBeNull();
    expect(screen.queryByTestId('meeting-prep-join')).toBeNull();
  });
});

describe('who may draw a meeting block', () => {
  it('🚨 only the host\'s meeting cards keep it; a cartridge or an agent loses it', () => {
    const card = sanitizeCard({ id: 'c', title: 'T', meeting })!;
    expect(card.meeting).toEqual(meeting);
    expect(stripMeetingUnlessHost('host:meeting-prep:ev1@1', card).meeting).toEqual(meeting);
    expect(stripMeetingUnlessHost('some-cartridge', card).meeting).toBeUndefined();
    expect(stripMeetingUnlessHost('agent:session', card).meeting).toBeUndefined();
  });
});

describe('the store strips a foreign meeting block on the way in', () => {
  it('🚨 publishCards keeps it for the host, drops it for anyone else', async () => {
    const { publishCards, getCockpitState, resetCockpitForTests } = await import('./cockpitStore');
    resetCockpitForTests();
    publishCards('host:meeting-prep:ev1@1', [{ id: 'ev1@1', title: 'Point', meeting }]);
    publishCards('mnemo-law', [{ id: 'c', title: 'Fake', meeting }]);
    expect(getCockpitState().sources['host:meeting-prep:ev1@1']?.cards[0]?.meeting).toEqual(meeting);
    expect(getCockpitState().sources['mnemo-law']?.cards[0]?.meeting).toBeUndefined();
    resetCockpitForTests();
  });
});

describe('« Chercher dans ma mémoire » (remote embedder, doc 154 §1.1)', () => {
  it('drawn only when the card could not search on its own; the click asks WITHOUT `auto`, and shows each source', async () => {
    await seed([{ id: 'ev1', title: 'Point devis Acme', startAt: Date.now() }]);
    vi.mocked(window.mnemo.memory.recallLocal).mockResolvedValue({ success: true, data: { withheld: 0, lines: [{ vault: 'NOTES', filePath: 'C:/v/devis.md', excerpt: 'Le devis Acme' }] } });
    const { unmount } = render(<MeetingPrepRow meeting={meeting} title="Point devis Acme" />);
    expect(screen.queryByTestId('meeting-prep-search')).toBeNull();
    unmount();
    render(<MeetingPrepRow meeting={{ ...meeting, askTopic: true }} title="Point devis Acme" />);
    expect(window.mnemo.memory.recallLocal).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('meeting-prep-search'));
    await waitFor(() => expect(screen.getAllByTestId('meeting-prep-search-line')).toHaveLength(1));
    expect(vi.mocked(window.mnemo.memory.recallLocal).mock.calls[0]?.[0]).not.toHaveProperty('auto');
    expect(screen.getByTestId('meeting-prep-search-line').textContent).toMatch(/^NOTES · devis\.md — Le devis Acme/);
  });

  it('a press on the row lets go of the taskbar flash', async () => {
    const { publishMeetingPrep, __resetPrepAttention } = await import('../../widgets/agenda/meetingPrepPublish');
    const { attentionHolders, resetWindowAttention } = await import('../../../lib/windowAttention');
    const { resetCockpitForTests } = await import('./cockpitStore');
    resetCockpitForTests(); resetWindowAttention(); __resetPrepAttention();
    const start = Date.now() + 300_000;
    await seed([{ id: 'ev9', title: 'Point', startAt: start, attendees: [{ email: 'a@x.io' }] }]);
    vi.mocked(window.mnemo.recorder.list).mockResolvedValue({ success: true, data: { sessions: [], active: null } } as never);
    const t = (k: string) => k;
    await publishMeetingPrep({ event: { id: 'ev9', title: 'Point', startAt: start, attendees: [{ email: 'a@x.io' }] }, start, end: start + 1, key: `ev9@${start}` }, t, 'fr');
    expect(attentionHolders()).toContain(`host:meeting-prep:ev9@${start}`);
    render(<MeetingPrepRow meeting={{ eventId: 'ev9', startAt: start, people: [] }} title="Point" />);
    fireEvent.pointerDown(document.querySelector('[data-meeting-prep]')!);
    expect(attentionHolders()).not.toContain(`host:meeting-prep:ev9@${start}`);
    resetCockpitForTests();
  });
});
