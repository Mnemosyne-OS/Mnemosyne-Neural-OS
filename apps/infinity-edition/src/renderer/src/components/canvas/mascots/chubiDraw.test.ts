// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, expect, it } from 'vitest';
import { PRESET_LOOKS, hashKey, lookFor } from './chubiDraw';

describe('lookFor', () => {
  it('gives the same creature to the same conversation, every time', () => {
    expect(lookFor('agent:claude-1\u0000claude-1')).toEqual(lookFor('agent:claude-1\u0000claude-1'));
    expect(hashKey('a')).not.toBe(hashKey('b'));
  });

  it('never gives a newcomer a fur colour already on screen', () => {
    const first = lookFor('agent:a\u0000a');
    const second = lookFor('agent:b\u0000b', new Set([first.fur]));
    expect(second.fur).not.toBe(first.fur);
    // Same key, colour free: its own colour back.
    expect(lookFor('agent:a\u0000a', new Set(['#000000'])).fur).toBe(first.fur);
  });
});

describe('lookFor with a band (« My band »)', () => {
  const keys = Array.from({ length: 12 }, (_, i) => `agent:k${i}\u0000k${i}`);

  it('a band of one named chubi gives every conversation that chubi, even when it is already out', () => {
    for (const key of keys) {
      const look = lookFor(key, new Set(['one']), ['one']);
      expect(look.id).toBe('one');
      expect(look.eyes).toBe(PRESET_LOOKS.one.eyes);
    }
  });

  it('only ticked members come; a named chubi already out is skipped for the next ticked one', () => {
    for (const key of keys) {
      expect(['chubi', 'chuba']).toContain(lookFor(key, new Set(), ['chubi', 'chuba']).id);
    }
    const first = lookFor(keys[0] ?? '', new Set(), ['chubi', 'chuba']);
    const other = first.id === 'chubi' ? 'chuba' : 'chubi';
    expect(lookFor(keys[1] ?? '', new Set([first.id]), ['chubi', 'chuba']).id).toBe(other);
  });

  it('random draws a look and skips the colour of a named chubi on screen', () => {
    for (const key of keys) {
      const look = lookFor(key, new Set(['chubi', PRESET_LOOKS.chubi.fur]), ['random']);
      expect(look.id.startsWith('random:')).toBe(true);
      expect(look.fur).not.toBe(PRESET_LOOKS.chubi.fur);
    }
  });

  it('an empty band reads as random', () => {
    expect(lookFor(keys[0] ?? '', new Set(), []).id.startsWith('random:')).toBe(true);
  });
});
