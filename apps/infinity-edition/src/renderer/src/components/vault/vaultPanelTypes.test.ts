// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * vaultPanelTypes.test.ts — the two predicates every host reads through.
 *
 * `isProvisional` and `displayedProtection` are exercised indirectly by
 * VaultPanel.test.tsx (which renders the whole panel and checks screen text),
 * but neither has a test that pins its edge cases directly: the moment BOTH
 * origins are present at once, a stored value the engine no longer emits
 * (OPEN), and a manifest with neither field. A drift here would still pass
 * every VaultPanel test that only exercises the common cases.
 */
import { describe, it, expect } from 'vitest';
import { isLexicalOnly, isProvisional, displayedProtection, PROTECTION_LEVELS, descendantsOf } from './vaultPanelTypes';

describe('descendantsOf (audit VLT-05, 2026-11-14)', () => {
  const v = (id: string, displayName: string) => ({ id, displayName });
  const tree = [
    { manifest: v('dev', 'Dev'), children: [
      { manifest: v('api', 'API'), children: [{ manifest: v('api-old', 'Old API'), children: [] }] },
      { manifest: v('web', 'Web'), children: [] },
    ] },
    { manifest: v('notes', 'Notes'), children: [] },
  ];

  it('names every vault under the one deleted, nested ones included, depth first', () => {
    expect(descendantsOf(tree, 'dev')).toEqual([
      { id: 'api', name: 'API' }, { id: 'api-old', name: 'Old API' }, { id: 'web', name: 'Web' },
    ]);
  });

  it('finds a vault deep in the tree, and names its own children only', () => {
    expect(descendantsOf(tree, 'api')).toEqual([{ id: 'api-old', name: 'Old API' }]);
  });

  it('is empty for a leaf and for a vault the tree does not hold', () => {
    expect(descendantsOf(tree, 'notes')).toEqual([]);
    expect(descendantsOf(tree, 'gone')).toEqual([]);
  });

  it('uses the host\'s label, the name the person sees', () => {
    expect(descendantsOf(tree, 'dev', m => m.displayName.toUpperCase()).map(d => d.name)).toEqual(['API', 'OLD API', 'WEB']);
  });
});

describe('isProvisional', () => {
  it('a demo vault is walled, a hand-edited empty marker is not (doc 149 §21)', () => {
    expect(isProvisional({ demo: { createdAt: '2026-11-25T10:00:00.000Z', createdBy: 'agent' } })).toBe(true);
    expect(isProvisional({ demo: {} })).toBe(false);
  });

  it('is false when neither origin field is present', () => {
    expect(isProvisional({})).toBe(false);
  });

  it('an app sandbox with no unlock timestamp is walled', () => {
    expect(isProvisional({ appSandbox: {} })).toBe(true);
  });

  it('an app sandbox with an unlock timestamp is not walled', () => {
    expect(isProvisional({ appSandbox: { permanenceUnlockedAt: '2026-08-13T10:00:00.000Z' } })).toBe(false);
  });

  it('a human scratch vault with no promotion is walled', () => {
    expect(isProvisional({ provisional: {} })).toBe(true);
  });

  it('a human scratch vault that was promoted is not walled', () => {
    expect(isProvisional({
      provisional: { promotedAt: '2026-08-14T10:00:00.000Z' },
    })).toBe(false);
  });

  it('both origins present and both still open: walled — one open wall is enough', () => {
    expect(isProvisional({
      appSandbox: {},
      provisional: {},
    })).toBe(true);
  });

  it('both origins present but only one closed: still walled — closing one wall is not enough', () => {
    expect(isProvisional({
      appSandbox: { permanenceUnlockedAt: '2026-08-13T10:00:00.000Z' },
      provisional: {},
    })).toBe(true);
  });

  it('both origins present and both closed: not walled', () => {
    expect(isProvisional({
      appSandbox: { permanenceUnlockedAt: '2026-08-13T10:00:00.000Z' },
      provisional: { promotedAt: '2026-08-14T10:00:00.000Z' },
    })).toBe(false);
  });
});

describe('displayedProtection', () => {
  it('shows a stored MAXIMUM as MAXIMUM', () => {
    expect(displayedProtection('MAXIMUM')).toBe('MAXIMUM');
  });

  it('shows a stored NORMAL as NORMAL', () => {
    expect(displayedProtection('NORMAL')).toBe('NORMAL');
  });

  it('shows an undefined value as NORMAL rather than crashing the selector', () => {
    expect(displayedProtection(undefined)).toBe('NORMAL');
  });

  it('folds the retired OPEN level into NORMAL — the engine never reads it', () => {
    expect(displayedProtection('OPEN')).toBe('NORMAL');
  });

  it('folds any other unrecognised value into NORMAL rather than losing the selection', () => {
    expect(displayedProtection('something-a-future-version-wrote')).toBe('NORMAL');
  });

  it('is case-sensitive — a lowercase "maximum" is not the protected level', () => {
    // The engine's own gate tests `=== 'MAXIMUM'`; a case-insensitive display
    // would show a protection the engine does not actually enforce.
    expect(displayedProtection('maximum')).toBe('NORMAL');
  });
});

describe('PROTECTION_LEVELS', () => {
  it('offers exactly NORMAL and MAXIMUM — OPEN was retired as a dead choice', () => {
    expect(PROTECTION_LEVELS).toEqual(['NORMAL', 'MAXIMUM']);
  });
});

describe('isLexicalOnly', () => {
  it('is true for exactly `true` — the engine\'s own test', () => {
    expect(isLexicalOnly({ lexicalOnly: true })).toBe(true);
  });

  it('absent, false, or a hand-written string read as the hybrid vault the engine treats them as', () => {
    expect(isLexicalOnly({})).toBe(false);
    expect(isLexicalOnly({ lexicalOnly: false })).toBe(false);
    expect(isLexicalOnly({ lexicalOnly: 'true' })).toBe(false);
    expect(isLexicalOnly({ lexicalOnly: 1 })).toBe(false);
  });
});
