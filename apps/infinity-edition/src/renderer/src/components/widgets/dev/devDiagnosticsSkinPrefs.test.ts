// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, beforeEach } from 'vitest';
import { readMeterSkin, writeMeterSkin } from './devDiagnosticsSkinPrefs';

beforeEach(() => localStorage.clear());

describe('devDiagnosticsSkinPrefs', () => {
  it('defaults to bars on a machine that never touched it — the panel shipped with bars', () => {
    expect(readMeterSkin()).toBe('bars');
  });

  it('round-trips a chosen skin', () => {
    writeMeterSkin('gauge');
    expect(readMeterSkin()).toBe('gauge');
  });

  it('switching back to bars persists too, not just the initial default', () => {
    writeMeterSkin('gauge');
    writeMeterSkin('bars');
    expect(readMeterSkin()).toBe('bars');
  });

  it('reads a corrupted stored value as bars, never a crash', () => {
    localStorage.setItem('mnemo:diagnostics-meter-skin', 'not-a-skin');
    expect(readMeterSkin()).toBe('bars');
  });
});
