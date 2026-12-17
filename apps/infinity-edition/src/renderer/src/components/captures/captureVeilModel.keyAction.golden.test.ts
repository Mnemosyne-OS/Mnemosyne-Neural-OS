// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * keyAction, pinned before it is split (CONVENTIONS §4.3).
 *
 * One scenario per key (its `key` and physical `code`, AZERTY spellings
 * included); each records the action for every modifier combination, typing
 * or not, with or without a region. Two rungs that compete for one key
 * (Ctrl+Enter vs typing, Ctrl+C vs Ctrl+Z, 0 vs a colour digit) show in it.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it } from 'vitest';
import { join } from 'node:path';
import { keyAction, type KeyLike } from './captureVeilModel';
import { checkGolden, playTwice } from '../../testing/goldenKit';

const MODS: Record<string, Partial<KeyLike>> = {
  none: {},
  ctrl: { ctrlKey: true },
  meta: { metaKey: true },
  shift: { shiftKey: true },
  alt: { altKey: true },
  'ctrl+shift': { ctrlKey: true, shiftKey: true },
  'meta+alt': { metaKey: true, altKey: true },
};

interface Scenario { name: string; key: string; code?: string }

const SCENARIOS: Scenario[] = [
  { name: 'Escape', key: 'Escape', code: 'Escape' },
  { name: 'Enter', key: 'Enter', code: 'Enter' },
  { name: 'z', key: 'z', code: 'KeyZ' },
  { name: 'Z', key: 'Z', code: 'KeyZ' },
  { name: 'w on the z key (AZERTY)', key: 'w', code: 'KeyZ' },
  { name: 'c', key: 'c', code: 'KeyC' },
  { name: 'C', key: 'C' },
  { name: 'a typed on the c key', key: 'ç', code: 'KeyC' },
  { name: '?', key: '?', code: 'Comma' },
  { name: '0', key: '0' },
  { name: 'à on Digit0', key: 'à', code: 'Digit0' },
  { name: 'Numpad0', key: 'Insert', code: 'Numpad0' },
  { name: 'ArrowLeft', key: 'ArrowLeft', code: 'ArrowLeft' },
  { name: 'ArrowRight', key: 'ArrowRight', code: 'ArrowRight' },
  { name: 'r', key: 'r', code: 'KeyR' },
  { name: 'R', key: 'R', code: 'KeyR' },
  { name: 'a', key: 'a', code: 'KeyQ' },
  { name: 'n', key: 'n', code: 'KeyN' },
  { name: 'p', key: 'p', code: 'KeyP' },
  { name: 't', key: 't', code: 'KeyT' },
  { name: 's', key: 's', code: 'KeyS' },
  { name: 'Delete', key: 'Delete', code: 'Delete' },
  { name: 'Backspace', key: 'Backspace', code: 'Backspace' },
  { name: '1', key: '1', code: 'Digit1' },
  { name: '& on Digit1 (AZERTY)', key: '&', code: 'Digit1' },
  { name: 'Numpad5', key: '5', code: 'Numpad5' },
  { name: '5 with no code', key: '5' },
  { name: '6 past the colours', key: '6', code: 'Digit6' },
  { name: '9 on Numpad9', key: 'PageUp', code: 'Numpad9' },
  { name: 'é on Digit2', key: 'é', code: 'Digit2' },
  { name: 'x', key: 'x', code: 'KeyX' },
  { name: 'an empty key', key: '' },
];

function play(s: Scenario): unknown {
  const out: Record<string, unknown> = {};
  for (const [modName, mod] of Object.entries(MODS)) {
    for (const typing of [false, true]) {
      for (const hasRegion of [false, true]) {
        const e: KeyLike = { key: s.key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mod, ...(s.code !== undefined ? { code: s.code } : {}) };
        out[`${modName}${typing ? ' typing' : ''}${hasRegion ? ' region' : ''}`] = keyAction(e, typing, hasRegion);
      }
    }
  }
  return out;
}

const GOLDEN = join(__dirname, 'captureVeilModel.keyAction.golden.json');

describe('keyAction, pinned (golden)', () => {
  it('every key under every modifier does what it did before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
