// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CockpitHudLayer.test.tsx — the layer draws what the store holds, goes away
 * behind a maximized window, moves a card by pointer events (never mouse
 * events), and hands a card to the plane with its screen spot converted.
 *
 * The clock is the other half: "seen N ago" comes from the module's stamp,
 * and the silence line appears only once the module itself has gone quiet.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import CockpitHudLayer from './CockpitHudLayer';
import { publishCards, pinCard, pinnedIds, getCockpitState, resetCockpitForTests, COCKPIT_CHANGE_EVENT } from './cockpitStore';
import { cardKey, MUTE_AFTER_MS, JUST_DONE_MS, STATE_DOUBT_MS } from './cockpitModel';
import { COCKPIT_TICK_MS } from './useCockpitClock';
import * as pan from '../canvasPan';
import { resetCockpitFieldsForTests } from './useCockpitFields';
import CockpitFieldMenu from './CockpitFieldMenu';
import { getCockpitPalette, resetCockpitPaletteForTests } from './useCockpitPalette';
import { PALETTE_KEY } from './cockpitPalette';
import { PREVIEW_NOTE_EVENT, resetPendingNoteForTests } from '../../../lib/noteDeepLink';
import { mockMnemo } from '../../../../../test/setup';

const SRC = '@mnemosyne-plugins/ariadne';

function seed(now: number, seenAgoMs = 12_000) {
  publishCards(SRC, [{
    id: 'a', title: 'Widget épinglable', mark: { label: 'CC', tint: '#e07a3f' },
    status: 'main', seenAt: new Date(now - seenAgoMs).toISOString(), lines: ['5 files'], tone: 'live',
  }], now);
  pinCard(SRC, 'a', { level: 'hud', at: { x: 100, y: 60 } });
}

