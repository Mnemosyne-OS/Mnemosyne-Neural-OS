// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NotesFar.test.tsx — the Notes window drawn, and used, from across the board.
 *
 * The rules it draws are tested next door (notesFarModel.test.ts). What is
 * checked here is what only the DOM can answer: that every press reaches its
 * handler AND brings the camera (a far view whose button opens something
 * unreadable looks like a dead button), that the badge wears the note's spine
 * colour while a map wears none, that an incomplete tree SAYS so instead of
 * claiming five most-recent, and that the menu opens OUT of the plane.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import NotesFar, { type NotesFarProps } from './NotesFar';
import { MAX_FAR_ROWS, type RecentNote, type WritingPulse } from './notesFarModel';

/** The real bundle, so a missing key shows up here rather than on the canvas. */
import en from '../../../i18n/locales/en.json';

function t(key: string, params?: Record<string, string | number>): string {
  const raw = key.split('.').reduce<unknown>(
    (acc, k) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[k] : undefined),
    en as unknown,
  );
  const text = typeof raw === 'string' ? raw : key;
  return params
    ? Object.entries(params).reduce((s, [k, v]) => s.replace(`{{${k}}}`, String(v)), text)
    : text;
}

const NOW = Date.now();

const RECENT: RecentNote[] = [
  { path: '/n/a.md', title: 'Alpha', mtime: NOW - 60_000, open: true },
  { path: '/n/b.md', title: 'Beta', mtime: NOW - 3_600_000, open: false },
  { path: '/n/c.md', title: 'Gamma', mtime: NOW - 86_400_000, open: false },
];

/** Four quiet days, then two written in. The last entry is today. */
const PULSE: WritingPulse = { days: [0, 0, 0, 0, 2, 1], span: 6, total: 17 };

function setup(over: Partial<NotesFarProps> = {}) {
  const handlers = { onOpen: vi.fn(), onActivate: vi.fn(), onComeCloser: vi.fn() };
  const utils = render(
    <NotesFar
      label={{ kind: 'note', path: '/n/a.md', title: 'Alpha', spine: 'EPIPHANY', dirty: false }}
      openTabs={[{ id: '/n/a.md', title: 'Alpha', spine: 'EPIPHANY' }]}
      recent={RECENT}
      loading={false}
      truncated={false}
      pulse={PULSE}
      t={t}
      {...handlers}
      {...over}
    />,
  );
  return { ...utils, ...handlers };
}

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('NotesFar — which note is open', () => {
  it('names the open note in full, on its spine colour', () => {
    setup();
    const badge = screen.getByTestId('notes-far-open-name');
    expect(badge).toHaveTextContent('Alpha');
    // EPIPHANY is gold in the spine palette; jsdom keeps the rgba it was given.
    expect(badge.getAttribute('style')).toContain('255, 171, 0');
  });

  it('names a special view WITHOUT dressing it as a note', () => {
    setup({ label: { kind: 'view', view: 'neuralmap', title: 'Neural Map' }, openTabs: [] });
    expect(screen.getByTestId('notes-far-open-name')).toHaveTextContent('Neural Map');
    // No spine wash: a map is not a note, and a colour would say it is.
    expect(screen.getByTestId('notes-far-open-name').getAttribute('style')).toContain('transparent');
    expect(screen.getByTestId('notes-far-open')).toHaveTextContent(en.notes.far.viewOpen);
  });

  it('says nothing is open rather than showing an empty badge', () => {
    setup({ label: { kind: 'none' }, openTabs: [] });
    expect(screen.getByTestId('notes-far-open-name')).toHaveTextContent(en.notes.far.nothingOpen);
  });

  it('brings the camera when there is no list to choose from', () => {
    const { onComeCloser } = setup();
    fireEvent.click(screen.getByTestId('notes-far-open'));
    expect(onComeCloser).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('notes-far-menu')).toBeNull();
  });
});

