// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useOrnaments.persistence.test.ts — the decor announces every change, because
 * that announcement is the only thing that gets it onto disk.
 *
 * 🚨 THE BUG THIS EXISTS FOR (field 2026-09-15: « les boutons disparaissent
 * apres reboot »). The decor lives in localStorage, which survives everything.
 * But a BOOT restores it from the layout FILE — decor is per-desktop and
 * localStorage only ever holds the active one — and that file is written by the
 * 60 s autosave and by `beforeunload`, both gated on a dirty flag that nothing
 * was raising for the decor. Pin a sticker, add a shortcut, touch nothing else,
 * and the file never learned: the next boot wrote its older decor back over the
 * top. The chips persisted perfectly and were overwritten.
 *
 * SpatialCanvas now marks the layout dirty on this event. That listener is four
 * lines and is verified by reading; what is pinned HERE is the half that can
 * silently rot — a mutator added later that writes without announcing would put
 * the feature straight back, and nothing else in the suite would notice.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import {
  ORNAMENTS_CHANGE_EVENT, useDecorDirty,
  addLinkItem, updateLinkItem, setLinkGeometry, setLinkView, noteLinkClick,
  addTzClock, addImageItem, addStickerFolder, removeStickerFolder,
  removeOrnamentItem, setOrnamentItemPosition, setOrnamentItemSize,
  setOrnamentItemRotation, setOrnamentItemLocked, setOrnamentItemTint,
  flipOrnamentItem, setOrnamentGeometry, setTzClockGeometry,
  replaceOrnaments, reclaimOrnaments, emptyOrnamentsPrefs, readOrnaments,
} from './useOrnaments';

const LS_KEY = 'mnemo_canvas_ornaments';

let announced = 0;
const count = () => { announced += 1; };

beforeEach(() => {
  localStorage.removeItem(LS_KEY);
  announced = 0;
  window.addEventListener(ORNAMENTS_CHANGE_EVENT, count);
});

afterEach(() => {
  window.removeEventListener(ORNAMENTS_CHANGE_EVENT, count);
  vi.restoreAllMocks();
});

/** Runs `fn` and answers how many announcements it produced. */
function announcing(fn: () => void): number {
  const before = announced;
  fn();
  return announced - before;
}

describe('every decor change announces itself', () => {
  it('🚨 a shortcut: added, edited, moved, resized, re-viewed, clicked, removed', () => {
    expect(announcing(() => { addLinkItem('a.com', 'A', 'os'); })).toBeGreaterThan(0);
    const id = readOrnaments().links[0]!.id;

    expect(announcing(() => { updateLinkItem(id, { label: 'B' }); })).toBeGreaterThan(0);
    expect(announcing(() => { setOrnamentItemPosition('links', id, 40, 40); })).toBeGreaterThan(0);
    expect(announcing(() => { setLinkGeometry(id, { scale: 2 }); })).toBeGreaterThan(0);
    expect(announcing(() => { setLinkView(id, 'details'); })).toBeGreaterThan(0);
    expect(announcing(() => { noteLinkClick(id, 1_700_000_000_000); })).toBeGreaterThan(0);
    expect(announcing(() => { removeOrnamentItem('links', id); })).toBeGreaterThan(0);
  });

  it('a sticker: pinned, moved, resized, turned, tinted, mirrored, frozen, removed', () => {
    expect(announcing(() => { addImageItem('stickers', 'C:/pics/a.png'); })).toBeGreaterThan(0);
    const id = readOrnaments().stickers[0]!.id;

    expect(announcing(() => { setOrnamentItemPosition('stickers', id, 10, 10); })).toBeGreaterThan(0);
    expect(announcing(() => { setOrnamentItemSize('stickers', id, 200); })).toBeGreaterThan(0);
    expect(announcing(() => { setOrnamentItemRotation('stickers', id, 30); })).toBeGreaterThan(0);
    expect(announcing(() => { setOrnamentItemTint('stickers', id, '#ff0000'); })).toBeGreaterThan(0);
    expect(announcing(() => { flipOrnamentItem('stickers', id, 'x'); })).toBeGreaterThan(0);
    expect(announcing(() => { setOrnamentItemLocked('stickers', id, true); })).toBeGreaterThan(0);
    expect(announcing(() => { removeOrnamentItem('stickers', id); })).toBeGreaterThan(0);
  });

  it('a world clock, and the fixed ornaments', () => {
    expect(announcing(() => { addTzClock('Europe/Paris', 'Paris'); })).toBeGreaterThan(0);
    const id = readOrnaments().tzClocks[0]!.id;
    expect(announcing(() => { setTzClockGeometry(id, { scale: 1.5 }); })).toBeGreaterThan(0);
    expect(announcing(() => { setOrnamentGeometry('clock', { rot: 10 }); })).toBeGreaterThan(0);
  });

  it('a declared sticker folder, both ways', () => {
    expect(announcing(() => { addStickerFolder('C:/pics'); })).toBeGreaterThan(0);
    expect(announcing(() => { removeStickerFolder('C:/pics'); })).toBeGreaterThan(0);
  });

  it('a whole-decor swap, and the lock-time reclaim that moves something', () => {
    expect(announcing(() => { replaceOrnaments(emptyOrnamentsPrefs()); })).toBeGreaterThan(0);
    addImageItem('stickers', 'C:/pics/a.png', { x: 4000, y: 3000 });
    expect(announcing(() => { reclaimOrnaments(1200, 800); })).toBeGreaterThan(0);
  });
});

