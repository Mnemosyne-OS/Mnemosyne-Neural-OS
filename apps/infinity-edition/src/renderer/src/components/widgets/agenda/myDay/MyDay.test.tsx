// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The My Day screen (doc 282 lot 1): it opens on its own once a day, from the
 * dock's event at any time, renders the briefing in full with its three
 * states, closes on Échap and on the empty area, and its buttons do what the
 * old card's did.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import en from '../../../../i18n/locales/en.json';
import { emptyTodoData } from '../../todo/todoShared';
import { readDailyPrefs, readMyDayShownDay, resetDailyPrefs, writeDailyPrefs, writeMyDayShownDay } from '../dailyPrefs';
import { BRIEFING_SPEAK_EVENT } from '../../../../lib/briefingSpeech';
import { OPEN_AGENDA_EVENT, OPEN_MY_DAY_EVENT, openMyDay } from '../../../../lib/plannerDeepLink';
import { resetBriefingStatusForTests, setBriefingStatus } from '../briefingStatus';
import { autoOpenDue, sectionTarget } from './myDayModel';
import { resetMyDayClientForTests } from './myDayClient';
import { resetWatchDayForTests } from './watchDay';

const h = vi.hoisted(() => ({
  agenda: { status: 'ready', data: { events: [] as unknown[] } } as { status: string; data: { events: unknown[] } },
  todo: { status: 'ready', data: null as unknown },
  board: { agents: [] as Array<{ title: string; state: 'waiting' | 'blocked' }>, clima: null },
  readMail: vi.fn(),
  retire: vi.fn(),
}));

vi.mock('../agendaStore', () => ({ useAgendaStore: () => ({ ...h.agenda, reload: async () => {} }) }));
vi.mock('../../todo/todoStore', () => ({
  useTodoStore: () => ({ ...h.todo, reload: async () => {} }),
  readTodoState: () => h.todo,
}));
vi.mock('../briefingPublish', () => ({
  readBoard: () => h.board,
  readMail: () => h.readMail(),
  retireBriefingCards: () => h.retire(),
}));

import MyDayHost from './MyDayHost';
import MyDayScreen from './MyDayScreen';

/** Tuesday 1 December 2026, 07:30 local. */
const NOW = new Date(2026, 11, 1, 7, 30).getTime();
const TODAY = '2026-12-01';
const now = () => NOW;

beforeEach(() => {
  localStorage.clear();
  resetDailyPrefs();
  resetBriefingStatusForTests();
  resetMyDayClientForTests();
  resetWatchDayForTests();
  h.agenda = { status: 'ready', data: { events: [{ id: 'a', title: 'Client call', startAt: NOW + 2 * 3_600_000 }] } };
  h.todo = { status: 'ready', data: emptyTodoData() };
  h.board = { agents: [{ title: 'Claude main', state: 'waiting' }], clima: null };
  h.readMail.mockReset().mockResolvedValue(null);
  h.retire.mockReset();
});

describe('myDayModel', () => {
  it('opens on its own once a day, and never when the setting is off', () => {
    expect(autoOpenDue(true, TODAY, null)).toBe(true);
    expect(autoOpenDue(true, TODAY, '2026-11-30')).toBe(true);
    expect(autoOpenDue(true, TODAY, TODAY)).toBe(false);
    expect(autoOpenDue(false, TODAY, null)).toBe(false);
  });

  it('a section leads to its window only when it has one', () => {
    expect(sectionTarget('agenda')).toBe('agenda');
    expect(sectionTarget('todo')).toBe('todo');
    expect(sectionTarget('promises')).toBe('todo');
    expect(sectionTarget('mail')).toBeNull();
    expect(sectionTarget('agents')).toBeNull();
    expect(sectionTarget('clima')).toBeNull();
  });
});

