// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * brainEngines.test.ts — every window is filed, and only a declared one lights.
 */
import { describe, it, expect } from 'vitest';
import { engineOfWindow, regionOfEngine, WINDOW_ENGINES, CARTRIDGE_ENGINES } from './brainEngines';
import { INITIAL_WIDGETS } from '../CanvasWidgets';
import { ENGINE_SLUGS } from '@mnemosyne_os/avatar/brainCloud';

describe('engineOfWindow', () => {
  it('every window of the catalogue is filed, with an engine or with none', () => {
    const unfiled = INITIAL_WIDGETS.map(w => w.id).filter(id => !(id in WINDOW_ENGINES));
    expect(unfiled).toEqual([]);
  });

  it('files the windows whose engine is not a question', () => {
    expect(engineOfWindow('notes')).toBe('memory');
    expect(engineOfWindow('chat')).toBe('memory');
    expect(engineOfWindow('explorer')).toBe('vision');
    expect(engineOfWindow('recorder')).toBe('voice');
    expect(engineOfWindow('chantier')).toBe('agents');
  });

  it('a family of windows goes by its prefix', () => {
    expect(engineOfWindow('chat-1729000000000')).toBe('memory');
    expect(engineOfWindow('note-abc')).toBe('memory');
    expect(engineOfWindow('images-3')).toBe('vision');
  });

  it('a window that belongs to no engine, or that nobody filed, lights nothing', () => {
    expect(engineOfWindow('settings')).toBeNull();
    expect(engineOfWindow('wallet')).toBeNull();
    expect(engineOfWindow('dev-logs')).toBeNull();
    expect(engineOfWindow('dataw-42')).toBeNull();
    expect(engineOfWindow('a-window-from-next-year')).toBeNull();
    // Not a property of every object, whatever its name.
    expect(engineOfWindow('constructor')).toBeNull();
  });

  it('a cartridge goes by its manifest name, never by its window id', () => {
    expect(engineOfWindow('plugin-@mnemosyne-plugins/mnemo-hermes-main', '@mnemosyne-plugins/mnemo-hermes')).toBe('agents');
    expect(engineOfWindow('plugin-@mnemosyne-plugins/lab-3d-lab-3d-main', '@mnemosyne-plugins/lab-3d')).toBe('vision');
    // A third-party cartridge, even one whose window id looks like a house window.
    expect(engineOfWindow('notes', '@someone/notes')).toBeNull();
    expect(engineOfWindow('plugin-x', 'constructor')).toBeNull();
  });

  it('every engine named in the tables is one of the brain\'s regions', () => {
    const named = [...Object.values(WINDOW_ENGINES), ...Object.values(CARTRIDGE_ENGINES)].filter(e => e !== null);
    for (const e of named) expect(regionOfEngine(e!)).toBeGreaterThanOrEqual(0);
    expect(ENGINE_SLUGS.map(regionOfEngine)).toEqual([0, 1, 2, 3, 4]);
  });
});

describe('engineOfBoardId — a window seen on the board by its id alone', () => {
  it('a house cartridge window is found by its manifest name inside the id', async () => {
    const { engineOfBoardId } = await import('./brainEngines');
    expect(engineOfBoardId('plugin-@mnemosyne-plugins/ariadne-ariadne-main')).toBe('agents');
    expect(engineOfBoardId('plugin-@someone/notes-main')).toBeNull();
    expect(engineOfBoardId('explorer')).toBe('vision');
    expect(engineOfBoardId('settings')).toBeNull();
  });
});
