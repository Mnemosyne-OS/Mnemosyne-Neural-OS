// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useOrnaments.links.test.ts — the shortcut collection in the ornament store.
 *
 * The traps this pins, in the order they would have shipped:
 *  - `reclaimOrnaments` rebuilds the whole decor field by field, so a family it
 *    does not copy is a family it DELETES. Locking the canvas would have wiped
 *    every shortcut, and nothing else in the app would have said a word.
 *  - `isBareOrnaments` guards a restore from overwriting a decor someone can see
 *    on screen. A board holding only shortcuts must not read as empty.
 *  - the store re-normalizes on every READ: a hand-edited file (or one written by
 *    a build with a wider allowlist) must not be able to park a `javascript:` URL
 *    on the plane behind a friendly label.
 *  - an edit that cannot be applied changes NOTHING; a half-applied one leaves a
 *    chip whose label no longer matches where it goes.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  readOrnaments, reclaimOrnaments, isBareOrnaments, emptyOrnamentsPrefs,
  addLinkItem, updateLinkItem, setLinkGeometry, removeOrnamentItem,
  setOrnamentItemPosition, setLinkView, noteLinkClick,
  ITEM_CAPS, LINK_SPAWN_W, LINK_SPAWN_H,
  type LinkItem,
} from './useOrnaments';

const HOUR = 3_600_000;
const NOW = 1_700_000_000_000;

const LS_KEY = 'mnemo_canvas_ornaments';

beforeEach(() => {
  localStorage.removeItem(LS_KEY);
});

const links = (): LinkItem[] => readOrnaments().links;

describe('addLinkItem', () => {
  it('normalizes the address on the way in and seeds nothing else', () => {
    expect(addLinkItem('reddit.com', 'Reddit', 'os')).toBeTruthy();
    const [it0] = links();
    expect(it0!.url).toBe('https://reddit.com/');
    expect(it0!.label).toBe('Reddit');
    expect(it0!.target).toBe('os');
    expect(it0!.locked).toBe(false);
    expect(it0!.scale).toBe(1);
  });

  it('refuses an address that is not one, and writes nothing', () => {
    expect(addLinkItem('javascript:alert(1)', 'Evil', 'os')).toBeNull();
    expect(addLinkItem('   ', '', 'os')).toBeNull();
    expect(links()).toHaveLength(0);
  });

  it('CENTRES the chip on the pointed spot — the right-click answered "where"', () => {
    addLinkItem('dev.to', 'dev', 'os', { x: 500, y: 400 });
    const [it0] = links();
    expect(it0!.x).toBe(500 - LINK_SPAWN_W / 2);
    expect(it0!.y).toBe(400 - LINK_SPAWN_H / 2);
  });

  it('staggers repeats on the same spot so they stay individually grabbable', () => {
    addLinkItem('a.com', 'a', 'os', { x: 0, y: 0 });
    addLinkItem('b.com', 'b', 'os', { x: 0, y: 0 });
    const [first, second] = links();
    expect(second!.x).not.toBe(first!.x);
  });

  it('stops at the cap', () => {
    for (let i = 0; i < ITEM_CAPS.links; i += 1) {
      expect(addLinkItem(`site${i}.com`, `s${i}`, 'os')).toBeTruthy();
    }
    expect(addLinkItem('one-too-many.com', 'x', 'os')).toBeNull();
    expect(links()).toHaveLength(ITEM_CAPS.links);
  });
});

describe('updateLinkItem', () => {
  it('edits the address, the name and the browser', () => {
    addLinkItem('a.com', 'A', 'os');
    const id = links()[0]!.id;
    expect(updateLinkItem(id, { url: 'b.com/x', label: 'B', target: 'capture' })).toBe(true);
    expect(links()[0]).toMatchObject({ url: 'https://b.com/x', label: 'B', target: 'capture' });
  });

  it('🚨 refuses a bad address and changes NOTHING — not even the label', () => {
    addLinkItem('a.com', 'A', 'os');
    const id = links()[0]!.id;
    expect(updateLinkItem(id, { url: 'file:///etc/passwd', label: 'Harmless' })).toBe(false);
    expect(links()[0]).toMatchObject({ url: 'https://a.com/', label: 'A' });
  });

  it('refuses an id that is not on the board (removed while the dialog was open)', () => {
    addLinkItem('a.com', 'A', 'os');
    expect(updateLinkItem('nope', { label: 'B' })).toBe(false);
    expect(links()[0]!.label).toBe('A');
  });

  it('a FROZEN shortcut still accepts an edit — the freeze is about geometry', () => {
    addLinkItem('a.com', 'A', 'os');
    const id = links()[0]!.id;
    setLinkGeometry(id, { locked: true });
    expect(updateLinkItem(id, { label: 'Renamed' })).toBe(true);
    expect(links()[0]!.label).toBe('Renamed');
  });
});

