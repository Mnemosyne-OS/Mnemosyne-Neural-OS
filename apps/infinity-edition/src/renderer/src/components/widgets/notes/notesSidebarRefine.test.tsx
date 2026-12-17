// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * notesSidebarRefine.test — the one rule that makes folding the search
 * refinements safe.
 *
 * The explorer header had grown two permanent rows under the search field (the
 * title/all-text scope, then five colour chips) on top of a title, three icon
 * buttons and three notices. They fold away now — but a filter that is ON and
 * out of sight is a tree quietly missing files with nothing on screen to
 * explain it, which is the exact confusion the three notices exist to prevent.
 *
 * So the rule is: folded while it changes nothing, pinned open the moment it
 * does. That is what this file holds.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import NotesSidebarHeader, { type NotesSidebarHeaderProps } from './NotesSidebarHeader';

const base: NotesSidebarHeaderProps = {
  followActive: false,
  toggleFollowActive: vi.fn(),
  refreshing: false,
  handleRefresh: vi.fn(),
  lastRefreshAt: '',
  deindexedCount: 0,
  handleLinkToVault: vi.fn(),
  handlePickLinkFolder: vi.fn(),
  setPendingLinkPath: vi.fn(),
  setShowLinkPicker: vi.fn(),
  vaultList: [],
  receivingNotes: null,
  showLinkPicker: false,
  pendingLinkPath: null,
  linking: false,
  explorerError: null,
  searchQuery: '',
  setSearchQuery: vi.fn(),
  // The SHIPPED default (NotesAppContent), and the widest scope: the rows
  // must fold in this state or the control is decoration.
  searchMode: 'full',
  setSearchMode: vi.fn(),
  highlightFilter: [],
  setHighlightFilter: vi.fn(),
  colorFilterAvailable: true,
  actionBtnStyle: {},
  searchFieldStyle: {},
  t: (k: string) => k,
};

/** The scope buttons are the refinement row's tell. */
const scopeRow = () => screen.queryByText('notes.searchModeAllContent');

describe('the search refinements fold', () => {
  it('are out of the way while they change nothing', () => {
    render(<NotesSidebarHeader {...base} />);
    expect(scopeRow()).toBeNull();
    // The search field itself never folds — it is the reason the rail exists.
    expect(screen.getByPlaceholderText('notes.searchPlaceholder')).toBeTruthy();
  });

  it('open on request', async () => {
    const user = userEvent.setup();
    render(<NotesSidebarHeader {...base} />);
    await user.click(screen.getByLabelText('notes.refineSearch'));
    expect(scopeRow()).toBeTruthy();
  });

  // 🚨 Both of these narrow the tree. Hiding either one would leave files
  // missing with nothing on screen saying why.
  it('stay open while the scope is the NARROWING one', () => {
    render(<NotesSidebarHeader {...base} searchMode="title" />);
    expect(scopeRow()).toBeTruthy();
    expect(screen.getByLabelText('notes.refineSearch').getAttribute('aria-pressed')).toBe('true');
  });

  it('stay open while a COLOUR filter is on', () => {
    render(<NotesSidebarHeader {...base} highlightFilter={['green']} />);
    expect(scopeRow()).toBeTruthy();
    expect(screen.getByLabelText('notes.refineSearch').getAttribute('aria-pressed')).toBe('true');
  });

  // Pressing the control twice is the gesture that closes it. With a filter
  // on, the second press must not be able to hide what is narrowing the tree.
  it('cannot be folded shut while a filter is on', async () => {
    const user = userEvent.setup();
    render(<NotesSidebarHeader {...base} searchMode="title" />);
    const refine = screen.getByLabelText('notes.refineSearch');
    await user.click(refine);
    await user.click(refine);
    expect(scopeRow()).toBeTruthy();
  });
});

/*
 * 🚨 The rule above is only worth anything against the scope the app actually
 * SHIPS with, so the default is read out of the source instead of restated
 * here. Restating it is how this broke the first time: the header pinned the
 * rows open on `searchMode === 'full'`, which IS the default, so they never
 * folded for anyone — and this file had copied the same wrong assumption into
 * its baseline, so it agreed. Flip the default in NotesAppContent and this
 * fails, instead of the control quietly becoming decoration.
 */
describe('the fold is measured against the SHIPPED default', () => {
  const shippedScope = (): 'title' | 'full' => {
    const src = readFileSync(
      join(__dirname, '..', 'NotesAppContent.tsx'), 'utf8',
    );
    const m = /useState<'title' \| 'full'>\('(title|full)'\)/.exec(src);
    if (!m) throw new Error('searchMode default not found in NotesAppContent');
    return m[1] as 'title' | 'full';
  };

  it('folds in the state a freshly opened workspace is in', () => {
    render(<NotesSidebarHeader {...base} searchMode={shippedScope()} highlightFilter={[]} />);
    expect(scopeRow()).toBeNull();
  });

  // Read off notesFilter's matcher: 'full' ADDS a way to match (name OR
  // content), so it is the widest scope and can never hide a file. Only the
  // other one narrows, and only that one may pin the rows open.
  it('pins open for the narrowing scope, whichever one that is', () => {
    const narrowing = shippedScope() === 'full' ? 'title' : 'full';
    render(<NotesSidebarHeader {...base} searchMode={narrowing} />);
    expect(scopeRow()).toBeTruthy();
  });
});

/*
 * 🚨 A tooltip that repeats the label explains nothing, and this one looked
 * explained: both scope buttons passed their LABEL key to `title`, under a
 * dead `|| 'Search names only'` fallback that read like the real text. The
 * explanation the code meant to give had never been written in any locale.
 *
 * `t` is the identity here, so the rendered title IS the key — which is
 * exactly what needs pinning.
 */
describe('the scope buttons explain themselves', () => {
  it('gives each one a hint key of its own, never the label key', () => {
    render(<NotesSidebarHeader {...base} searchMode="title" />);

    const title = screen.getByText('notes.searchModeTitleOnly');
    const all = screen.getByText('notes.searchModeAllContent');
    expect(title.getAttribute('title')).toBe('notes.searchModeTitleHint');
    expect(all.getAttribute('title')).toBe('notes.searchModeAllHint');
    // The label key is still the label, and it is not doing double duty.
    expect(title.getAttribute('title')).not.toBe('notes.searchModeTitleOnly');
    expect(all.getAttribute('title')).not.toBe('notes.searchModeAllContent');
  });

  it('has a real sentence behind each hint in every locale', async () => {
    const locales = ['en', 'fr', 'es', 'de', 'pt', 'ru', 'zh'] as const;
    for (const lang of locales) {
      const bundle = (await import(`../../../i18n/locales/${lang}.json`)).default as
        { notes: Record<string, string> };
      for (const key of ['searchModeTitleHint', 'searchModeAllHint'] as const) {
        const value = bundle.notes[key];
        expect(value, `${lang}.${key}`).toBeTruthy();
        // A hint equal to the label is the defect coming back by another door.
        expect(value).not.toBe(bundle.notes.searchModeTitleOnly);
        expect(value).not.toBe(bundle.notes.searchModeAllContent);
      }
    }
  });
});
