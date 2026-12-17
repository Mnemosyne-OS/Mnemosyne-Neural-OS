// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * appProcessLabel — the naming rules, and the dash that is not a zero.
 *
 * @module lib/appProcessLabel.test
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describeProcess, formatProcessCost } from './appProcessLabel';
import en from '../i18n/locales/en.json';

const mb = (b: number) => `${Math.round(b / 1048576)} MB`;

describe('naming a process', () => {
  it('calls display 0 the MAIN window, never "window 0"', () => {
    // Nobody counts their windows from zero, and "window 1" would collide with
    // the desktop chips, which are numbered from one on a different axis.
    expect(describeProcess({ role: 'window', displays: [0] }))
      .toEqual({ key: 'devDiagnostics.proc.windowMain' });
  });

  it('names another window by its screen', () => {
    expect(describeProcess({ role: 'window', displays: [2] }))
      .toEqual({ key: 'devDiagnostics.proc.windowScreen', params: { n: 2 } });
  });

  it('names every window when they share one renderer process', () => {
    // The cost really is shared — billing it to the first would be a guess.
    expect(describeProcess({ role: 'window', displays: [0, 1] }))
      .toEqual({ key: 'devDiagnostics.proc.windowShared', params: { list: '0, 1' } });
  });

  it('falls back to the window title when there is no display index', () => {
    expect(describeProcess({ role: 'window', otherWindows: ['Capture'] }))
      .toEqual({ key: 'devDiagnostics.proc.windowNamed', params: { name: 'Capture' } });
  });

  it('counts them when several unnamed windows share a process', () => {
    expect(describeProcess({ role: 'window', otherWindows: ['a', 'b'] }))
      .toEqual({ key: 'devDiagnostics.proc.windowSharedNamed', params: { n: 2 } });
  });

  it('shows a Chromium service under its own name', () => {
    // "Network Service" is Chromium's proper noun: translating it would leave
    // the user unable to search for what they are looking at.
    expect(describeProcess({ role: 'utility', service: 'Network Service' }))
      .toEqual({ key: 'devDiagnostics.proc.named', params: { name: 'Network Service' } });
  });

  it('has a name for a service that did not give one', () => {
    expect(describeProcess({ role: 'utility' })).toEqual({ key: 'devDiagnostics.proc.utility' });
    expect(describeProcess({ role: 'other' })).toEqual({ key: 'devDiagnostics.proc.other' });
  });

  it('names the main process and the GPU', () => {
    expect(describeProcess({ role: 'main' }).key).toBe('devDiagnostics.proc.main');
    expect(describeProcess({ role: 'gpu' }).key).toBe('devDiagnostics.proc.gpu');
  });
});

describe('every key it can produce exists', () => {
  it('resolves in the shipped locale', () => {
    // A label built from a key nothing defines renders as the key itself —
    // `devDiagnostics.proc.windowShared` in the middle of the panel.
    const rows = [
      { role: 'main' as const }, { role: 'gpu' as const },
      { role: 'window' as const, displays: [0] },
      { role: 'window' as const, displays: [1] },
      { role: 'window' as const, displays: [0, 1] },
      { role: 'window' as const, otherWindows: ['x'] },
      { role: 'window' as const, otherWindows: ['x', 'y'] },
      { role: 'window' as const },
      { role: 'utility' as const, service: 's' },
      { role: 'utility' as const }, { role: 'other' as const },
    ];
    const dict = en as unknown as Record<string, Record<string, unknown>>;
    for (const row of rows) {
      const leaf = describeProcess(row).key.split('.').slice(1);
      const value = leaf.reduce<unknown>(
        (acc, k) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[k] : undefined),
        dict.devDiagnostics,
      );
      expect(typeof value, describeProcess(row).key).toBe('string');
    }
  });
});

describe('what was not measured renders as a dash', () => {
  it('dashes the CPU of a process seen for the first time', () => {
    // Chromium's first CPU reading is 0 by construction; the collector turns
    // that into null, and this must not turn it back into a number.
    expect(formatProcessCost({ cpuPercent: null, memBytes: 1048576 }, mb)).toBe('— · 1 MB');
  });

  it('dashes an unreadable memory without dashing the CPU beside it', () => {
    expect(formatProcessCost({ cpuPercent: 3.5, memBytes: null }, mb)).toBe('3.5 % · —');
  });

  it('keeps a real zero, which IS a measurement', () => {
    expect(formatProcessCost({ cpuPercent: 0, memBytes: 0 }, mb)).toBe('0 % · 0 MB');
  });
});

describe('the panel is wired to this module', () => {
  // The panel spans its shell and the cards it renders: read both.
  const src = ['DevDiagnosticsContent.tsx', 'DevDiagnosticsCards.tsx']
    .map((file) => readFileSync(resolve(__dirname, '../components/widgets/dev', file), 'utf8'))
    .join('\n');

  it('writes ≥ on a sum that is missing a term', () => {
    // A sum with a row left out is a floor. Printed bare it claims a total.
    expect(src).toContain("metrics.appProcesses.partial ? '≥ ' : ''");
  });

  it('goes through the label and cost helpers rather than formatting inline', () => {
    expect(src).toContain('describeProcess(row)');
    expect(src).toContain('formatProcessCost(row, totalBytes)');
  });
});
