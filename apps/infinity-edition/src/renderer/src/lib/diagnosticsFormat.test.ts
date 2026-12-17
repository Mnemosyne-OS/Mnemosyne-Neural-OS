// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The formatting layer of the diagnostics panel.
 *
 * Written because this exact layer produced two wrong readings in a single day:
 * raw bytes shown as `1572864/2449331371 B`, and a fabricated `0 B/s` standing
 * in for a counter Windows never reports. Neither looked wrong on screen, which
 * is what made them survive.
 */
import { describe, it, expect } from 'vitest';
import { loadLevel, LOAD_COLOR, perSecond, totalBytes, primaryGpu } from './diagnosticsFormat';

describe('loadLevel', () => {
  it('escalates at the documented thresholds, boundaries included', () => {
    expect(loadLevel(0)).toBe('ok');
    expect(loadLevel(50)).toBe('ok');    // 50 is not yet a warning
    expect(loadLevel(50.1)).toBe('warn');
    expect(loadLevel(80)).toBe('warn');  // 80 is not yet hot
    expect(loadLevel(80.1)).toBe('hot');
    expect(loadLevel(100)).toBe('hot');
  });

  it('has a colour for every level', () => {
    for (const lvl of ['ok', 'warn', 'hot'] as const) {
      expect(LOAD_COLOR[lvl]).toMatch(/^var\(--/);
    }
  });
});

describe('perSecond', () => {
  it('picks a unit that stays readable across four orders of magnitude', () => {
    expect(perSecond(0)).toBe('0 B/s');
    expect(perSecond(512)).toBe('512 B/s');
    expect(perSecond(1024)).toBe('1 KB/s');
    expect(perSecond(1024 * 1024)).toBe('1.0 MB/s');
    expect(perSecond(12.5 * 1024 * 1024)).toBe('12.5 MB/s');
  });

  it('says "—" for a counter that could not be read, never 0', () => {
    // The whole point: an unreadable counter must not look like an idle disk.
    expect(perSecond(-1)).toBe('—');
    expect(perSecond(NaN)).toBe('—');
    expect(perSecond(Infinity)).toBe('—');
  });

  it('keeps a REAL zero, because an idle link IS a measurement', () => {
    expect(perSecond(0)).not.toBe('—');
  });
});

describe('totalBytes', () => {
  it('scales up to gigabytes', () => {
    expect(totalBytes(0)).toBe('0 B');
    expect(totalBytes(999)).toBe('999 B');
    expect(totalBytes(2048)).toBe('2 KB');
    expect(totalBytes(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(totalBytes(3 * 1024 * 1024 * 1024)).toBe('3.00 GB');
  });

  it('never wears a per-second suffix — it is a total, not a rate', () => {
    // The panel shows machine-wide RATES beside Mnemosyne's own TOTALS; the
    // units are what keeps the reader from comparing the two.
    expect(totalBytes(1024 * 1024)).not.toMatch(/\/s/);
  });

  it('refuses unreadable input the same way', () => {
    expect(totalBytes(-5)).toBe('—');
    expect(totalBytes(NaN)).toBe('—');
  });
});

describe('primaryGpu', () => {
  it('picks the discrete card, not the first one listed', () => {
    // Integrated chips are usually enumerated first and report no VRAM, so
    // taking [0] would chart a flat line through every model load.
    const gpus = [{ vramTotal: undefined }, { vramTotal: 6144 }, { vramTotal: 2048 }];
    expect(primaryGpu(gpus)).toBe(gpus[1]);
  });

  it('falls back to the only entry when nothing reports VRAM', () => {
    const gpus = [{ vramTotal: undefined }];
    expect(primaryGpu(gpus)).toBe(gpus[0]);
  });

  it('returns null rather than throwing on an empty or missing list', () => {
    expect(primaryGpu([])).toBeNull();
    expect(primaryGpu(undefined)).toBeNull();
  });
});
