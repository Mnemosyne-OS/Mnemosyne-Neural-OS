// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import type { PersistedWidget } from '../../../hooks/useLayoutPersistence';
import type { OrnamentsPrefs } from '../ornaments/useOrnaments';
import {
  closeCartridgeElsewhere, takeCartridgeElsewhere,
  DESKTOP_CAP, FREE_DESKTOP_CAP, NAME_MAX, DESKTOPS_VERSION, addDesktopVerdict, createRefusal,
  parseDesktops, serializeDesktops, createDesktop, emptyDesktopWidgets,
  replaceActive, removeDesktop, renameDesktop, neighbourDesktopId,
  openWindowCount, topZ, normalizeName, mergeCatalogueRows,
} from './desktopModel';

function widget(id: string, visible = true, zIndex = 1): PersistedWidget {
  return { id, x: 0, y: 0, w: 300, h: 200, visible, zIndex };
}

const BARE = { clock: { on: false }, stickers: [] } as unknown as OrnamentsPrefs;

const INITIAL: PersistedWidget[] = [
  widget('todo', true, 3),
  widget('chat', false, 1),
  widget('notes', false, 2),
];

describe('desktopModel — a new desktop is empty', () => {
  it('opens with nothing on screen, even though the catalogue has a visible row', () => {
    // INITIAL_WIDGETS ships the to-do window open. A new world must not.
    const rows = emptyDesktopWidgets(INITIAL);
    expect(rows.every(w => !w.visible)).toBe(true);
  });

  it('keeps the catalogue geometry so a window opened later lands at its real size', () => {
    const rows = emptyDesktopWidgets(INITIAL);
    expect(rows.map(w => w.id)).toEqual(['todo', 'chat', 'notes']);
    expect(rows[0]!.w).toBe(300);
  });

  it('starts at the origin with a bare plane', () => {
    const d = createDesktop('Perso', INITIAL, BARE, 'desk-1');
    expect(d.pan).toEqual({ x: 0, y: 0 });
    expect(d.zoom).toBe(1);
    expect(d.ornaments).toBe(BARE);
    expect(openWindowCount(d)).toBe(0);
  });

  it('trims and caps the name', () => {
    expect(normalizeName('  Pro  ')).toBe('Pro');
    expect(normalizeName('x'.repeat(80))).toHaveLength(NAME_MAX);
    expect(normalizeName(undefined)).toBe('');
    expect(normalizeName(42)).toBe('');
  });
});

