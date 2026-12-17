// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * brainCues.test.ts — a swing that never jumps, a flash that settles, and a
 * plan that only acts on what was declared and served.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  TURN_S, PULSE_S, PULSE_PEAK, ACT_MAX, MAX_COMET_WINDOWS, OPEN_VOLLEY_COMETS,
  MAX_SOURCE_COMETS, MAX_IMAGE_COMETS,
  turnTarget, startTurn, turnFrame, pulseLight, livePulses, withLight, planOpenCue, planMemoryCue, stillLight,
  createOrientReader, ORIENT_READ_MS, ORIENT_GIVE_UP_MS,
} from './brainCues';
import { tourView } from '@mnemosyne_os/avatar/brainBackdropModel';
import { ENGINE_COUNT, REGION_VIEWS } from '@mnemosyne_os/avatar/brainCloud';

const TAU = Math.PI * 2;
const VISION = 1;
/** Two rotations are the same picture when they are whole turns apart. */
const sameAngle = (a: number, b: number) => {
  const d = ((a - b) % TAU + TAU) % TAU;
  return Math.min(d, TAU - d) < 1e-9;
};

describe('turnTarget', () => {
  it('lands on the region, already lit, held, its rotation the tour\'s at that stop', () => {
    for (let region = 0; region < ENGINE_COUNT; region++) {
      const target = turnTarget(tourView(3).ry, region);
      const v = tourView(target.toTour);
      expect(v.act[region]).toBeCloseTo(1, 6);
      expect(v.rx).toBeCloseTo(REGION_VIEWS[region]!.rx, 9);
      expect(sameAngle(target.toRy, v.ry)).toBe(true);
    }
  });

  it('takes the shortest way from any rotation: never more than half a turn, never a clock below zero', () => {
    for (let fromRy = 3; fromRy > -40; fromRy -= 0.37) {
      for (let region = 0; region < ENGINE_COUNT; region++) {
        const target = turnTarget(fromRy, region);
        expect(Math.abs(target.toRy - fromRy)).toBeLessThanOrEqual(Math.PI + 1e-9);
        expect(target.toTour).toBeGreaterThanOrEqual(0);
      }
    }
  });

  // 🪤 The first version clamped the lap: after a swing that landed on the
  // first lap, the next one could take the long way (304°, verifier, 2026-10-23).
  it('a chain of swings, each taken from where the last one landed, keeps the short way', () => {
    let chains = 0;
    const walk = (tour: number, depth: number): void => {
      if (depth === 0) return;
      for (let r = 0; r < ENGINE_COUNT; r++) {
        const from = tourView(tour);
        const target = turnTarget(from.ry, r);
        expect(Math.abs(target.toRy - from.ry)).toBeLessThanOrEqual(Math.PI + 1e-9);
        expect(target.toTour).toBeGreaterThanOrEqual(0);
        chains++;
        walk(target.toTour, depth - 1);
      }
    };
    walk(0, 4);
    expect(chains).toBe(5 + 25 + 125 + 625);
  });
});

describe('turnFrame', () => {
  const from = tourView(7.3); // mid-turn of the tour, a region half lit
  const turn = startTurn(from, VISION, 100);

  it('starts on the picture it was given: no jump', () => {
    const { view, done } = turnFrame(turn, 100);
    expect(view.ry).toBeCloseTo(from.ry, 9);
    expect(view.rx).toBeCloseTo(from.rx, 9);
    expect(view.act).toEqual(from.act.map(a => expect.closeTo(a, 9)));
    expect(done).toBe(false);
  });

  it('ends exactly on the tour at its stop, so the tour takes over without a jump', () => {
    const { view, done } = turnFrame(turn, 100 + TURN_S);
    const handed = tourView(turn.toTour);
    expect(done).toBe(true);
    expect(view.ry).toBeCloseTo(handed.ry, 9);
    expect(view.rx).toBeCloseTo(handed.rx, 9);
    expect(view.cam).toBeCloseTo(handed.cam, 9);
    expect(view.act[VISION]).toBeCloseTo(1, 6);
    // And one frame of tour later, still the same region, still lit.
    const next = tourView(turn.toTour + 1 / 60);
    expect(Math.abs(next.ry - view.ry)).toBeLessThan(1e-3);
    expect(next.act[VISION]).toBeCloseTo(1, 6);
  });

  it('a stop the short way finds behind the first lap: the same picture as the tour\'s, whole turns apart', () => {
    // From the start of the tour, the agents region is a short swing BACK.
    const early = startTurn(tourView(0.5), 4, 0);
    const end = turnFrame(early, TURN_S).view;
    expect(Math.abs(end.ry - tourView(0.5).ry)).toBeLessThanOrEqual(Math.PI);
    expect(sameAngle(end.ry, tourView(early.toTour).ry)).toBe(true);
    expect(end.rx).toBeCloseTo(tourView(early.toTour).rx, 9);
  });

  it('moves the whole way in between, without overshooting', () => {
    const to = turn.toRy;
    let prev = from.ry;
    for (let k = 1; k <= 30; k++) {
      const ry = turnFrame(turn, 100 + (k / 30) * TURN_S).view.ry;
      expect(Math.sign(ry - prev) === 0 || Math.sign(ry - prev) === Math.sign(to - from.ry)).toBe(true);
      prev = ry;
    }
  });
});