describe('geometry and removal', () => {
  it('a frozen chip refuses a move, a rotation and a scale — but not its unfreeze', () => {
    addLinkItem('a.com', 'A', 'os', { x: 100, y: 100 });
    const id = links()[0]!.id;
    const { x, y } = links()[0]!;
    setLinkGeometry(id, { locked: true });

    setOrnamentItemPosition('links', id, 900, 900);
    setLinkGeometry(id, { rot: 45, scale: 2 });
    expect(links()[0]).toMatchObject({ x, y, rot: 0, scale: 1, locked: true });

    setLinkGeometry(id, { locked: false });
    expect(links()[0]!.locked).toBe(false);
    setLinkGeometry(id, { rot: 45 });
    expect(links()[0]!.rot).toBe(45);
  });

  it('removes one by id, through the shared collection mutator', () => {
    addLinkItem('a.com', 'A', 'os');
    addLinkItem('b.com', 'B', 'os');
    removeOrnamentItem('links', links()[0]!.id);
    expect(links()).toHaveLength(1);
    expect(links()[0]!.label).toBe('B');
  });
});

describe('reading a store someone else wrote', () => {
  it('🚨 DROPS an entry whose protocol we would never hand to the OS', () => {
    localStorage.setItem(LS_KEY, JSON.stringify({
      links: [
        { id: '1', url: 'javascript:alert(1)', label: 'Docs' },
        { id: '2', url: 'file:///etc/passwd', label: 'Notes' },
        { id: '3', url: 'https://ok.com/', label: 'Fine' },
      ],
    }));
    expect(links().map(l => l.label)).toEqual(['Fine']);
  });

  it('drops an entry with no id and one with no address', () => {
    localStorage.setItem(LS_KEY, JSON.stringify({
      links: [
        { url: 'https://a.com/', label: 'no id' },
        { id: '2', label: 'no url' },
        { id: '3', url: 'https://c.com/', label: 'kept' },
      ],
    }));
    expect(links().map(l => l.label)).toEqual(['kept']);
  });

  it('a corrupted position falls back rather than parking the chip at NaN', () => {
    localStorage.setItem(LS_KEY, JSON.stringify({
      links: [{ id: '1', url: 'https://a.com/', label: 'A', x: 'left', y: null, scale: 'big' }],
    }));
    const [it0] = links();
    expect(Number.isFinite(it0!.x)).toBe(true);
    expect(Number.isFinite(it0!.y)).toBe(true);
    expect(it0!.scale).toBe(1);
  });

  it('an unreadable target is the OS browser, never the isolated one', () => {
    localStorage.setItem(LS_KEY, JSON.stringify({
      links: [{ id: '1', url: 'https://a.com/', target: 'something-else' }],
    }));
    expect(links()[0]!.target).toBe('os');
  });

  it('honours the cap even for a file that ignored it', () => {
    localStorage.setItem(LS_KEY, JSON.stringify({
      links: Array.from({ length: ITEM_CAPS.links + 9 }, (_, i) => ({ id: `${i}`, url: 'https://a.com/' })),
    }));
    expect(links()).toHaveLength(ITEM_CAPS.links);
  });
});

