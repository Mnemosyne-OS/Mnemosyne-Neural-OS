// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useOrnaments.test.ts — the ornament store's read guards and the lock-time
 * reclaim. The traps: a corrupted stored "x" must fall back to the default
 * (never NaN — an ornament parked nowhere), locking the canvas must pull
 * a far-parked chip back into the viewport, and a corrupted collection entry
 * is DROPPED (a photo without a path is nothing to render), never NaN'd.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  readOrnaments, reclaimOrnaments, isBareOrnaments, emptyOrnamentsPrefs,
  addTzClock, addImageItem, removeOrnamentItem, setOrnamentItemSize,
  setOrnamentItemPosition, setOrnamentItemRotation, setOrnamentItemLocked,
  addStickerFolder, removeStickerFolder, STICKER_FOLDER_CAP,
  setOrnamentItemTint, normalizeTint, normalizeRotation, flipOrnamentItem,
  applyBackgroundRemoval, restoreOriginalImage,
  setOrnamentGeometry, setTzClockGeometry, CHIP_MAX_SCALE,
  type OrnamentsPrefs,
  ITEM_CAPS, PHOTO_DEFAULT_W, STICKER_DEFAULT_W, ITEM_MAX_W,
} from './useOrnaments';

const LS_KEY = 'mnemo_canvas_ornaments';

beforeEach(() => {
  localStorage.removeItem(LS_KEY);
});

describe('isBareOrnaments', () => {
  it('is true for a fresh, never-touched decor', () => {
    expect(isBareOrnaments(emptyOrnamentsPrefs())).toBe(true);
  });

  it('is false the moment any ONE thing is drawn on the plane', () => {
    const base = emptyOrnamentsPrefs();
    expect(isBareOrnaments({ ...base, clock: { ...base.clock, on: true } })).toBe(false);
    expect(isBareOrnaments({ ...base, weather: { ...base.weather, on: true } })).toBe(false);
    expect(isBareOrnaments({ ...base, stickers: [{ id: 's', path: 'p', x: 0, y: 0, w: 120, rot: 0, locked: false, tint: null, origPath: null, flipX: false, flipY: false }] })).toBe(false);
    expect(isBareOrnaments({ ...base, photos: [{ id: 'p', path: 'p', x: 0, y: 0, w: 220, rot: 0, locked: false, tint: null, origPath: null, flipX: false, flipY: false }] })).toBe(false);
    expect(isBareOrnaments({ ...base, tzClocks: [{ id: 't', tz: 'UTC', label: '', x: 0, y: 0, scale: 1, rot: 0, locked: false }] })).toBe(false);
  });

  it('does not count a declared sticker FOLDER as something drawn', () => {
    const base = emptyOrnamentsPrefs();
    expect(isBareOrnaments({ ...base, stickerFolders: ['C:/stickers'] })).toBe(true);
  });

  it('never throws on a PARTIAL object — the shape a saved file is not actually guaranteed to have', () => {
    // desktopModel's parseDesktops only checks `ornaments` is an object before
    // casting it to OrnamentsPrefs; a hand-edited or older-shaped file can
    // reach this with fields missing entirely.
    expect(isBareOrnaments({} as OrnamentsPrefs)).toBe(true);
    expect(isBareOrnaments({ stickers: [] } as unknown as OrnamentsPrefs)).toBe(true);
    expect(isBareOrnaments({ clock: { on: true } } as unknown as OrnamentsPrefs)).toBe(false);
  });
});

