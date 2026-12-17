// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * deskPrefs.test.ts — the desk settings copy (doc 194): absent keys come back,
 * present ones are never touched, each origin keeps its own copy, and a copy
 * that was not read is never replaced by the defaults the hooks wrote meanwhile.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  DESK_PREF_KEYS, MAX_DESK_PREF_CHARS,
  readDeskPrefs, readAllDeskPrefs, snapshotDeskPrefs, restoreDeskPrefs, restoreDeskPrefsAtBoot,
  deskPrefsForSave, deskPrefsChanged, deskPrefsWriteFailed, resetDeskPrefsForTests,
} from './deskPrefs';

function store(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    setItem: (k: string, v: string) => { m.set(k, v); },
    map: m,
  };
}

const DEV = 'http://localhost:5175';
const BUILT = 'file://';
const IRINA = '{"avatars":[{"id":"avatar-main","face":{"face":"woman"}}],"defaultId":"avatar-main","byDesktop":{}}';

beforeEach(() => { resetDeskPrefsForTests(); });

describe('the keys carried', () => {
  it('are exactly the desk settings and the one-time surfaces already closed', () => {
    expect([...DESK_PREF_KEYS].sort()).toEqual([
      'mnemo:beta_journey_dismissed', 'mnemo:beta_quest_retired', 'mnemo:dock-config', 'mnemo:dock-lens',
      'mnemo:hub_launch_counts', 'mnemo:image_default', 'mnemo:license_offer_early_testers', 'mnemo:license_offer_origin',
      'mnemo:wallet_license_status',
      'mnemo_avatars', 'mnemo_background', 'mnemo_background_config', 'mnemo_background_module_path',
      'mnemo_background_path', 'mnemo_canvas_ornaments', 'mnemo_chubi_band', 'mnemo_icon_pack', 'mnemo_mascot_rights', 'mnemo_nav_side',
      'mnemo_theme', 'mnemo_widget_style',
    ]);
  });
});

describe('restoreDeskPrefs', () => {
  it('writes back a key that is absent', () => {
    const s = store();
    expect(restoreDeskPrefs({ mnemo_avatars: IRINA }, s)).toEqual(['mnemo_avatars']);
    expect(s.getItem('mnemo_avatars')).toBe(IRINA);
  });

  it('never overwrites a present key, even an empty choice', () => {
    const s = store({ mnemo_background: '[]', 'mnemo:dock-config': '' });
    expect(restoreDeskPrefs({ mnemo_background: '["brain","grid"]', 'mnemo:dock-config': '{"x":1}' }, s)).toEqual([]);
    expect(s.getItem('mnemo_background')).toBe('[]');
    expect(s.getItem('mnemo:dock-config')).toBe('');
  });

  it('ignores a key outside the list', () => {
    const s = store();
    expect(restoreDeskPrefs({ mnemo_secret: 'x' } as Record<string, string>, s)).toEqual([]);
    expect(s.map.size).toBe(0);
  });
});

describe('readDeskPrefs', () => {
  it('reads the copy of the origin asked, never another one', () => {
    const layout = { deskPrefs: { [DEV]: { mnemo_nav_side: 'left' }, [BUILT]: { mnemo_nav_side: 'bottom' } } };
    expect(readDeskPrefs(layout, DEV)).toEqual({ mnemo_nav_side: 'left' });
    expect(readDeskPrefs(layout, BUILT)).toEqual({ mnemo_nav_side: 'bottom' });
    expect(readDeskPrefs(layout, 'http://localhost:9999')).toEqual({});
  });

  it('says so when a value in the file is over the bound', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const big = 'x'.repeat(MAX_DESK_PREF_CHARS + 1);
    expect(readDeskPrefs({ deskPrefs: { [DEV]: { mnemo_avatars: big } } }, DEV)).toEqual({});
    expect(String(warn.mock.calls[0]?.[0])).toContain('mnemo_avatars');
  });

  it('keeps only listed string values within bounds', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const big = 'x'.repeat(MAX_DESK_PREF_CHARS + 1);
    expect(readDeskPrefs({ deskPrefs: { [DEV]: { mnemo_nav_side: 'left', mnemo_theme: 3, mnemo_avatars: big, other: 'y' } } }, DEV))
      .toEqual({ mnemo_nav_side: 'left' });
    expect(readDeskPrefs(null, DEV)).toEqual({});
    expect(readDeskPrefs({ deskPrefs: ['a'] }, DEV)).toEqual({});
  });

  it('a flat copy (the shape of the first evening) belongs to no origin', () => {
    expect(readAllDeskPrefs({ deskPrefs: { 'mnemo:dock-config': '{"entries":[]}' } })).toEqual({});
  });
});