beforeEach(() => {
  resetCockpitForTests();
  resetCockpitFieldsForTests();
  resetCockpitPaletteForTests();
  resetPendingNoteForTests();
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-09-05T20:00:00.000Z'));
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

/**
 * A floating card is the one that follows the human onto every desktop, so it
 * is the one that has to say where it belongs (Tony, 2026-09-11). These pin
 * the two readings and the silence: a named home, a project nobody claims, and
 * a card with no project saying nothing at all.
 */
describe('CockpitHudLayer — where the card belongs', () => {
  const boards = [
    { id: 'os', name: 'dev OS', project: 'c:/dev/os' },
    { id: 'cafe', name: 'Bakery shop' },
  ];

  function seedWithTree(tree: string | null) {
    publishCards(SRC, [{
      id: 'a', title: 'Widget épinglable', mark: { label: 'CC', tint: '#e07a3f' },
      seenAt: new Date(Date.now()).toISOString(), lines: [], tone: 'live', tree,
    }], Date.now());
    pinCard(SRC, 'a', { level: 'hud', at: { x: 100, y: 60 } });
  }

  it('names the desktop that answers for its project', () => {
    seedWithTree('C:/dev/os');
    const { container } = render(<CockpitHudLayer hidden={false} desktops={boards} />);
    const chip = container.querySelector('[data-cockpit-home]') as HTMLElement;
    expect(chip).toBeTruthy();
    expect(chip.getAttribute('data-cockpit-home')).toBe('dev OS');
    expect(chip.textContent).toContain('dev OS');
  });

  it('shows the project, not a desktop, when no board answers for it', () => {
    seedWithTree('C:/dev/bakery-shop');
    const { container } = render(<CockpitHudLayer hidden={false} desktops={boards} />);
    const chip = container.querySelector('[data-cockpit-home]') as HTMLElement;
    // 🎭 The empty attribute IS the state: a project with no home, which is
    // what can still be anchored — never a desktop name nobody chose.
    expect(chip.getAttribute('data-cockpit-home')).toBe('');
    expect(chip.textContent).toContain('bakery-shop');
  });

  it('says nothing about a card that carries no project', () => {
    seedWithTree(null);
    const { container } = render(<CockpitHudLayer hidden={false} desktops={boards} />);
    expect(container.querySelector('[data-cockpit-home]')).toBeNull();
  });

  it('still names the project when the host passes no desktops', () => {
    // The project is a fact of the CARD; only the home needs a board list. A
    // host that has not wired one gets the honest half rather than nothing.
    seedWithTree('C:/dev/os');
    const { container } = render(<CockpitHudLayer hidden={false} />);
    const chip = container.querySelector('[data-cockpit-home]') as HTMLElement;
    expect(chip.getAttribute('data-cockpit-home')).toBe('');
  });
});

describe('CockpitHudLayer', () => {
  it('renders nothing while no card is pinned', () => {
    const { container } = render(<CockpitHudLayer hidden={false} />);
    expect(container.firstChild).toBeNull();
  });

  it('draws a pinned card with its mark, status and "seen N ago" line', () => {
    seed(Date.now());
    render(<CockpitHudLayer hidden={false} />);
    expect(screen.getByText('Widget épinglable')).toBeTruthy();
    expect(screen.getByText('CC')).toBeTruthy();
    expect(screen.getByText('main')).toBeTruthy();
    expect(screen.getByText('seen 12 s ago')).toBeTruthy();
    expect(screen.queryByText(/no news from the module/)).toBeNull();
  });

  it('goes behind a maximized window — i.e. renders nothing — and comes back', () => {
    seed(Date.now());
    const { container, rerender } = render(<CockpitHudLayer hidden={true} />);
    expect(container.firstChild).toBeNull();
    rerender(<CockpitHudLayer hidden={false} />);
    expect(screen.getByText('Widget épinglable')).toBeTruthy();
  });

  it('says the module went quiet once it stopped publishing, on the tick', () => {
    seed(Date.now());
    render(<CockpitHudLayer hidden={false} />);
    act(() => { vi.advanceTimersByTime(MUTE_AFTER_MS + COCKPIT_TICK_MS); });
    expect(screen.getByText(/no news from the module for/)).toBeTruthy();
  });

  it('moves the card with pointer events and writes the pin once, on release', () => {
    seed(Date.now());
    vi.spyOn(pan, 'getCanvasViewport').mockReturnValue({ w: 1200, h: 800 });
    render(<CockpitHudLayer hidden={false} />);
    const header = screen.getByTitle('Drag to move');
    fireEvent.pointerDown(header, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 60, clientY: 40 });
    // Not committed yet: the store still holds the start.
    expect(getCockpitState().pins[cardKey(SRC, 'a')]).toMatchObject({ x: 100, y: 60 });
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 60, clientY: 40 });
    expect(getCockpitState().pins[cardKey(SRC, 'a')]).toMatchObject({ x: 150, y: 90 });
  });

  it('a press that did not travel is not a move — and writes nothing', () => {
    seed(Date.now());
    render(<CockpitHudLayer hidden={false} />);
    // The store announces every persisted pin change; a click must not be one.
    const wrote = vi.fn();
    window.addEventListener(COCKPIT_CHANGE_EVENT, wrote);
    const header = screen.getByTitle('Drag to move');
    fireEvent.pointerDown(header, { button: 0, pointerId: 2, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(window, { pointerId: 2, clientX: 11, clientY: 11 });
    fireEvent.pointerUp(window, { pointerId: 2, clientX: 11, clientY: 11 });
    window.removeEventListener(COCKPIT_CHANGE_EVENT, wrote);
    expect(getCockpitState().pins[cardKey(SRC, 'a')]).toMatchObject({ x: 100, y: 60 });
    expect(wrote).not.toHaveBeenCalled();
  });

  it('hands the card to the plane under the spot it occupied on screen', () => {
    seed(Date.now());
    vi.spyOn(pan, 'getCanvasPan').mockReturnValue({ x: 20, y: 10 });
    vi.spyOn(pan, 'getCanvasZoom').mockReturnValue(0.5);
    render(<CockpitHudLayer hidden={false} />);
    fireEvent.click(screen.getByLabelText('Card options'));
    fireEvent.click(screen.getByText('Put on the board'));
    const pin = getCockpitState().pins[cardKey(SRC, 'a')];
    expect(pin).toMatchObject({ level: 'plane', x: (100 - 20) / 0.5, y: (60 - 10) / 0.5 });
    // Gone from this level.
    expect(screen.queryByText('Widget épinglable')).toBeNull();
  });

  it('draws the measured lines, and the switch in the menu takes one away everywhere', () => {
    seed(Date.now());
    publishCards(SRC, [{
      id: 'a', title: 'Widget épinglable', status: 'main', tone: 'live',
      seenAt: new Date(Date.now() - 12_000).toISOString(),
      stats: {
        startedAt: new Date(Date.now() - 3 * 3_600_000).toISOString(),
        lastAt: new Date().toISOString(),
        files: 61, subagents: 0, transcript: 'C:/t/sess.jsonl',
      },
    }], Date.now());
    render(<CockpitHudLayer hidden={false} />);
    expect(screen.getByText('⏱ 3 h')).toBeTruthy();
    expect(screen.getByText('📝 61 files')).toBeTruthy();
    expect(screen.getByText('🤖 0 subagents')).toBeTruthy();

    fireEvent.click(screen.getByLabelText('Card options'));
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Duration' }));
    expect(screen.queryByText('⏱ 3 h')).toBeNull();
    expect(screen.getByText('📝 61 files')).toBeTruthy();

    // And the named button puts it back.
    fireEvent.click(screen.getByRole('menuitem', { name: 'Show every line' }));
    expect(screen.getByText('⏱ 3 h')).toBeTruthy();
  });

  it('writes the conversation as Markdown and opens it, on a press', async () => {
    seed(Date.now());
    // Stated here, not inherited: `restoreAllMocks` between tests drops the
    // shared setup's resolved value, and the card would read the empty answer
    // as a refusal — a green test measuring the wrong branch.
    mockMnemo.cockpit.exportMarkdown.mockResolvedValue({
      success: true, data: { file: 'C:/t/s/conversation.md', turns: 12, skipped: 40 },
    });
    publishCards(SRC, [{
      id: 'a', title: 'WIDGET CLAUDE ASSIST', tone: 'live',
      stats: { files: 61, transcript: 'C:/t/sess.jsonl' },
    }], Date.now());
    render(<CockpitHudLayer hidden={false} />);
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Write the conversation as a Markdown document and open it'));
    });
    expect(mockMnemo.cockpit.exportMarkdown).toHaveBeenCalledWith(expect.objectContaining({
      transcript: 'C:/t/sess.jsonl', title: 'WIDGET CLAUDE ASSIST',
      who: { human: 'Human', assistant: 'Assistant' },
    }));
    // What the document holds is SAID.
    expect(screen.getByText(/12 turns written \(40 tool\/thinking lines left out\)/)).toBeTruthy();
    /**
     * ⚖️ This line used to assert `openInOS`, and that was the decision the
     * field overturned (2026-09-09: « les boutons ici ça m'ouvre explorer »).
     * The document goes to the host's own reader now; the destination itself
     * is pinned in "the document button on a card" at the end of this file.
     * Here it is enough that the OS was NOT asked.
     */
    expect(mockMnemo.dialog.openInOS).not.toHaveBeenCalled();
  });

  /**
   * ⛔ There used to be a test here pinning a 📂 button that opened the session
   * FOLDER. The button is gone (2026-09-11, « ce bouton sert à rien, on a pas
   * besoin d'aller dans le dossier juste lire les docs ») and so is its test —
   * a pinned test for a removed control is how a control comes back.
   *
   * Nothing replaces it. The card's remaining control is the document button,
   * pinned in "the document button on a card" at the end of this file: the
   * written `.md` goes to the Notes app, and `openInOS` survives only as the
   * fallback for a format Notes cannot render — a real FILE with a real
   * extension, which is the only shape that handler was ever able to accept.
   */

  it('folds to name, state and duration on a double-click of the NAME, and remembers it per card', () => {
    publishCards(SRC, [{
      id: 'a', title: 'WIDGET CLAUDE ASSIST', status: 'writing tests', state: 'working', tone: 'live',
      lines: ['main · 61 files'],
      stats: {
        startedAt: new Date(Date.now() - 3 * 3_600_000).toISOString(),
        lastAt: new Date().toISOString(), files: 61, transcript: 'C:/t/s.jsonl',
      },
    }], Date.now());
    pinCard(SRC, 'a', { level: 'hud', at: { x: 10, y: 10 } });
    render(<CockpitHudLayer hidden={false} />);
    expect(screen.getByText('writing tests')).toBeTruthy();

    fireEvent.doubleClick(screen.getByText('WIDGET CLAUDE ASSIST'));
    // The name, the state and the duration survive; everything else is gone.
    expect(screen.getByText('WIDGET CLAUDE ASSIST')).toBeTruthy();
    expect(screen.getByText('working')).toBeTruthy();
    expect(screen.getByText('⏱ 3 h')).toBeTruthy();
    expect(screen.queryByText('writing tests')).toBeNull();
    expect(screen.queryByText('main · 61 files')).toBeNull();
    expect(screen.queryByText('📝 61 files')).toBeNull();
    // Folding is the card's own business, and it is remembered.
    expect(getCockpitState().pins[cardKey(SRC, 'a')]!.collapsed).toBe(true);

    fireEvent.doubleClick(screen.getByText('WIDGET CLAUDE ASSIST'));
    expect(screen.getByText('writing tests')).toBeTruthy();
    expect(getCockpitState().pins[cardKey(SRC, 'a')]!.collapsed).toBe(false);
  });

  it('says a finished task JUST finished while the update is fresh, and stops saying it after', () => {
    publishCards(SRC, [{ id: 'a', title: 'T', state: 'done', tone: 'idle' }], Date.now());
    pinCard(SRC, 'a', { level: 'hud', at: { x: 10, y: 10 } });
    render(<CockpitHudLayer hidden={false} />);
    expect(screen.getByText('just finished')).toBeTruthy();
    expect(screen.queryByText('finished')).toBeNull();

    act(() => { vi.advanceTimersByTime(JUST_DONE_MS + COCKPIT_TICK_MS); });
    expect(screen.getByText('finished')).toBeTruthy();
    expect(screen.queryByText('just finished')).toBeNull();
  });

  it('unpins from the menu', () => {
    seed(Date.now());
    render(<CockpitHudLayer hidden={false} />);
    fireEvent.click(screen.getByLabelText('Card options'));
    fireEvent.click(screen.getByText('Unpin'));
    expect(getCockpitState().pins).toEqual({});
  });
});

