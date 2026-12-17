// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The update card's numbers. Its whole job is to be believable, so the test is
 * about the one way it could lie: printing a 0 where nothing was measured.
 */
import { describe, it, expect } from 'vitest';
import { barWidth, formatBytes, formatDuration } from './updateDownloadFormat';

describe('formatBytes', () => {
  it('scales and keeps a fraction only where one means something', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(160 * 1024 * 1024)).toBe('160.0 MB');
    expect(formatBytes(3 * 1024 * 1024 * 1024)).toBe('3.0 GB');
  });

  it('an unmeasured size is a dash, never "0 B"', () => {
    expect(formatBytes(null)).toBe('—');
    expect(formatBytes(undefined)).toBe('—');
    expect(formatBytes(Number.NaN)).toBe('—');
    expect(formatBytes(-1)).toBe('—');
    // A real zero IS a measurement: nothing has arrived yet.
    expect(formatBytes(0)).toBe('0 B');
  });
});

describe('formatDuration', () => {
  it('reads at the scale a human waits on', () => {
    expect(formatDuration(45)).toBe('45 s');
    expect(formatDuration(200)).toBe('3 min');
    expect(formatDuration(3600)).toBe('1 h');
    expect(formatDuration(4800)).toBe('1 h 20 min');
  });

  it('an unknown wait is a dash, never "0 s"', () => {
    expect(formatDuration(null)).toBe('—');
    expect(formatDuration(Number.NaN)).toBe('—');
    expect(formatDuration(-5)).toBe('—');
  });
});

describe('barWidth', () => {
  it('clamps, and gives an unknown percentage no width at all', () => {
    expect(barWidth(42)).toBe(42);
    expect(barWidth(140)).toBe(100);
    expect(barWidth(-3)).toBe(0);
    // null does not draw a 0 %-wide bar by accident: the component swaps in
    // the indeterminate sweep on exactly this case.
    expect(barWidth(null)).toBe(0);
  });
});
