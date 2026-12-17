// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cartridgeName — the one rule for what a cartridge is called (doc 159 §6):
 * the orb's router and Whisper's hotwords read the same name.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cartridgeName } from './cartridgeName';

describe('cartridgeName', () => {
  it('the name a human wrote first', () => {
    expect(cartridgeName({ displayName: 'Atlas', name: '@mnemosyne-plugins/mnemo-atlas' }, 'mnemo-atlas')).toBe('Atlas');
    expect(cartridgeName({ displayName: '  Clio  ' }, 'x')).toBe('Clio');
  });

  it('else the last segment of the package name, never its scope', () => {
    expect(cartridgeName({ name: '@mnemosyne-plugins/mnemo-resto' }, 'x')).toBe('mnemo-resto');
    expect(cartridgeName({ displayName: '   ', name: 'plain-name' }, 'x')).toBe('plain-name');
    expect(cartridgeName({ name: 'trailing/' }, 'x')).toBe('trailing/');
  });

  it('a manifest that says nothing usable answers to its id', () => {
    expect(cartridgeName({ displayName: 42, name: 7 }, '@scope/from-id')).toBe('from-id');
    expect(cartridgeName(undefined, 'bare-id')).toBe('bare-id');
  });

  it('stays a leaf the renderer can bundle: no import at all', () => {
    const src = readFileSync(join(__dirname, 'cartridgeName.ts'), 'utf8');
    expect(src).not.toMatch(/^\s*import\s/m);
  });
});