describe('snapshotDeskPrefs', () => {
  it('takes the present keys as stored, and leaves out the absent ones', () => {
    const s = store({ mnemo_nav_side: 'bottom', mnemo_background: '[]', unrelated: 'z' });
    expect(snapshotDeskPrefs(s)).toEqual({ mnemo_nav_side: 'bottom', mnemo_background: '[]' });
  });

  it('leaves out a value over the bound, and says so', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const s = store({ mnemo_avatars: 'x'.repeat(MAX_DESK_PREF_CHARS + 1), mnemo_nav_side: 'left' });
    expect(snapshotDeskPrefs(s)).toEqual({ mnemo_nav_side: 'left' });
    expect(String(warn.mock.calls[0]?.[0])).toContain('mnemo_avatars');
  });
});

describe('the boot read', () => {
  it('restores the wiped keys from this origin\'s copy before anything is saved', async () => {
    const s = store();
    const layout = { deskPrefs: { [DEV]: { mnemo_avatars: IRINA, mnemo_nav_side: 'left' }, [BUILT]: { mnemo_nav_side: 'right' } } };
    const restored = await restoreDeskPrefsAtBoot(async () => layout, s, 1_500, DEV);
    expect(restored.sort()).toEqual(['mnemo_avatars', 'mnemo_nav_side']);
    expect(s.getItem('mnemo_nav_side')).toBe('left');
  });

  it('a write hands this origin\'s fresh copy back next to the others, untouched', async () => {
    const s = store();
    const built = { mnemo_nav_side: 'right' };
    await restoreDeskPrefsAtBoot(async () => ({ deskPrefs: { [DEV]: { mnemo_nav_side: 'left' }, [BUILT]: built } }), s, 1_500, DEV);
    s.setItem('mnemo_theme', 'dark');
    expect(deskPrefsForSave(s, DEV)).toEqual({ [DEV]: { mnemo_nav_side: 'left', mnemo_theme: 'dark' }, [BUILT]: built });
  });

  it('a file without a copy (first run) still opens the writes', async () => {
    const s = store({ mnemo_nav_side: 'bottom' });
    await restoreDeskPrefsAtBoot(async () => null, s, 1_500, DEV);
    expect(deskPrefsForSave(s, DEV)).toEqual({ [DEV]: { mnemo_nav_side: 'bottom' } });
  });

  it('a failed read keeps every write silent, so the defaults never replace the copy', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const s = store({ 'mnemo:dock-config': '{"default":true}' });
    expect(await restoreDeskPrefsAtBoot(async () => { throw new Error('ipc down'); }, s, 1_500, DEV)).toEqual([]);
    expect(deskPrefsForSave(s, DEV)).toBeUndefined();
    expect(deskPrefsChanged(s)).toBe(false);
  });

  it('a late read counts as failed, and its answer arriving afterwards restores nothing', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const s = store();
      let answer!: (v: unknown) => void;
      const pending = restoreDeskPrefsAtBoot(() => new Promise((r) => { answer = r; }), s, 100, DEV);
      await vi.advanceTimersByTimeAsync(100);
      expect(await pending).toEqual([]);
      answer({ deskPrefs: { [DEV]: { mnemo_avatars: IRINA } } });
      await vi.advanceTimersByTimeAsync(0);
      expect(s.getItem('mnemo_avatars')).toBeNull();
      expect(deskPrefsForSave(s, DEV)).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('deskPrefsChanged', () => {
  it('is false right after a boot that found storage equal to the file', async () => {
    const s = store({ mnemo_nav_side: 'left' });
    await restoreDeskPrefsAtBoot(async () => ({ deskPrefs: { [DEV]: { mnemo_nav_side: 'left' } } }), s, 1_500, DEV);
    expect(deskPrefsChanged(s)).toBe(false);
    s.setItem('mnemo_nav_side', 'right');
    expect(deskPrefsChanged(s)).toBe(true);
    deskPrefsForSave(s, DEV);
    expect(deskPrefsChanged(s)).toBe(false);
  });

  it('a failed write makes the copy unknown again', async () => {
    const s = store({ mnemo_nav_side: 'left' });
    await restoreDeskPrefsAtBoot(async () => null, s, 1_500, DEV);
    deskPrefsForSave(s, DEV);
    expect(deskPrefsChanged(s)).toBe(false);
    deskPrefsWriteFailed();
    expect(deskPrefsChanged(s)).toBe(true);
  });
});