describe('readOrnaments', () => {
  it('returns defaults when nothing is stored (both ornaments off)', () => {
    const p = readOrnaments();
    expect(p.clock.on).toBe(false);
    expect(p.weather.on).toBe(false);
    expect(p.weather.city).toBe('');
  });

  it('survives corrupted JSON', () => {
    localStorage.setItem(LS_KEY, '{not json');
    expect(readOrnaments().clock.on).toBe(false);
  });

  it("hands out a FRESH object, never the module own defaults", () => {
    // The mine: `readOrnaments` returned the module-level DEFAULTS object on
    // both its no-value and its unreadable path — the two a fresh install
    // takes. Nothing writes into that object today, so nothing breaks today;
    // the first caller that does rewrites the defaults for the whole session
    // and for every desktop created after it.
    const a = readOrnaments();
    const b = readOrnaments();
    expect(a).not.toBe(b);
    expect(a.clock).not.toBe(b.clock);
    expect(a.weather).not.toBe(b.weather);
    expect(a.stickers).not.toBe(b.stickers);

    a.clock.x = 9999;
    a.stickers.push({
      id: 'x', path: 'p', x: 0, y: 0, w: 10, rot: 0,
      locked: false, tint: null, origPath: null, flipX: false, flipY: false,
    });
    expect(readOrnaments().clock.x, 'a mutation leaked into the defaults').not.toBe(9999);
    expect(readOrnaments().stickers).toHaveLength(0);
  });

  it('hands out a fresh object on the UNREADABLE path too', () => {
    localStorage.setItem(LS_KEY, '{not json');
    const a = readOrnaments();
    a.weather.city = 'somewhere';
    expect(readOrnaments().weather.city).toBe('');
  });

  it('emptyOrnamentsPrefs does not recurse on a fresh install', () => {
    // 🪤 The naive fix for the above — `readOrnaments` returning
    // `emptyOrnamentsPrefs()` — recurses forever: that one reads
    // `readOrnaments()` back for the sticker folders, and with nothing stored
    // it would never reach a base case.
    expect(() => emptyOrnamentsPrefs()).not.toThrow();
    expect(emptyOrnamentsPrefs().stickerFolders).toEqual([]);
  });

  it('a non-number position falls back to the default, never NaN', () => {
    localStorage.setItem(LS_KEY, JSON.stringify({ clock: { on: true, x: 'oops', y: null } }));
    const p = readOrnaments();
    expect(p.clock.on).toBe(true);
    expect(Number.isFinite(p.clock.x)).toBe(true);
    expect(Number.isFinite(p.clock.y)).toBe(true);
  });

  it('keeps a stored city and clamps nothing valid', () => {
    localStorage.setItem(LS_KEY, JSON.stringify({ weather: { on: true, x: 300, y: 200, city: 'Lyon' } }));
    const p = readOrnaments();
    // matchObject, not equal: every ornament also carries its chip geometry
    // (scale/rot/locked) since the clocks became resizable like the stickers.
    expect(p.weather).toMatchObject({ on: true, x: 300, y: 200, city: 'Lyon' });
    expect(p.weather).toMatchObject({ scale: 1, rot: 0, locked: false });
  });
});

describe('reclaimOrnaments', () => {
  it('pulls a far-parked ornament back into the viewport', () => {
    localStorage.setItem(LS_KEY, JSON.stringify({ clock: { on: true, x: 5000, y: -400 } }));
    reclaimOrnaments(1280, 800);
    const p = readOrnaments();
    expect(p.clock.x).toBeLessThanOrEqual(1280 - 170);
    expect(p.clock.y).toBeGreaterThanOrEqual(8);
  });

  it('leaves an in-view ornament untouched', () => {
    localStorage.setItem(LS_KEY, JSON.stringify({ clock: { on: true, x: 100, y: 100 } }));
    reclaimOrnaments(1280, 800);
    const p = readOrnaments();
    expect(p.clock).toMatchObject({ x: 100, y: 100 });
  });

  it('does nothing without a measured viewport', () => {
    localStorage.setItem(LS_KEY, JSON.stringify({ clock: { on: true, x: 5000, y: 100 } }));
    reclaimOrnaments(0, 0);
    expect(readOrnaments().clock.x).toBe(5000);
  });

  it('pulls far-parked collection items back too', () => {
    localStorage.setItem(LS_KEY, JSON.stringify({
      tzClocks: [{ id: 'a', tz: 'Asia/Tokyo', label: '', x: 9000, y: 100 }],
      stickers: [{ id: 'b', path: 'C:/s.png', x: 100, y: -900, w: 120 }],
    }));
    reclaimOrnaments(1280, 800);
    const p = readOrnaments();
    expect(p.tzClocks[0]!.x).toBeLessThanOrEqual(1280 - 170);
    expect(p.stickers[0]!.y).toBeGreaterThanOrEqual(8);
    // The in-view coordinate is untouched.
    expect(p.stickers[0]!.x).toBe(100);
  });
});