describe('the automatic opening (dailyPrefs)', () => {
  it('is on by default, and only an explicit false turns it off', () => {
    expect(readDailyPrefs().myDayAutoOpen).toBe(true);
    localStorage.setItem('mnemo:daily-prefs', JSON.stringify({ myDayAutoOpen: 'garbled' }));
    resetDailyPrefs();
    expect(readDailyPrefs().myDayAutoOpen).toBe(true);
    writeDailyPrefs({ myDayAutoOpen: false });
    resetDailyPrefs();
    expect(readDailyPrefs().myDayAutoOpen).toBe(false);
  });
});

describe('MyDayHost', () => {
  it('opens at the first opening of the day, records it, and takes the old cards off', async () => {
    render(<MyDayHost now={now} />);
    expect(await screen.findByTestId('my-day')).toBeTruthy();
    expect(readMyDayShownDay()).toBe(TODAY);
    expect(h.retire).toHaveBeenCalledTimes(1);
  });

  it('does not open a second time the same day', async () => {
    writeMyDayShownDay(TODAY);
    render(<MyDayHost now={now} />);
    await act(async () => {});
    expect(screen.queryByTestId('my-day')).toBeNull();
  });

  it('does not open on its own when the setting is off, and opens from the dock event', async () => {
    writeDailyPrefs({ myDayAutoOpen: false });
    render(<MyDayHost now={now} />);
    await act(async () => {});
    expect(screen.queryByTestId('my-day')).toBeNull();
    expect(readMyDayShownDay()).toBeNull();
    act(() => openMyDay());
    expect(await screen.findByTestId('my-day')).toBeTruthy();
  });

  it('an app left open overnight opens it when its window comes back the next day', async () => {
    let t = NOW;
    render(<MyDayHost now={() => t} />);
    await screen.findByTestId('my-day');
    fireEvent.click(screen.getByTestId('my-day-close'));
    // Same day: coming back to the window does not open it again.
    act(() => { window.dispatchEvent(new Event('focus')); });
    expect(screen.queryByTestId('my-day')).toBeNull();
    t = NOW + 24 * 3_600_000;
    act(() => { window.dispatchEvent(new Event('focus')); });
    expect(await screen.findByTestId('my-day')).toBeTruthy();
    expect(readMyDayShownDay()).toBe('2026-12-02');
  });

  it('closes on Échap and opens again on the event', async () => {
    render(<MyDayHost now={now} />);
    await screen.findByTestId('my-day');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('my-day')).toBeNull();
    act(() => { window.dispatchEvent(new CustomEvent(OPEN_MY_DAY_EVENT)); });
    expect(await screen.findByTestId('my-day')).toBeTruthy();
  });
});