describe('a card that is not being confirmed any more', () => {
  it('says the delay ONCE — the silence line, not the same number twice', () => {
    const now = Date.now();
    // Published and seen at the same instant: an agent's own card, where the
    // two facts collapse. The screen used to print "vu il y a 8 min" and
    // "module muet depuis 8 min", one above the other (field, 2026-09-06).
    seed(now, 0);
    render(<CockpitHudLayer hidden={false} />);
    act(() => { vi.advanceTimersByTime(MUTE_AFTER_MS + COCKPIT_TICK_MS); });

    expect(document.querySelector('[data-cockpit-muted]')).not.toBeNull();
    // 🪤 The locale here is English. A French matcher would pass by never
    // matching anything — the absence has to be asserted in the language the
    // component actually renders.
    expect(screen.queryByText(/seen .* ago/i)).toBeNull();
  });

  it('draws no silence line on a DATED MEASURE: its module closing does not make it stale', () => {
    const now = Date.now();
    publishCards(SRC, [{ id: 'a', title: 'Scan', seenAt: new Date(now - 60_000).toISOString(), lines: ['High 3'], tone: 'alert', snapshot: true }], now);
    pinCard(SRC, 'a', { level: 'hud', at: { x: 100, y: 60 } });
    render(<CockpitHudLayer hidden={false} />);
    act(() => { vi.advanceTimersByTime(MUTE_AFTER_MS * 4); });
    expect(document.querySelector('[data-cockpit-muted]')).toBeNull();
    expect(screen.getByText(/seen .* ago/i)).toBeTruthy();
  });

  it('keeps BOTH when they are different facts', () => {
    const now = Date.now();
    // The module is publishing, and says its subject was last seen long ago:
    // two numbers, two meanings, both kept.
    seed(now, 45 * 60_000);
    render(<CockpitHudLayer hidden={false} />);
    act(() => { vi.advanceTimersByTime(COCKPIT_TICK_MS); });

    expect(document.querySelector('[data-cockpit-muted]')).toBeNull();
    expect(screen.getByText(/seen .* ago/i)).toBeTruthy();
  });

  const pill = () => document.querySelector('[data-cockpit-state]') as HTMLElement | null;

  function seedState(state: 'working' | 'done' | 'waiting', now: number, attention = false) {
    publishCards(SRC, [{
      id: 'a', title: 'Session', state, seenAt: new Date(now).toISOString(),
      tone: 'live', lines: [], attention,
    }], now);
    pinCard(SRC, 'a', { level: 'hud', at: { x: 10, y: 10 } });
    render(<CockpitHudLayer hidden={false} />);
  }

  it('keeps a running state in colour across the silence LINE, and drops it only at doubt', () => {
    /**
     * Rewritten on field evidence (2026-09-08). This test used to pin the
     * greying at MUTE_AFTER_MS, and that was sound for a POLLING module. It
     * was wrong for an agent card, which publishes at discrete events: 30 s
     * of quiet is a session's NORMAL gap, so every agent pill was grey
     * essentially always and the colour never reached the board. The measured
     * silence line still appears at 30 s; what moved is when the host stops
     * repeating the agent's own claim in confident colour.
     */
    seedState('working', Date.now());
    expect(pill()?.hasAttribute('data-cockpit-state-stale')).toBe(false);
    // The attribute alone proves nothing: it is set beside the colour, so a
    // pill that stayed live-coloured would still carry it. What the reader
    // sees is the COLOUR.
    expect(pill()?.style.color).toContain('--accent-success');

    act(() => { vi.advanceTimersByTime(MUTE_AFTER_MS + COCKPIT_TICK_MS); });
    // The two facts now coexist, which is the honest reading: the agent said
    // it is working, and the host has not heard from it for 30 s.
    expect(document.querySelector('[data-cockpit-muted]')).toBeTruthy();
    expect(pill()?.hasAttribute('data-cockpit-state-stale')).toBe(false);
    expect(pill()?.style.color).toContain('--accent-success');
    expect(pill()?.style.border).toContain('solid');

    act(() => { vi.advanceTimersByTime(STATE_DOUBT_MS + COCKPIT_TICK_MS); });
    /**
     * Past the doubt threshold the state is UNCONFIRMED, and this used to grey
     * it. Rewritten on field evidence (2026-09-09: « pourquoi j'ai des en
     * cours qui ont pas la couleur ») — greying pays for a distinction in
     * legibility, which is the mistake the cartridge's dashed-and-dimmed chips
     * had already made. The colour stays, the outline goes DASHED, and the
     * silence line underneath says for how long.
     */
    expect(pill()?.hasAttribute('data-cockpit-state-stale')).toBe(true);
    expect(pill()?.style.color).toContain('--accent-success');
    expect(pill()?.style.border).toContain('dashed');
    expect(pill()?.textContent).toBeTruthy();
  });

  /**
   * Found on the first « À regarder » of doc 110 (2026-09-26, « rien de
   * pulse »): the pulse was tied to the 30 s silence line, so a card that
   * asked for the human had stopped pulsing before anyone looked. An agent
   * that asked and stopped is silent by nature; the pulse follows DOUBT.
   */
  it('keeps an asking card pulsing through the silence line, and stops at doubt', () => {
    seedState('waiting', Date.now(), true);
    const view = () => document.querySelector('[data-cockpit-card]');
    expect(view()?.className).toContain('cockpit-attention');
    act(() => { vi.advanceTimersByTime(MUTE_AFTER_MS + COCKPIT_TICK_MS); });
    expect(document.querySelector('[data-cockpit-muted]')).toBeTruthy();
    expect(view()?.className).toContain('cockpit-attention');
    // The title is not dimmed either: the card is still live to the reader.
    expect((screen.getByText('Session') as HTMLElement).style.color).toContain('--text-primary');
    act(() => { vi.advanceTimersByTime(STATE_DOUBT_MS + COCKPIT_TICK_MS); });
    expect(view()?.className ?? '').not.toContain('cockpit-attention');
    expect((screen.getByText('Session') as HTMLElement).style.color).toContain('--text-secondary');
  });

  it('a stateless module card (a polling one) stops pulsing at the silence line', () => {
    const now = Date.now();
    publishCards(SRC, [{
      id: 'a', title: 'Widget', seenAt: new Date(now).toISOString(), tone: 'alert', lines: [], attention: true,
    }], now);
    pinCard(SRC, 'a', { level: 'hud', at: { x: 10, y: 10 } });
    render(<CockpitHudLayer hidden={false} />);
    const view = () => document.querySelector('[data-cockpit-card]');
    expect(view()?.className).toContain('cockpit-attention');
    act(() => { vi.advanceTimersByTime(MUTE_AFTER_MS + COCKPIT_TICK_MS); });
    expect(view()?.className ?? '').not.toContain('cockpit-attention');
  });

  it('never doubts a finished session, however long it stays quiet', () => {
    // A card that greys its own "terminé" is doubting a fact that can no
    // longer change: an agent that finished does not have to keep saying so.
    seedState('done', Date.now());
    act(() => { vi.advanceTimersByTime(STATE_DOUBT_MS * 6 + COCKPIT_TICK_MS); });
    expect(document.querySelector('[data-cockpit-muted]')).toBeTruthy();
    expect(pill()?.hasAttribute('data-cockpit-state-stale')).toBe(false);
    expect(pill()?.style.color).toContain('--accent-danger');
  });
});

