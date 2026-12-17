// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { GuardDetector, type DetectorEvent } from './guardDetector';

const CFG = { thresholdDb: -30, minAboveMs: 400, postMs: 15_000, quietMs: 30_000 };

/** Feeds `ms` of windows at `db`, starting at `from`; returns every event. */
function play(d: GuardDetector, from: number, ms: number, db: number): DetectorEvent[] {
  const out: DetectorEvent[] = [];
  for (let t = from + 50; t <= from + ms; t += 50) out.push(...d.feed({ atMs: t, db }));
  return out;
}

describe('triggers', () => {
  it('the floor never triggers', () => {
    const d = new GuardDetector(CFG);
    expect(play(d, 0, 600_000, -45)).toEqual([]);
  });

  it('a noise shorter than the minimum does not trigger, a long enough one does', () => {
    const d = new GuardDetector(CFG);
    expect(play(d, 0, 350, -10)).toEqual([]);
    play(d, 350, 2000, -45);
    const ev = play(d, 2350, 400, -10);
    expect(ev.map(e => e.kind)).toEqual(['incident-open']);
  });

  it('a long noise gives at most one trigger per second', () => {
    const d = new GuardDetector(CFG);
    const ev = play(d, 0, 5000, -5);
    expect(ev.filter(e => e.kind === 'incident-open' || e.kind === 'trigger').length).toBeLessThanOrEqual(5);
  });
});

describe('one incident, one report', () => {
  it('reports 15 s after the first trigger, then closes after 30 s of quiet', () => {
    const d = new GuardDetector(CFG);
    const open = play(d, 0, 500, -10);
    expect(open[0]?.kind).toBe('incident-open');
    const mid = play(d, 500, 16_000, -45);
    const report = mid.find(e => e.kind === 'incident-report');
    expect(report && report.kind === 'incident-report' && report.triggers.length).toBe(1);
    expect(mid.filter(e => e.kind === 'incident-report')).toHaveLength(1);
    const later = play(d, 16_500, 20_000, -45);
    expect(later.map(e => e.kind)).toEqual(['incident-close']);
    expect(d.open).toBe(false);
  });

  it('noise during an open incident never opens a second one', () => {
    const d = new GuardDetector(CFG);
    play(d, 0, 500, -10);
    play(d, 500, 20_000, -45);
    const again = play(d, 20_500, 500, -10); // 20 s after: still the same incident
    expect(again.some(e => e.kind === 'incident-open')).toBe(false);
  });

  it('flush reports the incident still capturing, once', () => {
    const d = new GuardDetector(CFG);
    play(d, 0, 500, -10);
    expect(d.pending).toBe(true);
    expect(d.flush()?.kind).toBe('incident-report');
    expect(d.flush()).toBeNull();
    expect(play(d, 500, 16_000, -45).some(e => e.kind === 'incident-report')).toBe(false);
  });
});