describe('collections — read guards', () => {
  it('defaults to empty lists', () => {
    const p = readOrnaments();
    expect(p.tzClocks).toEqual([]);
    expect(p.photos).toEqual([]);
    expect(p.stickers).toEqual([]);
  });

  it('drops corrupted entries (missing id/tz/path) and non-array shapes', () => {
    localStorage.setItem(LS_KEY, JSON.stringify({
      tzClocks: [{ id: 'ok', tz: 'Asia/Tokyo' }, { id: '', tz: 'Europe/Paris' }, { tz: 'UTC' }, 42, null],
      photos: { not: 'an array' },
      stickers: [{ id: 'x', path: '' }],
    }));
    const p = readOrnaments();
    expect(p.tzClocks).toHaveLength(1);
    expect(p.tzClocks[0]!.tz).toBe('Asia/Tokyo');
    expect(p.photos).toEqual([]);
    expect(p.stickers).toEqual([]);
  });

  it('a corrupted item position/width falls back finite, never NaN', () => {
    localStorage.setItem(LS_KEY, JSON.stringify({
      photos: [{ id: 'p', path: 'C:/a.jpg', x: 'oops', y: null, w: 'huge' }],
    }));
    const it0 = readOrnaments().photos[0]!;
    expect(Number.isFinite(it0.x)).toBe(true);
    expect(Number.isFinite(it0.y)).toBe(true);
    expect(it0.w).toBe(PHOTO_DEFAULT_W);
  });
});

describe('collections — add/remove/resize', () => {
  it('adds a tz clock and removes it by id', () => {
    expect(addTzClock('Asia/Tokyo', 'Tokyo')).toBe(true);
    const p = readOrnaments();
    expect(p.tzClocks).toHaveLength(1);
    expect(p.tzClocks[0]!).toMatchObject({ tz: 'Asia/Tokyo', label: 'Tokyo' });
    removeOrnamentItem('tzClocks', p.tzClocks[0]!.id);
    expect(readOrnaments().tzClocks).toEqual([]);
  });

  it('refuses past the cap and on empty input', () => {
    expect(addTzClock('   ', 'x')).toBe(false);
    expect(addImageItem('photos', '')).toBe(false);
    for (let i = 0; i < ITEM_CAPS.tzClocks; i++) expect(addTzClock('UTC', `c${i}`)).toBe(true);
    expect(addTzClock('UTC', 'one too many')).toBe(false);
    expect(readOrnaments().tzClocks).toHaveLength(ITEM_CAPS.tzClocks);
  });

  it('a drop point CENTERS the new item under the cursor (world px)', () => {
    // The default spawn corner can hide a capture behind a widget (field
    // 2026-08-27: « on passe dix minutes à trouver ») — a pointed drop wins.
    expect(addImageItem('stickers', 'C:/pics/logo.png', { x: 500, y: 400 })).toBe(true);
    const it0 = readOrnaments().stickers[0]!;
    expect(it0.x).toBe(500 - STICKER_DEFAULT_W / 2);
    expect(it0.y).toBe(400 - STICKER_DEFAULT_W / 2);
    // A second drop on the SAME spot staggers so both stay grabbable.
    expect(addImageItem('stickers', 'C:/pics/logo2.png', { x: 500, y: 400 })).toBe(true);
    const it1 = readOrnaments().stickers[1]!;
    expect(it1.x).toBe(500 - STICKER_DEFAULT_W / 2 + 26);
    expect(it1.y).toBe(400 - STICKER_DEFAULT_W / 2 + 26);
  });

  it('adds images with the per-kind default width and clamps resize', () => {
    expect(addImageItem('photos', 'C:/pics/cat.jpg')).toBe(true);
    expect(addImageItem('stickers', 'C:/pics/logo.png')).toBe(true);
    const p = readOrnaments();
    expect(p.photos[0]!.w).toBe(PHOTO_DEFAULT_W);
    expect(p.stickers[0]!.w).toBe(STICKER_DEFAULT_W);
    setOrnamentItemSize('stickers', p.stickers[0]!.id, 99999);
    expect(readOrnaments().stickers[0]!.w).toBe(ITEM_MAX_W);
    setOrnamentItemSize('stickers', p.stickers[0]!.id, NaN);
    expect(readOrnaments().stickers[0]!.w).toBe(STICKER_DEFAULT_W);
  });
});