describe('choosing how a state is painted', () => {
  /**
   * The seam, not the pieces. cockpitPalette.test.ts proves the tables and
   * cockpitFields proves the store; nothing exercised menu → store → card,
   * which is the half that has been wrong before on a board where every unit
   * was green (the To-do canvas layer, doc 96 §11).
   */
  function seedWorking() {
    const now = Date.now();
    publishCards(SRC, [{
      id: 'a', title: 'Session', state: 'working', seenAt: new Date(now).toISOString(),
      tone: 'live', lines: [],
    }], now);
    pinCard(SRC, 'a', { level: 'hud', at: { x: 10, y: 10 } });
    render(<><CockpitHudLayer hidden={false} /><CockpitFieldMenu /></>);
  }

  it('repaints every card the moment a palette is chosen in the menu', () => {
    seedWorking();
    const chip = () => document.querySelector('[data-cockpit-state]') as HTMLElement | null;
    expect(chip()?.style.color).toContain('--accent-success');

    // The real row, found the way a person finds it: by its name.
    const row = screen.getByRole('menuitemradio', { name: /red-green/i });
    expect(row.getAttribute('aria-checked')).toBe('false');
    act(() => { fireEvent.click(row); });

    // 🚨 Green is what a red-green palette exists to remove. If this still
    // says success, the choice reached storage and never reached the board.
    expect(chip()?.style.color).not.toContain('--accent-success');
    expect(chip()?.style.color).toContain('--accent-info');
    expect(screen.getByRole('menuitemradio', { name: /red-green/i }).getAttribute('aria-checked')).toBe('true');
  });

  it('brings the glyph with it, because colour alone cannot carry five states', () => {
    seedWorking();
    // The default board is untouched: nobody asked it to grow shapes.
    expect(document.querySelector('[data-cockpit-state]')?.textContent).not.toContain('▶');

    act(() => { fireEvent.click(screen.getByRole('menuitemradio', { name: /shapes only/i })); });
    expect(document.querySelector('[data-cockpit-state]')?.textContent).toContain('▶');
  });

  it('survives a reload, and an unreadable choice is not a diagnosis', async () => {
    seedWorking();
    act(() => { fireEvent.click(screen.getByRole('menuitemradio', { name: /blue-yellow/i })); });
    expect(getCockpitPalette()).toBe('tritanopia');

    // 🎭 Garbage in storage falls back to the DEFAULT, never to an accessible
    // palette: handing someone a compensating board they never asked for
    // states something about them that nobody measured.
    localStorage.setItem(PALETTE_KEY, 'deuteranopie');
    expect(getCockpitPalette()).toBe('default');
  });
});

