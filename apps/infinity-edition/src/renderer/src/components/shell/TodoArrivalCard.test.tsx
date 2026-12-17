// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoArrivalCard.test.tsx — the card that tells the human an agent touched
 * their things.
 *
 * 🚨 IT HAD NO TEST, and that is exactly how the defect below shipped: one
 * title served all three kinds of notice, so a card whose body read "3 were
 * taken out" was headed "Tasks ADDED by an agent". Every unit around it was
 * green. It took looking at the running app on 2026-09-08 to see the header
 * contradicting the body two lines under it.
 *
 * So the cases here are mostly about the SENTENCE the card puts on screen,
 * because that sentence is the whole product of this component.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import TodoArrivalCard from './TodoArrivalCard';
import { consumeTodoDeepLink } from '../../lib/plannerDeepLink';
import { closeArrival, pushArrival, readArrivals, resetArrivals } from '../widgets/todo/todoArrivalStore';
import { arrivalFrom, changeArrivalFrom, filedAgendaArrivalFrom, type TodoArrival } from '../widgets/todo/todoArrival';
import { playArrival } from '../widgets/todo/todoChime';
import { writeNotificationPref } from '../../lib/notificationPrefs';

vi.mock('../widgets/todo/todoChime', () => ({ playArrival: vi.fn(() => false) }));

const REQ = { source: 'mnemosyne-mcp', sourceName: 'Mnemosyne MCP Server' };

const filed = (added: number, titles?: string[]): TodoArrival => arrivalFrom(
  REQ, { ok: true, listKey: 'wip', listLabel: 'En cours', added, created: false, ...(titles ? { titles } : {}) }, 1,
) as TodoArrival;

const changed = (
  kind: 'changed' | 'agenda',
  ops: Array<{ op: string; ok: boolean; subject?: string; at?: number; allDay?: boolean }>,
): TodoArrival => changeArrivalFrom(REQ, ops, 1, kind) as TodoArrival;

/** A Thursday afternoon, so the printed time is unmistakably a time. */
const THU_1430 = new Date(2026, 8, 17, 14, 30).getTime();

/**
 * 🚨 The sound preference is GLOBAL and one case here CLICKS the mute button —
 * which wrote `false` for every test declared after it. The chime assertions
 * passed only because they happened to sit above that one, so a case added at
 * the bottom of this file failed for a reason that had nothing to do with it.
 * A test that depends on its own position is a test that will lie eventually.
 */
beforeEach(() => {
  resetArrivals();
  writeNotificationPref('agentArrivalSound', true);
  vi.mocked(playArrival).mockClear();
});

