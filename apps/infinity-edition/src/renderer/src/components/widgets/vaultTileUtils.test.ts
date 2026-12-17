// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * vaultTileUtils.test.ts — the colour a vault is drawn in, and its alphas.
 *
 * `vaultAccent` is read by the tile, the panel and the distance view: it used
 * to live as two identical copies, and a third was about to be written. The
 * order it resolves in IS the rule — a colour the human picked outranks
 * everything, including the sandbox violet an app vault would otherwise get.
 */
import { describe, it, expect } from 'vitest';
import {
  vaultAccent, withAlpha, manifestAccent, formatBytes,
  APP_SANDBOX_TINT, TYPE_TINT,
} from './vaultTileUtils';

describe('vaultAccent — who decides the colour', () => {
  it('gives a family its palette colour', () => {
    expect(vaultAccent({ type: 'DEV' })).toBe(TYPE_TINT['DEV']);
    expect(vaultAccent({ type: 'CREATIVE' })).toBe(TYPE_TINT['CREATIVE']);
  });

  it('gives an app sandbox the violet every sandbox is created with', () => {
    expect(vaultAccent({ type: 'CUSTOM', appSandbox: { appId: 'x' } })).toBe(APP_SANDBOX_TINT);
  });

  it('lets a human-picked colour win over BOTH — apps included', () => {
    // 🚨 The order that matters: the sandbox violet and the family palette are
    // defaults, and a colour someone chose is never a default.
    expect(vaultAccent({ color: '#7c4dff', type: 'DEV' })).toBe('rgba(124, 77, 255, 1)');
    expect(vaultAccent({ color: '#7c4dff', appSandbox: { appId: 'x' } })).toBe('rgba(124, 77, 255, 1)');
  });

  it('ignores a colour it cannot read rather than painting nothing', () => {
    // Short hex, a css function, an empty string: all fall back to the family.
    for (const color of ['#fff', 'rgba(1,2,3,1)', '', 'red', '#gggggg']) {
      expect(vaultAccent({ color, type: 'DEV' }), color).toBe(TYPE_TINT['DEV']);
    }
  });

  it('falls back to the CUSTOM grey for a family nobody declared', () => {
    expect(vaultAccent({ type: 'NOT_A_FAMILY' })).toBe(TYPE_TINT['CUSTOM']);
    expect(vaultAccent({})).toBe(TYPE_TINT['CUSTOM']);
  });
});

describe('withAlpha', () => {
  it('keeps the channels and swaps the opacity', () => {
    expect(withAlpha('rgba(10, 132, 255, 1)', 0.16)).toBe('rgba(10, 132, 255, 0.16)');
    expect(withAlpha(APP_SANDBOX_TINT, 0.5)).toBe('rgba(139, 92, 246, 0.5)');
  });

  it('reads an accent that carries no alpha at all', () => {
    expect(withAlpha('rgb(10, 132, 255)', 0.25)).toBe('rgba(10, 132, 255, 0.25)');
  });

  it('hands back anything it cannot read, untouched', () => {
    // A badge with no tint is a small loss; a badge painted rgba(NaN…) is an
    // invisible one.
    expect(withAlpha('var(--accent-violet)', 0.16)).toBe('var(--accent-violet)');
    expect(withAlpha('', 0.16)).toBe('');
  });

  it("survives the palette own padded spacing", () => {
    // TYPE_TINT is written with padded numbers for alignment.
    expect(withAlpha(TYPE_TINT['SOCIAL'] ?? '', 0.2)).toBe('rgba(52, 199, 089, 0.2)');
  });
});

describe('manifestAccent', () => {
  it('takes a six-digit hex and nothing else', () => {
    expect(manifestAccent('#FF0000')).toBe('rgba(255, 0, 0, 1)');
    expect(manifestAccent('#fff')).toBeNull();
    expect(manifestAccent(undefined)).toBeNull();
  });
});

describe('formatBytes', () => {
  it('renders an absence as an absence, not as 0 bytes', () => {
    expect(formatBytes(undefined)).toBe('—');
    expect(formatBytes(0)).toBe('—');
  });

  it('steps through the units', () => {
    expect(formatBytes(2048)).toBe('2K');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5M');
    expect(formatBytes(3 * 1024 ** 3)).toBe('3.0G');
  });
});
