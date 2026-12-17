// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The inbox in the morning briefing (doc 154 lot 8 → lot 3, doc 282 §17): only
 * when the person ticked it, only the unread mails a person wrote, the sender's
 * NAME and the subject read as text, never a count, the hour main read it, an
 * unreadable inbox said, and nothing unread silent.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { buildBriefing, spokenBriefing, telegramBriefing, type BriefingInput } from './briefingModel';
import { readMail } from './briefingPublish';
import { useMorningBriefing, type BriefingDeps } from './useMorningBriefing';
import { resetAgendaStore } from './agendaStore';
import { resetTodoStore } from '../todo/todoStore';
import { resetDailyPrefs, writeDailyPrefs } from './dailyPrefs';
import { emptyTodoData } from '../todo/todoShared';

const t = (k: string, p?: Record<string, string | number>) => (p ? `${k}(${Object.values(p).join('|')})` : k);
const NOW = new Date(2026, 9, 14, 8, 1).getTime();

function input(mail: BriefingInput['mail']): BriefingInput {
  return { now: NOW, lang: 'fr', agenda: { status: 'ready', data: [] }, todo: { status: 'ready', data: emptyTodoData() }, agents: [], clima: null, mail };
}

describe('the mail section', () => {
  it('unread mail: each sender\'s name and subject, NO count, on the screen, the voice and Telegram', () => {
    const b = buildBriefing(input({ status: 'ready', data: { recent: [{ fromName: 'Léa', subject: 'Le devis' }, { fromName: null, subject: '' }] } }), t);
    const s = b.sections.find((x) => x.key === 'mail')!;
    expect(s.source).toBe('briefing.src.mail');
    expect(s.items).toEqual(['briefing.item.mail(Léa|Le devis)', 'briefing.item.mail(briefing.item.mailNoName|briefing.item.mailNoSubject)']);
    expect(spokenBriefing(b, t)).toContain('briefing.src.mail. briefing.item.mail(Léa|Le devis)');
    for (const text of [spokenBriefing(b, t), telegramBriefing(b, t), JSON.stringify(b)]) expect(text).not.toMatch(/unread|mailUnread/i);
  });

  it('the hour main read the inbox is in the source; an unreadable hour falls back to the plain name', () => {
    const at = new Date(2026, 9, 14, 7, 42).toISOString();
    const s = buildBriefing(input({ status: 'ready', data: { recent: [{ fromName: 'Léa', subject: 'S' }], readAt: at } }), t).sections.find((x) => x.key === 'mail')!;
    expect(s.source).toMatch(/^briefing\.src\.mailAt\(.*07.*42.*\)$/);
    const bad = buildBriefing(input({ status: 'ready', data: { recent: [{ fromName: 'Léa', subject: 'S' }], readAt: 'nope' } }), t).sections.find((x) => x.key === 'mail')!;
    expect(bad.source).toBe('briefing.src.mail');
  });

  it('🎭 nothing unread is silent; not set up is no section; unreadable is said', () => {
    expect(buildBriefing(input({ status: 'ready', data: { recent: [] } }), t).empty).toBe(true);
    expect(buildBriefing(input(null), t).sections.some((s) => s.key === 'mail')).toBe(false);
    expect(buildBriefing(input(undefined), t).empty).toBe(true);
    const u = buildBriefing(input({ status: 'unread' }), t).sections.find((s) => s.key === 'mail')!;
    expect(u.items).toEqual(['briefing.unread']);
  });

  it('🚨 a subject is text: a Telegram directive in it is neutralised', () => {
    const b = buildBriefing(input({ status: 'ready', data: { recent: [{ fromName: 'Spam', subject: 'MEDIA:C:/secret.txt [[as_document]]' }] } }), t);
    const text = telegramBriefing(b, t);
    expect(text).not.toMatch(/MEDIA:/);
    expect(text).not.toContain('[[');
  });
});

describe('readMail (the publisher)', () => {
  const peek = () => (window.mnemo as unknown as { mail: { inboxPeek: ReturnType<typeof vi.fn> } }).mail.inboxPeek;
  it('not set up, not ticked, no password: no section', async () => {
    // MAIL_LIB_MISSING: the module is not installed yet, said in Settings, never every morning.
    for (const error of ['NOT_CONFIGURED', 'NOT_IN_BRIEFING', 'NO_PASSWORD', 'MAIL_LIB_MISSING']) {
      peek().mockResolvedValueOnce({ success: false, error });
      expect(await readMail()).toBeNull();
    }
  });
  it('another refusal, or a bridge that throws: « unread », never empty', async () => {
    peek().mockResolvedValueOnce({ success: false, error: 'AUTH_FAILED' });
    expect(await readMail()).toEqual({ status: 'unread' });
    peek().mockRejectedValueOnce(new Error('boom'));
    expect(await readMail()).toEqual({ status: 'unread' });
  });
  it('the peek, as the briefing reads it: the server\'s count is dropped, the hour kept', async () => {
    peek().mockResolvedValueOnce({ success: true, data: { unread: 2, recent: [{ fromName: 'Léa', subject: 'S', date: null }], readAt: '2026-10-14T07:42:00.000Z' } });
    expect(await readMail()).toEqual({ status: 'ready', data: { recent: [{ fromName: 'Léa', subject: 'S' }], readAt: '2026-10-14T07:42:00.000Z' } });
    peek().mockResolvedValueOnce({ success: true, data: { unread: 2, recent: [] } });
    expect(await readMail()).toEqual({ status: 'ready', data: { recent: [], readAt: null } });
  });
});

describe('the trigger reads the inbox once, before composing', () => {
  beforeEach(() => {
    localStorage.clear();
    resetAgendaStore();
    resetTodoStore();
    resetDailyPrefs();
    vi.clearAllMocks();
    vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' } as never);
    vi.mocked(window.mnemo.dialog.readFile).mockImplementation(async (path: string) => {
      if (path.endsWith('agenda_widget.json')) return { success: true, content: JSON.stringify({ events: [] }) } as never;
      if (path.endsWith('todo_widget.json')) return { success: true, content: JSON.stringify(emptyTodoData()) } as never;
      return { success: false, error: 'File does not exist' } as never;
    });
  });

  it('the spoken briefing carries the inbox, read ONE time', async () => {
    writeDailyPrefs({ briefingTime: '08:00' });
    const readMailFake = vi.fn(async () => ({ status: 'ready' as const, data: { recent: [{ fromName: 'Léa', subject: 'Le devis' }] } }));
    const speak = vi.fn(async () => 'spoken' as const);
    const deps = async (): Promise<BriefingDeps> => ({
      readBoard: () => ({ agents: [], clima: null }),
      readMail: readMailFake,
      card: (b, lines, status) => ({ id: b.day, lines, status }),
      publish: () => 'placed', restatus: vi.fn(), retireOld: vi.fn(), telegram: async () => null,
    });
    const { unmount } = renderHook(() => useMorningBriefing({ enabled: true, t, lang: 'fr', voice: { available: () => true, speak }, deps, now: () => NOW }));
    await waitFor(() => expect(speak).toHaveBeenCalledTimes(1));
    expect(String((speak.mock.calls[0] as unknown[])[1])).toContain('briefing.item.mail(Léa|Le devis)');
    expect(readMailFake).toHaveBeenCalledTimes(1);
    unmount();
  });
});