describe('NotesFar — the menu of open tabs', () => {
  const TABS = [
    { id: '/n/a.md', title: 'Alpha', spine: 'EPIPHANY' },
    { id: '/n/b.md', title: 'Beta', spine: 'BUGFIX' },
  ];

  it('says how many are open, so the badge does not read as "one"', () => {
    setup({ openTabs: TABS });
    expect(screen.getByTestId('notes-far-open')).toHaveTextContent('2 open');
  });

  it('opens OUT of the plane, at screen size', () => {
    setup({ openTabs: TABS });
    fireEvent.click(screen.getByTestId('notes-far-open'));
    const menu = screen.getByTestId('notes-far-menu');
    // Portalled to the body: anything inside the plane is painted at the
    // board's zoom, and at 40% a menu row is three pixels tall.
    expect(menu.parentElement).toBe(document.body);
    expect(menu.style.position).toBe('fixed');
    expect(within(menu).getAllByTestId('notes-far-menu-item')).toHaveLength(2);
  });

  it('activating a tab also brings the camera', () => {
    const { onActivate, onComeCloser } = setup({ openTabs: TABS });
    fireEvent.click(screen.getByTestId('notes-far-open'));
    fireEvent.click(within(screen.getByTestId('notes-far-menu')).getAllByTestId('notes-far-menu-item')[1]!);
    expect(onActivate).toHaveBeenCalledWith('/n/b.md');
    expect(onComeCloser).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('notes-far-menu')).toBeNull();
  });

  it('closes on a POINTER press outside — the plane never fires mousedown', () => {
    setup({ openTabs: TABS });
    fireEvent.click(screen.getByTestId('notes-far-open'));
    expect(screen.getByTestId('notes-far-menu')).toBeTruthy();
    // The canvas pan calls preventDefault on its pointerdown, which suppresses
    // the compatibility mouse events: a mousedown listener would never fire.
    fireEvent.pointerDown(document.body);
    expect(screen.queryByTestId('notes-far-menu')).toBeNull();
  });
});

describe('NotesFar — what was written last', () => {
  it('sets the newest note at hero scale, its number apart from its unit', () => {
    setup();
    const hero = screen.getByTestId('notes-far-hero');
    expect(hero).toHaveTextContent('Alpha');
    // The number and the unit are separate elements on purpose: that is the
    // whole point of a hero, and impossible against a pre-assembled "1 min ago".
    expect(hero.textContent).toBe(`${en.notes.far.lastWritten}1${en.notes.far.unitMinutes}Alpha`);
  });

  it('hands the hero to the owner and takes NO camera decision of its own', () => {
    // Where the camera goes depends on where the note lives: a detached note is
    // in another window, and flying back here would leave it off screen. Only
    // NotesAppContent knows, so the view must not pre-empt it.
    const { onOpen, onComeCloser } = setup();
    fireEvent.click(screen.getByTestId('notes-far-hero'));
    expect(onOpen).toHaveBeenCalledWith('/n/a.md');
    expect(onComeCloser).not.toHaveBeenCalled();
  });

  it('marks the hero when it is already open, so pressing reads as "go back"', () => {
    setup();
    expect(screen.getByTestId('notes-far-hero').dataset.noteOpen).toBe('true');
    setup({ recent: [{ ...RECENT[1]! }] });
    expect(screen.getAllByTestId('notes-far-hero')[1]!.dataset.noteOpen).toBe('false');
  });

  it('renders NO number when there was nothing to measure', () => {
    setup({ recent: [{ path: '/n/x.md', title: 'X', mtime: 0, open: false }] });
    // Never a big "0" over the name — an absent measurement is not a fresh one.
    expect(screen.getByTestId('notes-far-hero').textContent).toBe(`${en.notes.far.lastWritten}X`);
  });

  it('renders a phrase, not a zero, for an age with no number', () => {
    setup({ recent: [{ path: '/n/x.md', title: 'X', mtime: NOW, open: false }] });
    const hero = screen.getByTestId('notes-far-hero');
    expect(hero).toHaveTextContent(en.notes.far.ageNow);
    expect(hero.textContent).not.toMatch(/\d/);
  });

  it('says the tree is incomplete ON the hero — the band that never disappears', () => {
    // "The last thing you wrote" is a claim about the whole tree, and half a
    // tree cannot support it. The rows and the pulse can be dropped by a small
    // box; this band cannot, so the qualifier rides here.
    setup({ truncated: true });
    expect(screen.getByTestId('notes-far-hero')).toHaveTextContent(en.notes.far.lastWrittenPartial);
  });

  it('says it is still listing rather than showing an empty view', () => {
    setup({ loading: true, recent: [], pulse: null });
    expect(screen.getByTestId('notes-far')).toHaveTextContent(en.notes.far.listing);
    expect(screen.queryByTestId('notes-far-hero')).toBeNull();
  });

  it('distinguishes an empty vault from one still being read', () => {
    setup({ loading: false, recent: [] });
    expect(screen.getByTestId('notes-far')).toHaveTextContent(en.notes.far.noNotes);
    expect(screen.queryByTestId('notes-far-hero')).toBeNull();
  });
});

