// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, beforeEach } from 'vitest';
import {
  hasAddedToDock,
  withDockItem,
  withoutDockItem,
  loadDockConfig,
  saveDockConfig,
  getAllDockedIds,
  ALL_BUILTIN_ITEMS,
  DEFAULT_DOCK_CONFIG,
  withInstalledCartridgeIcons,
  type DockConfig,
  type DockEntry,
  type DockItem,
} from './dockConfig';

describe('withInstalledCartridgeIcons', () => {
  const ICON = 'data:image/png;base64,AAAA';
  const cfg = (items: DockItem[]): DockConfig => ({ version: 7, entries: items.map(item => ({ kind: 'item' as const, item })) });

  it('finds a cartridge by its plugin-<id> dock id when pluginId is missing', () => {
    const out = withInstalledCartridgeIcons(
      cfg([{ id: 'plugin-@x/molecule', icon: '🧩', label: 'Molecule', type: 'plugin' }]),
      new Map([['@x/molecule', ICON]]),
    );
    const first = out?.entries[0];
    expect(first?.kind === 'item' && first.item.iconUrl).toBe(ICON);
  });

  it('returns null when nothing changes, and never touches a builtin or an absent cartridge', () => {
    const items: DockItem[] = [
      { id: 'notes', icon: '✎', label: 'Notes', type: 'builtin' },
      { id: 'plugin-@x/gone', icon: '🧩', label: 'Gone', type: 'plugin', pluginId: '@x/gone', iconUrl: ICON },
    ];
    expect(withInstalledCartridgeIcons(cfg(items), new Map([['notes', ICON]]))).toBeNull();
  });
});

/**
 * Pins dock persistence: a removed icon STAYS removed (2026-07-18 regression —
 * the per-widget "ensure present" migrations ran on every load and resurrected
 * whatever the user removed). Seeding of later-shipped builtins must still
 * happen, but exactly once, tracked by config.seededIds.
 */

const STORAGE_KEY = 'mnemo:dock-config';

const item = (id: string): DockEntry => ({ kind: 'item', item: { id, icon: '◎', label: id, type: 'builtin' } });

/** A complete v7 config: every seed is in the ledger, only `ids` are docked. */
function storedConfig(ids: string[], seededIds?: string[]): DockConfig {
  return {
    version: 7,
    seededIds: seededIds ?? ['notes', 'wallet', 'epiphany-viewer', 'dream-state', 'todo', 'dev-logs'],
    entries: ids.map(item),
  };
}

function write(cfg: Partial<DockConfig>): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
}

