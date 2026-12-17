// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CustomSelect — the dropdown must close when you press the board.
 *
 * 🪤 The bug this pins: the outside-press listener was on `mousedown`, and the
 * canvas pan calls preventDefault() on its own pointerdown, which suppresses the
 * compatibility mouse events entirely. So a press on the plane — the one place a
 * user presses to dismiss something — never reached the listener, and every
 * dropdown opened inside a canvas window was stuck open (doc 59 §6.8).
 */
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import CustomSelect from './CustomSelect';

beforeAll(() => {
  // jsdom does no layout, so Element.scrollIntoView does not exist — and
  // CustomSelect calls it every time the focused row moves. Nothing else in the
  // suite had ever opened this dropdown, so the gap surfaces here first.
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => { cleanup(); });

const OPTIONS = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'Beta' },
];

const open = (onChange = vi.fn()) => {
  render(<CustomSelect value="a" options={OPTIONS} onChange={onChange} />);
  fireEvent.click(screen.getByRole('button', { expanded: false }));
  expect(screen.getByRole('listbox')).toBeInTheDocument();
  return onChange;
};

describe('CustomSelect — dismissal', () => {
  it('closes on a POINTER press anywhere else', () => {
    const onChange = open();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('does not close on a press inside the list', () => {
    open();
    fireEvent.pointerDown(screen.getByText('Beta'));
    expect(screen.getByRole('listbox')).toBeInTheDocument();
  });

  it('still picks the option that was pressed', () => {
    const onChange = open();
    fireEvent.click(screen.getByText('Beta'));
    expect(onChange).toHaveBeenCalledWith('b');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});

/**
 * 🪤 The bug this pins (field 2026-09-02, "je peux pas déplier les voix"):
 * the dropdown closes on any `scroll` captured on window, and it calls
 * scrollIntoView on the selected row at open. A row past the first ~4 (52 px
 * each under a 240 px cap) scrolls the LIST, the list fires `scroll`, the
 * capture listener sees it, and the menu is closed in the same frame it
 * opened. A selected voice deep in a long list could never be changed.
 */
describe('CustomSelect — the list scrolling itself is not the page moving', () => {
  const LONG = Array.from({ length: 30 }, (_, i) => ({ value: `v${i}`, label: `Voice ${i}` }));

  it('stays open when the listbox itself scrolls (selected row far down)', () => {
    render(<CustomSelect value="v25" options={LONG} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { expanded: false }));
    const list = screen.getByRole('listbox');
    fireEvent.scroll(list);
    expect(screen.getByRole('listbox')).toBeInTheDocument();
  });

  it('still closes when something OUTSIDE scrolls', () => {
    const page = document.createElement('div');
    document.body.appendChild(page);
    render(<CustomSelect value="v25" options={LONG} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { expanded: false }));
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    fireEvent.scroll(page);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    page.remove();
  });
});