describe('rotation', () => {
  it('folds any angle into [0, 360) and refuses a non-number', () => {
    expect(normalizeRotation(0)).toBe(0);
    expect(normalizeRotation(370)).toBe(10);
    expect(normalizeRotation(-90)).toBe(270);
    // A corrupted angle is upright, never NaN — CSS drops NaN silently and the
    // item would keep its old tilt while the store claimed something else.
    expect(normalizeRotation(NaN)).toBe(0);
    expect(normalizeRotation('45' as unknown as number)).toBe(0);
    expect(normalizeRotation(undefined)).toBe(0);
  });

  it('a new item is upright and unfrozen', () => {
    expect(addImageItem('stickers', 'C:/pics/logo.png')).toBe(true);
    expect(readOrnaments().stickers[0]!).toMatchObject({ rot: 0, locked: false });
  });

  it('reads a stored tilt and normalizes a corrupted one', () => {
    localStorage.setItem(LS_KEY, JSON.stringify({
      stickers: [
        { id: 'a', path: 'C:/a.png', x: 10, y: 10, w: 120, rot: 405 },
        { id: 'b', path: 'C:/b.png', x: 10, y: 10, w: 120, rot: 'sideways' },
      ],
    }));
    const st = readOrnaments().stickers;
    expect(st[0]!.rot).toBe(45);
    expect(st[1]!.rot).toBe(0);
  });

  it('sets and normalizes a rotation through the store', () => {
    addImageItem('stickers', 'C:/pics/logo.png');
    const id = readOrnaments().stickers[0]!.id;
    setOrnamentItemRotation('stickers', id, -30);
    expect(readOrnaments().stickers[0]!.rot).toBe(330);
  });
});

describe('freeze', () => {
  it('a frozen item refuses move, resize and rotate', () => {
    addImageItem('stickers', 'C:/pics/logo.png');
    const id = readOrnaments().stickers[0]!.id;
    setOrnamentItemPosition('stickers', id, 500, 400);
    setOrnamentItemSize('stickers', id, 300);
    setOrnamentItemRotation('stickers', id, 20);
    setOrnamentItemLocked('stickers', id, true);

    setOrnamentItemPosition('stickers', id, 999, 999);
    setOrnamentItemSize('stickers', id, 700);
    setOrnamentItemRotation('stickers', id, 180);

    expect(readOrnaments().stickers[0]!).toMatchObject({ x: 500, y: 400, w: 300, rot: 20, locked: true });
  });

  it('unfreezing is always possible, and edits land again', () => {
    addImageItem('photos', 'C:/pics/cat.jpg');
    const id = readOrnaments().photos[0]!.id;
    setOrnamentItemLocked('photos', id, true);
    setOrnamentItemLocked('photos', id, false);
    setOrnamentItemPosition('photos', id, 320, 240);
    expect(readOrnaments().photos[0]!).toMatchObject({ x: 320, y: 240, locked: false });
  });

  it('the lock-time reclaim still rescues a frozen item (it would be unreachable)', () => {
    localStorage.setItem(LS_KEY, JSON.stringify({
      stickers: [{ id: 'f', path: 'C:/s.png', x: 5000, y: 100, w: 120, rot: 0, locked: true }],
    }));
    reclaimOrnaments(1280, 800);
    const st = readOrnaments().stickers[0]!;
    expect(st.x).toBeLessThanOrEqual(1280 - 170);
    expect(st.locked).toBe(true);
  });
});