describe('dockConfig persistence', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('a removed seeded builtin stays removed across reloads', () => {
    write(storedConfig(['chat', 'vault', 'notes', 'wallet']));
    const loaded = loadDockConfig();
    const ids = getAllDockedIds(loaded);
    expect(ids.has('todo')).toBe(false);
    expect(ids.has('dream-state')).toBe(false);
    expect(ids.has('dev-logs')).toBe(false);
    // And the reload right after a save keeps the removal too.
    saveDockConfig(loaded);
    expect(getAllDockedIds(loadDockConfig()).has('todo')).toBe(false);
  });

  it('legacy configs (no seededIds) are never re-seeded — absence means removal', () => {
    write({ version: 6, entries: [item('chat'), item('vault')] });
    const loaded = loadDockConfig();
    expect(getAllDockedIds(loaded).has('todo')).toBe(false);
    expect(getAllDockedIds(loaded).has('wallet')).toBe(false);
    // Ledger initialized so future loads behave identically.
    expect(loaded.seededIds).toContain('todo');
    expect(loaded.version).toBe(7);
  });

  it('a builtin missing from the ledger is seeded exactly once, then removable', () => {
    // Simulate a config from before 'dev-logs' shipped.
    write(storedConfig(['chat', 'vault'], ['notes', 'wallet', 'epiphany-viewer', 'dream-state', 'todo']));
    const first = loadDockConfig();
    expect(getAllDockedIds(first).has('dev-logs')).toBe(true);
    expect(first.seededIds).toContain('dev-logs');

    // The user removes it — the next load must NOT resurrect it.
    first.entries = first.entries.filter(e => !(e.kind === 'item' && e.item.id === 'dev-logs'));
    saveDockConfig(first);
    expect(getAllDockedIds(loadDockConfig()).has('dev-logs')).toBe(false);
  });

  it('a fresh seed lands after its anchor when the anchor is docked', () => {
    write(storedConfig(['chat', 'vault', 'neural'], ['notes', 'wallet', 'dream-state', 'todo', 'dev-logs']));
    const loaded = loadDockConfig();
    const order = loaded.entries.map(e => (e.kind === 'item' ? e.item.id : e.folder.id));
    // Two seeds share the 'neural' anchor: the LATER seed row (gallery) lands
    // closest to it, pushing the earlier one down — both stay after the anchor.
    // Two more share the 'gallery' anchor, and the same rule applies: the
    // studio was added last (2026-08-29), so it sits closest to the gallery it
    // used to be hidden inside, and webcapture moves one along. The explorer
    // (doc 174) is the newest gallery seed, so it sits right after the gallery
    // whose Images tab it hosts, and every other one moves one along.
    expect(order.indexOf('gallery')).toBe(order.indexOf('neural') + 1);
    expect(order.indexOf('explorer')).toBe(order.indexOf('gallery') + 1);
    expect(order.indexOf('image-studio')).toBe(order.indexOf('gallery') + 2);
    expect(order.indexOf('webcapture')).toBe(order.indexOf('gallery') + 3);
    // The conversation import anchors on the capture, the other surface that
    // brings outside material in (doc 118 §11), so it slots between the two
    // and pushes the viewer one further down.
    expect(order.indexOf('chat-import')).toBe(order.indexOf('webcapture') + 1);
    expect(order.indexOf('epiphany-viewer')).toBe(order.indexOf('neural') + 6);
  });

  it('a seed already docked (e.g. inside a folder) is ledgered without duplication', () => {
    const cfg = storedConfig(['chat'], ['notes', 'wallet', 'epiphany-viewer', 'dream-state', 'todo']);
    cfg.entries.push({ kind: 'folder', folder: { id: 'tools', name: 'Tools', items: [{ id: 'dev-logs', icon: '>/', label: 'Logs', type: 'builtin' }] } });
    write(cfg);
    const loaded = loadDockConfig();
    const dockedCount = loaded.entries.filter(e => e.kind === 'item' && e.item.id === 'dev-logs').length;
    expect(dockedCount).toBe(0); // stays only in its folder
    expect(loaded.seededIds).toContain('dev-logs');
  });

  it('prunes retired builtins from a stored dock, at root and inside folders', () => {
    // The failure this prevents: CanvasWidgets resolves an unknown id to
    // `body = null` and renders NOTHING, without an error. A leftover icon would
    // sit on the rail and do nothing when clicked — forever, silently.
    const cfg = storedConfig(['chat', 'dev-mcp', 'infinity-dev', 'vault'], ['notes', 'wallet', 'epiphany-viewer', 'dream-state', 'todo', 'dev-logs']);
    cfg.entries.push({
      kind: 'folder',
      folder: {
        id: 'tools', name: 'Tools', items: [
          { id: 'dev-visiox', icon: '◉', label: 'Visiox', type: 'builtin' },
          { id: 'dev-logs', icon: '>/', label: 'Logs', type: 'builtin' },
        ],
      },
    });
    write(cfg);

    const loaded = loadDockConfig();
    const ids = getAllDockedIds(loaded);
    for (const dead of ['dev-mcp', 'infinity-dev', 'dev-visiox', 'dev-vaults', 'dev-docs']) {
      expect(ids.has(dead), `${dead} should be pruned`).toBe(false);
    }
    // …and everything real is untouched, including the folder's survivor.
    expect(ids.has('chat')).toBe(true);
    expect(ids.has('vault')).toBe(true);
    expect(ids.has('dev-logs')).toBe(true);
    // The pruned config is persisted, so the next load has nothing left to do.
    expect(getAllDockedIds(loadDockConfig()).has('dev-mcp')).toBe(false);
  });

  it('never prunes a plugin item, only retired builtins', () => {
    // A plugin id absent today may simply be uninstalled or not yet loaded —
    // eating a user's cartridge icon over that would be unrecoverable.
    const cfg = storedConfig(['chat'], ['notes', 'wallet', 'epiphany-viewer', 'dream-state', 'todo', 'dev-logs']);
    cfg.entries.push({
      kind: 'item',
      // Same id as a retired builtin, but pinned as a cartridge.
      item: { id: 'dev-mcp', icon: '⊕', label: 'Some cartridge', type: 'plugin', pluginId: '@x/y' },
    });
    write(cfg);
    expect(getAllDockedIds(loadDockConfig()).has('dev-mcp')).toBe(true);
  });

  it('the default dock is in the intended order', () => {
    // The order is a deliberate arrangement, not an accident of edit history:
    // spendable first, daily surfaces, memory, dev tools last. Locked here so a
    // later "just add one" append cannot quietly rewrite it.
    expect(DEFAULT_DOCK_CONFIG.entries.map(e => (e.kind === 'item' ? e.item.id : `folder:${e.folder.id}`)))
      .toEqual([
        'wallet', 'chat', 'vault', 'mnemohub', 'notes',
        'my-day', 'neural', 'explorer', 'webcapture',
        'dev-logs', 'dev-diagnostics',
      ]);
  });

  it('the Recorder and Conversations are de-listed from the default dock but still offerable', () => {
    // Field ask on the 1.5.0 first launch (2026-09-18): a day-one rail of 17
    // icons is a claim about what matters, and these two had not earned it.
    // Same contract as the Synapse Viewer: out of the fresh dock, in the
    // right-click catalogue, and never auto-seeded back behind the user.
    const defaultIds = getAllDockedIds(DEFAULT_DOCK_CONFIG);
    for (const id of ['recorder', 'chat-import']) {
      expect(defaultIds.has(id)).toBe(false);
      expect(ALL_BUILTIN_ITEMS.some(i => i.id === id)).toBe(true);
      expect(DEFAULT_DOCK_CONFIG.seededIds).toContain(id);
      expect(getAllDockedIds(loadDockConfig()).has(id)).toBe(false);
    }
  });

  it('2.4.5: six more leave the day-one rail, stay offerable, and no seed brings them (or Captures) back', () => {
    // Tony, 2026-12-04: « c'est trop ».
    const defaultIds = getAllDockedIds(DEFAULT_DOCK_CONFIG);
    for (const id of ['p2p', 'mail', 'agenda', 'todo', 'image-studio', 'dream-state', 'captures']) {
      expect(defaultIds.has(id)).toBe(false);
      expect(ALL_BUILTIN_ITEMS.some(i => i.id === id)).toBe(true);
      expect(DEFAULT_DOCK_CONFIG.seededIds).toContain(id);
    }
    // A fresh install, saved, then loaded again (its second launch): still 11.
    saveDockConfig(loadDockConfig());
    const again = getAllDockedIds(loadDockConfig());
    expect(again.size).toBe(11);
    expect(again.has('captures')).toBe(false);
  });

  it('Memory health is a catalogue widget: off by default, offered on right-click, never pushed into a dock', () => {
    // Field ask 2026-10-12: the shield left the rail's system tools.
    expect(getAllDockedIds(DEFAULT_DOCK_CONFIG).has('governance')).toBe(false);
    expect(ALL_BUILTIN_ITEMS.some(i => i.id === 'governance')).toBe(true);
    expect(DEFAULT_DOCK_CONFIG.seededIds).toContain('governance');
    expect(getAllDockedIds(loadDockConfig()).has('governance')).toBe(false);
    const existing = storedConfig(['chat', 'vault'], ['notes', 'wallet', 'epiphany-viewer', 'dream-state', 'todo', 'dev-logs']);
    write(existing);
    expect(getAllDockedIds(loadDockConfig()).has('governance')).toBe(false);
  });

  it('dev-diagnostics ships in the default without being pushed into existing docks', () => {
    // Promoted from catalogue-only. No SEEDED_BUILTINS row = a dock that already
    // exists is left exactly as its owner arranged it.
    expect(getAllDockedIds(DEFAULT_DOCK_CONFIG).has('dev-diagnostics')).toBe(true);
    const existing = storedConfig(['chat', 'vault'], ['notes', 'wallet', 'epiphany-viewer', 'dream-state', 'todo', 'dev-logs']);
    write(existing);
    expect(getAllDockedIds(loadDockConfig()).has('dev-diagnostics')).toBe(false);
  });

  it('the Synapse Viewer is de-listed from the default dock but still offerable', () => {
    // De-listed, not removed: it must stay out of the icons a new install sees,
    // and stay in the catalogue the dock's right-click menu is built from —
    // that menu is exactly ALL_BUILTIN_ITEMS minus what is already docked.
    const defaultIds = getAllDockedIds(DEFAULT_DOCK_CONFIG);
    expect(defaultIds.has('epiphany-viewer')).toBe(false);
    expect(ALL_BUILTIN_ITEMS.some(i => i.id === 'epiphany-viewer')).toBe(true);
    // And it is never auto-seeded back into a fresh dock behind the user.
    expect(DEFAULT_DOCK_CONFIG.seededIds).toContain('epiphany-viewer');
    expect(getAllDockedIds(loadDockConfig()).has('epiphany-viewer')).toBe(false);
  });

  it('missing or corrupted storage falls back to the default config with a full ledger', () => {
    expect(loadDockConfig()).toEqual(DEFAULT_DOCK_CONFIG);
    localStorage.setItem(STORAGE_KEY, '{not json');
    expect(loadDockConfig()).toEqual(DEFAULT_DOCK_CONFIG);
    for (const s of ['notes', 'wallet', 'epiphany-viewer', 'dream-state', 'todo', 'dev-logs']) {
      expect(DEFAULT_DOCK_CONFIG.seededIds).toContain(s);
    }
  });
});