describe('NotesFar — the rows under the hero', () => {
  it('draws the ones BEFORE the hero, never the hero a second time', () => {
    setup();
    const items = screen.getAllByTestId('notes-far-recent-item');
    expect(items.map(i => i.textContent)).toEqual(['Beta1 h ago', 'Gamma1 d ago']);
  });

  it('hands a row to the owner and takes NO camera decision either', () => {
    const { onOpen, onComeCloser } = setup();
    fireEvent.click(screen.getAllByTestId('notes-far-recent-item')[0]!);
    expect(onOpen).toHaveBeenCalledWith('/n/b.md');
    expect(onComeCloser).not.toHaveBeenCalled();
  });

  it('marks a row that is already open', () => {
    setup({ recent: [RECENT[0]!, { ...RECENT[1]!, open: true }, RECENT[2]!] });
    expect(screen.getAllByTestId('notes-far-recent-item').map(i => i.dataset.noteOpen))
      .toEqual(['true', 'false']);
  });

  it('renders NO age on a row when there was nothing to measure', () => {
    setup({ recent: [RECENT[0]!, { path: '/n/x.md', title: 'X', mtime: 0, open: false }] });
    expect(screen.getByTestId('notes-far-recent-item').textContent).toBe('X');
  });

  it('never grows past four rows, however tall the window gets', () => {
    // Past four it is a file tree again, and a file tree is what distance
    // destroyed. The rows carry no label of their own either: the hero above
    // already says what they are, and it is the hero that carries the
    // "partial tree" qualifier.
    const many = Array.from({ length: 8 }, (_, i) => ({
      path: `/n/${i}.md`, title: `N${i}`, mtime: NOW - i * 60_000, open: false,
    }));
    setup({ recent: many });
    expect(screen.getAllByTestId('notes-far-recent-item')).toHaveLength(MAX_FAR_ROWS);
  });
});

describe('NotesFar — the pulse', () => {
  it('draws one bar per day, and a day with nothing as a MEASURED zero', () => {
    setup();
    const bars = screen.getAllByTestId('notes-far-pulse-day');
    // A zero here is a fact — the census was walked and that day held nothing —
    // so it draws a tick. Drawing nothing would make it indistinguishable from
    // a day this window has no opinion about.
    expect(bars.map(b => b.dataset.count)).toEqual(['0', '0', '0', '0', '2', '1']);
    // A tick with real height, not a zero-height element: `style.height` is
    // never empty either way, so the assertion has to read the number.
    expect(bars.filter(b => b.dataset.count === '0')
      .every(b => parseFloat(b.style.height) > 0)).toBe(true);
    // And a busier day is taller than a quieter one, which is the only reason
    // the bars have different heights at all.
    const busy = bars.find(b => b.dataset.count === '2')!;
    const quiet = bars.find(b => b.dataset.count === '1')!;
    expect(parseFloat(busy.style.height)).toBeGreaterThan(parseFloat(quiet.style.height));
  });

  it('states its own span rather than letting the label assume one', () => {
    setup();
    expect(screen.getByTestId('notes-far-pulse')).toHaveTextContent('6 DAYS');
  });

  it('counts what it walked', () => {
    setup();
    expect(screen.getByTestId('notes-far-census').textContent)
      .toBe(`17 ${en.notes.far.censusNotes}`);
  });

  it('says "at least" when the crawl was cut short', () => {
    setup({ truncated: true });
    expect(screen.getByTestId('notes-far-census').textContent)
      .toBe(`${en.notes.far.censusAtLeast} 17 ${en.notes.far.censusNotes}`);
  });

  it('does not say "1 notes"', () => {
    // No plural machinery in seven languages: the noun is a key, not a suffix.
    setup({ pulse: { days: [1], span: 1, total: 1 } });
    expect(screen.getByTestId('notes-far-census').textContent)
      .toBe(`1 ${en.notes.far.censusNote}`);
  });

  it('says NOTHING at all when the tree has not been walked', () => {
    // 🎭 Null is not zero. A strip of zeros and a "0 notes" over a tree nobody
    // has read is the most confident lie this view could tell.
    setup({ pulse: null });
    expect(screen.queryByTestId('notes-far-pulse')).toBeNull();
    expect(screen.queryByTestId('notes-far-census')).toBeNull();
  });
});
