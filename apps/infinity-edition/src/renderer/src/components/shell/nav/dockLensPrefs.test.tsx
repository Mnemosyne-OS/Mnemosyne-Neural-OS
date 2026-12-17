// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * dockLensPrefs — the dock lens setting (doc 59 §8.1): one key, read field by
 * field, the same object back until it changes.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import {
  DEFAULT_DOCK_LENS_PREFS, DOCK_LENS_PREFS_KEY,
  getDockLensPrefs, parseDockLensPrefs, reloadDockLensPrefs, setDockLensPrefs, useDockLensPrefs,
} from './dockLensPrefs';
import { DESK_PREF_KEYS } from '../../../lib/deskPrefs';

beforeEach(() => {
  localStorage.clear();
  reloadDockLensPrefs();
});

describe('parseDockLensPrefs', () => {
  it('is the magnify, no blur, no halo, when nothing is stored', () => {
    expect(parseDockLensPrefs(null)).toEqual({ motion: 'smooth', blur: false, halo: false, align: 'start' });
    expect(DEFAULT_DOCK_LENS_PREFS).toEqual({ motion: 'smooth', blur: false, halo: false, align: 'start' });
  });

  it('keeps every readable field and replaces only the bad ones', () => {
    expect(parseDockLensPrefs(JSON.stringify({ motion: 'elastic', blur: 'yes', halo: true })))
      .toEqual({ motion: 'elastic', blur: false, halo: true, align: 'start' });
    expect(parseDockLensPrefs(JSON.stringify({ motion: 'bouncy' })).motion).toBe('smooth');
    expect(parseDockLensPrefs(JSON.stringify({ align: 'center' })).align).toBe('center');
    expect(parseDockLensPrefs(JSON.stringify({ align: 'left' })).align).toBe('start');
  });

  it('falls back to the defaults on a value that is not an object', () => {
    for (const raw of ['not json', '[]', 'null', '42']) expect(parseDockLensPrefs(raw)).toEqual(DEFAULT_DOCK_LENS_PREFS);
  });
});

describe('the store', () => {
  it('hands back the SAME object until it changes (useSyncExternalStore would loop otherwise)', () => {
    expect(getDockLensPrefs()).toBe(getDockLensPrefs());
    const before = getDockLensPrefs();
    setDockLensPrefs({ blur: true });
    expect(getDockLensPrefs()).not.toBe(before);
    expect(getDockLensPrefs()).toBe(getDockLensPrefs());
  });

  it('changes one field, keeps the others, and writes the whole choice under its key', () => {
    setDockLensPrefs({ motion: 'elastic' });
    setDockLensPrefs({ halo: true });
    expect(getDockLensPrefs()).toEqual({ motion: 'elastic', blur: false, halo: true, align: 'start' });
    expect(JSON.parse(localStorage.getItem(DOCK_LENS_PREFS_KEY) ?? '{}')).toEqual({ motion: 'elastic', blur: false, halo: true, align: 'start' });
  });

  it('reads storage lazily, so a value restored at boot wins over the default', () => {
    localStorage.setItem(DOCK_LENS_PREFS_KEY, JSON.stringify({ motion: 'off', blur: true, halo: false }));
    reloadDockLensPrefs();
    expect(getDockLensPrefs()).toEqual({ motion: 'off', blur: true, halo: false, align: 'start' });
  });
});

function Shown() {
  const prefs = useDockLensPrefs();
  return <span data-testid="motion">{prefs.motion}</span>;
}

/** What another window does: write the key, then the browser fires `storage` here. */
function writeFromAnotherWindow(key: string, value: string): void {
  localStorage.setItem(key, value);
  act(() => { window.dispatchEvent(new StorageEvent('storage', { key, newValue: value })); });
}

describe('useDockLensPrefs', () => {
  it('follows a choice made in another window', () => {
    render(<Shown />);
    expect(screen.getByTestId('motion').textContent).toBe('smooth');
    writeFromAnotherWindow(DOCK_LENS_PREFS_KEY, JSON.stringify({ motion: 'elastic', blur: false, halo: false }));
    expect(screen.getByTestId('motion').textContent).toBe('elastic');
  });

  it('follows a cleared storage (key null), back to the default', () => {
    setDockLensPrefs({ motion: 'off' });
    render(<Shown />);
    localStorage.clear();
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: null })); });
    expect(screen.getByTestId('motion').textContent).toBe(DEFAULT_DOCK_LENS_PREFS.motion);
  });

  it('ignores another key changing', () => {
    render(<Shown />);
    // Written behind the store's back, under its key: only a `storage` event
    // for THAT key may make the store read it.
    localStorage.setItem(DOCK_LENS_PREFS_KEY, JSON.stringify({ motion: 'off' }));
    writeFromAnotherWindow('mnemo_nav_side', 'top');
    expect(screen.getByTestId('motion').textContent).toBe('smooth');
  });
});

describe('where the choice is kept', () => {
  it('reads nothing when the module loads: a value restored from disk after it still wins', async () => {
    // At boot the module loads before the layout file is copied back into a
    // wiped localStorage (doc 194): a read at load would keep the default.
    vi.resetModules();
    localStorage.clear();
    const fresh = await import('./dockLensPrefs');
    localStorage.setItem(DOCK_LENS_PREFS_KEY, JSON.stringify({ motion: 'off', blur: true, halo: false }));
    expect(fresh.getDockLensPrefs()).toEqual({ motion: 'off', blur: true, halo: false, align: 'start' });
  });

  it('is copied to disk with the board: its key is one of DESK_PREF_KEYS', () => {
    expect(DESK_PREF_KEYS).toContain(DOCK_LENS_PREFS_KEY);
  });

  it('a storage that refuses to read gives the defaults, with a warning', () => {
    const read = vi.spyOn(localStorage, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    reloadDockLensPrefs();
    expect(getDockLensPrefs()).toEqual(DEFAULT_DOCK_LENS_PREFS);
    expect(warn).toHaveBeenCalled();
    read.mockRestore();
    warn.mockRestore();
  });

  it('a storage that refuses to write still applies the choice to this window, with a warning', () => {
    const write = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    setDockLensPrefs({ motion: 'elastic' });
    expect(getDockLensPrefs().motion).toBe('elastic');
    expect(warn).toHaveBeenCalled();
    write.mockRestore();
    warn.mockRestore();
  });

  it('stops listening to other windows once nothing reads it', () => {
    const remove = vi.spyOn(window, 'removeEventListener');
    const { unmount } = render(<Shown />);
    unmount();
    expect(remove).toHaveBeenCalledWith('storage', expect.any(Function));
    remove.mockRestore();
  });
});
