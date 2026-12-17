// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * canvasPan.brainCues.test.ts — the two cues the brain backdrop hears (doc 173 §8).
 */
import { describe, it, expect, afterEach } from 'vitest';
import {
  announceWindowsOpened, announceMemoryServed, BOARD_WINDOWS_OPENED_EVENT, MEMORY_SERVED_EVENT,
} from './canvasPan';

const heard: Array<{ type: string; detail: unknown }> = [];
const listen = (e: Event) => heard.push({ type: e.type, detail: (e as CustomEvent).detail });
window.addEventListener(BOARD_WINDOWS_OPENED_EVENT, listen);
window.addEventListener(MEMORY_SERVED_EVENT, listen);
afterEach(() => { heard.length = 0; });

describe('announceWindowsOpened', () => {
  it('sends the windows of one change in one cue, cartridges with their manifest name', () => {
    announceWindowsOpened([{ id: 'notes' }, { id: 'plugin-x-main', pluginId: '@mnemosyne-plugins/x' }]);
    expect(heard).toEqual([{ type: BOARD_WINDOWS_OPENED_EVENT, detail: { opened: [{ id: 'notes' }, { id: 'plugin-x-main', pluginId: '@mnemosyne-plugins/x' }] } }]);
  });

  it('a change that opened nothing sends nothing', () => {
    announceWindowsOpened([]);
    expect(heard).toEqual([]);
  });
});

describe('announceMemoryServed', () => {
  it('sends what was served, counted', () => {
    announceMemoryServed({ widgetId: 'chat', memory: 3, images: 1 });
    expect(heard).toEqual([{ type: MEMORY_SERVED_EVENT, detail: { widgetId: 'chat', memory: 3, images: 1 } }]);
  });

  it('nothing served sends nothing: no comet without a source behind it', () => {
    announceMemoryServed({ widgetId: 'chat', memory: 0, images: 0 });
    announceMemoryServed({ widgetId: 'chat', memory: Number.NaN, images: -4 });
    expect(heard).toEqual([]);
  });
});