describe('pulses', () => {
  it('rise quickly, peak, then settle to nothing', () => {
    const p = [{ region: 2, start: 10 }];
    expect(pulseLight(p, 10)[2]).toBe(0);
    expect(pulseLight(p, 10.12)[2]).toBeCloseTo(PULSE_PEAK, 6);
    expect(pulseLight(p, 10 + PULSE_S / 2)[2]).toBeGreaterThan(0);
    expect(pulseLight(p, 10 + PULSE_S)[2]).toBe(0);
    expect(pulseLight(p, 9)[2]).toBe(0);
  });

  it('light only their own region', () => {
    const light = pulseLight([{ region: 3, start: 0 }], 0.1);
    expect(light.filter((v, i) => i !== 3 && v !== 0)).toEqual([]);
  });

  it('are forgotten once over', () => {
    expect(livePulses([{ region: 0, start: 0 }, { region: 1, start: 1 }], PULSE_S + 0.5)).toEqual([{ region: 1, start: 1 }]);
  });

  it('add to the tour, capped', () => {
    const v = { ry: 0, rx: 0, cam: 5, act: [1, 0, 0, 0, 0] };
    expect(withLight(v, [5, 0.2, 0, 0, 0]).act).toEqual([ACT_MAX, 0.2, 0, 0, 0]);
  });
});

describe('planOpenCue', () => {
  it('one window with an engine: swing to it, flash it, send comets to that window', () => {
    expect(planOpenCue([{ id: 'explorer' }])).toEqual({
      turnTo: VISION, pulse: [VISION], volleys: [{ region: VISION, target: 'explorer', count: OPEN_VOLLEY_COMETS }],
    });
  });

  it('a window without a declared engine does nothing at all', () => {
    expect(planOpenCue([{ id: 'settings' }])).toEqual({ turnTo: null, pulse: [], volleys: [] });
    expect(planOpenCue([])).toEqual({ turnTo: null, pulse: [], volleys: [] });
  });

  it('one app with several windows is one swing', () => {
    const plan = planOpenCue([
      { id: 'plugin-a-1', pluginId: '@mnemosyne-plugins/lab-3d' },
      { id: 'plugin-a-2', pluginId: '@mnemosyne-plugins/lab-3d' },
    ]);
    expect(plan.turnTo).toBe(VISION);
    expect(plan.volleys).toHaveLength(2);
  });

  it('several apps at once: no swing (which one?), each region flashes', () => {
    const plan = planOpenCue([{ id: 'notes' }, { id: 'explorer' }, { id: 'settings' }]);
    expect(plan.turnTo).toBeNull();
    expect(plan.pulse).toEqual([0, VISION]);
  });

  it('caps the windows that get comets', () => {
    const many = ['notes', 'todo', 'agenda', 'explorer', 'recorder'].map(id => ({ id }));
    expect(planOpenCue(many).volleys).toHaveLength(MAX_COMET_WINDOWS);
  });
});

describe('planMemoryCue', () => {
  it('one comet per source served, from memory, and one per image, from vision', () => {
    expect(planMemoryCue({ widgetId: 'chat', memory: 5, images: 2 })).toEqual({
      turnTo: null,
      pulse: [0, VISION],
      volleys: [{ region: 0, target: 'chat', count: 5 }, { region: VISION, target: 'chat', count: 2 }],
    });
  });

  it('nothing served is nothing sent', () => {
    expect(planMemoryCue({ widgetId: 'chat', memory: 0, images: 0 }).volleys).toEqual([]);
    expect(planMemoryCue({ widgetId: '', memory: 3, images: 0 }).volleys).toEqual([]);
    expect(planMemoryCue({ widgetId: 'chat', memory: Number.NaN, images: -2 }).volleys).toEqual([]);
  });

  it('caps the comets of one answer, and never swings', () => {
    const plan = planMemoryCue({ widgetId: 'chat', memory: 40, images: 40 });
    expect(plan.volleys.map(v => v.count)).toEqual([MAX_SOURCE_COMETS, MAX_IMAGE_COMETS]);
    expect(plan.turnTo).toBeNull();
  });
});

