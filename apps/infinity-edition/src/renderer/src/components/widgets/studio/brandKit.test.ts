// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * brandKit.test.ts — a charter that cannot change under you (doc 92 §M).
 *
 * The kit is the answer to "which pictures from my memory must this image
 * honour". Two properties make that answer trustworthy, and both are here:
 *
 *  - it is EXPLICIT. Nothing rides that was not ticked, so pinning a picture
 *    next Tuesday cannot silently join every generation from then on;
 *  - it never SHRINKS or GROWS by itself. At the cap, adding does nothing
 *    visible rather than evicting an earlier choice.
 */
import { describe, it, expect } from 'vitest';
import {
  EMPTY_KIT_STATE, KIT_MAX_PICKS, activeKit, baseName, makeKit, parseKits,
  mergePushedKits, removeKit, ridingKit, serializeKits, togglePick, updateKit, type KitState, type PushedKitRow,
} from './brandKit';

const pick = (n: string) => ({ filePath: `C:\\vault\\${n}.png`, name: `${n}.png` });

describe('a kit is what was ticked', () => {
  it('adds and removes by file path', () => {
    let kit = makeKit('Mnemosyne', 1);
    kit = togglePick(kit, pick('logo'));
    expect(kit.picks.map(p => p.name)).toEqual(['logo.png']);
    kit = togglePick(kit, pick('logo'));
    expect(kit.picks).toEqual([]);
  });

  it('keeps the human order — a charter reads in the order it was built', () => {
    let kit = makeKit('k', 1);
    for (const n of ['logo', 'colors', 'type']) kit = togglePick(kit, pick(n));
    expect(kit.picks.map(p => p.name)).toEqual(['logo.png', 'colors.png', 'type.png']);
  });

  it('at the cap, adding does NOTHING rather than evicting an earlier choice', () => {
    let kit = makeKit('k', 1);
    for (let i = 0; i < KIT_MAX_PICKS; i += 1) kit = togglePick(kit, pick(`p${i}`));
    const full = kit;
    const after = togglePick(kit, pick('one-more'));
    // Identity, not just equality: the panel reads "unchanged" as "it is full".
    expect(after).toBe(full);
    expect(after.picks).toHaveLength(KIT_MAX_PICKS);
  });
});

describe('what actually rides', () => {
  const withKit = (picks: number, enabled: boolean): KitState => {
    let kit = makeKit('k', 1);
    for (let i = 0; i < picks; i += 1) kit = togglePick(kit, pick(`p${i}`));
    return { kits: [kit], activeId: kit.id, enabled };
  };

  it('needs a kit, switched on, holding pictures — all three', () => {
    expect(ridingKit(withKit(2, true))).not.toBeNull();
    // Switched off: kept, not applied.
    expect(ridingKit(withKit(2, false))).toBeNull();
    // 🚨 An EMPTY kit switched on is not a charter. Treating it as one would
    // make the studio behave as though references were being applied.
    expect(ridingKit(withKit(0, true))).toBeNull();
    expect(ridingKit(EMPTY_KIT_STATE)).toBeNull();
  });
});

describe('what survives a reload', () => {
  it('round-trips a kit through storage', () => {
    let kit = makeKit('Mnemosyne OS', 7, { workspaceId: 'w1', spine: 'theia:logos', pinnedOnly: true });
    kit = togglePick(kit, pick('logo'));
    const state: KitState = { kits: [kit], activeId: kit.id, enabled: false };
    const back = parseKits(serializeKits(state));
    expect(back).toEqual(state);
  });

  it('starts fresh on a rotted blob instead of a half-kit', () => {
    // Half a charter is worse than none: the missing half is invisible.
    expect(parseKits('{not json')).toEqual(EMPTY_KIT_STATE);
    expect(parseKits(null)).toEqual(EMPTY_KIT_STATE);
  });

  it('drops picks with no path, and never inherits a stale active id', () => {
    const raw = JSON.stringify({
      kits: [{ id: 'a', name: 'A', picks: [{ filePath: '' }, { filePath: 'C:\\x\\logo.png' }] }],
      activeId: 'gone',
    });
    const back = parseKits(raw);
    expect(back.kits[0]!.picks.map(p => p.name)).toEqual(['logo.png']);
    // 'gone' is not a kit any more: pointing at it would render an empty
    // selector that looks like a bug.
    expect(back.activeId).toBe('a');
  });

  it('honours a stored cap even if the file claims more', () => {
    const raw = JSON.stringify({
      kits: [{ id: 'a', picks: Array.from({ length: 9 }, (_, i) => ({ filePath: `/p${i}.png` })) }],
    });
    expect(parseKits(raw).kits[0]!.picks).toHaveLength(KIT_MAX_PICKS);
  });

  it('treats a missing enabled flag as ON, and a false one as off', () => {
    expect(parseKits(JSON.stringify({ kits: [] })).enabled).toBe(true);
    expect(parseKits(JSON.stringify({ kits: [], enabled: false })).enabled).toBe(false);
  });
});