describe('sticker folders (declared libraries)', () => {
  it('declares a folder, refuses a duplicate and refuses past the cap', () => {
    expect(addStickerFolder('C:/pics/stickers')).toBe(true);
    // A second declaration of the same folder is a refusal, not a second row.
    expect(addStickerFolder('C:/pics/stickers')).toBe(false);
    expect(addStickerFolder('   ')).toBe(false);
    for (let i = 1; i < STICKER_FOLDER_CAP; i++) {
      expect(addStickerFolder(`C:/pics/lib${i}`)).toBe(true);
    }
    expect(addStickerFolder('C:/pics/one-too-many')).toBe(false);
    expect(readOrnaments().stickerFolders).toHaveLength(STICKER_FOLDER_CAP);
  });

  it('undeclaring a folder leaves the stickers already pinned alone', () => {
    addStickerFolder('C:/pics/stickers');
    addImageItem('stickers', 'C:/pics/stickers/tom.png');
    removeStickerFolder('C:/pics/stickers');
    const p = readOrnaments();
    expect(p.stickerFolders).toEqual([]);
    // The sticker lives by its own path — the library was only a viewer.
    expect(p.stickers).toHaveLength(1);
  });

  it('drops corrupted stored folders and de-duplicates', () => {
    localStorage.setItem(LS_KEY, JSON.stringify({
      stickerFolders: ['C:/a', 42, null, '   ', 'C:/a', 'C:/b'],
    }));
    expect(readOrnaments().stickerFolders).toEqual(['C:/a', 'C:/b']);
  });

  it('the lock-time reclaim carries the declared folders through', () => {
    localStorage.setItem(LS_KEY, JSON.stringify({
      clock: { on: true, x: 5000, y: 100 },
      stickerFolders: ['C:/pics/stickers'],
    }));
    reclaimOrnaments(1280, 800);
    expect(readOrnaments().stickerFolders).toEqual(['C:/pics/stickers']);
  });
});

describe('tint', () => {
  it('accepts a hex colour and NOTHING else — the value lands in a style slot', () => {
    expect(normalizeTint('#FFF')).toBe('#fff');
    expect(normalizeTint('  #3B82F6 ')).toBe('#3b82f6');
    // A colour name is not a hex, and anything that could smuggle CSS is out.
    expect(normalizeTint('red')).toBeNull();
    expect(normalizeTint('url(http://x/y.png)')).toBeNull();
    expect(normalizeTint('#12')).toBeNull();
    expect(normalizeTint(0xff0000)).toBeNull();
    expect(normalizeTint(null)).toBeNull();
  });

  it('a new item carries no tint, and a corrupted stored one reads as none', () => {
    addImageItem('stickers', 'C:/pics/logo.png');
    expect(readOrnaments().stickers[0]!.tint).toBeNull();

    localStorage.setItem(LS_KEY, JSON.stringify({
      stickers: [{ id: 'a', path: 'C:/a.png', x: 1, y: 1, w: 120, tint: 'rgb(1,2,3)' }],
    }));
    expect(readOrnaments().stickers[0]!.tint).toBeNull();
  });

  it('paints and clears through the store, and refuses a malformed colour', () => {
    addImageItem('stickers', 'C:/pics/logo.png');
    const id = readOrnaments().stickers[0]!.id;
    setOrnamentItemTint('stickers', id, '#E4572E');
    expect(readOrnaments().stickers[0]!.tint).toBe('#e4572e');
    setOrnamentItemTint('stickers', id, 'chartreuse');
    expect(readOrnaments().stickers[0]!.tint).toBeNull();
  });

  it('a FROZEN item still accepts a tint — the freeze pins geometry, not colour', () => {
    addImageItem('stickers', 'C:/pics/logo.png');
    const id = readOrnaments().stickers[0]!.id;
    setOrnamentItemLocked('stickers', id, true);
    setOrnamentItemTint('stickers', id, '#111111');
    const it0 = readOrnaments().stickers[0]!;
    expect(it0.tint).toBe('#111111');
    expect(it0.locked).toBe(true);
  });
});