describe('reclaimOrnaments', () => {
  it('🚨 KEEPS the shortcuts — a family it does not copy is a family it deletes', () => {
    addLinkItem('a.com', 'A', 'os', { x: 120, y: 120 });
    reclaimOrnaments(1200, 800);
    expect(links()).toHaveLength(1);
    expect(links()[0]!.label).toBe('A');
  });

  it('pulls a far-parked shortcut back into a viewport that no longer pans', () => {
    addLinkItem('a.com', 'A', 'os', { x: 4000, y: 3000 });
    reclaimOrnaments(1200, 800);
    const [it0] = links();
    expect(it0!.x).toBeLessThanOrEqual(1200);
    expect(it0!.y).toBeLessThanOrEqual(800);
  });

  it('reclaims a FROZEN one too — otherwise its own unfreeze is unreachable', () => {
    addLinkItem('a.com', 'A', 'os', { x: 4000, y: 3000 });
    const id = links()[0]!.id;
    setLinkGeometry(id, { locked: true });
    reclaimOrnaments(1200, 800);
    expect(links()[0]!.x).toBeLessThanOrEqual(1200);
  });
});

describe('isBareOrnaments', () => {
  it('🚨 is FALSE for a board holding only shortcuts', () => {
    // Its one caller uses this to decide whether a restore may overwrite the
    // decor on screen. A plane full of shortcuts reading as empty would erase
    // them from under the person looking at them.
    const base = emptyOrnamentsPrefs();
    const link: LinkItem = {
      id: 'l', url: 'https://a.com/', label: 'A', target: 'os',
      iconPath: null, iconOrigPath: null, view: 'chip', cadenceMs: null, lastClickAt: null,
      x: 0, y: 0, scale: 1, rot: 0, locked: false,
    };
    expect(isBareOrnaments({ ...base, links: [link] })).toBe(false);
    expect(isBareOrnaments(base)).toBe(true);
  });
});

describe('emptyOrnamentsPrefs', () => {
  it('hands out a FRESH array, never the module default', () => {
    const a = emptyOrnamentsPrefs();
    const b = emptyOrnamentsPrefs();
    a.links.push({
      id: 'x', url: 'https://a.com/', label: '', target: 'os',
      iconPath: null, iconOrigPath: null, view: 'chip', cadenceMs: null, lastClickAt: null,
      x: 0, y: 0, scale: 1, rot: 0, locked: false,
    });
    expect(b.links).toHaveLength(0);
  });
});

describe('the icon, the view and the cadence', () => {
  it('a new shortcut has no icon, the default view, and no cadence', () => {
    addLinkItem('a.com', 'A', 'os');
    expect(links()[0]).toMatchObject({ iconPath: null, view: 'chip', cadenceMs: null });
  });

  it('🎭 a NEW shortcut has never been clicked — null, not "now"', () => {
    // Stamping it would open the details line on a click nobody made.
    addLinkItem('a.com', 'A', 'os');
    expect(links()[0]!.lastClickAt).toBeNull();
  });

  it('takes an icon and a cadence at creation', () => {
    addLinkItem('a.com', 'A', 'os', undefined, { iconPath: 'C:/pics/r.png', cadenceMs: 24 * HOUR });
    expect(links()[0]).toMatchObject({ iconPath: 'C:/pics/r.png', cadenceMs: 24 * HOUR });
  });

  it('an empty icon path is NO icon, never an empty path handed to the reader', () => {
    addLinkItem('a.com', 'A', 'os', undefined, { iconPath: '   ' });
    expect(links()[0]!.iconPath).toBeNull();
  });

  it('an edit can CLEAR the icon back to the monogram', () => {
    addLinkItem('a.com', 'A', 'os', undefined, { iconPath: 'C:/pics/r.png' });
    const id = links()[0]!.id;
    expect(updateLinkItem(id, { iconPath: null })).toBe(true);
    expect(links()[0]!.iconPath).toBeNull();
  });

  it('an edit can clear the cadence, and a zero is not a cadence', () => {
    addLinkItem('a.com', 'A', 'os', undefined, { cadenceMs: 24 * HOUR });
    const id = links()[0]!.id;
    updateLinkItem(id, { cadenceMs: 0 });
    expect(links()[0]!.cadenceMs).toBeNull();
  });

  it('🚨 remembers the file an icon showed BEFORE a background cut', () => {
    // Without it, "put the background back" has nowhere to go and the cut is a
    // one-way door — the contract ImageItem.origPath already carries.
    addLinkItem('a.com', 'A', 'os', undefined, { iconPath: 'C:/pics/logo.png' });
    const id = links()[0]!.id;
    expect(links()[0]!.iconOrigPath).toBeNull();

    expect(updateLinkItem(id, { iconPath: 'C:/cut/logo.png', iconOrigPath: 'C:/pics/logo.png' })).toBe(true);
    expect(links()[0]).toMatchObject({
      iconPath: 'C:/cut/logo.png', iconOrigPath: 'C:/pics/logo.png',
    });

    // Restoring forgets it — there is no cut left to undo.
    updateLinkItem(id, { iconPath: 'C:/pics/logo.png', iconOrigPath: null });
    expect(links()[0]!.iconOrigPath).toBeNull();
  });

  it('reads a stored origin back, and refuses a corrupted one', () => {
    localStorage.setItem(LS_KEY, JSON.stringify({
      links: [
        { id: '1', url: 'https://a.com/', iconPath: 'C:/cut/a.png', iconOrigPath: 'C:/pics/a.png' },
        { id: '2', url: 'https://b.com/', iconOrigPath: 42 },
      ],
    }));
    expect(links()[0]!.iconOrigPath).toBe('C:/pics/a.png');
    expect(links()[1]!.iconOrigPath).toBeNull();
  });

  it('an edit that touches only the icon leaves the address alone', () => {
    addLinkItem('a.com', 'A', 'os');
    const id = links()[0]!.id;
    updateLinkItem(id, { iconPath: 'C:/pics/r.png' });
    expect(links()[0]).toMatchObject({ url: 'https://a.com/', label: 'A', iconPath: 'C:/pics/r.png' });
  });
});

