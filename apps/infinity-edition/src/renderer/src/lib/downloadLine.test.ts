// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { downloadLine } from './downloadLine';

/** Stands in for useI18n's t — returns the en.json shapes verbatim. */
const t = (key: string): string => ({
  'appUpdate.ofTotal': '{done} of {total}',
  'appUpdate.rate': '{rate}/s',
  'theia.elapsed': '{time} elapsed',
}[key] ?? key);

describe('downloadLine', () => {
  it('says how much of how much, how fast, and for how long', () => {
    const line = downloadLine({ bytes: 805_306_368, total: 1_610_612_736, bps: 3_500_000 }, 154_000, t);
    expect(line).toBe('768.0 MB of 1.5 GB · 3.3 MB/s · 3 min elapsed');
  });

  it('omits an unmeasured rate rather than printing zero', () => {
    expect(downloadLine({ bytes: 1_000_000, total: 2_000_000, bps: null }, 8_000, t))
      .toBe('977 KB of 1.9 MB · 8 s elapsed');
  });

  /** Zero over a twenty-second window is normal for chunked writes; rendering
   *  it would tell the user the transfer has stopped when it has not. */
  it('treats a rate of zero the same as an unmeasured one', () => {
    expect(downloadLine({ bytes: 1_000_000, total: 2_000_000, bps: 0 }, 8_000, t))
      .toBe('977 KB of 1.9 MB · 8 s elapsed');
  });

  it('drops the byte pair when there is no total to compare against', () => {
    expect(downloadLine({ bytes: 1_000_000, total: 0, bps: null }, 8_000, t)).toBe('8 s elapsed');
  });

  it('still says something once a clock is running, with no telemetry at all', () => {
    expect(downloadLine(null, 45_000, t)).toBe('45 s elapsed');
  });

  it('says nothing at all when nothing has been measured yet', () => {
    expect(downloadLine(null, null, t)).toBeNull();
    expect(downloadLine({}, 200, t)).toBeNull();
  });
});