describe('background removal (origPath)', () => {
  it('a new item carries no origPath, and a corrupted stored one reads as none', () => {
    addImageItem('stickers', 'C:/pics/logo.png');
    expect(readOrnaments().stickers[0]!.origPath).toBeNull();

    localStorage.setItem(LS_KEY, JSON.stringify({
      stickers: [{ id: 'a', path: 'C:/a.png', x: 1, y: 1, w: 120, origPath: 42 }],
    }));
    expect(readOrnaments().stickers[0]!.origPath).toBeNull();
  });

  it('repoints the path and remembers the original exactly once', () => {
    addImageItem('photos', 'C:/pics/cat.jpg');
    const id = readOrnaments().photos[0]!.id;
    applyBackgroundRemoval('photos', id, 'C:/stickers/cat-nobg-1234.png');
    let it0 = readOrnaments().photos[0]!;
    expect(it0.path).toBe('C:/stickers/cat-nobg-1234.png');
    expect(it0.origPath).toBe('C:/pics/cat.jpg');

    // A second cut on an already-cut item must never chain origPath onto a cut
    // file — "restore" always means the file the USER placed.
    applyBackgroundRemoval('photos', id, 'C:/stickers/cat-nobg-5678.png');
    it0 = readOrnaments().photos[0]!;
    expect(it0.path).toBe('C:/stickers/cat-nobg-5678.png');
    expect(it0.origPath).toBe('C:/pics/cat.jpg');
  });

  it('restore puts the original back, clears the memory, and is a no-op without one', () => {
    addImageItem('stickers', 'C:/pics/logo.png');
    const id = readOrnaments().stickers[0]!.id;
    restoreOriginalImage('stickers', id); // nothing to restore — untouched
    expect(readOrnaments().stickers[0]!.path).toBe('C:/pics/logo.png');

    applyBackgroundRemoval('stickers', id, 'C:/stickers/logo-nobg-abcd.png');
    restoreOriginalImage('stickers', id);
    const it0 = readOrnaments().stickers[0]!;
    expect(it0.path).toBe('C:/pics/logo.png');
    expect(it0.origPath).toBeNull();
  });

  it('an empty new path is refused — the item never points at nothing', () => {
    addImageItem('stickers', 'C:/pics/logo.png');
    const id = readOrnaments().stickers[0]!.id;
    applyBackgroundRemoval('stickers', id, '   ');
    expect(readOrnaments().stickers[0]!.path).toBe('C:/pics/logo.png');
  });

  it('a FROZEN item still accepts the cut and the restore — appearance, not geometry', () => {
    addImageItem('stickers', 'C:/pics/logo.png');
    const id = readOrnaments().stickers[0]!.id;
    setOrnamentItemLocked('stickers', id, true);
    applyBackgroundRemoval('stickers', id, 'C:/stickers/logo-nobg-abcd.png');
    let it0 = readOrnaments().stickers[0]!;
    expect(it0.path).toBe('C:/stickers/logo-nobg-abcd.png');
    expect(it0.locked).toBe(true);
    restoreOriginalImage('stickers', id);
    it0 = readOrnaments().stickers[0]!;
    expect(it0.path).toBe('C:/pics/logo.png');
    expect(it0.locked).toBe(true);
  });
});

describe('clock style', () => {
  it('defaults to digital and only accepts the two it knows', () => {
    expect(readOrnaments().clockStyle).toBe('digital');
    localStorage.setItem(LS_KEY, JSON.stringify({ clockStyle: 'analog' }));
    expect(readOrnaments().clockStyle).toBe('analog');
    // A stored value from a future (or corrupted) build is not a third style.
    localStorage.setItem(LS_KEY, JSON.stringify({ clockStyle: 'sundial' }));
    expect(readOrnaments().clockStyle).toBe('digital');
  });

  it('survives the lock-time reclaim, which rebuilds the whole prefs object', () => {
    localStorage.setItem(LS_KEY, JSON.stringify({
      clock: { on: true, x: 5000, y: 100 },
      clockStyle: 'analog',
    }));
    reclaimOrnaments(1280, 800);
    const p: OrnamentsPrefs = readOrnaments();
    expect(p.clockStyle).toBe('analog');
    expect(p.clock.x).toBeLessThanOrEqual(1280 - 170);
  });
});

