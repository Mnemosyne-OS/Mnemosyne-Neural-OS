// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Setting a shortcut from the command palette: a click on a row's slot
 * records, the combo is saved, a combo another action holds is named and taken
 * only on « Replace », Esc cancels the recording without closing the palette.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, act, cleanup, fireEvent } from '@testing-library/react';
import CommandPalette, { type PaletteEntry } from './CommandPalette';
import { DEFAULT_KEYBINDINGS, loadKeybindings } from '../../lib/keybindings';

function entries(run = vi.fn()): PaletteEntry[] {
  return [
    { id: 'vault', icon: '⬡', label: 'Vault', shortcut: 'Ctrl + 2', bindable: true, run },
    { id: 'agenda', icon: '▦', label: 'Agenda', bindable: true, run },
    { id: 'desktop:x', icon: '▫', label: 'Desktop — X', run },
  ];
}

function renderPalette(onClose = vi.fn(), run = vi.fn()) {
  render(
    <CommandPalette
      open
      onClose={onClose}
      entries={entries(run)}
      placeholder="Search"
      emptyText="Nothing"
      bindings={loadKeybindings()}
      actionLabel={(id) => (id === 'vault' ? 'Vault' : id)}
    />,
  );
}

function press(init: KeyboardEventInit) {
  act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })); });
}

beforeEach(() => {
  localStorage.clear();
  // jsdom has no layout: the palette scrolls its selected row into view.
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => { cleanup(); });

describe('CommandPalette — set a shortcut here', () => {
  it('records a free combo on a row that had none, without running the row', () => {
    const run = vi.fn();
    renderPalette(vi.fn(), run);
    fireEvent.click(screen.getByTestId('palette-shortcut-agenda'));
    expect(screen.getByTestId('palette-shortcut-agenda').textContent).toBe('Press the keys…');
    press({ key: 'm', ctrlKey: true, altKey: true });
    expect(loadKeybindings()['agenda']).toBe('Ctrl+Alt+M');
    expect(run).not.toHaveBeenCalled();
  });

  it('lists the entries in alphabetical order, whatever order they come in', () => {
    renderPalette();
    const labels = [...document.querySelectorAll('[data-idx]')].map(el => el.textContent ?? '');
    expect(labels[0]).toContain('Agenda');
    expect(labels[1]).toContain('Desktop');
    expect(labels[2]).toContain('Vault');
  });

  it('a non-bindable row has no slot', () => {
    renderPalette();
    expect(screen.queryByTestId('palette-shortcut-desktop:x')).not.toBeInTheDocument();
  });

  it('a combo another action holds is named, and taken only on Replace', () => {
    renderPalette();
    fireEvent.click(screen.getByTestId('palette-shortcut-agenda'));
    press({ key: '2', ctrlKey: true });
    expect(loadKeybindings()['agenda'] ?? '').toBe('');
    expect(screen.getByText(/already used by “Vault”/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Replace' }));
    const saved = loadKeybindings();
    expect(saved['agenda']).toBe('Ctrl+2');
    expect(saved['vault']).toBe('');
  });

  it('Cancel on a taken combo keeps both as they were', () => {
    renderPalette();
    fireEvent.click(screen.getByTestId('palette-shortcut-agenda'));
    press({ key: '2', ctrlKey: true });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(loadKeybindings()['vault']).toBe(DEFAULT_KEYBINDINGS['vault']);
    expect(screen.queryByText(/already used by/)).not.toBeInTheDocument();
  });

  it('a bare key is refused and said; Esc ends the recording, not the palette', () => {
    const onClose = vi.fn();
    renderPalette(onClose);
    fireEvent.click(screen.getByTestId('palette-shortcut-agenda'));
    press({ key: 'm' });
    expect(screen.getByRole('status').textContent).toContain('M alone');
    press({ key: 'Escape' });
    expect(screen.getByTestId('palette-shortcut-agenda').textContent).toBe('+');
    expect(onClose).not.toHaveBeenCalled();
    expect(loadKeybindings()['agenda'] ?? '').toBe('');
  });
});