describe('what does NOT announce', () => {
  it('🎭 a REFUSED add says nothing — there is no new fact to put on disk', () => {
    expect(announcing(() => { addLinkItem('javascript:alert(1)', 'x', 'os'); })).toBe(0);
    expect(announcing(() => { addImageItem('stickers', '   '); })).toBe(0);
    expect(announcing(() => { addTzClock('  ', ''); })).toBe(0);
  });

  it('a refused EDIT says nothing either', () => {
    addLinkItem('a.com', 'A', 'os');
    const id = readOrnaments().links[0]!.id;
    expect(announcing(() => { updateLinkItem(id, { url: 'file:///etc/passwd' }); })).toBe(0);
    expect(announcing(() => { updateLinkItem('not-here', { label: 'B' }); })).toBe(0);
  });

  it('a reclaim that moves NOTHING is not a change', () => {
    // It runs on every lock transition; announcing each time would dirty the
    // layout on a gesture that altered no decor at all.
    addImageItem('stickers', 'C:/pics/a.png', { x: 100, y: 100 });
    expect(announcing(() => { reclaimOrnaments(1200, 800); })).toBe(0);
  });

  it('a plain READ never announces', () => {
    addLinkItem('a.com', 'A', 'os');
    expect(announcing(() => { readOrnaments(); })).toBe(0);
  });
});

describe('the announcement survives a storage that refuses', () => {
  it('🚨 a quota error still announces — the session must not silently diverge', () => {
    // localStorage can throw (private window, full quota). The change still
    // applies to this session, so the canvas still has to hear about it; only
    // its memory across a restart is lost, and that is logged.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // 🪤 On `localStorage` itself, NOT `Storage.prototype`: the shared setup
    // replaces window.localStorage with a plain in-memory object, so a spy on
    // the prototype is installed on something nothing calls — the first version
    // of this test passed its announcement assertion while never once making a
    // write fail.
    const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    try {
      expect(announcing(() => { addLinkItem('a.com', 'A', 'os'); })).toBeGreaterThan(0);
      expect(warn).toHaveBeenCalled();
    } finally {
      setItem.mockRestore();
    }
  });
});

describe('useDecorDirty — the canvas side of the fix', () => {
  it('🚨 fires on a decor change: this is what puts the decor on disk', () => {
    const onChange = vi.fn();
    renderHook(() => { useDecorDirty(onChange); });
    act(() => { addLinkItem('a.com', 'A', 'os'); });
    expect(onChange).toHaveBeenCalled();
  });

  it('does NOT fire when a change was refused', () => {
    const onChange = vi.fn();
    renderHook(() => { useDecorDirty(onChange); });
    act(() => { addLinkItem('javascript:alert(1)', 'x', 'os'); });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('🪤 calls the LATEST callback, not the one captured at mount', () => {
    // The canvas hands it a closure reaching a ref that is filled in later; a
    // listener rebuilt on every render would also thrash, so the callback is
    // read through a ref and the listener installed once.
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = renderHook(({ cb }) => { useDecorDirty(cb); }, {
      initialProps: { cb: first },
    });
    rerender({ cb: second });
    act(() => { addLinkItem('a.com', 'A', 'os'); });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalled();
  });

  it('removes its listener on unmount (rule 10)', () => {
    const onChange = vi.fn();
    const { unmount } = renderHook(() => { useDecorDirty(onChange); });
    unmount();
    act(() => { addLinkItem('a.com', 'A', 'os'); });
    expect(onChange).not.toHaveBeenCalled();
  });
});