describe('the state around the kits', () => {
  it('replaces one kit and leaves the others alone', () => {
    const a = makeKit('a', 1);
    const b = makeKit('b', 2);
    const state: KitState = { kits: [a, b], activeId: b.id, enabled: true };
    const next = updateKit(state, { ...b, name: 'renamed' });
    expect(next.kits[0]).toBe(a);
    expect(next.kits[1]!.name).toBe('renamed');
  });

  it('moves the selection when the selected kit is deleted', () => {
    const a = makeKit('a', 1);
    const b = makeKit('b', 2);
    const next = removeKit({ kits: [a, b], activeId: b.id, enabled: true }, b.id);
    expect(next.kits).toEqual([a]);
    expect(activeKit(next)).toBe(a);
  });
});

describe('the file name', () => {
  it('reads both separators — a kit built on Windows is read anywhere', () => {
    expect(baseName('C:\\vault\\images\\logo.png')).toBe('logo.png');
    expect(baseName('/home/tony/vault/logo.png')).toBe('logo.png');
    expect(baseName('logo.png')).toBe('logo.png');
  });
});

describe('mergePushedKits (doc 244 §9): the kits an agent pushed, merged once, never made active', () => {
  const pushed = (over: Partial<PushedKitRow> = {}): PushedKitRow => ({
    id: 'agent-brand', name: 'Brand', by: 'Cursor', at: 100,
    picks: [{ filePath: 'C:/k/agent-brand/1.png', name: 'logo.png' }], ...over,
  });
  const mine = makeKit('Mine', 1);
  const withMine: KitState = { kits: [{ ...mine, picks: [{ filePath: 'C:/v/m.png', name: 'm.png' }] }], activeId: mine.id, enabled: true };

  it('adds the kit with who pushed it; the active kit and its switch stay the person\u2019s', () => {
    const next = mergePushedKits(withMine, [pushed()]);
    expect(next.kits.map(k => k.id)).toEqual([mine.id, 'agent-brand']);
    expect(next.kits[1]).toMatchObject({ name: 'Brand', by: 'Cursor', picks: [{ filePath: 'C:/k/agent-brand/1.png', name: 'logo.png' }] });
    expect(next.activeId).toBe(mine.id);
    expect(next.enabled).toBe(true);
    expect(ridingKit(next)?.id).toBe(mine.id);
  });

  it('with no active kit, the pushed kit never starts riding: the kits are switched off, and stay so after a save and a read', () => {
    const next = mergePushedKits(EMPTY_KIT_STATE, [pushed()]);
    expect(next.enabled).toBe(false);
    expect(ridingKit(next)).toBeNull();
    expect(ridingKit(parseKits(serializeKits(next)))).toBeNull();
  });

  it('each push once: a kit the person deleted stays deleted until an agent pushes it again', () => {
    const merged = mergePushedKits(withMine, [pushed()]);
    const deleted = removeKit(parseKits(serializeKits(merged)), 'agent-brand');
    // Same list read again: nothing comes back, and the very same object returns (no re-render, no save).
    expect(mergePushedKits(deleted, [pushed()])).toBe(deleted);
    const again = mergePushedKits(deleted, [pushed({ at: 200, name: 'Brand v2' })]);
    expect(again.kits.find(k => k.id === 'agent-brand')?.name).toBe('Brand v2');
  });

  it('a newer push replaces the pictures and keeps the written charter the person set', () => {
    const merged = mergePushedKits(withMine, [pushed()]);
    const chartered = updateKit(merged, { ...merged.kits[1]!, charterVaultId: 'BRAND' });
    const next = mergePushedKits(chartered, [pushed({ at: 300, picks: [{ filePath: 'C:/k/agent-brand/1.jpg', name: 'new.jpg' }] })]);
    expect(next.kits[1]).toMatchObject({ charterVaultId: 'BRAND', picks: [{ filePath: 'C:/k/agent-brand/1.jpg', name: 'new.jpg' }] });
  });
});
