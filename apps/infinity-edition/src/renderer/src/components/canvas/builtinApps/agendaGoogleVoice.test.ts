// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * « rejoins ma réunion » and « synchronise mon agenda » (doc 153) through the
 * real Agenda store: the link the appointment carries opens, « none » is said,
 * a refused open and a refused sync are named, never reported done.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AGENDA_HANDLERS } from './agendaAgentHandlers';
import type { BuiltinCtx } from './todoAgentHandlers';
import { resetAgendaStore } from '../../widgets/agenda/agendaStore';

const mock = (f: unknown) => f as ReturnType<typeof vi.fn>;
const NOW = new Date(2026, 9, 15, 9, 0, 0);
const t = (key: string, p?: Record<string, string | number>) => (p ? `${key} ${JSON.stringify(p)}` : key);
const ctx: BuiltinCtx = { t, lang: 'fr', now: () => NOW };

function onDisk(events: unknown[]) {
  mock(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' });
  mock(window.mnemo.dialog.readFile).mockResolvedValue({ success: true, content: JSON.stringify({ events }) });
  mock(window.mnemo.dialog.writeFile).mockResolvedValue({ success: true });
}

beforeEach(() => {
  resetAgendaStore();
  vi.clearAllMocks();
});

describe('joinMeeting', () => {
  it('opens the link of the meeting going on now', async () => {
    onDisk([{ id: 'e', title: 'Point équipe', startAt: NOW.getTime() - 5 * 60_000, endAt: NOW.getTime() + 3_600_000, meetUrl: 'https://meet.google.com/a-b-c' }]);
    mock(window.mnemo.openExternal).mockResolvedValue({ success: true });
    const res = await AGENDA_HANDLERS.joinMeeting!({}, ctx);
    expect(window.mnemo.openExternal).toHaveBeenCalledWith('https://meet.google.com/a-b-c');
    expect(res).toMatchObject({ ok: true, result: { joined: true, title: 'Point équipe' } });
  });

  it('says there is none, and opens nothing', async () => {
    onDisk([{ id: 'e', title: 'Plus tard', startAt: NOW.getTime() + 2 * 3_600_000, meetUrl: 'https://meet.google.com/x' }]);
    const res = await AGENDA_HANDLERS.joinMeeting!({}, ctx);
    expect(window.mnemo.openExternal).not.toHaveBeenCalled();
    expect(res).toMatchObject({ ok: true, result: { joined: false, say: 'voiceAgent.builtin.agendaJoinNone' } });
  });

  it('a link the guard refused is OPEN_FAILED, never done', async () => {
    onDisk([{ id: 'e', title: 'Point', startAt: NOW.getTime(), meetUrl: 'https://meet.google.com/a' }]);
    mock(window.mnemo.openExternal).mockResolvedValue({ success: false, error: 'URL_REFUSED' });
    const res = await AGENDA_HANDLERS.joinMeeting!({}, ctx);
    expect(res.ok).toBe(false);
    expect(JSON.stringify(res)).toContain('OPEN_FAILED');
  });
});

describe('sync', () => {
  it('runs the window\'s sync and says what came in', async () => {
    onDisk([]);
    mock(window.mnemo.calendar.listEvents).mockResolvedValue({ success: true, data: { events: [{ id: 'a', calendarId: 'primary', title: 'A', startAt: NOW.getTime() + 3_600_000, allDay: false }], from: 0, to: 1, truncated: false } });
    const res = await AGENDA_HANDLERS.sync!({}, ctx);
    expect(res).toMatchObject({ ok: true, result: { added: 1, read: 1 } });
  });

  it('says what was READ, and that the read was incomplete when it was', async () => {
    onDisk([]);
    mock(window.mnemo.calendar.listEvents).mockResolvedValue({ success: true, data: { events: [], from: 0, to: 1, truncated: true } });
    const res = await AGENDA_HANDLERS.sync!({}, ctx);
    const say = String((res as { result: { say: string } }).result.say);
    expect(say).toContain('agenda.google.sum.empty');
    expect(say).toContain('agenda.google.sum.truncated');
  });

  it('a sync Google refused is SYNC_FAILED with its code', async () => {
    onDisk([]);
    mock(window.mnemo.calendar.listEvents).mockResolvedValue({ success: false, error: 'TOKEN_EXPIRED' });
    const res = await AGENDA_HANDLERS.sync!({}, ctx);
    expect(res.ok).toBe(false);
    expect(JSON.stringify(res)).toContain('SYNC_FAILED: TOKEN_EXPIRED');
  });
});
