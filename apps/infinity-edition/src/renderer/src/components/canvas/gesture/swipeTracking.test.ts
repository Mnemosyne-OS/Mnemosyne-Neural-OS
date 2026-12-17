// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { stepSwipeTracking, initialSwipeTrackingState } from './swipeTracking';

const STALE = 250;

describe('stepSwipeTracking', () => {
  it('starts tracking on the first qualifying x, no intent yet', () => {
    const r = stepSwipeTracking(initialSwipeTrackingState(), 0.5, 0, 0.18, 600, STALE);
    expect(r.intent).toEqual({ kind: 'idle' });
    expect(r.state).toEqual({ tracking: true, originX: 0.5, since: 0, lastT: 0 });
  });

  it('a null x resets tracking rather than reporting anything', () => {
    const started = stepSwipeTracking(initialSwipeTrackingState(), 0.5, 0, 0.18, 600, STALE).state;
    const r = stepSwipeTracking(started, null, 50, 0.18, 600, STALE);
    expect(r.intent).toEqual({ kind: 'idle' });
    expect(r.state).toEqual(initialSwipeTrackingState());
  });

  it('decisive rightward travel within the window confirms direction 1', () => {
    const started = stepSwipeTracking(initialSwipeTrackingState(), 0.4, 0, 0.18, 600, STALE).state;
    const r = stepSwipeTracking(started, 0.65, 100, 0.18, 600, STALE); // travel 0.25
    expect(r.intent).toEqual({ kind: 'swipe', direction: 1 });
    expect(r.state).toEqual(initialSwipeTrackingState());
  });

  it('decisive leftward travel confirms direction -1', () => {
    const started = stepSwipeTracking(initialSwipeTrackingState(), 0.6, 0, 0.18, 600, STALE).state;
    const r = stepSwipeTracking(started, 0.35, 100, 0.18, 600, STALE);
    expect(r.intent).toEqual({ kind: 'swipe', direction: -1 });
  });

  it('travel below the threshold stays idle and keeps the original reference', () => {
    const started = stepSwipeTracking(initialSwipeTrackingState(), 0.4, 0, 0.18, 600, STALE).state;
    const r = stepSwipeTracking(started, 0.45, 100, 0.18, 600, STALE);
    expect(r.intent).toEqual({ kind: 'idle' });
    expect(r.state.originX).toBe(0.4);
  });

  it('decisive travel spread past maxMs does not confirm — a drift, not a swipe', () => {
    const started = stepSwipeTracking(initialSwipeTrackingState(), 0.4, 0, 0.18, 600, STALE).state;
    const r = stepSwipeTracking(started, 0.65, 700, 0.18, 600, STALE);
    expect(r.intent).toEqual({ kind: 'idle' });
    // Restarted from the current position, not left stuck at the old one.
    expect(r.state.originX).toBe(0.65);
  });

  it('no observation for staleMs restarts tracking rather than confirming stale travel', () => {
    const started = stepSwipeTracking(initialSwipeTrackingState(), 0.4, 0, 0.18, 600, STALE).state;
    const r = stepSwipeTracking(started, 0.65, STALE + 1, 0.18, 600, STALE);
    expect(r.intent).toEqual({ kind: 'idle' });
    expect(r.state.originX).toBe(0.65);
  });
});