describe('desktopModel — reading what was saved', () => {
  it('migrates a pre-desktops layout into ONE desktop that keeps everything', () => {
    const parsed = parseDesktops({
      widgets: [widget('notes'), widget('chat', false)],
      pan: { x: -120, y: 40 },
      zoom: 1.4,
    });
    expect(parsed).not.toBeNull();
    expect(parsed!.desktops).toHaveLength(1);
    expect(parsed!.activeId).toBe('main');
    expect(parsed!.desktops[0]!.widgets).toHaveLength(2);
    expect(parsed!.desktops[0]!.pan).toEqual({ x: -120, y: 40 });
    expect(parsed!.desktops[0]!.zoom).toBe(1.4);
    // null, not an empty decor: the stickers already on the plane are this
    // desktop's — an upgrade must never wipe them.
    expect(parsed!.desktops[0]!.ornaments).toBeNull();
  });

  /**
   * 🚨 A binding that does not survive a restart is a binding that never
   * existed: the desktop would relearn its project from whatever card happened
   * to arrive first after launch, which looks like it works until the first
   * launch where a different project publishes first.
   */
  it('carries a desktop project binding through save and load', () => {
    const bound = { ...createDesktop('dev OS', INITIAL, BARE, 'a'), project: 'c:/dev/os' };
    const file = serializeDesktops([bound], 'a');
    const back = parseDesktops(JSON.parse(JSON.stringify(file)));
    expect(back!.desktops[0]!.project).toBe('c:/dev/os');
  });

  it('reads a desktop with no binding as NEVER BOUND, never as an empty one', () => {
    // 🎭 A file written before the field existed, and a binding that was
    // cleared, must give the same answer: null. An empty string would be a
    // project nothing can match and nothing can explain.
    const plain = parseDesktops(serializeDesktops([createDesktop('scratch', INITIAL, BARE, 'a')], 'a'));
    expect(plain!.desktops[0]!.project).toBeNull();

    const blank = parseDesktops({
      desktopsVersion: 2,
      activeDesktopId: 'a',
      desktops: [{ id: 'a', name: 'scratch', project: '   ', widgets: [], pan: { x: 0, y: 0 }, zoom: 1 }],
    });
    expect(blank!.desktops[0]!.project).toBeNull();
  });

  /**
   * 🚨 The same promise for the switch on homeless agent cards: a decision that
   * does not survive a restart is a decision nobody made. The desktop kept for
   * « compta » would go back to collecting every card of every agent, and the
   * human would have to say it again after every launch.
   */
  it('carries the unrouted-cards switch through save and load', () => {
    const off = { ...createDesktop('compta', INITIAL, BARE, 'a'), showsUnrouted: false };
    const back = parseDesktops(JSON.parse(JSON.stringify(serializeDesktops([off], 'a'))));
    expect(back!.desktops[0]!.showsUnrouted).toBe(false);

    const on = { ...createDesktop('dev OS', INITIAL, BARE, 'a'), showsUnrouted: true };
    const back2 = parseDesktops(JSON.parse(JSON.stringify(serializeDesktops([on], 'a'))));
    expect(back2!.desktops[0]!.showsUnrouted).toBe(true);
  });

  it('reads a desktop with no answer as UNDECIDED, never as "hidden"', () => {
    // 🎭 `Boolean(undefined)` is false, and false MEANS "the human hid them".
    // Coercing would put every desktop written before this field existed into a
    // decision nobody made — and homeless cards would stop appearing anywhere
    // on the first launch after the update.
    const plain = parseDesktops(serializeDesktops([createDesktop('scratch', INITIAL, BARE, 'a')], 'a'));
    expect(plain!.desktops[0]!.showsUnrouted).toBeNull();

    for (const junk of ['false', 0, 1, null, {}]) {
      const odd = parseDesktops({
        desktopsVersion: 2,
        activeDesktopId: 'a',
        desktops: [{ id: 'a', name: 'x', showsUnrouted: junk, widgets: [], pan: { x: 0, y: 0 }, zoom: 1 }],
      });
      expect(odd!.desktops[0]!.showsUnrouted).toBeNull();
    }
  });

  it('reads a desktops file back, honouring the saved active id', () => {
    const file = serializeDesktops(
      [createDesktop('Pro', INITIAL, BARE, 'a'), createDesktop('Perso', INITIAL, BARE, 'b')],
      'b',
    );
    expect(file.desktopsVersion).toBe(DESKTOPS_VERSION);
    const parsed = parseDesktops(file);
    expect(parsed!.desktops.map(d => d.name)).toEqual(['Pro', 'Perso']);
    expect(parsed!.activeId).toBe('b');
  });

  it('falls back to the first desktop when the active id names nobody', () => {
    const parsed = parseDesktops({ desktops: [{ id: 'a' }, { id: 'b' }], activeDesktopId: 'ghost' });
    expect(parsed!.activeId).toBe('a');
  });

  it('drops a duplicated id rather than showing one world twice', () => {
    const parsed = parseDesktops({ desktops: [{ id: 'a', name: 'first' }, { id: 'a', name: 'second' }] });
    expect(parsed!.desktops).toHaveLength(1);
    expect(parsed!.desktops[0]!.name).toBe('first');
  });

  it('caps how many it will read', () => {
    const many = Array.from({ length: DESKTOP_CAP + 5 }, (_, i) => ({ id: `d${i}` }));
    expect(parseDesktops({ desktops: many })!.desktops).toHaveLength(DESKTOP_CAP);
  });

  it('returns null for nothing saved, so the caller keeps the canvas it has', () => {
    expect(parseDesktops(null)).toBeNull();
    expect(parseDesktops({})).toBeNull();
    expect(parseDesktops({ widgets: [] })).toBeNull();
    expect(parseDesktops({ desktops: [] })).toBeNull();
    // Entries with no identity are not desktops.
    expect(parseDesktops({ desktops: [{ name: 'no id' }] })).toBeNull();
  });

  it('never fabricates a camera out of a corrupted one', () => {
    const parsed = parseDesktops({ desktops: [{ id: 'a', pan: { x: 'nope', y: null }, zoom: NaN }] });
    expect(parsed!.desktops[0]!.pan).toEqual({ x: 0, y: 0 });
    expect(parsed!.desktops[0]!.zoom).toBe(1);
  });
});

