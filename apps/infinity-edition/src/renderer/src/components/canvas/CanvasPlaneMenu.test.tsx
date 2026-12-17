// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CanvasPlaneMenu.test.tsx — the whole path a person actually walks: right-click
 * the empty plane, type an address, and get a chip at the spot they pressed.
 *
 * What it pins:
 *  - the chip lands at the WORLD point of the press. The right-click is the answer
 *    to "where does it go", so a shortcut must never appear in a default corner
 *    (the field report behind addImageItem's `at`: « on passe dix minutes à
 *    trouver »).
 *  - a refused address says WHY and keeps what was typed. The submit button must
 *    never be the kind that looks pressed and does nothing.
 *  - at the cap the entry is DISABLED WITH THE COUNT, not hidden. A feature that
 *    disappears reads as a feature that is not there.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, fireEvent, cleanup, screen } from '@testing-library/react';
import CanvasPlaneMenu from './CanvasPlaneMenu';
import { readOrnaments, addLinkItem, ITEM_CAPS, LINK_SPAWN_W, LINK_SPAWN_H } from './ornaments/useOrnaments';

const LS_KEY = 'mnemo_canvas_ornaments';

const at = {
  screen: { x: 300, y: 200 },
  world: { x: 900, y: 640 },
};

beforeEach(() => {
  localStorage.removeItem(LS_KEY);
  localStorage.setItem('mnemo_lang', 'en');
});

afterEach(cleanup);

/** Opens the dialog from the menu, the way the human does. */
function openDialog(onClose = vi.fn()) {
  const view = render(<CanvasPlaneMenu at={at} onClose={onClose} />);
  fireEvent.click(screen.getByText('Add a shortcut…'));
  return { ...view, onClose };
}

function type(labelText: string, value: string) {
  fireEvent.change(screen.getByLabelText(labelText), { target: { value } });
}

describe('the menu itself', () => {
  it('offers the one entry that needs a spot on the board to exist', () => {
    render(<CanvasPlaneMenu at={at} onClose={vi.fn()} />);
    expect(screen.getByText('Add a shortcut…')).toBeTruthy();
  });

  it('🚨 at the cap it DISABLES the entry and says the count', () => {
    for (let i = 0; i < ITEM_CAPS.links; i += 1) addLinkItem(`s${i}.com`, `s${i}`, 'os');
    render(<CanvasPlaneMenu at={at} onClose={vi.fn()} />);
    expect(screen.queryByText('Add a shortcut…')).toBeNull();
    const row = screen.getByText(`Shortcuts full (${ITEM_CAPS.links}/${ITEM_CAPS.links})`);
    expect(row.closest('button')).toBeDisabled();
  });
});

