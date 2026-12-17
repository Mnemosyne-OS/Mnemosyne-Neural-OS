// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  FOCUS_TRIP_BEAT_FRAMES, FOCUS_TRIP_WAIT_MS, queueFocusTrip, stepFocusTrip,
  type FocusTrip, type FocusTripAsk,
} from './canvasPan';

// Field 2026-11-24: on a far board, an icon of the dock opened its window small
// and the camera did not come. A window opened for the first time is a lazy
// chunk (the board draws a loader with no `data-widget-id`), and the trip that
// looked two frames later found nothing to measure and was dropped.

const FAR = { x: 120, y: -40, zoom: 0.22 };
const FRAME_MS = 16;

/**
 * The canvas's loop, without the canvas: one waiting trip, stepped once per
 * frame, exactly as SpatialCanvas.askFocusTrip does it. `drawnFrom` is the
 * frame at which the window's box exists; `viewAt` lets a frame see another view.
 */
function fly(
  first: FocusTrip | null,
  opts: { drawnFrom: number; frames: number; viewAt?: (frame: number) => typeof FAR; canMoveAt?: (frame: number) => boolean },
): { went: Array<{ frame: number; trip: FocusTrip }>; dropped: number | null } {
  let trip = first;
  const went: Array<{ frame: number; trip: FocusTrip }> = [];
  let dropped: number | null = null;
  for (let frame = 1; frame <= opts.frames && trip; frame++) {
    const step = stepFocusTrip(trip, {
      now: trip.askedAt + frame * FRAME_MS,
      view: opts.viewAt?.(frame) ?? FAR,
      canMove: opts.canMoveAt?.(frame) ?? true,
      drawn: frame >= opts.drawnFrom,
    });
    if (step === 'wait') { trip = { ...trip, frames: trip.frames + 1 }; continue; }
    if (step === 'go') went.push({ frame, trip });
    else dropped = frame;
    trip = null;
  }
  return { went, dropped };
}

const ask = (a: FocusTripAsk, pending: FocusTrip | null = null, now = 1000, view = FAR) => queueFocusTrip(pending, a, now, view);

describe('the trip to a window that was asked for', () => {
  it('waits for a window whose chunk is still loading, then leaves once, on the frame it is drawn', () => {
    const run = fly(ask({ id: 'notes', wake: true }), { drawnFrom: 40, frames: 200 });
    expect(run.went.map(g => g.frame)).toEqual([40]);
    expect(run.dropped).toBeNull();
  });

  it('keeps the two-frame beat for a window already drawn: the commit, then the paint', () => {
    const run = fly(ask({ id: 'notes' }), { drawnFrom: 0, frames: 10 });
    expect(run.went.map(g => g.frame)).toEqual([FOCUS_TRIP_BEAT_FRAMES]);
  });

  it('gives up on a window that is never drawn, at the wait bound and not before', () => {
    const frames = Math.ceil(FOCUS_TRIP_WAIT_MS / FRAME_MS) + 5;
    const run = fly(ask({ id: 'ghost' }), { drawnFrom: Infinity, frames });
    expect(run.went).toEqual([]);
    expect(run.dropped).toBe(Math.ceil(FOCUS_TRIP_WAIT_MS / FRAME_MS));
  });

  it('does not leave when the person moved the view while it waited', () => {
    const moved = { ...FAR, x: FAR.x + 300 };
    const run = fly(ask({ id: 'notes', wake: true }), { drawnFrom: 40, frames: 200, viewAt: f => (f >= 20 ? moved : FAR) });
    expect(run.went).toEqual([]);
    expect(run.dropped).toBe(20);
  });

  it('does not leave when the zoom changed while it waited', () => {
    const run = fly(ask({ id: 'notes' }), { drawnFrom: 40, frames: 200, viewAt: f => (f >= 5 ? { ...FAR, zoom: 0.5 } : FAR) });
    expect(run.went).toEqual([]);
    expect(run.dropped).toBe(5);
  });

  it('a view that only moved by a float is the same view', () => {
    const run = fly(ask({ id: 'notes' }), { drawnFrom: 10, frames: 50, viewAt: () => ({ x: FAR.x + 0.4, y: FAR.y - 0.4, zoom: FAR.zoom + 0.0004 }) });
    expect(run.went.map(g => g.frame)).toEqual([10]);
  });

  it('does not leave on a canvas that cannot move any more (locked, or a window in full screen)', () => {
    const run = fly(ask({ id: 'notes' }), { drawnFrom: 0, frames: 10, canMoveAt: f => f < 2 });
    expect(run.went).toEqual([]);
    expect(run.dropped).toBe(2);
  });
});

describe('several requests in the same beat', () => {
  it('two requests for the same window are one trip, awake if either asked awake', () => {
    // The open path asks awake; the « one window appeared » cue asks too.
    const fromOpen = ask({ id: 'agenda', wake: true });
    const merged = ask({ id: 'agenda' }, fromOpen, 1008);
    const run = fly(merged, { drawnFrom: 0, frames: 10 });
    expect(run.went.map(g => g.trip.wake)).toEqual([true]);
  });

  it('keeps awake and beside-the-orb whichever request came first', () => {
    const plainFirst = ask({ id: 'agenda' });
    const merged = ask({ id: 'agenda', wake: true, besideOrb: true }, plainFirst, 1008);
    expect(merged).toMatchObject({ id: 'agenda', wake: true, besideOrb: true });
  });

  it('a merged request keeps the time, the view and the beat of the first one', () => {
    const first = { ...(ask({ id: 'agenda' }) as FocusTrip), frames: 1 };
    const merged = ask({ id: 'agenda', wake: true }, first, 5000, { x: 0, y: 0, zoom: 1 }) as FocusTrip;
    expect(merged.askedAt).toBe(1000);
    expect(merged.view).toEqual(FAR);
    expect(merged.frames).toBe(1);
  });

  it('a request for another window replaces the one waiting', () => {
    const waiting = { ...(ask({ id: 'notes', wake: true, besideOrb: true }) as FocusTrip), frames: 30 };
    const next = ask({ id: 'agenda' }, waiting, 2000) as FocusTrip;
    expect(next).toMatchObject({ id: 'agenda', wake: false, besideOrb: false, askedAt: 2000, frames: 0 });
    const run = fly(next, { drawnFrom: 0, frames: 10 });
    expect(run.went.map(g => g.trip.id)).toEqual(['agenda']);
  });

  it('a card asked by selector is its own target, never merged with a window', () => {
    const win = ask({ id: 'notes', wake: true });
    const card = ask({ selector: '[data-ornament-id="cockpit-1"]' }, win, 1008) as FocusTrip;
    expect(card).toMatchObject({ id: '', selector: '[data-ornament-id="cockpit-1"]', wake: false });
    const again = ask({ selector: '[data-ornament-id="cockpit-1"]' }, card, 1016);
    expect(again).toEqual(card);
  });

  it('a request that names nothing changes nothing', () => {
    const waiting = ask({ id: 'notes' });
    expect(ask({}, waiting)).toBe(waiting);
    expect(ask({ id: '' }, null)).toBeNull();
  });
});