describe('desktopModel — editing the list', () => {
  const list = () => [
    createDesktop('Pro', INITIAL, BARE, 'a'),
    createDesktop('Perso', INITIAL, BARE, 'b'),
    createDesktop('', INITIAL, BARE, 'c'),
  ];

  it('writes a snapshot over the active desktop and leaves the others alone', () => {
    const next = replaceActive(list(), 'b', {
      widgets: [widget('chat')], pan: { x: 10, y: 20 }, zoom: 2, ornaments: BARE,
    });
    expect(next.find(d => d.id === 'b')!.zoom).toBe(2);
    expect(next.find(d => d.id === 'a')!.zoom).toBe(1);
    // The name is not part of a snapshot — a capture must never rename a world.
    expect(next.find(d => d.id === 'b')!.name).toBe('Perso');
  });

  it('renames, trimming', () => {
    expect(renameDesktop(list(), 'c', '  Recherche ')[2]!.name).toBe('Recherche');
  });

  it('refuses to remove the last desktop — an empty switcher is a dead control', () => {
    const one = [createDesktop('Pro', INITIAL, BARE, 'a')];
    const out = removeDesktop(one, 'a');
    expect(out.removed).toBe(false);
    expect(out.desktops).toHaveLength(1);
  });

  it('removes, and hands the seat to the neighbour on the left', () => {
    const out = removeDesktop(list(), 'b');
    expect(out.removed).toBe(true);
    expect(out.desktops.map(d => d.id)).toEqual(['a', 'c']);
    expect(out.nextActiveId).toBe('a');
  });

  it('removing the first hands the seat to the new first', () => {
    expect(removeDesktop(list(), 'a').nextActiveId).toBe('b');
  });

  it('ignores an id that is not in the list', () => {
    expect(removeDesktop(list(), 'ghost').removed).toBe(false);
  });

  it('says how many windows a deletion would close', () => {
    const d = { ...createDesktop('Pro', INITIAL, BARE, 'a'), widgets: [widget('notes'), widget('chat', false)] };
    expect(openWindowCount(d)).toBe(1);
  });

  it('knows when the pager is full', () => {
    expect(addDesktopVerdict(list())).toBe('ok');
    const full = Array.from({ length: DESKTOP_CAP }, (_, i) => createDesktop('', INITIAL, BARE, `d${i}`));
    expect(addDesktopVerdict(full)).toBe('full');
  });

  it('stops creation at the free cap without a license, and only then', () => {
    const at = (n: number) => Array.from({ length: n }, (_, i) => createDesktop('', INITIAL, BARE, `d${i}`));
    expect(addDesktopVerdict(at(FREE_DESKTOP_CAP - 1), false)).toBe('ok');
    expect(addDesktopVerdict(at(FREE_DESKTOP_CAP), false)).toBe('license');
    // An install that already held more keeps them, and still meets the wall.
    expect(addDesktopVerdict(at(FREE_DESKTOP_CAP + 2), false)).toBe('license');
    expect(addDesktopVerdict(at(FREE_DESKTOP_CAP), true)).toBe('ok');
    // Unknown never locks.
    expect(addDesktopVerdict(at(FREE_DESKTOP_CAP), null)).toBe('ok');
    expect(addDesktopVerdict(at(DESKTOP_CAP), false)).toBe('full');
  });

  it('🚨 a create refused under the license wall is reported as `license`, never `full`', () => {
    expect(createRefusal('license')).toBe('license');
    expect(createRefusal('full')).toBe('full');
  });
});

describe('desktopModel — the pager wraps', () => {
  const three = [
    createDesktop('', INITIAL, BARE, 'a'),
    createDesktop('', INITIAL, BARE, 'b'),
    createDesktop('', INITIAL, BARE, 'c'),
  ];

  it('steps forward and wraps at the end', () => {
    expect(neighbourDesktopId(three, 'a', 1)).toBe('b');
    expect(neighbourDesktopId(three, 'c', 1)).toBe('a');
  });

  it('steps back and wraps at the start', () => {
    expect(neighbourDesktopId(three, 'a', -1)).toBe('c');
  });

  it('stays put when there is nowhere else to go', () => {
    expect(neighbourDesktopId([three[0]!], 'a', 1)).toBe('a');
  });

  it('lands on the first when the active id is a ghost', () => {
    expect(neighbourDesktopId(three, 'ghost', 1)).toBe('a');
  });
});

describe('desktopModel — merging in newer catalogue rows', () => {
  it('adds a row the desktop has never seen, CLOSED', () => {
    // The catalogue's to-do row is visible by default; a switch that inherited
    // that would pop a window nobody opened.
    const merged = mergeCatalogueRows([widget('chat', false)], INITIAL);
    expect(merged.map(w => w.id)).toEqual(['chat', 'todo', 'notes']);
    expect(merged.find(w => w.id === 'todo')!.visible).toBe(false);
  });

  it('never touches a row the desktop already owns', () => {
    const merged = mergeCatalogueRows([widget('todo', true, 9)], INITIAL);
    expect(merged.find(w => w.id === 'todo')!.visible).toBe(true);
    expect(merged.find(w => w.id === 'todo')!.zIndex).toBe(9);
  });
});

