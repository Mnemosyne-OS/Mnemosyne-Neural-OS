// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { freeMemory, freeMemoryOutcomeFromEvent, FREE_MEMORY_EVENT, type FreeMemoryOutcome } from './freeMemory';
import { ALL_ACTIONS, DEFAULT_KEYBINDINGS, actionForCombo, eventToCombo } from './keybindings';

type UnloadIdle = typeof window.mnemo.runtime.unloadIdle;

describe('freeMemory — the palette action that unloads every idle engine', () => {
  let seen: FreeMemoryOutcome[];
  const onEvent = (e: Event) => { const o = freeMemoryOutcomeFromEvent(e); if (o) seen.push(o); };
  const unloadIdle = () => vi.mocked(window.mnemo.runtime.unloadIdle);

  beforeEach(() => {
    seen = [];
    unloadIdle().mockReset();
    window.addEventListener(FREE_MEMORY_EVENT, onEvent);
  });
  afterEach(() => {
    window.removeEventListener(FREE_MEMORY_EVENT, onEvent);
    vi.useRealTimers();
  });

  it('counts what left and what stayed, and says it on the event', async () => {
    unloadIdle().mockResolvedValue({ success: true, data: { unloaded: ['llm', 'embed'], skipped: ['stt-gpu'], runtimes: [] } });
    const outcome = await freeMemory();
    expect(outcome).toEqual({ ok: true, unloaded: 2, kept: 1 });
    expect(seen).toEqual([{ ok: true, unloaded: 2, kept: 1 }]);
  });

  it('a refused sweep is an error with its reason, never « 0 unloaded »', async () => {
    unloadIdle().mockResolvedValue({ success: false, error: 'registry unreadable' });
    expect(await freeMemory()).toEqual({ ok: false, error: 'registry unreadable' });
    expect(seen).toEqual([{ ok: false, error: 'registry unreadable' }]);
  });

  it('a throwing bridge is caught and reported', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    unloadIdle().mockRejectedValue(new Error('ipc gone'));
    expect(await freeMemory()).toEqual({ ok: false, error: 'ipc gone' });
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('a sweep that never answers ends at the safety timeout', async () => {
    vi.useFakeTimers();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    unloadIdle().mockReturnValue(new Promise(() => {}) as ReturnType<UnloadIdle>);
    const pending = freeMemory(1_000);
    await vi.advanceTimersByTimeAsync(1_000);
    const outcome = await pending;
    expect(outcome.ok).toBe(false);
    expect(seen).toHaveLength(1);
    spy.mockRestore();
  });

  it('a second press during a sweep joins it: one call, one event', async () => {
    let release!: (v: Awaited<ReturnType<UnloadIdle>>) => void;
    unloadIdle().mockReturnValue(new Promise(r => { release = r; }) as ReturnType<UnloadIdle>);
    const a = freeMemory();
    const b = freeMemory();
    release({ success: true, data: { unloaded: [], skipped: [], runtimes: [] } });
    await Promise.all([a, b]);
    expect(unloadIdle()).toHaveBeenCalledTimes(1);
    expect(seen).toHaveLength(1);
    // The next press, once it ended, is a new sweep.
    unloadIdle().mockResolvedValue({ success: true, data: { unloaded: [], skipped: [], runtimes: [] } });
    await freeMemory();
    expect(unloadIdle()).toHaveBeenCalledTimes(2);
  });

  it('an event with a malformed detail is not an outcome', () => {
    expect(freeMemoryOutcomeFromEvent(new CustomEvent(FREE_MEMORY_EVENT))).toBeNull();
    expect(freeMemoryOutcomeFromEvent(new CustomEvent(FREE_MEMORY_EVENT, { detail: { ok: true, unloaded: '2', kept: 0 } }))).toBeNull();
    expect(freeMemoryOutcomeFromEvent(new CustomEvent(FREE_MEMORY_EVENT, { detail: { ok: false } }))).toBeNull();
  });
});

describe('cmd.freeMemory — in the catalogue, on Ctrl+Alt+Shift+R', () => {
  it('is a system action with a label key, so the palette and Settings list it', () => {
    const a = ALL_ACTIONS.find(x => x.id === 'cmd.freeMemory');
    expect(a?.group).toBe('system');
    expect(a?.labelKey).toBe('shortcuts.action.freeMemory');
  });

  it('the default combo is the one a real key press produces', () => {
    const pressed = eventToCombo({ key: 'r', ctrlKey: true, altKey: true, shiftKey: true, metaKey: false });
    expect(pressed).toBe(DEFAULT_KEYBINDINGS['cmd.freeMemory']);
    expect(actionForCombo(DEFAULT_KEYBINDINGS, pressed!)).toBe('cmd.freeMemory');
  });
});