describe('adding a shortcut', () => {
  it('lands the chip at the WORLD point of the press, centred on it', () => {
    const { onClose } = openDialog();
    type('Address', 'reddit.com/r/selfhosted');
    fireEvent.click(screen.getByText('Add'));

    const [link] = readOrnaments().links;
    expect(link!.url).toBe('https://reddit.com/r/selfhosted');
    expect(link!.x).toBe(at.world.x - LINK_SPAWN_W / 2);
    expect(link!.y).toBe(at.world.y - LINK_SPAWN_H / 2);
    expect(onClose).toHaveBeenCalled();
  });

  it('seeds the name from the address, and lets it be overwritten', () => {
    openDialog();
    type('Address', 'dev.to');
    expect(screen.getByLabelText<HTMLInputElement>('Name').value).toBe('dev.to');

    type('Name', 'Post here');
    // 🪤 Once the human has taken the field over, the address must stop
    // rewriting it — a field that changes under the cursor is unusable.
    type('Address', 'linkedin.com');
    expect(screen.getByLabelText<HTMLInputElement>('Name').value).toBe('Post here');

    fireEvent.click(screen.getByText('Add'));
    expect(readOrnaments().links[0]).toMatchObject({ url: 'https://linkedin.com/', label: 'Post here' });
  });

  it('records which browser opens it', () => {
    openDialog();
    type('Address', 'reddit.com');
    fireEvent.click(screen.getByText('Capture browser'));
    fireEvent.click(screen.getByText('Add'));
    expect(readOrnaments().links[0]!.target).toBe('capture');
  });

  it('defaults to the browser the person is signed into', () => {
    openDialog();
    type('Address', 'reddit.com');
    fireEvent.click(screen.getByText('Add'));
    expect(readOrnaments().links[0]!.target).toBe('os');
  });

  it('🚨 refuses a non-address, SAYS why, and keeps what was typed', () => {
    const { onClose } = openDialog();
    type('Address', 'javascript:alert(1)');
    fireEvent.click(screen.getByText('Add'));

    expect(screen.getByRole('alert').textContent).toBe('That is not a web address.');
    expect(readOrnaments().links).toHaveLength(0);
    // It did not close over the mistake, and the field still holds the text.
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText<HTMLInputElement>('Address').value).toBe('javascript:alert(1)');
  });

  it('carries a declared cadence through to the stored shortcut', () => {
    openDialog();
    type('Address', 'reddit.com');
    fireEvent.click(screen.getByText('12 h'));
    fireEvent.click(screen.getByText('Add'));
    expect(readOrnaments().links[0]!.cadenceMs).toBe(12 * 3_600_000);
  });

  it('🎭 no cadence is the default, and "Never" puts it back', () => {
    openDialog();
    type('Address', 'reddit.com');
    // A whole number of days is offered in DAYS: "1 d", not "24 h".
    fireEvent.click(screen.getByText('1 d'));
    fireEvent.click(screen.getByText('Never'));
    fireEvent.click(screen.getByText('Add'));
    // null, not a zero interval — a "come back in 0 ms" would read as
    // permanently due, which is a claim nobody made.
    expect(readOrnaments().links[0]!.cadenceMs).toBeNull();
  });

  it('a new shortcut starts with no icon and the default view', () => {
    openDialog();
    type('Address', 'reddit.com');
    fireEvent.click(screen.getByText('Add'));
    expect(readOrnaments().links[0]).toMatchObject({
      iconPath: null, view: 'chip', lastClickAt: null,
    });
  });

  it('Enter in either field is the same as pressing Add', () => {
    openDialog();
    type('Address', 'reddit.com');
    fireEvent.keyDown(screen.getByLabelText('Address'), { key: 'Enter' });
    expect(readOrnaments().links).toHaveLength(1);
  });

  it('Escape closes it and writes nothing', () => {
    const { onClose } = openDialog();
    type('Address', 'reddit.com');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(readOrnaments().links).toHaveLength(0);
    expect(onClose).toHaveBeenCalled();
  });

  it('Cancel closes it and writes nothing', () => {
    const { onClose } = openDialog();
    type('Address', 'reddit.com');
    fireEvent.click(screen.getByText('Cancel'));
    expect(readOrnaments().links).toHaveLength(0);
    expect(onClose).toHaveBeenCalled();
  });

  it('a cap reached WHILE the dialog was open is reported, not swallowed', () => {
    openDialog();
    // Another window (or another desktop's decor sync) filled the board in the
    // meantime. The store refuses; the dialog must show that, not close.
    for (let i = 0; i < ITEM_CAPS.links; i += 1) addLinkItem(`s${i}.com`, `s${i}`, 'os');
    type('Address', 'reddit.com');
    fireEvent.click(screen.getByText('Add'));
    expect(screen.getByRole('alert').textContent).toContain('maximum number of shortcuts');
  });
});

/**
 * "Tidy everything" from the board itself (field 2026-09-17: the rail's ⛶ was
 * folded away and nobody found it). Offered only where it can act: a host
 * that passes no handler draws no item, and an empty board gets none either.
 */
