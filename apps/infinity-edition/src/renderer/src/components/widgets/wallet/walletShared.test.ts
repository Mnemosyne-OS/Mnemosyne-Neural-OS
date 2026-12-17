// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * walletShared.test.ts — the money formatter and the hover behaviour every
 * action row shares. `readLicenseVerdict` (the other export of this module)
 * already has its own dedicated suite in licenseVerdict.test.ts.
 */
import { describe, it, expect } from 'vitest';
import { usd, rowHover, ACTION_ROW } from './walletShared';

describe('usd', () => {
  it('formats micro-USD as a two-decimal dollar string', () => {
    expect(usd(5_000_000)).toBe('$5.00');
    expect(usd(1_500_000)).toBe('$1.50');
  });

  it('handles zero', () => {
    expect(usd(0)).toBe('$0.00');
  });

  it('rounds to cents rather than truncating', () => {
    expect(usd(1_234_567)).toBe('$1.23');
  });
});

describe('rowHover', () => {
  it('swaps the background on enter and restores it on leave, touching nothing else', () => {
    const el = { style: { background: 'var(--bg-surface)' } };
    rowHover.onMouseEnter({ currentTarget: el as unknown as HTMLElement });
    expect(el.style.background).toBe('var(--nav-btn-hover)');
    rowHover.onMouseLeave({ currentTarget: el as unknown as HTMLElement });
    expect(el.style.background).toBe('var(--bg-surface)');
  });

  it('restores to the SAME resting background ACTION_ROW itself declares', () => {
    // If the two ever drift apart, a row would settle on a colour its own
    // base style never used, which reads as a stuck hover.
    const el = { style: { background: 'anything' } };
    rowHover.onMouseLeave({ currentTarget: el as unknown as HTMLElement });
    expect(el.style.background).toBe(ACTION_ROW.background);
  });
});