describe('clearing the finished cards from the board', () => {
  /** The folded square: the count, and the press that unfolds the list. */
  const dock = () => document.querySelector('[data-cockpit-finished-dock]') as HTMLElement | null;
  /** « Close all », inside the unfolded list. */
  const bar = () => document.querySelector('[data-cockpit-clear-finished]') as HTMLElement | null;
  const unfold = () => { act(() => { fireEvent.click(dock()!); }); };

  function seed(cards: { id: string; state: string | null; level?: 'hud' | 'plane'; byHand?: boolean }[]) {
    const now = Date.now();
    publishCards(SRC, cards.map(c => ({
      id: c.id, title: c.id, state: c.state, seenAt: new Date(now).toISOString(), tone: 'live',
    })), now);
    for (const c of cards) {
      pinCard(SRC, c.id, {
        level: c.level ?? 'hud', at: { x: 10, y: 10 },
        ...(c.byHand ? {} : { unlessDismissed: true }),
      });
    }
  }

  it('offers the button only when something is finished, and says how many', () => {
    seed([{ id: 'w', state: 'working' }]);
    render(<CockpitHudLayer hidden={false} />);
    // ⛔ A control that is always there and does nothing four times out of
    // five teaches the person to stop reading it.
    expect(dock()).toBeNull();

    act(() => { publishCards(SRC, [{ id: 'w', title: 'w', state: 'done', tone: 'live' }], Date.now()); });
    expect(dock()).toBeTruthy();
    expect(dock()!.textContent).toContain('1');
  });

  it('clears them on one press, and leaves the rest of the board alone', () => {
    seed([{ id: 'd1', state: 'done' }, { id: 'd2', state: 'closed' }, { id: 'w', state: 'working' }]);
    render(<CockpitHudLayer hidden={false} />);
    expect(dock()!.textContent).toContain('2');

    unfold();
    expect(bar()!.textContent).toContain('2');
    act(() => { fireEvent.click(bar()!); });
    expect(bar()).toBeNull();
    expect(dock()).toBeNull();
    expect(pinnedIds(SRC)).toEqual(['w']);
  });

  it('shows up even when every finished card is on the PLANE', () => {
    /**
     * 🚨 The HUD is the only level the zoom does not shrink, so it is where a
     * control has to live. Returning null on an empty HUD would leave a board
     * of finished plane cards with nothing to clear them with, at exactly the
     * zoom where those cards are unreadable.
     */
    seed([{ id: 'd', state: 'done', level: 'plane' }]);
    render(<CockpitHudLayer hidden={false} />);
    expect(document.querySelectorAll('[data-cockpit-card]')).toHaveLength(0);
    expect(dock()).toBeTruthy();
  });

  it('stays out of the way of a maximized window, like the cards do', () => {
    seed([{ id: 'd', state: 'done' }]);
    render(<CockpitHudLayer hidden={true} />);
    expect(dock()).toBeNull();
  });

  it('the checkbox changes what the button announces before it is pressed', () => {
    // The count and the action read the same choice: a number taken any other
    // way would describe a different press than the one performed.
    seed([{ id: 'placed', state: 'done' }, { id: 'kept', state: 'done', byHand: true }]);
    render(<><CockpitHudLayer hidden={false} /><CockpitFieldMenu /></>);
    // BOTH surfaces, because they count independently: a menu item that
    // announces "close the 1 finished" and then closes two is the control
    // lying about the press the person is about to make.
    const item = () => document.querySelector('[data-cockpit-close-finished]') as HTMLElement;
    unfold();
    expect(bar()!.textContent).toContain('1');
    expect(item().textContent).toContain('1');

    const box = screen.getByRole('menuitemcheckbox', { name: /pinned/i });
    act(() => { fireEvent.click(box); });
    expect(bar()!.textContent).toContain('2');
    expect(item().textContent).toContain('2');

    act(() => { fireEvent.click(bar()!); });
    expect(pinnedIds(SRC)).toEqual([]);
  });

  it('is reachable from the card menu too, which both levels draw', () => {
    seed([{ id: 'd', state: 'done' }]);
    render(<><CockpitHudLayer hidden={false} /><CockpitFieldMenu /></>);
    const item = document.querySelector('[data-cockpit-close-finished]') as HTMLElement;
    expect(item).toBeTruthy();
    act(() => { fireEvent.click(item); });
    expect(pinnedIds(SRC)).toEqual([]);
  });
});