describe('tidy everything', () => {
  it('is offered when a window is on the board, and presses through to the host', () => {
    const node = document.createElement('div');
    node.setAttribute('data-widget-id', 'todo');
    document.body.appendChild(node);
    const onOrganize = vi.fn();
    const onClose = vi.fn();
    try {
      render(<CanvasPlaneMenu at={at} onClose={onClose} onOrganize={onOrganize} />);
      fireEvent.click(screen.getByText('Tidy everything'));
      expect(onOrganize).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      node.remove();
    }
  });

  it('is offered for a cockpit card alone', () => {
    const node = document.createElement('div');
    node.setAttribute('data-ornament-id', 'cockpit-agent:x::s1');
    document.body.appendChild(node);
    try {
      render(<CanvasPlaneMenu at={at} onClose={vi.fn()} onOrganize={vi.fn()} />);
      expect(screen.getByText('Tidy everything')).toBeTruthy();
    } finally {
      node.remove();
    }
  });

  it('is not drawn on an empty board, nor when the host offers no gesture', () => {
    render(<CanvasPlaneMenu at={at} onClose={vi.fn()} onOrganize={vi.fn()} />);
    expect(screen.queryByText('Tidy everything')).toBeNull();
    cleanup();
    const node = document.createElement('div');
    node.setAttribute('data-widget-id', 'todo');
    document.body.appendChild(node);
    try {
      render(<CanvasPlaneMenu at={at} onClose={vi.fn()} />);
      expect(screen.queryByText('Tidy everything')).toBeNull();
    } finally {
      node.remove();
    }
  });
});

/**
 * « Close every window » (27/09, field: « prévoir de tout fermer quelque part »).
 * The count is IN the label: a gesture that closes twelve windows says twelve
 * before it is pressed. Cockpit cards are not windows and are not counted.
 */
describe('close every window', () => {
  it('says how many windows it closes, and presses through to the host', () => {
    const nodes = ['a', 'b', 'c'].map((id) => { const n = document.createElement('div'); n.setAttribute('data-widget-id', id); document.body.appendChild(n); return n; });
    const card = document.createElement('div');
    card.setAttribute('data-ornament-id', 'cockpit-agent:x::s1');
    document.body.appendChild(card);
    const onCloseAll = vi.fn();
    const onClose = vi.fn();
    try {
      render(<CanvasPlaneMenu at={at} onClose={onClose} onCloseAll={onCloseAll} />);
      fireEvent.click(screen.getByText('Close every window (3)'));
      expect(onCloseAll).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      nodes.forEach((n) => n.remove());
      card.remove();
    }
  });

  it('is not drawn when no window is open, nor without a host gesture', () => {
    render(<CanvasPlaneMenu at={at} onClose={vi.fn()} onCloseAll={vi.fn()} />);
    expect(screen.queryByText(/Close every window/)).toBeNull();
    cleanup();
    const n = document.createElement('div');
    n.setAttribute('data-widget-id', 'todo');
    document.body.appendChild(n);
    try {
      render(<CanvasPlaneMenu at={at} onClose={vi.fn()} />);
      expect(screen.queryByText(/Close every window/)).toBeNull();
    } finally {
      n.remove();
    }
  });
});

/** « Open the Dev desktop » (doc 131): the label says what the press will do; a full pager DISABLES it with the reason. */
describe('the Dev desktop entry', () => {
  it('says « open » for a board that exists and « create » otherwise, and presses through', () => {
    const go = vi.fn();
    render(<CanvasPlaneMenu at={at} onClose={vi.fn()} onOpenDevDesktop={go} devDesktop="open" />);
    fireEvent.click(screen.getByText('Open the Dev desktop'));
    expect(go).toHaveBeenCalledTimes(1);
    cleanup();
    render(<CanvasPlaneMenu at={at} onClose={vi.fn()} onOpenDevDesktop={go} devDesktop="create" />);
    expect(screen.getByText('Create the Dev desktop')).toBeTruthy();
  });

  it('two boards named Dev disable the entry and say why (a press used to create a third)', () => {
    const go = vi.fn();
    render(<CanvasPlaneMenu at={at} onClose={vi.fn()} onOpenDevDesktop={go} devDesktop="ambiguous" />);
    const item = screen.getByText(/Two desktops are named Dev/).closest('button') as HTMLButtonElement;
    expect(item.disabled).toBe(true);
    fireEvent.click(item);
    expect(go).not.toHaveBeenCalled();
  });

  it('a full pager disables the entry and says why, never hides it', () => {
    const go = vi.fn();
    render(<CanvasPlaneMenu at={at} onClose={vi.fn()} onOpenDevDesktop={go} devDesktop="full" />);
    const item = screen.getByText(/No room for a Dev desktop/).closest('button') as HTMLButtonElement;
    expect(item.disabled).toBe(true);
    fireEvent.click(item);
    expect(go).not.toHaveBeenCalled();
  });
});