describe('TodoArrivalCard', () => {
  it('draws nothing when nothing has arrived', () => {
    const { container } = render(<TodoArrivalCard />);
    expect(container.firstChild).toBeNull();
  });

  /**
   * The defect, pinned. Three kinds of news, three headers: a card whose body
   * says things were REMOVED must not be headed "filed".
   *
   * Asserted against the real English strings rather than key names, because
   * that is what a person reads, and the bug was a contradiction between two
   * lines of prose that both resolved perfectly.
   */
  it('gives each kind of notice its OWN title', () => {
    pushArrival(filed(3));
    pushArrival(changed('changed', [{ op: 'remove', ok: true }]));
    pushArrival(changed('agenda', [{ op: 'remove', ok: true }]));
    render(<TodoArrivalCard />);

    expect(screen.getByText('Tasks filed by an agent')).toBeTruthy();
    expect(screen.getByText('Backlog changed by an agent')).toBeTruthy();
    expect(screen.getByText('Calendar changed by an agent')).toBeTruthy();
  });

  it('a card about REMOVALS is never headed "filed"', () => {
    pushArrival(changed('changed', [{ op: 'remove', ok: true }, { op: 'remove', ok: true }]));
    const { container } = render(<TodoArrivalCard />);
    expect(container.textContent).toContain('Backlog changed by an agent');
    expect(container.textContent).not.toContain('filed by an agent');
    expect(container.textContent).toContain('2 were taken out.');
  });

  it('a FILED notice names the list, the count and the app', () => {
    pushArrival(filed(3));
    const { container } = render(<TodoArrivalCard />);
    expect(container.textContent).toContain('3 tasks filed into');
    expect(container.textContent).toContain('En cours');
    expect(container.textContent).toContain('Mnemosyne MCP Server');
  });

  it('a single filed task reads in the singular', () => {
    pushArrival(filed(1));
    const { container } = render(<TodoArrivalCard />);
    expect(container.textContent).toContain('1 task filed into');
  });

  it('says nothing about removals when there were none', () => {
    pushArrival(changed('changed', [{ op: 'edit', ok: true }]));
    const { container } = render(<TodoArrivalCard />);
    expect(container.textContent).toContain('changed 1 thing in your backlog');
    expect(container.textContent).not.toContain('taken out');
  });

  it('the calendar card says the calendar, not the backlog', () => {
    pushArrival(changed('agenda', [{ op: 'remove', ok: true }, { op: 'edit', ok: true }]));
    const { container } = render(<TodoArrivalCard />);
    expect(container.textContent).toContain('2 appointments in your calendar');
    expect(container.textContent).toContain('1 was taken out.');
  });

  // 🚨 The chime is the second of the card's two channels, and it was silent
  // for two of the three kinds of notice. Freshness was measured on `added`
  // alone — which a `changed` or `agenda` notice carries as 0 by construction
  // — so a removal drew its card without a sound, while a filing rang.
  describe('the chime rings for every kind of notice', () => {
    it('rings for a filed notice', () => {
      pushArrival(filed(2));
      render(<TodoArrivalCard />);
      expect(playArrival).toHaveBeenCalledTimes(1);
    });

    it('rings for a CHANGED notice, which carries added: 0', () => {
      const notice = changed('changed', [{ op: 'remove', ok: true }]);
      expect(notice.added).toBe(0);
      pushArrival(notice);
      render(<TodoArrivalCard />);
      expect(playArrival).toHaveBeenCalledTimes(1);
    });

    it('rings for an AGENDA notice too', () => {
      pushArrival(changed('agenda', [{ op: 'edit', ok: true }]));
      render(<TodoArrivalCard />);
      expect(playArrival).toHaveBeenCalledTimes(1);
    });

    it('does not ring again for a notice it has already announced', () => {
      pushArrival(changed('changed', [{ op: 'remove', ok: true }]));
      const { rerender } = render(<TodoArrivalCard />);
      rerender(<TodoArrivalCard />);
      expect(playArrival).toHaveBeenCalledTimes(1);
    });
  });

  /**
   * 🚨 The defect Tony saw on 2026-09-11: "changed 1 appointment in your
   * calendar", and no way to learn which one short of opening the calendar and
   * comparing it against memory. The ops had the title and the start all along.
   */
  describe('it names what was touched', () => {
    it('prints the appointment and when it is', () => {
      pushArrival(changed('agenda', [
        { op: 'edit', ok: true, subject: 'Dentiste', at: THU_1430 },
      ]));
      const { container } = render(<TodoArrivalCard />);
      expect(container.textContent).toContain('Dentiste');
      // A time was measured, so a time is printed.
      expect(container.textContent).toMatch(/\d{1,2}:\d{2}/);
    });

    it('an ALL-DAY appointment is never given a time it does not have', () => {
      pushArrival(changed('agenda', [
        { op: 'edit', ok: true, subject: 'Congés', at: new Date(2026, 8, 19).getTime(), allDay: true },
      ]));
      const { container } = render(<TodoArrivalCard />);
      expect(container.textContent).toContain('Congés');
      // 00:00 is what a naive renderer would print for local midnight.
      expect(container.textContent).not.toMatch(/\d{1,2}:\d{2}/);
    });

    it('prints a task with no date at all rather than inventing one', () => {
      pushArrival(changed('changed', [{ op: 'complete', ok: true, subject: 'Relire le devis' }]));
      const { container } = render(<TodoArrivalCard />);
      expect(container.textContent).toContain('Relire le devis');
      expect(container.textContent).not.toMatch(/\d{1,2}:\d{2}/);
    });

    it('marks the ones that are GONE apart from the ones that were edited', () => {
      pushArrival(changed('agenda', [
        { op: 'remove', ok: true, subject: 'Réunion annulée', at: THU_1430 },
      ]));
      render(<TodoArrivalCard />);
      const line = screen.getByText('Réunion annulée');
      expect(line.style.textDecoration).toBe('line-through');
    });

    it('says nothing about an op it could not name, and still counts it', () => {
      pushArrival(changed('agenda', [
        { op: 'edit', ok: true, subject: 'Dentiste', at: THU_1430 },
        { op: 'edit', ok: true },
      ]));
      const { container } = render(<TodoArrivalCard />);
      expect(container.textContent).toContain('Dentiste');
      // 🎭 The remainder is counted from the ACTS, not from the printed lines:
      // one thing moved that the notice cannot name, and it must still show up.
      // It is the ONLY place that act appears now that the demoted line says
      // just who wrote — which is why this assertion carries more than it did.
      expect(container.textContent).toContain('+1 more');
    });

    it('stops at three names and counts the rest', () => {
      pushArrival(changed('changed', ['a', 'b', 'c', 'd', 'e'].map(s => ({
        op: 'edit', ok: true, subject: `task ${s}`,
      }))));
      const { container } = render(<TodoArrivalCard />);
      expect(container.textContent).toContain('task a');
      expect(container.textContent).toContain('task c');
      expect(container.textContent).not.toContain('task d');
      expect(container.textContent).toContain('+2 more');
    });
  });

  /**
   * 🚨 Second look on 2026-09-11: the names were there, and they were in the
   * smallest type UNDER the one line that never changes. "Mnemosyne MCP Server
   * changed 1 appointment" is provenance; the appointment is the news.
   */
  describe('the appointment reads louder than the sender', () => {
    const sentence = 'Mnemosyne MCP Server changed 1 appointment in your calendar.';

    it('puts the name above the sender, and in bigger type', () => {
      pushArrival(changed('agenda', [{ op: 'edit', ok: true, subject: 'Dentiste', at: THU_1430 }]));
      const { container } = render(<TodoArrivalCard />);
      const name = screen.getByText('Dentiste');
      const line = screen.getByText('by Mnemosyne MCP Server');

      expect(parseFloat(name.style.fontSize)).toBeGreaterThan(parseFloat(line.style.fontSize));
      // DOCUMENT_POSITION_FOLLOWING: the provenance comes AFTER the name.
      expect(name.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(container).toBeTruthy();
    });

    /**
     * 🚨 Seen on screen 2026-09-11: the demoted line ran to TWO lines, under a
     * header that already says "Calendar changed by an agent" and over a list
     * that already shows the appointment. Three ways of saying the same thing,
     * and the only word in it that appeared nowhere else was the sender's.
     */
    it('keeps only the sender once the names say the rest', () => {
      pushArrival(changed('agenda', [{ op: 'edit', ok: true, subject: 'Dentiste', at: THU_1430 }]));
      const { container } = render(<TodoArrivalCard />);
      expect(screen.getByText('by Mnemosyne MCP Server')).toBeTruthy();
      expect(container.textContent).not.toContain('changed 1 appointment in your calendar');
    });

    /**
     * 🚨 The count survives being dropped from that line — the lines ARE the
     * count — but a REMOVAL among the ones too many to show would vanish with
     * it, and that is the half nothing can undo.
     */
    it('still reports removals it could not fit on screen', () => {
      pushArrival(changed('agenda', [
        ...['a', 'b', 'c'].map(s => ({ op: 'edit', ok: true, subject: `RDV ${s}` })),
        { op: 'remove', ok: true, subject: 'RDV annulé' },
      ]));
      const { container } = render(<TodoArrivalCard />);
      expect(container.textContent).not.toContain('RDV annulé');
      expect(container.textContent).toContain('+1 more');
      expect(container.textContent).toContain('1 was taken out.');
    });

    /**
     * 🚨 Demoting the sentence unconditionally would have left a `filed`
     * notice — and any batch whose ops could not be named — with nothing but
     * one muted 10.5px line. The type shrinks only when something took its
     * place above it.
     */
    it('leaves the sentence full size when there is no name above it', () => {
      pushArrival(filed(3));
      render(<TodoArrivalCard />);
      const line = screen.getByText('3 tasks filed into “En cours” by Mnemosyne MCP Server.');
      expect(parseFloat(line.style.fontSize)).toBeGreaterThan(11);
    });

    it('an unnameable batch keeps its sentence full size too', () => {
      pushArrival(changed('agenda', [{ op: 'edit', ok: true }]));
      render(<TodoArrivalCard />);
      expect(parseFloat(screen.getByText(sentence).style.fontSize)).toBeGreaterThan(11);
    });
  });

  /**
   * 🚨 "RDV Léa Martin (atelier …" — a name cut by the card is a name the
   * human cannot check, which is the whole point of printing it.
   */
  describe('a long name can be unfolded', () => {
    const LONG = 'RDV Léa Martin (atelier, présentation et devis du printemps 2027)';
    const long = () => changed('agenda', [{ op: 'edit', ok: true, subject: LONG, at: THU_1430 }]);

    it('a name that fits gets no control at all', () => {
      pushArrival(changed('agenda', [{ op: 'edit', ok: true, subject: 'Dentiste' }]));
      render(<TodoArrivalCard />);
      expect(screen.queryByLabelText('Show the full name')).toBeNull();
    });

    it('unfolding stops the name being clipped', () => {
      pushArrival(long());
      render(<TodoArrivalCard />);
      // Folded, the name is one clipped line: the text is in the DOM, the box
      // is what hides it, so the style IS the assertion here.
      expect(screen.getByText(LONG).style.whiteSpace).toBe('nowrap');

      fireEvent.click(screen.getByLabelText('Show the full name'));
      expect(screen.getByText(LONG).style.whiteSpace).toBe('normal');
      expect(screen.getByLabelText('Shorten it again')).toBeTruthy();

      fireEvent.click(screen.getByLabelText('Shorten it again'));
      expect(screen.getByText(LONG).style.whiteSpace).toBe('nowrap');
    });

    it('unfolding does NOT take you to the calendar', () => {
      const spy = vi.fn();
      window.addEventListener('mnemo:open-agenda', spy);
      pushArrival(long());
      render(<TodoArrivalCard />);
      fireEvent.click(screen.getByLabelText('Show the full name'));
      expect(spy).not.toHaveBeenCalled();
    });

    /**
     * 🚨 A notice's key is `app::kind`, so this very card comes back for the
     * NEXT appointment the same agent touches. A fold remembered by position
     * would open a name the human never asked to see.
     */
    it('does not carry the fold over to the next appointment', () => {
      pushArrival(long());
      const { rerender } = render(<TodoArrivalCard />);
      fireEvent.click(screen.getByLabelText('Show the full name'));
      expect(screen.getByText(LONG).style.whiteSpace).toBe('normal');

      const OTHER = 'RDV Sophie Marchand (renouvellement du contrat annuel)';
      closeArrival('mnemosyne-mcp::agenda');
      pushArrival(changed('agenda', [{ op: 'edit', ok: true, subject: OTHER }]));
      rerender(<TodoArrivalCard />);
      expect(screen.getByText(OTHER).style.whiteSpace).toBe('nowrap');
    });
  });

  /**
   * 🚨 The other half of the same report: the card was a dead end. It used to
   * carry a written refusal to grow an "open it" control, for want of an event
   * that opens a CLOSED window — which is the only state that matters here.
   */
  describe('it is a destination', () => {
    const listen = (name: string) => {
      const spy = vi.fn();
      window.addEventListener(name, spy);
      return spy;
    };

    it('a calendar card opens the calendar', () => {
      const agenda = listen('mnemo:open-agenda');
      pushArrival(changed('agenda', [{ op: 'edit', ok: true, subject: 'Dentiste' }]));
      render(<TodoArrivalCard />);
      fireEvent.click(screen.getByText('Dentiste'));
      expect(agenda).toHaveBeenCalledTimes(1);
    });

    it('a backlog card opens the backlog, not the calendar', () => {
      const todo = listen('mnemo:open-todo');
      const agenda = listen('mnemo:open-agenda');
      pushArrival(changed('changed', [{ op: 'edit', ok: true, subject: 'Relire le devis' }]));
      render(<TodoArrivalCard />);
      fireEvent.click(screen.getByText('Relire le devis'));
      expect(todo).toHaveBeenCalledTimes(1);
      expect(agenda).not.toHaveBeenCalled();
    });

    it('a FILED card carries the LIST it wrote into, not just "open the backlog"', () => {
      // 🚨 The card had named the list all along; the destination never
      // travelled with the request, so the backlog opened on whatever tab
      // happened to be up. Field report, Tony, 2026-09-11.
      pushArrival(filed(2));
      render(<TodoArrivalCard />);
      fireEvent.click(screen.getByText('Tasks filed by an agent'));
      expect(consumeTodoDeepLink()).toEqual({ listKey: 'wip' });
    });

    it('a CHANGED card names no list, because it may span several or none', () => {
      // 🎭 Sending someone to a list the notice never named would be the card
      // inventing a destination.
      pushArrival(changed('changed', [{ op: 'edit', ok: true, subject: 'Relire le devis' }]));
      render(<TodoArrivalCard />);
      fireEvent.click(screen.getByText('Relire le devis'));
      expect(consumeTodoDeepLink()).toBeNull();
    });

    it('a FILED card opens the backlog too', () => {
      const todo = listen('mnemo:open-todo');
      pushArrival(filed(2));
      render(<TodoArrivalCard />);
      fireEvent.click(screen.getByText('Tasks filed by an agent'));
      expect(todo).toHaveBeenCalledTimes(1);
    });

    /**
     * ⚖️ Opening must NOT close the card. An appointment an agent removed is
     * not in the calendar you are being taken to: this line is the last trace
     * of it anywhere, and the calendar has no archive.
     */
    it('leaves the card up, because a removed thing exists nowhere else', () => {
      pushArrival(changed('agenda', [{ op: 'remove', ok: true, subject: 'Réunion annulée' }]));
      render(<TodoArrivalCard />);
      fireEvent.click(screen.getByText('Réunion annulée'));
      expect(readArrivals()).toHaveLength(1);
    });

    it('the dismiss and sound buttons do NOT take you anywhere', () => {
      const agenda = listen('mnemo:open-agenda');
      pushArrival(changed('agenda', [{ op: 'edit', ok: true, subject: 'Dentiste' }]));
      const { container } = render(<TodoArrivalCard />);
      // The two icon controls sit INSIDE the clickable card: without a stopped
      // propagation, muting the chime also flies you to the calendar.
      const [soundBtn] = [...container.querySelectorAll('button')];
      fireEvent.click(soundBtn as HTMLElement);
      expect(agenda).not.toHaveBeenCalled();
      fireEvent.click(screen.getByLabelText('Dismiss'));
      expect(agenda).not.toHaveBeenCalled();
      expect(readArrivals()).toHaveLength(0);
    });
  });

  /**
   * 🚨 The door that drew nothing. Filing an appointment went through
   * `agendaBridge`, which pushed no notice at all — so an agent could put a
   * whole afternoon in the human's week in silence.
   */
  describe('an agent that FILES appointments says so', () => {
    const filedAgenda = (...ev: Array<{ title: string; startAt: number; allDay?: boolean }>): TodoArrival =>
      filedAgendaArrivalFrom(REQ, ev, 1) as TodoArrival;

    it('is headed as a filing, never as a change', () => {
      pushArrival(filedAgenda({ title: 'Dentiste', startAt: THU_1430 }));
      const { container } = render(<TodoArrivalCard />);
      expect(screen.getByText('Appointments filed by an agent')).toBeTruthy();
      expect(container.textContent).not.toContain('changed');
      expect(container.textContent).toContain('Dentiste');
    });

    /**
     * 🚨 The remainder is counted from `added` here. This kind carries no
     * `changed`, so a card reading it would print "+0 more" over three names
     * out of five — the count silently disagreeing with the list beside it.
     */
    it('names three and counts the rest', () => {
      pushArrival(filedAgenda(...['a', 'b', 'c', 'd', 'e'].map((n, i) => ({
        title: `RDV ${n}`, startAt: THU_1430 + i,
      }))));
      const { container } = render(<TodoArrivalCard />);
      expect(container.textContent).toContain('RDV a');
      expect(container.textContent).toContain('RDV c');
      expect(container.textContent).not.toContain('RDV d');
      expect(container.textContent).toContain('+2 more');
    });

    /**
     * The sentence is the fallback, and it has to be right when it is the only
     * thing there: a plan whose titles were all unreadable names nothing, so
     * the card falls back to saying how many landed and who put them there.
     */
    it('falls back to the count when it can name nothing', () => {
      pushArrival({
        kind: 'agendaFiled', key: 'k', source: 'mnemosyne-mcp',
        sourceName: 'Mnemosyne MCP Server', added: 1, created: false, at: 1,
      });
      const { container } = render(<TodoArrivalCard />);
      expect(container.textContent).toContain('put 1 appointment in your calendar');
    });

    it('takes you to the calendar, not the backlog', () => {
      const agenda = vi.fn();
      const todo = vi.fn();
      window.addEventListener('mnemo:open-agenda', agenda);
      window.addEventListener('mnemo:open-todo', todo);
      pushArrival(filedAgenda({ title: 'Dentiste', startAt: THU_1430 }));
      render(<TodoArrivalCard />);
      fireEvent.click(screen.getByText('Dentiste'));
      expect(agenda).toHaveBeenCalledTimes(1);
      expect(todo).not.toHaveBeenCalled();
    });

    it('rings, like every other kind of notice', () => {
      pushArrival(filedAgenda({ title: 'Dentiste', startAt: THU_1430 }));
      render(<TodoArrivalCard />);
      expect(playArrival).toHaveBeenCalledTimes(1);
    });
  });

  it('the human can close one, and only that one', () => {
    pushArrival(filed(2));
    pushArrival(changed('agenda', [{ op: 'remove', ok: true }]));
    render(<TodoArrivalCard />);
    expect(readArrivals()).toHaveLength(2);
    fireEvent.click(screen.getAllByLabelText('Dismiss')[0] as HTMLElement);
    expect(readArrivals()).toHaveLength(1);
  });
});

/**
 * What a filing SAYS. Field report, Tony, 2026-09-11, on a card reading
 * "1 task filed into Backlinks & annuaires": « pourquoi j'ai pas eu le nom de
 * la task ? » and « by Mnemosyne OS MCP, retour à la ligne, en plus petit
 * discret ».
 *
 * Both halves have ONE cause. The footer switches on whether there are names
 * to show: with names it becomes the attribution alone, small and muted, on
 * its own line; with none it falls back to printing the whole sentence with
 * the "by …" inside it. So naming the task fixes the attribution for free.
 */
describe('TodoArrivalCard — a filing names what it filed', () => {
  it('prints the task, not just how many', () => {
    pushArrival(filed(1, ['Relancer Dupont']));
    render(<TodoArrivalCard />);
    expect(screen.getByText('Relancer Dupont')).toBeTruthy();
  });

  it('puts the attribution on its own line once there are names', () => {
    pushArrival(filed(1, ['Relancer Dupont']));
    const { container } = render(<TodoArrivalCard />);
    const byLine = Array.from(container.querySelectorAll('div'))
      .find(d => d.childElementCount === 0 && /Mnemosyne MCP Server/.test(d.textContent ?? ''));
    expect(byLine).toBeTruthy();
    // Its own line: the sentence about the list is NOT in it.
    expect(byLine?.textContent).not.toMatch(/En cours/);
  });

  it('still says how many more it could not name', () => {
    // 🚨 The count comes from `added` for a filing — reading `changed` there
    // said "+0 more" over three names out of twelve. The bug could not be seen
    // before, because a filing had no names at all.
    pushArrival(filed(12, ['a', 'b', 'c', 'd', 'e', 'f']));
    render(<TodoArrivalCard />);
    expect(screen.getByText(/9/)).toBeTruthy();
  });

  it('keeps the old sentence when it cannot name anything', () => {
    // An agent that filed without reporting titles still gets an honest card.
    pushArrival(filed(3));
    render(<TodoArrivalCard />);
    expect(screen.getByText(/En cours/)).toBeTruthy();
  });
});
