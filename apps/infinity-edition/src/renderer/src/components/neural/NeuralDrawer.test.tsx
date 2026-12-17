// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NeuralDrawer — the one sliding panel, and what it remembers.
 *
 * Two things a green render alone would not prove: that folding a section is
 * WRITTEN (the drawer opens next session on the same folds, which is the whole
 * reason it replaced seven popovers that forgot everything), and that a closed
 * drawer takes no clicks — it stays in the tree to slide, so "closed" has to
 * mean hidden from both the pointer and the accessibility tree, not merely
 * off-screen.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { Shapes, Palette } from 'lucide-react';
import { NeuralDrawer } from './NeuralDrawer';
import {
  DRAWER_SECTIONS_KEY, DRAWER_OPEN_KEY,
  readDrawerOpen, writeDrawerOpen, readOpenSections, writeOpenSections, toggleSection,
} from './neuralDrawerState';
import { NEURAL_PALETTE_DARK } from './neuralGraphPalette';

describe('neuralDrawerState', () => {
  beforeEach(() => localStorage.clear());

  it('opens on geometry and legend the first time, and nothing else', () => {
    expect([...readOpenSections(localStorage)].sort()).toEqual(['geometry', 'legend']);
    expect(readDrawerOpen(localStorage)).toBe(false);
  });

  it('round-trips the folds and the open flag', () => {
    writeOpenSections(localStorage, new Set(['motion', 'render']));
    expect([...readOpenSections(localStorage)].sort()).toEqual(['motion', 'render']);
    writeDrawerOpen(localStorage, true);
    expect(readDrawerOpen(localStorage)).toBe(true);
  });

  it('drops a section name that no longer exists instead of keeping a ghost fold', () => {
    // `primes` is the real case: a fold that existed for four hours on 2026-09-08.
    localStorage.setItem(DRAWER_SECTIONS_KEY, JSON.stringify(['density', 'primes', 'hologram', 42]));
    expect([...readOpenSections(localStorage)]).toEqual(['density']);
  });

  it('falls back to the defaults on unreadable storage, and says so', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    localStorage.setItem(DRAWER_SECTIONS_KEY, '{not json');
    expect([...readOpenSections(localStorage)].sort()).toEqual(['geometry', 'legend']);
    const throwing = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    expect(readDrawerOpen(throwing)).toBe(false);
    writeDrawerOpen(throwing, true);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('toggles without mutating the set it was given', () => {
    const before = new Set(['geometry' as const]);
    const after = toggleSection(before, 'legend');
    expect([...before]).toEqual(['geometry']);
    expect([...after].sort()).toEqual(['geometry', 'legend']);
    expect([...toggleSection(after, 'geometry')]).toEqual(['legend']);
  });
});

describe('NeuralDrawer', () => {
  beforeEach(() => { localStorage.clear(); cleanup(); });

  function mount(open: boolean, openSections = new Set(['geometry' as const]), onToggleSection = vi.fn(), onClose = vi.fn()) {
    const utils = render(
      <NeuralDrawer
        open={open}
        onClose={onClose}
        title="Graph settings"
        closeLabel="Close"
        sections={[
          { key: 'geometry', title: 'GEOMETRY', Icon: Shapes, body: <div>geometry body</div> },
          { key: 'legend', title: 'LEGEND', Icon: Palette, body: <div>legend body</div> },
        ]}
        openSections={openSections}
        onToggleSection={onToggleSection}
        isDark
        TC={NEURAL_PALETTE_DARK}
      />,
    );
    return { ...utils, onToggleSection, onClose };
  }

  it('shows the body of an unfolded section only', () => {
    mount(true);
    expect(screen.getByText('geometry body')).toBeTruthy();
    expect(screen.queryByText('legend body')).toBeNull();
    expect(screen.getByRole('button', { name: /GEOMETRY/ }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: /LEGEND/ }).getAttribute('aria-expanded')).toBe('false');
  });

  it('asks to toggle the section whose header was pressed', () => {
    const { onToggleSection } = mount(true);
    fireEvent.click(screen.getByRole('button', { name: /LEGEND/ }));
    expect(onToggleSection).toHaveBeenCalledWith('legend');
  });

  it('closes from its own header', () => {
    const { onClose } = mount(true);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('is out of reach when closed: hidden from the tree and from the pointer', () => {
    mount(false);
    const aside = screen.getByTestId('neural-drawer');
    expect(aside.getAttribute('aria-hidden')).toBe('true');
    expect(aside.style.pointerEvents).toBe('none');
    expect(aside.style.visibility).toBe('hidden');
    // And it slid away, it did not vanish — the transition needs the element.
    expect(aside.style.transform).toMatch(/translateX\(\d+px\)/);
  });

  it('is on screen and clickable when open', () => {
    mount(true);
    const aside = screen.getByTestId('neural-drawer');
    expect(aside.getAttribute('aria-hidden')).toBe('false');
    expect(aside.style.pointerEvents).toBe('auto');
    expect(aside.style.transform).toBe('translateX(0)');
  });
});

describe('the drawer keys are the ones the controls write', () => {
  it('names two storage keys under the graph prefix', () => {
    expect(DRAWER_OPEN_KEY).toMatch(/^mnemo:graph_/);
    expect(DRAWER_SECTIONS_KEY).toMatch(/^mnemo:graph_/);
  });
});