describe('chip geometry (clock, weather, world clocks)', () => {
  it('starts flat and reads a stored size/tilt back', () => {
    expect(readOrnaments().clock).toMatchObject({ scale: 1, rot: 0, locked: false });
    localStorage.setItem(LS_KEY, JSON.stringify({
      clock: { on: true, x: 10, y: 10, scale: 2.5, rot: 400, locked: true },
    }));
    // 400° folds to 40°, and the scale survives.
    expect(readOrnaments().clock).toMatchObject({ scale: 2.5, rot: 40, locked: true });
  });

  it('clamps an absurd scale instead of drawing a chip the size of the plane', () => {
    localStorage.setItem(LS_KEY, JSON.stringify({ clock: { on: true, scale: 99 } }));
    expect(readOrnaments().clock.scale).toBe(CHIP_MAX_SCALE);
    localStorage.setItem(LS_KEY, JSON.stringify({ clock: { on: true, scale: 'huge' } }));
    expect(readOrnaments().clock.scale).toBe(1);
  });

  it('a frozen chip refuses size and tilt, and still accepts its unfreeze', () => {
    setOrnamentGeometry('clock', { scale: 1.5, rot: 20 });
    setOrnamentGeometry('clock', { locked: true });
    setOrnamentGeometry('clock', { scale: 3, rot: 90 });
    expect(readOrnaments().clock).toMatchObject({ scale: 1.5, rot: 20, locked: true });

    setOrnamentGeometry('clock', { locked: false });
    setOrnamentGeometry('clock', { scale: 3 });
    expect(readOrnaments().clock).toMatchObject({ scale: 3, locked: false });
  });

  it('a world clock carries its own geometry, item by item', () => {
    addTzClock('Asia/Tokyo', 'Tokyo');
    addTzClock('Europe/Paris', 'Paris');
    const [tokyo, paris] = readOrnaments().tzClocks;
    setTzClockGeometry(tokyo!.id, { scale: 2, rot: 15 });
    const after = readOrnaments().tzClocks;
    expect(after[0]).toMatchObject({ scale: 2, rot: 15 });
    // The other one is untouched — no shared geometry between chips.
    expect(after[1]).toMatchObject({ id: paris!.id, scale: 1, rot: 0 });
  });
});

describe('mirror', () => {
  it('a new item is not mirrored on either axis', () => {
    addImageItem('stickers', 'C:/pics/logo.png');
    expect(readOrnaments().stickers[0]!).toMatchObject({ flipX: false, flipY: false });
  });

  it('toggles one axis at a time, and back', () => {
    addImageItem('stickers', 'C:/pics/logo.png');
    const id = readOrnaments().stickers[0]!.id;
    flipOrnamentItem('stickers', id, 'x');
    expect(readOrnaments().stickers[0]!).toMatchObject({ flipX: true, flipY: false });
    flipOrnamentItem('stickers', id, 'y');
    expect(readOrnaments().stickers[0]!).toMatchObject({ flipX: true, flipY: true });
    flipOrnamentItem('stickers', id, 'x');
    expect(readOrnaments().stickers[0]!).toMatchObject({ flipX: false, flipY: true });
  });

  it('a FROZEN item refuses it — orientation is geometry, like the tilt', () => {
    addImageItem('stickers', 'C:/pics/logo.png');
    const id = readOrnaments().stickers[0]!.id;
    setOrnamentItemLocked('stickers', id, true);
    flipOrnamentItem('stickers', id, 'x');
    expect(readOrnaments().stickers[0]!.flipX).toBe(false);
  });

  it('reads a stored mirror, and a corrupted one is simply not mirrored', () => {
    localStorage.setItem(LS_KEY, JSON.stringify({
      stickers: [
        { id: 'a', path: 'C:/a.png', x: 1, y: 1, w: 120, flipX: true, flipY: false },
        { id: 'b', path: 'C:/b.png', x: 1, y: 1, w: 120, flipX: 'yes', flipY: 1 },
      ],
    }));
    const st = readOrnaments().stickers;
    expect(st[0]!).toMatchObject({ flipX: true, flipY: false });
    expect(st[1]!).toMatchObject({ flipX: false, flipY: false });
  });

  it('survives a round trip through storage', () => {
    addImageItem('photos', 'C:/pics/cat.jpg');
    const id = readOrnaments().photos[0]!.id;
    flipOrnamentItem('photos', id, 'y');
    // Re-read from the raw string, not from a cache: this is what a reload does.
    const raw = JSON.parse(localStorage.getItem(LS_KEY) as string);
    expect(raw.photos[0].flipY).toBe(true);
    expect(readOrnaments().photos[0]!.flipY).toBe(true);
  });
});
