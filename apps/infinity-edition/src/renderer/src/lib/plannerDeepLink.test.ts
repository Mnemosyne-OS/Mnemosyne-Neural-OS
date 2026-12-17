// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * plannerDeepLink — "take me to my backlog", and WHERE in it.
 *
 * The destination travels two ways on purpose, and the difference is not
 * decoration. The EVENT carries it for a window that is already open; the
 * module stash answers the case the event cannot, a widget that was not
 * mounted to hear it and reads on mount.
 *
 * 🚨 The event is the one that matters in practice. Module state is the wrong
 * place to keep something two modules must agree on while Vite swaps them
 * underneath: after an HMR reload the sender can hold one instance of this
 * module and the reader another, so the sender writes into a stash nobody
 * reads. Tony, 2026-09-11: « ça centre mais ça change pas d'onglet » — the
 * camera is a pure event and kept working, the tab was the half that went
 * through state.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  OPEN_TODO_EVENT, openTodoWidget, consumeTodoDeepLink, todoLinkFromEvent,
  agendaDayWidgetId, dayKeyOfAgendaDayWidget, agendaDayFromEvent, openAgendaDay, OPEN_AGENDA_DAY_EVENT,
  OPEN_AGENDA_EVENT, openAgendaWidget, consumeAgendaDeepLink, agendaLinkFromEvent,
} from './plannerDeepLink';

/** The event as a listener actually receives it. */
function dispatched(run: () => void): Event | null {
  let seen: Event | null = null;
  const on = (e: Event) => { seen = e; };
  window.addEventListener(OPEN_TODO_EVENT, on);
  run();
  window.removeEventListener(OPEN_TODO_EVENT, on);
  return seen;
}

beforeEach(() => { consumeTodoDeepLink(); });

describe('openTodoWidget', () => {
  it('puts the destination ON THE EVENT, not only in the stash', () => {
    const e = dispatched(() => openTodoWidget('c-site'));
    expect(todoLinkFromEvent(e as Event)).toEqual({ listKey: 'c-site' });
  });

  it('still stashes it, for a widget that is not mounted to hear it', () => {
    openTodoWidget('c-site');
    expect(consumeTodoDeepLink()).toEqual({ listKey: 'c-site' });
  });

  it('carries nothing when the caller names no list', () => {
    const e = dispatched(() => openTodoWidget());
    expect(todoLinkFromEvent(e as Event)).toBeNull();
    expect(consumeTodoDeepLink()).toBeNull();
  });

  it('CLEARS a destination nobody consumed', () => {
    // 🚨 Fixing "it goes nowhere" by keeping the destination would trade it for
    // an unrelated open, later, jumping to a list somebody was pointed at once.
    openTodoWidget('c-site');
    openTodoWidget();
    expect(consumeTodoDeepLink()).toBeNull();
  });

  it('trims, and treats blank as no destination at all', () => {
    expect(todoLinkFromEvent(dispatched(() => openTodoWidget('  c-site  ')) as Event))
      .toEqual({ listKey: 'c-site' });
    expect(todoLinkFromEvent(dispatched(() => openTodoWidget('   ')) as Event)).toBeNull();
  });
});

describe('todoLinkFromEvent', () => {
  it('reads nothing out of an event that carries nothing', () => {
    // 🎭 An event with no destination must not produce one: the tab would move
    // under someone who asked only to be taken to the backlog.
    expect(todoLinkFromEvent(new CustomEvent(OPEN_TODO_EVENT))).toBeNull();
    expect(todoLinkFromEvent(new CustomEvent(OPEN_TODO_EVENT, { detail: null }))).toBeNull();
    expect(todoLinkFromEvent(new CustomEvent(OPEN_TODO_EVENT, { detail: {} }))).toBeNull();
    expect(todoLinkFromEvent(new CustomEvent(OPEN_TODO_EVENT, { detail: { listKey: '' } }))).toBeNull();
    expect(todoLinkFromEvent(new CustomEvent(OPEN_TODO_EVENT, { detail: { listKey: 42 } }))).toBeNull();
  });
});

describe('the day window deep link', () => {
  it('names the window after the day, and reads the day back from the id', () => {
    expect(agendaDayWidgetId('2026-10-16')).toBe('agendaday-2026-10-16');
    expect(dayKeyOfAgendaDayWidget('agendaday-2026-10-16')).toBe('2026-10-16');
  });

  it('refuses an id that is not a day rather than inventing one', () => {
    expect(dayKeyOfAgendaDayWidget('agendaday-')).toBeNull();
    expect(dayKeyOfAgendaDayWidget('agendaday-16-10-2026')).toBeNull();
    expect(dayKeyOfAgendaDayWidget('agenda')).toBeNull();
  });

  it('dispatches the event for a well-formed day only', () => {
    const seen: string[] = [];
    const listener = (e: Event) => { const k = agendaDayFromEvent(e); if (k) seen.push(k); };
    window.addEventListener(OPEN_AGENDA_DAY_EVENT, listener);
    openAgendaDay('2026-10-16');
    openAgendaDay('garbage');
    window.removeEventListener(OPEN_AGENDA_DAY_EVENT, listener);
    expect(seen).toEqual(['2026-10-16']);
  });

  it('reads nothing from an event carrying nonsense', () => {
    expect(agendaDayFromEvent(new CustomEvent(OPEN_AGENDA_DAY_EVENT, { detail: { dayKey: 42 } }))).toBeNull();
    expect(agendaDayFromEvent(new CustomEvent(OPEN_AGENDA_DAY_EVENT))).toBeNull();
  });
});

describe('the Agenda link (doc 168 §12, the voice)', () => {
  beforeEach(() => { consumeAgendaDeepLink(); });

  it('carries a view, a day and an appointment on the event AND in the stash, read once', () => {
    let heard: Event | null = null;
    const listen = (e: Event) => { heard = e; };
    window.addEventListener(OPEN_AGENDA_EVENT, listen);
    try {
      openAgendaWidget({ view: 'week', dayKey: '2026-10-19', eventId: 'e1' });
    } finally {
      window.removeEventListener(OPEN_AGENDA_EVENT, listen);
    }
    expect(agendaLinkFromEvent(heard as unknown as Event)).toEqual({ view: 'week', dayKey: '2026-10-19', eventId: 'e1' });
    expect(consumeAgendaDeepLink()).toEqual({ view: 'week', dayKey: '2026-10-19', eventId: 'e1' });
    expect(consumeAgendaDeepLink()).toBeNull();
  });

  it('drops what it cannot read, and a plain open clears an old destination', () => {
    openAgendaWidget({ view: 'year' as never, dayKey: '19/10/2026', eventId: '  ' });
    expect(consumeAgendaDeepLink()).toBeNull();
    openAgendaWidget({ view: 'month' });
    openAgendaWidget();
    expect(consumeAgendaDeepLink()).toBeNull();
  });
});