describe('the document button on a card', () => {
  /**
   * 🚨 Field, 2026-09-09: « les boutons ici ça m'ouvre explorer ». The card
   * exported the conversation and then handed the `.md` to whatever the OS has
   * registered for it — the app declining to use its own reader. This pins the
   * destination, because the failure was invisible: the export WORKED, and the
   * wrong window opened.
   */
  function cardWithTranscript() {
    const now = Date.now();
    publishCards(SRC, [{
      id: 'a', title: 'Session', state: 'working', seenAt: new Date(now).toISOString(),
      tone: 'live', lines: [],
      stats: { startedAt: new Date(now - 3600_000).toISOString(), lastAt: new Date(now).toISOString(), files: 26, subagents: 0, transcript: 'C:/t/a.jsonl' },
    }], now);
    pinCard(SRC, 'a', { level: 'hud', at: { x: 10, y: 10 } });
    render(<CockpitHudLayer hidden={false} />);
    return document.querySelector('[data-cockpit-stats] button') as HTMLElement;
  }

  /**
   * ⚖️ Repointed on 2026-09-11, not deleted. The field decision of 2026-09-09
   * (« les boutons ici ça m'ouvre explorer ») still holds — the press must not
   * reach the OS file manager. What changed is the reader: it used to hand the
   * document to the whole Notes application, and Tony asked for the other half
   * (« ca ouvre le widget note complet et la page de la note — j'aimerais juste
   * la note pas le widget »). So the destination is now the read-only reader,
   * and the assertion moved with it rather than being dropped.
   */
  it('sends the written document to the note reader, not to the Notes app or the OS', async () => {
    mockMnemo.cockpit.exportMarkdown.mockResolvedValue({
      success: true, data: { file: 'C:/t/a/conversation.md', turns: 412, skipped: 1335 },
    });
    const btn = cardWithTranscript();
    expect(btn).toBeTruthy();

    let target: string | null = null;
    let named: string | undefined;
    const grab = (e: Event) => {
      const d = (e as CustomEvent).detail as { path?: string; title?: string } | undefined;
      target = d?.path ?? null;
      named = d?.title;
    };
    window.addEventListener(PREVIEW_NOTE_EVENT, grab);
    try {
      await act(async () => { fireEvent.click(btn); });
      expect(target).toBe('C:/t/a/conversation.md');
      // Carrying the card's title, so the window is named before it has read
      // a byte.
      expect(named).toBe('Session');
      // ⛔ And the OS was NOT asked. A fallback that also fires would open two
      // windows on one press.
      expect(mockMnemo.dialog.openInOS).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(PREVIEW_NOTE_EVENT, grab);
    }
  });

  /**
   * Field, 2026-09-11: « me faut une autre ligne avec les bouton des docs, un
   * autre bouton, la conv est à part des docs md generée ».
   *
   * Two things this pins, and the second is the one that was asked for: the
   * generated documents are BUTTONS on a row of their own, and the conversation
   * is not one of them. It is an action — it writes a file that does not exist
   * until it is pressed — so it stays with the counters. Same destination for
   * both, two different acts.
   */
  it('lists the generated documents as their own row of buttons, apart from the conversation', async () => {
    const now = Date.now();
    publishCards(SRC, [{
      id: 'a', title: 'Session', state: 'working', seenAt: new Date(now).toISOString(),
      tone: 'live', lines: [],
      stats: {
        startedAt: new Date(now - 3600_000).toISOString(), lastAt: new Date(now).toISOString(),
        files: 26, subagents: 0, transcript: 'C:/t/a.jsonl',
        documents: ['C:/t/plan.md', 'C:/t/deep/report.md'],
      },
    }], now);
    pinCard(SRC, 'a', { level: 'hud', at: { x: 10, y: 10 } });
    render(<CockpitHudLayer hidden={false} />);

    const row = document.querySelector('[data-cockpit-documents]') as HTMLDetailsElement;
    expect(row).toBeTruthy();
    /**
     * 🚨 FOLDED by default. Six documents as six chips is six lines on a 280px
     * card, and a status tile that has to be scrolled has stopped being one —
     * field, 2026-09-11: « FAIT UN TRUC QUI EVITE D'AVOIR UNE TUILE a
     * rallonge ». The summary carries the COUNT, so the row says how much is
     * behind it without spending a line per document.
     */
    expect(row.open).toBe(false);
    expect(row.querySelector('summary')?.textContent).toContain('2');
    /**
     * ⚠️ jsdom applies no stylesheet, so NOTHING here can prove the row sits
     * beside the conversation button when folded and takes the full width when
     * open. What can be pinned is the only way to break it: the rule lives in
     * `globals.css` under `.cockpit-docs[open]`, and an inline `flexBasis`
     * would silently beat a stylesheet every time. That is how the row claimed
     * a line of its own in the first place.
     */
    expect(row.className).toContain('cockpit-docs');
    /**
     * 🚨 The full width belongs to the LIST and never to the <details>. The
     * element holds the summary too, so a `flex-basis` on it drags the chip
     * down with the list the moment the row opens — which is what happened, and
     * what the field caught: « quand je l'ouvre l'icone passe en bas ».
     */
    expect(row.style.flexBasis).toBe('');
    const list = row.querySelector('ul') as HTMLElement;
    expect(list.className).toContain('cockpit-docs-list');
    expect(list.style.flexBasis).toBe('100%');
    const docButtons = Array.from(row.querySelectorAll('button'));
    // One button per document, named by its file and nothing else — a full path
    // on a 280px card is a path with its head cut off. The `.md` goes too:
    // three characters back on a 96px chip is a visible word, and the row
    // already says these are documents.
    expect(docButtons.map(b => b.textContent)).toEqual(['plan', 'report']);
    // ⛔ And the conversation is NOT in this row. It lives with the counters,
    // because it does not exist until it is pressed.
    expect(row.textContent).not.toContain('conversation');
    expect(document.querySelector('[data-cockpit-stats] > button')).toBeTruthy();

    let target: string | null = null;
    const grab = (e: Event) => { target = ((e as CustomEvent).detail as { path?: string })?.path ?? null; };
    window.addEventListener(PREVIEW_NOTE_EVENT, grab);
    try {
      await act(async () => { fireEvent.click(docButtons[1]!); });
      // The path it carries, not the label it shows.
      expect(target).toBe('C:/t/deep/report.md');
      expect(mockMnemo.dialog.openInOS).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(PREVIEW_NOTE_EVENT, grab);
    }
  });

  it('still falls back to the OS when Notes cannot render what was written', async () => {
    // A press that opens nothing is worse than a press that opens Notepad.
    mockMnemo.cockpit.exportMarkdown.mockResolvedValue({
      success: true, data: { file: 'C:/t/a/conversation.pdf', turns: 1, skipped: 0 },
    });
    const btn = cardWithTranscript();
    await act(async () => { fireEvent.click(btn); });
    expect(mockMnemo.dialog.openInOS).toHaveBeenCalledWith('C:/t/a/conversation.pdf');
  });
});