describe('MyDayScreen', () => {
  it('renders every section of the briefing in full, source first', async () => {
    render(<MyDayScreen onClose={() => {}} now={now} />);
    const agenda = await screen.findByTestId('my-day-section-agenda');
    expect(agenda.textContent).toContain(en.briefing.src.agenda);
    expect(agenda.textContent).toContain('Client call');
    expect(screen.getByTestId('my-day-section-agents').textContent).toContain('Claude main');
    // Nothing due in the To-do: no To-do section, never « 0 tasks ».
    expect(screen.queryByTestId('my-day-section-todo')).toBeNull();
  });

  it('says it is loading while a store is still loading', async () => {
    h.agenda = { status: 'loading', data: { events: [] } };
    render(<MyDayScreen onClose={() => {}} now={now} />);
    expect((await screen.findByTestId('my-day-loading')).textContent).toBe(en.myDay.loading);
    expect(screen.queryByTestId('my-day-listen')).toBeNull();
  });

  it('a store still loading after two minutes is said as unread, not as loading for ever', async () => {
    h.agenda = { status: 'loading', data: { events: [] } };
    let t = NOW;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      render(<MyDayScreen onClose={() => {}} now={() => t} />);
      expect(await screen.findByTestId('my-day-loading')).toBeTruthy();
      t = NOW + 2 * 60_000;
      await act(async () => { vi.advanceTimersByTime(60_000); });
      expect(screen.queryByTestId('my-day-loading')).toBeNull();
      expect(screen.getByTestId('my-day-section-agenda').textContent).toContain(en.briefing.unread);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a store that could not be read says so in its section, never as empty', async () => {
    h.agenda = { status: 'error', data: { events: [] } };
    render(<MyDayScreen onClose={() => {}} now={now} />);
    expect((await screen.findByTestId('my-day-section-agenda')).textContent).toContain(en.briefing.unread);
  });

  it('an empty day is one sentence', async () => {
    h.agenda = { status: 'ready', data: { events: [] } };
    h.board = { agents: [], clima: null };
    render(<MyDayScreen onClose={() => {}} now={now} />);
    expect((await screen.findByTestId('my-day-empty')).textContent).toBe(en.briefing.empty);
  });

  it('shows the inbox once it is read, and says it is reading meanwhile', async () => {
    let answer: (v: unknown) => void = () => {};
    h.readMail.mockReturnValue(new Promise((r) => { answer = r; }));
    render(<MyDayScreen onClose={() => {}} now={now} />);
    expect((await screen.findByTestId('my-day-mail-loading')).textContent).toBe(en.myDay.mailLoading);
    await act(async () => { answer({ status: 'ready', data: { recent: [{ fromName: 'Ana', subject: 'Invoice' }] } }); });
    expect(screen.getByTestId('my-day-section-mail').textContent).toContain('Invoice');
    expect(screen.queryByTestId('my-day-mail-loading')).toBeNull();
    expect(h.readMail).toHaveBeenCalledTimes(1);
  });

  it('« Listen » asks the canvas to read today\'s briefing', async () => {
    const heard = vi.fn();
    window.addEventListener(BRIEFING_SPEAK_EVENT, heard);
    try {
      render(<MyDayScreen onClose={() => {}} now={now} />);
      fireEvent.click(await screen.findByTestId('my-day-listen'));
      expect((heard.mock.calls[0]?.[0] as CustomEvent).detail).toEqual({ day: TODAY });
    } finally {
      window.removeEventListener(BRIEFING_SPEAK_EVENT, heard);
    }
  });

  it('shows the status line of today\'s briefing, and not another day\'s', async () => {
    setBriefingStatus('2026-11-30', 'Read aloud at 08:00');
    const { rerender } = render(<MyDayScreen onClose={() => {}} now={now} />);
    await screen.findByTestId('my-day-section-agenda');
    expect(screen.queryByTestId('my-day-status')).toBeNull();
    act(() => setBriefingStatus(TODAY, 'Read aloud at 07:31'));
    rerender(<MyDayScreen onClose={() => {}} now={now} />);
    expect(screen.getByTestId('my-day-status').textContent).toBe('Read aloud at 07:31');
  });

  it('closes on ✕ and on the empty area, never on a click inside a section', async () => {
    const onClose = vi.fn();
    render(<MyDayScreen onClose={onClose} now={now} />);
    fireEvent.click(await screen.findByTestId('my-day-section-agenda'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('my-day'));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('my-day-close'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('a section title opens its window and closes the screen', async () => {
    const onClose = vi.fn();
    const opened = vi.fn();
    window.addEventListener(OPEN_AGENDA_EVENT, opened);
    try {
      render(<MyDayScreen onClose={onClose} now={now} />);
      fireEvent.click(await screen.findByTestId('my-day-open-agenda'));
      expect(opened).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
      // Agents waiting have no window of their own: their title is not a link.
      expect(screen.queryByTestId('my-day-open-agents')).toBeNull();
    } finally {
      window.removeEventListener(OPEN_AGENDA_EVENT, opened);
    }
  });

  it('the clock moves an appointment off the list once it has ended', async () => {
    let t = NOW;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      render(<MyDayScreen onClose={() => {}} now={() => t} />);
      await waitFor(() => expect(screen.getByTestId('my-day-section-agenda').textContent).toContain('Client call'));
      t = NOW + 4 * 3_600_000;
      await act(async () => { vi.advanceTimersByTime(60_000); });
      expect(screen.queryByTestId('my-day-section-agenda')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