describe('desktopModel — the z counter', () => {
  it('reports the top of an incoming desktop, so the shared counter is reseeded', () => {
    expect(topZ([widget('a', true, 4), widget('b', true, 12), widget('c', true, 7)])).toBe(12);
  });

  it('is 0 for an empty world rather than -Infinity', () => {
    expect(topZ([])).toBe(0);
  });
});

describe('closeCartridgeElsewhere', () => {
  const w = (id: string, visible: boolean, pluginId?: string) =>
    ({ id, x: 0, y: 0, w: 100, h: 100, visible, zIndex: 1, ...(pluginId ? { isPlugin: true, pluginId } : {}) });
  const desk = (id: string, widgets: ReturnType<typeof w>[]) =>
    ({ id, name: '', widgets, pan: { x: 0, y: 0 }, zoom: 1, ornaments: null });

  it('closes the cartridge on the other desktops and leaves the active one to the canvas', () => {
    const list = [
      desk('a', [w('plugin-h-main', true, 'h')]),
      desk('b', [w('plugin-h-main', true, 'h'), w('plugin-o-main', true, 'o'), w('notes', true)]),
    ];
    const out = closeCartridgeElsewhere(list, 'a', 'h');
    expect(out.closed).toBe(1);
    expect(out.desktops[0]).toBe(list[0]);
    expect(out.desktops[1]!.widgets.map(x => [x.id, x.visible])).toEqual([
      ['plugin-h-main', false], ['plugin-o-main', true], ['notes', true],
    ]);
  });

  it('returns the SAME list when nothing was open', () => {
    const list = [desk('a', []), desk('b', [w('plugin-h-main', false, 'h')])];
    const out = closeCartridgeElsewhere(list, 'a', 'h');
    expect(out).toEqual({ desktops: list, closed: 0 });
    expect(out.desktops).toBe(list);
  });
});

/**
 * Field, 2026-10-26: MnemoBudget relaunched from the Hub on one desktop reopened
 * on the desktop holding its record, where nothing is rendered. A launch means
 * « here »: the windows elsewhere close there and their records come back, so
 * the launch here keeps the size the person had given them.
 */
describe('takeCartridgeElsewhere — a launch brings the app to the desktop on screen', () => {
  const w = (id: string, visible: boolean, pluginId?: string, size = { w: 100, h: 100 }) =>
    ({ id, x: 0, y: 0, ...size, visible, zIndex: 1, ...(pluginId ? { isPlugin: true, pluginId } : {}) });
  const desk = (id: string, widgets: ReturnType<typeof w>[]) =>
    ({ id, name: '', widgets, pan: { x: 0, y: 0 }, zoom: 1, ornaments: null });

  it('closes the cartridge on the other desktops and returns the records it took, sizes included', () => {
    const list = [
      desk('a', [w('plugin-h-main', false, 'h')]),
      desk('b', [w('plugin-h-main', true, 'h', { w: 1100, h: 760 }), w('plugin-o-main', true, 'o'), w('notes', true)]),
      desk('c', [w('plugin-h-side', true, 'h', { w: 400, h: 300 })]),
    ];
    const out = takeCartridgeElsewhere(list, 'a', 'h');
    expect(out.taken.map(t => [t.id, t.w, t.h])).toEqual([['plugin-h-main', 1100, 760], ['plugin-h-side', 400, 300]]);
    expect(out.desktops[0]).toBe(list[0]);
    expect(out.desktops[1]!.widgets.map(x => [x.id, x.visible])).toEqual([['plugin-h-main', false], ['plugin-o-main', true], ['notes', true]]);
    expect(out.desktops[2]!.widgets[0]!.visible).toBe(false);
    // The other cartridge and the built-in window on desktop b are untouched.
    expect(out.desktops[1]!.widgets[1]).toBe(list[1]!.widgets[1]);
  });

  it('leaves the active desktop alone: its own window is the canvas\'s business', () => {
    const list = [desk('a', [w('plugin-h-main', true, 'h')]), desk('b', [])];
    const out = takeCartridgeElsewhere(list, 'a', 'h');
    expect(out.taken).toEqual([]);
    expect(out.desktops).toBe(list);
    expect(list[0]!.widgets[0]!.visible).toBe(true);
  });

  it('closeCartridgeElsewhere is the same walk, counted', () => {
    const list = [desk('a', []), desk('b', [w('plugin-h-main', true, 'h'), w('plugin-h-side', true, 'h')])];
    expect(closeCartridgeElsewhere(list, 'a', 'h').closed).toBe(2);
    expect(takeCartridgeElsewhere(list, 'a', 'h').taken).toHaveLength(2);
  });
});