describe('withDockItem / withoutDockItem', () => {
  const item = (id: string) => ({ id, icon: '✨', label: id, type: 'plugin' as const, pluginId: id });
  it('adds an item once, and removes it from the top level and from every folder', () => {
    const base = { entries: [
      { kind: 'item' as const, item: item('a') },
      { kind: 'folder' as const, folder: { id: 'f', label: 'F', icon: '📁', items: [item('b'), item('c')] } },
    ] } as unknown as Parameters<typeof withDockItem>[0];
    const added = withDockItem(base, item('d'));
    expect(added.entries).toHaveLength(3);
    expect(withDockItem(added, item('d'))).toBe(added);
    expect(withDockItem(added, item('b'))).toBe(added);
    const gone = withoutDockItem(withoutDockItem(added, 'b'), 'a');
    expect(gone.entries.map((e) => (e.kind === 'item' ? e.item.id : e.folder.items.map((i) => i.id).join(',')))).toEqual(['c', 'd']);
  });
});

describe('the first addition to the dock', () => {
  beforeEach(() => { localStorage.clear(); });

  it('🚨 is noted when the person adds an icon, never by a save that adds nothing', () => {
    const cfg = loadDockConfig();
    saveDockConfig(cfg);
    saveDockConfig(withoutDockItem(loadDockConfig(), 'chat'));
    expect(hasAddedToDock()).toBe(false);
    saveDockConfig(withDockItem(loadDockConfig(), { id: 'review', icon: 'R', label: 'Review', type: 'builtin' }));
    expect(hasAddedToDock()).toBe(true);
  });

  it('a seed migration (new seededIds) is not an addition by the person', () => {
    saveDockConfig(loadDockConfig());
    const cfg = loadDockConfig();
    saveDockConfig({ ...withDockItem(cfg, { id: 'new-seed', icon: 'N', label: 'N', type: 'builtin' }), seededIds: [...(cfg.seededIds ?? []), 'new-seed'] });
    expect(hasAddedToDock()).toBe(false);
  });
});