describe('stillLight', () => {
  it('lights the cued regions fully on the still picture, nothing else', () => {
    expect(stillLight([VISION, 9, -1])).toEqual([0, 1, 0, 0, 0]);
  });
});

describe('at rest: the held light and the wave', () => {
  it('a held region rises, holds, fades to nothing, and is then forgotten', async () => {
    const { holdLight, liveHolds } = await import('./brainCues');
    const h = [{ region: 2, start: 10, hold: 3 }];
    expect(holdLight(h, 10)[2]).toBe(0);
    expect(holdLight(h, 12)[2]).toBe(1);
    expect(holdLight(h, 30)[2]).toBe(0);
    expect(liveHolds(h, 30)).toEqual([]);
    expect(liveHolds(h, 12)).toHaveLength(1);
  });

  it('the click wave lights every region once, one after the other', async () => {
    const { waveHolds, WAVE_STEP_S } = await import('./brainCues');
    const w = waveHolds(5);
    expect(w.map(h => h.region)).toEqual([0, 1, 2, 3, 4]);
    expect(w[1]!.start - w[0]!.start).toBeCloseTo(WAVE_STEP_S, 9);
  });
});

describe('the reader of a window that arrived (doc 180 §47)', () => {
  const at = (x: number, y: number) => ({ x, y });
  // 120 ms and 1.5 s, the doc says (§47), written here as numbers: read off the constants, the tests would follow them.
  const READ = 120, GIVE_UP = 1500;
  it('its delays are the doc’s', () => { expect(ORIENT_READ_MS).toBe(READ); expect(ORIENT_GIVE_UP_MS).toBe(GIVE_UP); });

  it('reads it once laid out, 120 ms after it arrived, never before', () => {
    const r = createOrientReader();
    const place = vi.fn(() => at(0.6, 0.1));
    r.arrived('w1', 1000);
    expect(r.step(1000 + READ - 1, place)).toBeNull();
    expect(place).not.toHaveBeenCalled();
    expect(r.step(1000 + READ, place)).toEqual({ x: 0.6, y: 0.1, at: 1000 });
    expect(place).toHaveBeenCalledWith('w1');
  });

  it('one layout read per arrival: once read, never again; the read stays, the same thing for the face', () => {
    const r = createOrientReader();
    const place = vi.fn(() => at(-0.4, 0));
    r.arrived('w1', 0);
    for (let now = 0; now < 3000; now += 16) r.step(now, place);
    expect(place).toHaveBeenCalledTimes(1);
    expect(r.step(5000, place)).toEqual({ x: -0.4, y: 0, at: 0 });
  });

  it('a window never found is looked for each frame, then let go after 1.5 s: no read every frame for ever', () => {
    const r = createOrientReader();
    const place = vi.fn(() => null);
    r.arrived('gone', 0);
    for (let now = 0; now <= GIVE_UP + 16; now += 16) r.step(now, place);
    const tried = place.mock.calls.length;
    expect(tried).toBeGreaterThan(80);
    expect(tried).toBeLessThan(95);
    for (let now = GIVE_UP + 32; now < 10_000; now += 16) r.step(now, place);
    expect(place).toHaveBeenCalledTimes(tried);
    expect(r.step(10_000, place)).toBeNull();
  });

  it('a window found late (laid out after a few frames) is read then, with its arrival as its identity', () => {
    const r = createOrientReader();
    let laidOut = false;
    const place = vi.fn(() => (laidOut ? at(0.2, -0.3) : null));
    r.arrived('slow', 100);
    for (let now = 100; now < 400; now += 16) r.step(now, place);
    laidOut = true;
    expect(r.step(420, place)).toEqual({ x: 0.2, y: -0.3, at: 100 });
  });

  it('a newer window replaces one still unread', () => {
    const r = createOrientReader();
    r.arrived('a', 0);
    r.arrived('b', 50);
    const place = vi.fn((id: string) => (id === 'b' ? at(0.5, 0) : at(-0.5, 0)));
    expect(r.step(50 + READ, place)).toEqual({ x: 0.5, y: 0, at: 50 });
    expect(place).toHaveBeenCalledTimes(1);
  });

  it('a window that arrived while the board was not drawing (reduced motion, hidden) is let go unread when it comes back', () => {
    const r = createOrientReader();
    const place = vi.fn(() => at(0.8, 0));
    r.arrived('agenda', 1000);
    // No frame for two minutes; then the loop resumes, and the window is there to be found.
    expect(r.step(121_000, place)).toBeNull();
    expect(place).not.toHaveBeenCalled();
  });
});
