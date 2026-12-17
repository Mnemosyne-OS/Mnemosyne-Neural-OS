// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * harnessPrefsMirror.test.ts — the Harness settings reach main at mount and
 * on every change, whichever page or window made it (doc 207 §12.2).
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderHook, act } from '@testing-library/react';
import { applyAgentHarnessChange, currentHarnessPrefs, useHarnessPrefsMirror } from './harnessPrefsMirror';
import { writeChatManualMode, writePathOn } from './harnessPrefs';
import { writeOrbManualMode } from '../components/shell/voice/orbPrefs';

const mirror = () => window.mnemo.harness.mirrorPrefs as unknown as ReturnType<typeof vi.fn>;

afterEach(() => { localStorage.clear(); mirror().mockClear(); });

describe('the Harness settings mirror', () => {
  it('reads the five settings, defaults when nothing was chosen', () => {
    expect(currentHarnessPrefs()).toEqual({ chatManual: 'always', orbManual: 'always', chatCommands: 'auto', orbCommands: 'auto', pathsOff: [] });
  });

  it('sends at mount, then after a change from the Harness page and from the orb page', () => {
    const hook = renderHook(() => useHarnessPrefsMirror());
    expect(mirror()).toHaveBeenCalledTimes(1);
    act(() => { writeChatManualMode('off'); });
    expect(mirror()).toHaveBeenLastCalledWith(expect.objectContaining({ chatManual: 'off' }));
    act(() => { writeOrbManualMode('asked'); });
    expect(mirror()).toHaveBeenLastCalledWith(expect.objectContaining({ orbManual: 'asked' }));
    act(() => { writePathOn('create-apps', false); });
    expect(mirror()).toHaveBeenLastCalledWith(expect.objectContaining({ pathsOff: ['create-apps'] }));
    hook.unmount();
    const calls = mirror().mock.calls.length;
    act(() => { writeChatManualMode('always'); });
    expect(mirror().mock.calls.length).toBe(calls);
  });
});

// Doc 207 §12.2: an agent's change (harness.set) is applied like a click, then mirrored.
describe('an agent’s change', () => {
  it('is applied through the page’s own functions, and what main refused is ignored here too', () => {
    applyAgentHarnessChange({ chatManual: 'off', orbManual: 'asked', chatCommands: 'short', orbCommands: 'loud', paths: { 'create-apps': false } });
    expect(currentHarnessPrefs()).toEqual({ chatManual: 'off', orbManual: 'asked', chatCommands: 'short', orbCommands: 'auto', pathsOff: ['create-apps'] });
    // Not even written: the read would hide it, the store must not hold it.
    expect(localStorage.getItem('mnemo:orb_commands_mode')).toBeNull();
  });

  it('the mirror listens for it while mounted, and stops when unmounted', () => {
    const on = window.mnemo.harness.onApplyPrefs as unknown as ReturnType<typeof vi.fn>;
    on.mockClear();
    const off = vi.fn();
    on.mockReturnValueOnce(off);
    const hook = renderHook(() => useHarnessPrefsMirror());
    expect(on).toHaveBeenCalledTimes(1);
    const deliver = on.mock.calls[0]![0] as (c: { chatManual: string }) => void;
    act(() => deliver({ chatManual: 'off' }));
    expect(mirror()).toHaveBeenLastCalledWith(expect.objectContaining({ chatManual: 'off' }));
    hook.unmount();
    expect(off).toHaveBeenCalled();
  });
});

// Verifier pass 07/11: the bridge lived in the orb, which mounts on the first gesture.
describe('where the bridge lives', () => {
  it('App holds it for the board and the pinned orb, not the orb component', () => {
    const app = readFileSync(join(__dirname, '..', 'App.tsx'), 'utf8');
    expect(app).toContain('if (!(primaryWindow || isFloatingOrbWindow())) return undefined;');
    expect(app).toContain("import('./lib/harnessPrefsMirror')");
    expect(app).toContain('stop = m.startHarnessPrefsBridge()');
    expect(app).toContain('return () => { gone = true; stop?.(); };');
    const orb = readFileSync(join(__dirname, '..', 'components', 'shell', 'voice', 'VoiceAssistant.tsx'), 'utf8');
    expect(orb).not.toContain('useHarnessPrefsMirror');
  });

  it('a cartridge window (disabled) neither mirrors nor listens', () => {
    const on = window.mnemo.harness.onApplyPrefs as unknown as ReturnType<typeof vi.fn>;
    on.mockClear();
    const hook = renderHook(() => useHarnessPrefsMirror(false));
    act(() => { writeChatManualMode('off'); });
    expect(mirror()).not.toHaveBeenCalled();
    expect(on).not.toHaveBeenCalled();
    hook.unmount();
  });

  it('another window changing an unrelated key does not wake it', () => {
    const hook = renderHook(() => useHarnessPrefsMirror());
    mirror().mockClear();
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'mnemo:something_else' })); });
    expect(mirror()).not.toHaveBeenCalled();
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'mnemo:chat_manual_mode' })); });
    expect(mirror()).toHaveBeenCalledTimes(1);
    hook.unmount();
  });
});
