// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The WIRING of the blank-desktop line, not its pieces.
 *
 * intentMatch has its own tests and its own bench, and both were green before
 * this file existed — which proves the matcher is consistent, not that a person
 * typing into a real input ever reaches a window. That gap is the one the to-do
 * canvas layer had to pay for (doc 96 §11: every piece was green, nobody had
 * exercised the seam), so what is asserted here is: typed text → cards → the
 * callback the canvas actually passed in.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import userEvent from '@testing-library/user-event';
import EmptyDeskAsk from './EmptyDeskAsk';

const launchAppById = vi.fn().mockResolvedValue({ success: true });
vi.mock('../../widgets/launchApp', () => ({
  launchAppById: (...args: unknown[]) => launchAppById(...args),
}));

/** Makes `plugins.getInstalled` answer whatever this test needs. */
function installedAnswers(answer: unknown) {
  (window.mnemo.plugins.getInstalled as ReturnType<typeof vi.fn>).mockResolvedValue(answer);
}

describe('EmptyDeskAsk', () => {
  beforeEach(() => {
    launchAppById.mockClear();
    installedAnswers({ success: true, plugins: [] });
  });

  it('offers a line, and says nothing about windows until something is typed', async () => {
    render(<EmptyDeskAsk onOpenBuiltin={vi.fn()} />);
    expect(await screen.findByRole('textbox')).toBeTruthy();
    expect(screen.queryByText('Open')).toBeNull();
  });

  it('proposes a window for a described need, and says which word put it there', async () => {
    const user = userEvent.setup();
    render(<EmptyDeskAsk onOpenBuiltin={vi.fn()} />);

    await user.type(screen.getByRole('textbox'), 'I want to write a note');

    const card = await screen.findByRole('button', { name: /Notes/ });
    expect(card.textContent).toContain('because you said');
    expect(card.textContent).toContain('note');
  });

  it('a click is the commit: the canvas callback receives the widget id', async () => {
    const onOpenBuiltin = vi.fn();
    const user = userEvent.setup();
    render(<EmptyDeskAsk onOpenBuiltin={onOpenBuiltin} />);

    await user.type(screen.getByRole('textbox'), 'show me my pictures');
    await user.click(await screen.findByRole('button', { name: /Gallery/ }));

    expect(onOpenBuiltin).toHaveBeenCalledWith('gallery');
  });

  it('nothing is opened before a click', async () => {
    const onOpenBuiltin = vi.fn();
    const user = userEvent.setup();
    render(<EmptyDeskAsk onOpenBuiltin={onOpenBuiltin} />);

    await user.type(screen.getByRole('textbox'), 'show me my pictures');
    await screen.findByRole('button', { name: /Gallery/ });

    expect(onOpenBuiltin).not.toHaveBeenCalled();
  });

  it('opens a whole scene at once and then lays the board out', async () => {
    const onOpenBuiltin = vi.fn();
    const onArrange = vi.fn();
    const user = userEvent.setup();
    render(<EmptyDeskAsk onOpenBuiltin={onOpenBuiltin} onArrange={onArrange} />);

    // Two windows answer this: the vault ingests the pdf, the chat writes the report.
    await user.type(screen.getByRole('textbox'), 'send my pdf documents and get a report');
    await user.click(await screen.findByRole('button', { name: /Open all/ }));

    await waitFor(() => expect(onArrange).toHaveBeenCalled());
    expect(onOpenBuiltin.mock.calls.map(c => c[0])).toEqual(expect.arrayContaining(['vault', 'chat']));
  });

  describe('opening a whole scene', () => {
    /*
     * In the app this panel is mounted only while the desktop is EMPTY, so the
     * first built-in it opens unmounts it. Anything that still had something to
     * say has to have said it by then — which is why cartridges go first and a
     * refusal stops the batch. None of that is visible from a component
     * rendered on its own, so it is asserted here on purpose.
     */
    const withReader = {
      success: true,
      plugins: [{ id: '@acme/reader', manifest: { name: 'Reader', keywords: ['pdf', 'report', 'reader'] } }],
    };

    it('opens the cartridge before the built-ins', async () => {
      installedAnswers(withReader);
      const order: string[] = [];
      launchAppById.mockImplementation(async (id: string) => { order.push(`cartridge:${id}`); return { success: true }; });
      const user = userEvent.setup();
      render(<EmptyDeskAsk onOpenBuiltin={id => order.push(`builtin:${id}`)} onArrange={vi.fn()} />);

      await user.type(screen.getByRole('textbox'), 'pdf report');
      await user.click(await screen.findByRole('button', { name: /Open all/ }));

      await waitFor(() => expect(order.length).toBeGreaterThan(1));
      expect(order[0]).toBe('cartridge:@acme/reader');
      launchAppById.mockResolvedValue({ success: true });
    });

    it('a cartridge that refuses stops the batch instead of losing its message', async () => {
      installedAnswers(withReader);
      launchAppById.mockResolvedValueOnce({ success: false, error: 'LICENSE_REQUIRED' });
      const onOpenBuiltin = vi.fn();
      const onArrange = vi.fn();
      const user = userEvent.setup();
      render(<EmptyDeskAsk onOpenBuiltin={onOpenBuiltin} onArrange={onArrange} />);

      await user.type(screen.getByRole('textbox'), 'pdf report');
      await user.click(await screen.findByRole('button', { name: /Open all/ }));

      expect(await screen.findByRole('alert')).toBeTruthy();
      expect(onOpenBuiltin).not.toHaveBeenCalled();
      expect(onArrange).not.toHaveBeenCalled();
    });
  });

  it('a sentence it cannot place produces a refusal that lists what this install HAS', async () => {
    const user = userEvent.setup();
    render(<EmptyDeskAsk onOpenBuiltin={vi.fn()} />);

    await user.type(screen.getByRole('textbox'), 'how do I cook pasta');

    expect(await screen.findByText(/nothing here matches/)).toBeTruthy();
    // The list is the catalogue that was searched, so real widgets are named.
    expect(screen.getByRole('button', { name: 'Neural Map' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Dream State' })).toBeTruthy();
  });

  it('a chip in the refusal is a door, not a label', async () => {
    const onOpenBuiltin = vi.fn();
    const user = userEvent.setup();
    render(<EmptyDeskAsk onOpenBuiltin={onOpenBuiltin} />);

    await user.type(screen.getByRole('textbox'), 'how do I cook pasta');
    await user.click(await screen.findByRole('button', { name: 'Wallet' }));

    expect(onOpenBuiltin).toHaveBeenCalledWith('wallet');
  });

  it('offers to create the app under the cards and when nothing answers, and hands the words to the Création screen (doc 270 §5)', async () => {
    const asked: (string | undefined)[] = [];
    const listener = (e: Event) => asked.push((e as CustomEvent<{ request?: string }>).detail.request);
    window.addEventListener('mnemo:creation-open', listener);
    try {
      const user = userEvent.setup();
      render(<EmptyDeskAsk onOpenBuiltin={vi.fn()} />);
      await user.type(screen.getByRole('textbox'), 'I want to write a note');
      await screen.findByRole('button', { name: /Notes/ });
      expect(screen.getByTestId('empty-desk-create').textContent).toContain('I want to write a note');
      await user.clear(screen.getByRole('textbox'));
      await user.type(screen.getByRole('textbox'), 'crée-moi une liste de courses');
      await user.click(await screen.findByTestId('empty-desk-create'));
      expect(asked).toEqual(['crée-moi une liste de courses']);
    } finally {
      window.removeEventListener('mnemo:creation-open', listener);
    }
  });

  it('an installed cartridge is proposed by its declared keywords, and launched by its appId', async () => {
    installedAnswers({
      success: true,
      plugins: [{ id: '@acme/reader', manifest: { name: 'Reader', keywords: ['read', 'annotate', 'pdf', 'books'] } }],
    });
    const user = userEvent.setup();
    render(<EmptyDeskAsk onOpenBuiltin={vi.fn()} />);

    await user.type(screen.getByRole('textbox'), 'annotate my books');
    await user.click(await screen.findByRole('button', { name: /Reader/ }));

    await waitFor(() => expect(launchAppById).toHaveBeenCalledWith('@acme/reader'));
  });

  it('a card draws the cartridge its own icon, and the puzzle piece when it has none', async () => {
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    installedAnswers({
      success: true,
      plugins: [
        { id: '@acme/a', iconUrl: png, manifest: { name: '@acme/a', displayName: 'Reader A' } },
        { id: '@acme/b', manifest: { name: '@acme/b', displayName: 'Reader B' } },
      ],
    });
    const user = userEvent.setup();
    render(<EmptyDeskAsk onOpenBuiltin={vi.fn()} />);
    await waitFor(() => expect(screen.queryByText(/Still reading/)).toBeNull());
    await user.type(screen.getByRole('textbox'), 'reader');

    const withIcon = await screen.findByRole('button', { name: /Reader A/ });
    expect(withIcon.querySelector('img')?.getAttribute('src')).toBe(png);
    const without = screen.getByRole('button', { name: /Reader B/ });
    expect(without.querySelector('img')).toBeNull();
    expect(without.textContent).toContain('🧩');
  });

  /*
   * Three cards proposed for one word (« histoire » → Loom, MnemoClio,
   * MnemoScience, field 2026-10-08) cannot be told apart by their names alone.
   *
   * ⚖️ The shared word is « chronology », reached through the DESCRIPTION of both
   * cartridges. It used to be « timeline », which has been the NAME of a built-in
   * window since doc 158 §19 (IDE Timeline): a word that names a built-in belongs
   * to it (doc 113 §14) and no cartridge's prose answers it any more, so the test
   * pinned a behaviour Tony removed on purpose (dccf444f49). « history » would not
   * do either: Conversations declares it. The rule under test is the card's text
   * and category chip, not which word reaches it.
   */
  it('a card says what the cartridge does and its declared category, a built-in says it is built in', async () => {
    installedAnswers({
      success: true,
      plugins: [
        { id: '@acme/clio', manifest: {
          name: '@acme/clio', displayName: 'Clio', category: 'Memory',
          descriptionI18n: { en: 'A chronology of every country on one timeline.' },
        } },
        { id: '@acme/loom', manifest: {
          name: '@acme/loom', displayName: 'Loom', category: 'Nonsense',
          description: 'A chronology of a code project on one timeline.',
        } },
      ],
    });
    const user = userEvent.setup();
    render(<EmptyDeskAsk onOpenBuiltin={vi.fn()} />);
    await waitFor(() => expect(screen.queryByText(/Still reading/)).toBeNull());
    await user.type(screen.getByRole('textbox'), 'chronology');

    const clio = await screen.findByRole('button', { name: /Clio/ });
    expect(clio.textContent).toContain('A chronology of every country on one timeline.');
    expect(clio.querySelector('[data-testid="empty-desk-chip"]')?.textContent).toBe('Memory');
    // 🎭 An unknown category is not filed as « System » on screen: no chip at all.
    const loom = screen.getByRole('button', { name: /Loom/ });
    expect(loom.textContent).toContain('A chronology of a code project on one timeline.');
    expect(loom.querySelector('[data-testid="empty-desk-chip"]')).toBeNull();

    await user.clear(screen.getByRole('textbox'));
    await user.type(screen.getByRole('textbox'), 'I want to write a note');
    const notes = await screen.findByRole('button', { name: /Notes/ });
    expect(notes.querySelector('[data-testid="empty-desk-chip"]')?.textContent).toBe('Built-in');
  });

  it('a cartridge that refuses to launch says so instead of failing silently', async () => {
    installedAnswers({
      success: true,
      plugins: [{ id: '@acme/reader', manifest: { name: 'Reader', keywords: ['read', 'annotate', 'pdf', 'books'] } }],
    });
    launchAppById.mockResolvedValueOnce({ success: false, error: 'LICENSE_REQUIRED' });
    const user = userEvent.setup();
    render(<EmptyDeskAsk onOpenBuiltin={vi.fn()} />);

    await user.type(screen.getByRole('textbox'), 'annotate my books');
    await user.click(await screen.findByRole('button', { name: /Reader/ }));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('licence');
  });

  describe('the half-read shelf', () => {
    it('a refused cartridge list is CARRIED into the copy, never swallowed', async () => {
      installedAnswers({ success: false, error: 'nope' });
      const user = userEvent.setup();
      render(<EmptyDeskAsk onOpenBuiltin={vi.fn()} />);

      await user.type(screen.getByRole('textbox'), 'how do I cook pasta');

      expect(await screen.findByText(/could not read your installed cartridges/)).toBeTruthy();
    });

    it('a readable shelf says nothing at all — no notice, no reassurance', async () => {
      const user = userEvent.setup();
      render(<EmptyDeskAsk onOpenBuiltin={vi.fn()} />);

      await user.type(screen.getByRole('textbox'), 'how do I cook pasta');
      await screen.findByText(/nothing here matches/);

      await waitFor(() => expect(screen.queryByText(/Still reading/)).toBeNull());
      expect(screen.queryByText(/could not read/)).toBeNull();
    });

    it('"still reading" and "could not read" are different sentences', async () => {
      // A read that never resolves is not a read that failed: the first one
      // still has an answer coming, and only the second one means the refusal
      // above was written without half the shelf.
      installedAnswers(new Promise(() => {}));
      render(<EmptyDeskAsk onOpenBuiltin={vi.fn()} />);

      expect(await screen.findByText(/Still reading/)).toBeTruthy();
      expect(screen.queryByText(/could not read/)).toBeNull();
    });

    /**
     * 🎭 …until the ceiling. A read that hangs forever would otherwise say
     * "still reading" forever, and a refusal above it would never admit that
     * half the shelf was never seen (rule 9). The verifier found both the
     * ceiling and the branch it lands in unguarded: the ceiling set to
     * infinity, or the failure written as 'ready', left every test green.
     */
    it('a read that hangs past the ceiling becomes "could not read", never an eternal "still reading"', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        installedAnswers(new Promise(() => {}));
        render(<EmptyDeskAsk onOpenBuiltin={vi.fn()} />);
        expect(screen.getByText(/Still reading/)).toBeTruthy();

        await act(async () => { await vi.advanceTimersByTimeAsync(15_001); });

        expect(screen.getByText(/could not read your installed cartridges/)).toBeTruthy();
        expect(screen.queryByText(/Still reading/)).toBeNull();
      } finally {
        quiet.mockRestore();
        vi.useRealTimers();
      }
    });
  });

  /**
   * §12.2: four cards and the batch button made a 550 px column that climbed to
   * the middle of a full board. While building, the list stops at three; the
   * empty board keeps four. The mutant that dropped the compact cap survived.
   */
  describe('how many cards', () => {
    const fiveReaders = {
      success: true,
      plugins: ['A', 'B', 'C', 'D', 'E'].map(x => ({
        id: `@acme/reader-${x}`, manifest: { name: `@acme/reader-${x}`, displayName: `Reader ${x}` },
      })),
    };

    it('four on an empty board', async () => {
      installedAnswers(fiveReaders);
      const user = userEvent.setup();
      render(<EmptyDeskAsk onOpenBuiltin={vi.fn()} />);
      await waitFor(() => expect(screen.queryByText(/Still reading/)).toBeNull());
      await user.type(screen.getByRole('textbox'), 'reader');
      expect(await screen.findAllByRole('button', { name: /Reader [A-E]/ })).toHaveLength(4);
    });

    it('three while building, so the bar stays a bar', async () => {
      installedAnswers(fiveReaders);
      const user = userEvent.setup();
      render(<EmptyDeskAsk compact onOpenBuiltin={vi.fn()} />);
      await waitFor(() => expect(screen.queryByText(/Still reading/)).toBeNull());
      await user.type(screen.getByRole('textbox'), 'reader');
      expect(await screen.findAllByRole('button', { name: /Reader [A-E]/ })).toHaveLength(3);
    });
  });

  describe('build mode', () => {
    /*
     * Field, first use: « après le premier widget on fait comment ? ». Opening
     * a window used to take the tool away with it, because the canvas mounted
     * this panel only while the desktop was empty. These assert the contract
     * that keeps it alive.
     */
    it('reports that something was opened, which is what keeps the panel mounted', async () => {
      const onOpened = vi.fn();
      const user = userEvent.setup();
      render(<EmptyDeskAsk onOpenBuiltin={vi.fn()} onOpened={onOpened} />);

      await user.type(screen.getByRole('textbox'), 'show me my pictures');
      await user.click(await screen.findByRole('button', { name: /Gallery/ }));

      expect(onOpened).toHaveBeenCalled();
    });

    it('never rearranges a board someone has already laid out by hand', async () => {
      const onArrange = vi.fn();
      const user = userEvent.setup();
      render(<EmptyDeskAsk compact onOpenBuiltin={vi.fn()} onArrange={onArrange} onOpened={vi.fn()} />);

      await user.type(screen.getByRole('textbox'), 'send my pdf documents and get a report');
      await user.click(await screen.findByRole('button', { name: /Open all/ }));

      await waitFor(() => expect(screen.getByRole('textbox')).toBeTruthy());
      expect(onArrange).not.toHaveBeenCalled();
    });

    it('still arranges when the board WAS empty', async () => {
      const onArrange = vi.fn();
      const user = userEvent.setup();
      render(<EmptyDeskAsk onOpenBuiltin={vi.fn()} onArrange={onArrange} />);

      await user.type(screen.getByRole('textbox'), 'send my pdf documents and get a report');
      await user.click(await screen.findByRole('button', { name: /Open all/ }));

      await waitFor(() => expect(onArrange).toHaveBeenCalled());
    });

    it('the way out says "done" while building, and hands the board back', async () => {
      const onDone = vi.fn();
      const user = userEvent.setup();
      render(<EmptyDeskAsk compact onOpenBuiltin={vi.fn()} onDone={onDone} />);

      // Not "Hide": on a board being built, closing this is finishing, not folding.
      expect(screen.queryByRole('button', { name: 'Hide' })).toBeNull();
      await user.click(screen.getByRole('button', { name: 'Done' }));

      expect(onDone).toHaveBeenCalled();
    });

    it('invites the next window instead of repeating the blank-board hint', async () => {
      render(<EmptyDeskAsk compact onOpenBuiltin={vi.fn()} />);
      expect(await screen.findByText(/Add another window/)).toBeTruthy();
    });
  });

  it('collapses to a pill and comes back', async () => {
    const user = userEvent.setup();
    render(<EmptyDeskAsk onOpenBuiltin={vi.fn()} />);

    await user.click(screen.getByRole('button', { name: 'Hide' }));
    expect(screen.queryByRole('textbox')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Ask for a window' }));
    expect(screen.getByRole('textbox')).toBeTruthy();
  });

  /**
   * 🚨 The rail button and cmd.ask flipped buildMode on a line that stayed a
   * pill: the fold lives in here, so the canvas could not undo it (verifier
   * pass, 2026-09-25). The request unfolds it, and takes the caret even though
   * the button that asked is the one holding focus.
   */
  describe('an outside request for the line', () => {
    it('unfolds the pill and takes the caret from the button that asked', async () => {
      const user = userEvent.setup();
      render(<><button>rail</button><EmptyDeskAsk onOpenBuiltin={vi.fn()} /></>);
      await user.click(screen.getByRole('button', { name: 'Hide' }));
      screen.getByRole('button', { name: 'rail' }).focus();

      act(() => { window.dispatchEvent(new CustomEvent('mnemo:ask-expand')); });

      const box = await screen.findByRole('textbox');
      expect(document.activeElement).toBe(box);
    });

    it('on a line already open, it only takes the caret', async () => {
      render(<><button>rail</button><EmptyDeskAsk onOpenBuiltin={vi.fn()} /></>);
      screen.getByRole('button', { name: 'rail' }).focus();

      act(() => { window.dispatchEvent(new CustomEvent('mnemo:ask-expand')); });

      expect(document.activeElement).toBe(screen.getByRole('textbox'));
    });

    it('without a request, a caret someone put elsewhere is left where it is', async () => {
      const other = document.createElement('button');
      document.body.appendChild(other);
      other.focus();
      render(<EmptyDeskAsk onOpenBuiltin={vi.fn()} />);
      await screen.findByRole('textbox');
      expect(document.activeElement).toBe(other);
      other.remove();
    });

    it('the canvas spells the event the way this panel listens for it', () => {
      const canvas = readFileSync(resolve(__dirname, '../SpatialCanvas.tsx'), 'utf8');
      const panel = readFileSync(resolve(__dirname, './EmptyDeskAsk.tsx'), 'utf8');
      expect(panel).toContain("const ASK_EXPAND_EVENT = 'mnemo:ask-expand';");
      expect(canvas).toContain("new CustomEvent('mnemo:ask-expand')");
    });
  });
});