describe('setLinkView', () => {
  it('switches how much of itself a chip shows', () => {
    addLinkItem('a.com', 'A', 'os');
    const id = links()[0]!.id;
    setLinkView(id, 'details');
    expect(links()[0]!.view).toBe('details');
    setLinkView(id, 'icon');
    expect(links()[0]!.view).toBe('icon');
  });

  it('a FROZEN chip accepts it — the freeze pins geometry, not appearance', () => {
    addLinkItem('a.com', 'A', 'os');
    const id = links()[0]!.id;
    setLinkGeometry(id, { locked: true });
    setLinkView(id, 'icon');
    expect(links()[0]!.view).toBe('icon');
  });

  it('an unknown view leaves the chip on the default rather than on nothing', () => {
    addLinkItem('a.com', 'A', 'os');
    const id = links()[0]!.id;
    setLinkView(id, 'details');
    setLinkView(id, 'gallery' as never);
    expect(links()[0]!.view).toBe('chip');
  });
});

describe('noteLinkClick', () => {
  it('records the instant, on the chip that was clicked', () => {
    addLinkItem('a.com', 'A', 'os');
    addLinkItem('b.com', 'B', 'os');
    const [first, second] = links();
    noteLinkClick(first!.id, NOW);
    expect(links()[0]!.lastClickAt).toBe(NOW);
    // 🎭 and NOT on its neighbour, which has still never been clicked.
    expect(links().find(l => l.id === second!.id)!.lastClickAt).toBeNull();
  });

  it('a FROZEN chip records it too', () => {
    // Refusing would mean a frozen shortcut quietly stops keeping its own
    // history, which is not what a lock icon promises.
    addLinkItem('a.com', 'A', 'os');
    const id = links()[0]!.id;
    setLinkGeometry(id, { locked: true });
    noteLinkClick(id, NOW);
    expect(links()[0]!.lastClickAt).toBe(NOW);
  });

  it('an unknown id writes nothing at all', () => {
    addLinkItem('a.com', 'A', 'os');
    noteLinkClick('gone', NOW);
    expect(links()[0]!.lastClickAt).toBeNull();
  });

  it('🎭 an unusable instant WRITES NOTHING — it never erases a real click', () => {
    // 🪤 The first version of this test asserted `lastClickAt` was null after a
    // NaN, and a mutant that dropped the guard SURVIVED it: NaN goes through
    // JSON.stringify as null and the parser cleans it on the way back, so the
    // guard was invisible from a fresh read. What it actually protects is a
    // stamp that is ALREADY there — without it, one bad clock reading silently
    // deletes the history the details line is about to print.
    addLinkItem('a.com', 'A', 'os');
    const id = links()[0]!.id;
    noteLinkClick(id, NOW);

    noteLinkClick(id, NaN);
    expect(links()[0]!.lastClickAt).toBe(NOW);
    noteLinkClick(id, 0);
    expect(links()[0]!.lastClickAt).toBe(NOW);
    noteLinkClick(id, -1);
    expect(links()[0]!.lastClickAt).toBe(NOW);
  });

  it('and an unusable instant on a never-clicked chip leaves it never-clicked', () => {
    addLinkItem('a.com', 'A', 'os');
    noteLinkClick(links()[0]!.id, NaN);
    expect(links()[0]!.lastClickAt).toBeNull();
  });

  it('a later click replaces the earlier one', () => {
    addLinkItem('a.com', 'A', 'os');
    const id = links()[0]!.id;
    noteLinkClick(id, NOW - HOUR);
    noteLinkClick(id, NOW);
    expect(links()[0]!.lastClickAt).toBe(NOW);
  });
});

