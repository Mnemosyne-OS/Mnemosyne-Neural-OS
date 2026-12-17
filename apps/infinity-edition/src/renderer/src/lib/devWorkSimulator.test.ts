// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  startSimulation, stopSimulation, isSimulating, onDevWork, DEFAULT_SIMULATION, setSimulationHeld,
} from './devWorkSimulator';
import type { WorkTask } from '../components/shell/shellWorkModel';

let seen: WorkTask[][] = [];
let stop: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  seen = [];
  stop = onDevWork(tasks => { seen.push(tasks); });
});
afterEach(() => {
  stopSimulation();
  stop();
  vi.useRealTimers();
});

describe('devWorkSimulator', () => {
  it('emits a first snapshot immediately, with the census asked for', () => {
    startSimulation({ files: 4000 });

    expect(seen).toHaveLength(1);
    const wave = seen[0]!.find(t => t.kind === 'ingest')!;
    expect(wave.total).toBe(4000);
    expect(wave.done).toBe(0);
  });

  /**
   * 🚨 The rule that makes this admissible at all. This card's claim is that
   * its numbers were measured by the thing reporting them; a simulated row that
   * looked identical would put an invented census and an invented remaining
   * time in the one place built to be trusted about exactly that.
   */
  it('flags every row it produces', () => {
    startSimulation({ files: 100, withIndexPass: true });

    expect(seen[0]!.length).toBeGreaterThan(1);
    for (const task of seen[0]!) expect(task.simulated).toBe(true);
  });

  it('carries a remaining time derived from the pace it was given', () => {
    startSimulation({ files: 1000, secondsPerFile: 0.6 });

    const wave = seen[0]!.find(t => t.kind === 'ingest')!;
    expect(wave.etaSeconds).toBe(600);
  });

  it('includes a row with no census, so the total reads as a floor', () => {
    startSimulation({ files: 100, withIndexPass: true });

    const index = seen[0]!.find(t => t.kind === 'imageIndex')!;
    expect(index.total).toBeNull();
    expect(index.etaSeconds).toBeNull();
  });

  it('leaves the index row out when it was not asked for', () => {
    startSimulation({ files: 100, withIndexPass: false });

    expect(seen[0]!.every(t => t.kind === 'ingest')).toBe(true);
  });

  it('advances, and the remaining time comes down with it', () => {
    startSimulation({ files: 1000, secondsPerFile: 0.6 });
    const first = seen[0]!.find(t => t.kind === 'ingest')!;

    vi.advanceTimersByTime(1500);

    const later = seen.at(-1)!.find(t => t.kind === 'ingest')!;
    expect(later.done).toBeGreaterThan(first.done!);
    expect(later.etaSeconds!).toBeLessThan(first.etaSeconds!);
  });

  it('stops itself at the end and clears its rows', () => {
    startSimulation({ files: 10 });

    vi.advanceTimersByTime(60_000);

    expect(isSimulating()).toBe(false);
    // A simulation that outlives its own end would leave invented rows behind.
    expect(seen.at(-1)).toEqual([]);
  });

  it('clears its rows when stopped by hand', () => {
    startSimulation({ files: 4000 });
    expect(isSimulating()).toBe(true);

    stopSimulation();

    expect(isSimulating()).toBe(false);
    expect(seen.at(-1)).toEqual([]);
  });

  it('restarting replaces the run instead of stacking a second interval', () => {
    startSimulation({ files: 1000 });
    startSimulation({ files: 50 });

    const wave = seen.at(-1)!.find(t => t.kind === 'ingest')!;
    expect(wave.total).toBe(50);
    expect(wave.done).toBe(0);
  });

  it('has a default worth looking at', () => {
    // Enough rows and enough minutes that the card has something to show.
    expect(DEFAULT_SIMULATION.files).toBeGreaterThanOrEqual(1000);
    expect(DEFAULT_SIMULATION.files * DEFAULT_SIMULATION.secondsPerFile).toBeGreaterThan(600);
  });
});

// [INGEST-HOLD] Tony, 2026-10-04: "I already have the vectorisation simulator,
// improve it with the pause". The pretend wave waits while the pause is on, as
// the real line does, and resumes where it stopped.
describe('devWorkSimulator — the pause', () => {
  afterEach(() => setSimulationHeld(false));

  it('stops advancing while held, redraws at once, and resumes from where it stopped', () => {
    startSimulation({ files: 200 });
    vi.advanceTimersByTime(1000);
    const before = seen.at(-1)!.find(t => t.kind === 'ingest')!.done;
    expect(before).toBeGreaterThan(0);

    const emitted = seen.length;
    setSimulationHeld(true);
    expect(seen.length).toBe(emitted + 1);
    vi.advanceTimersByTime(5000);
    expect(seen.at(-1)!.find(t => t.kind === 'ingest')!.done).toBe(before);

    setSimulationHeld(false);
    vi.advanceTimersByTime(1000);
    expect(seen.at(-1)!.find(t => t.kind === 'ingest')!.done).toBeGreaterThan(before!);
  });
});
