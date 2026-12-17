// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect } from 'vitest';
import { isPrimaryShellWindow, isFloatingOrbWindow, isSentinelWindow } from './shellWindow';

describe('which window owns the app-wide singletons', () => {
  it('the main shell does', () => {
    expect(isPrimaryShellWindow('')).toBe(true);
    expect(isPrimaryShellWindow('?')).toBe(true);
    expect(isPrimaryShellWindow('?something=else')).toBe(true);
  });

  it('a cartridge in its own window does not', () => {
    expect(isPrimaryShellWindow('?pluginId=%40mnemosyne-plugins%2Ffounders-console')).toBe(false);
  });

  it('a copy on another display does not', () => {
    expect(isPrimaryShellWindow('?display=1')).toBe(false);
    expect(isPrimaryShellWindow('?display=2')).toBe(false);
  });

  it('a DUPLICATE of the main screen does not either', () => {
    // 🚨 The presence of the parameter is what makes a window secondary, not
    // its value. The picker can duplicate the main screen, which opens
    // `?display=0`, and a rule keyed on `> 0` would hand that window a second
    // watcher polling the gate and a second nudge nobody can close.
    expect(isPrimaryShellWindow('?display=0')).toBe(false);
  });

  it('treats an unreadable search string as the main window', () => {
    // The main window's ordinary state is no query string at all, so erring
    // this way keeps the singletons alive rather than switching them off
    // everywhere at once.
    expect(isPrimaryShellWindow(undefined as unknown as string)).toBe(true);
  });
});

describe('the Sentinel window of another screen (doc 152 §21.7)', () => {
  it('is recognised by its query, and is never the primary shell', () => {
    expect(isSentinelWindow('?sentinel=1&display=2')).toBe(true);
    expect(isPrimaryShellWindow('?sentinel=1&display=2')).toBe(false);
    // Even without its display index: a Sentinel window never runs the singletons.
    expect(isPrimaryShellWindow('?sentinel=1')).toBe(false);
  });
  it('the main window and a board copy are not Sentinel windows', () => {
    expect(isSentinelWindow('')).toBe(false);
    expect(isSentinelWindow('?display=1')).toBe(false);
  });
});

describe('the orb taken out of Mnemosyne (doc 156)', () => {
  it('is recognised by its query, and is never the primary shell', () => {
    expect(isFloatingOrbWindow('?orb=float')).toBe(true);
    expect(isPrimaryShellWindow('?orb=float')).toBe(false);
  });

  it('is not mistaken for the main window or a cartridge', () => {
    expect(isFloatingOrbWindow('')).toBe(false);
    expect(isFloatingOrbWindow('?display=1')).toBe(false);
    expect(isFloatingOrbWindow('?pluginId=x')).toBe(false);
    expect(isFloatingOrbWindow('?orb=other')).toBe(false);
  });
});