describe('reading the new fields from a store someone else wrote', () => {
  it('🚨 a file written before the views existed keeps the shape it had', () => {
    localStorage.setItem(LS_KEY, JSON.stringify({
      links: [{ id: '1', url: 'https://a.com/', label: 'A' }],
    }));
    expect(links()[0]).toMatchObject({
      view: 'chip', iconPath: null, cadenceMs: null, lastClickAt: null,
    });
  });

  it('refuses a corrupted view, cadence and stamp rather than NaN-ing them', () => {
    localStorage.setItem(LS_KEY, JSON.stringify({
      links: [{
        id: '1', url: 'https://a.com/',
        view: 'huge', cadenceMs: 'daily', lastClickAt: 'yesterday', iconPath: 42,
      }],
    }));
    expect(links()[0]).toMatchObject({
      view: 'chip', cadenceMs: null, lastClickAt: null, iconPath: null,
    });
  });

  it('keeps a stored icon, view and cadence that are real', () => {
    localStorage.setItem(LS_KEY, JSON.stringify({
      links: [{
        id: '1', url: 'https://a.com/', view: 'details',
        iconPath: 'C:/pics/r.png', cadenceMs: 24 * HOUR, lastClickAt: NOW,
      }],
    }));
    expect(links()[0]).toMatchObject({
      view: 'details', iconPath: 'C:/pics/r.png', cadenceMs: 24 * HOUR, lastClickAt: NOW,
    });
  });
});

describe('reclaimOrnaments keeps what the chips know', () => {
  it('🚨 does not drop the icon, the view, the cadence or the click history', () => {
    // It rebuilds each item by spreading it, but a future edit that listed the
    // fields by hand would silently reset four of them at the next canvas lock.
    addLinkItem('a.com', 'A', 'os', { x: 4000, y: 3000 }, {
      iconPath: 'C:/pics/r.png', view: 'details', cadenceMs: 24 * HOUR,
    });
    noteLinkClick(links()[0]!.id, NOW);
    reclaimOrnaments(1200, 800);
    expect(links()[0]).toMatchObject({
      iconPath: 'C:/pics/r.png', view: 'details', cadenceMs: 24 * HOUR, lastClickAt: NOW,
    });
  });
});

describe('🚨 the store NAMES the shortcut it just made', () => {
  // The caller needs to reach that chip (to record a background cut). Reading
  // the list back and taking the last one is right only for as long as this
  // function happens to append — an identity derived from an ordering
  // assumption is the kind that is silently wrong later.
  it('answers with the id of the item it added, not a boolean', () => {
    const id = addLinkItem('reddit.com', 'Reddit', 'os');
    expect(typeof id).toBe('string');
    const links = readOrnaments().links;
    expect(links).toHaveLength(1);
    expect(links[0]!.id).toBe(id);
  });

  it('and that id reaches the item through an edit', () => {
    addLinkItem('first.com', 'First', 'os');
    const id = addLinkItem('second.com', 'Second', 'os');
    expect(updateLinkItem(id!, { label: 'Renamed' })).toBe(true);
    const links = readOrnaments().links;
    expect(links.find(l => l.id === id)!.label).toBe('Renamed');
    expect(links.find(l => l.id !== id)!.label).toBe('First');
  });

  it('🎭 a refusal answers null — an id nobody can use is worse than none', () => {
    expect(addLinkItem('file:///etc/passwd', 'x', 'os')).toBeNull();
    expect(readOrnaments().links).toHaveLength(0);
  });
});