/**
 * A card that is ASKING carries prose, and prose on one clipped line is not
 * readable. Field report, Tony, 2026-09-11, on a card that had just gone
 * WAITING FOR YOU: the question showed as « Regarde maintenan… », with no
 * tooltip and nowhere else to read it.
 */
describe('CockpitHudLayer — the lines of a card that is asking', () => {
  function seedWithState(state: string, lines: string[]) {
    publishCards(SRC, [{
      id: 'a', title: 'Session', mark: { label: 'CC', tint: '#e07a3f' },
      seenAt: new Date(Date.now()).toISOString(), lines, tone: 'alert', state,
    }], Date.now());
    pinCard(SRC, 'a', { level: 'hud', at: { x: 100, y: 60 } });
  }

  const lineFor = (container: HTMLElement, text: string) =>
    Array.from(container.querySelectorAll('span')).find(el => el.textContent === text);

  it('lets the question WRAP while it is waiting for you', () => {
    const q = 'Mon commit est sur une branche de worktree, pas sur main. Quest-ce que je fais ?';
    seedWithState('waiting', [q]);
    const { container } = render(<CockpitHudLayer hidden={false} />);
    const el = lineFor(container, q);
    expect(el).toBeTruthy();
    expect(el?.style.whiteSpace).toBe('pre-wrap');
    // 🎭 Bounded: a card is a glance with a destination, not a reading room.
    expect(el?.style.getPropertyValue('-webkit-line-clamp')).toBe('4');
  });

  it('wraps for a BLOCKED card too — it is the other state that needs a human', () => {
    seedWithState('blocked', ['La branche a divergé, je ne peux pas rebaser toute seule']);
    const { container } = render(<CockpitHudLayer hidden={false} />);
    const el = lineFor(container, 'La branche a divergé, je ne peux pas rebaser toute seule');
    expect(el?.style.whiteSpace).toBe('pre-wrap');
  });

  it('keeps one clipped line while it is merely working', () => {
    // These carry short measured facts — the project, the model, "5 files" —
    // and a card that grew for them would be noise.
    seedWithState('working', ['_MNEMOSYNE OS · main']);
    const { container } = render(<CockpitHudLayer hidden={false} />);
    const el = lineFor(container, '_MNEMOSYNE OS · main');
    expect(el?.style.whiteSpace).toBe('nowrap');
    expect(el?.style.textOverflow).toBe('ellipsis');
  });
});
