// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { GuardSession } from './guardSession';
import type { GuardCaptureHandlers } from './guardCapture';

function setup() {
  let handlers: GuardCaptureHandlers | null = null;
  const onIncidentOpen = vi.fn();
  const stop = vi.fn();
  const reports: GuardIncidentInput[] = [];
  const onMicLost = vi.fn();
  const session = new GuardSession({
    startCapture: async h => { handlers = h; return { deviceLabel: 'Test mic', stop }; },
    report: async i => { reports.push(i); },
    onMicLost,
    now: () => 1_000_000,
    caption: (_at, db, above) => `bruit ${Math.round(db)} ${above}`,
    photoNote: (n: number) => (n === 0 ? 'pas de photo' : null),
    onIncidentOpen,
  }, { thresholdDb: -30, minAboveMs: 400, postMs: 15_000, quietMs: 30_000 });
  /** `seconds` of a 16 kHz square wave (amplitude 0.5 = −6 dBFS, 0.001 = −60 dBFS). */
  const feed = (seconds: number, amp: number) => {
    for (let s = 0; s < seconds * 10; s++) {
      const chunk = new Float32Array(1600);
      for (let i = 0; i < chunk.length; i++) chunk[i] = amp * (i % 2 ? 1 : -1);
      handlers?.onSamples(chunk);
    }
  };
  return { session, feed, reports, stop, onMicLost, onIncidentOpen, ended: () => handlers?.onEnded() };
}

describe('GuardSession', () => {
  it('the exit delay fills the ring and triggers nothing', async () => {
    const t = setup();
    await t.session.start();
    t.feed(5, 0.5);
    await t.session.flush();
    expect(t.reports).toEqual([]);
  });

  it('armed: one incident = one report, 10 s before + 15 s after, with its caption', async () => {
    const t = setup();
    await t.session.start();
    t.feed(12, 0.001); // the room
    t.session.setArmed(true);
    t.feed(1, 0.5); // a noise
    t.feed(20, 0.001);
    await t.session.flush();
    expect(t.reports).toHaveLength(1);
    const r = t.reports[0];
    expect(r?.photos).toEqual([]);
    expect(r?.photoNote).toBe('pas de photo');
    expect(r?.caption).toMatch(/^bruit -6 /);
    expect(r?.triggerOffsetMs).toBe(10_000);
    // 10 s of ring + the rest of the trigger chunk's second + 15 s after → ~25 s of 16-bit PCM
    const seconds = (r?.pcm.length ?? 0) / 32_000;
    expect(seconds).toBeGreaterThan(24);
    expect(seconds).toBeLessThan(26.5);
  });

  it('a disarm while capturing reports the clip so far', async () => {
    const t = setup();
    await t.session.start();
    t.feed(11, 0.001);
    t.session.setArmed(true);
    t.feed(1, 0.5);
    t.feed(3, 0.001);
    await t.session.flush();
    expect(t.reports).toHaveLength(1);
    expect((t.reports[0]?.pcm.length ?? 0) / 32_000).toBeLessThan(15);
  });

  it('the meter says how loud and how long, since the armed state began', async () => {
    const t = setup();
    await t.session.start();
    t.feed(2, 0.5); // loud during the exit delay: not counted
    t.session.setArmed(true);
    expect(t.session.level().maxDb).toBe(-Infinity);
    t.feed(2, 0.001);
    expect(t.session.level().maxDb).toBeCloseTo(-60, 0);
    t.feed(0.3, 0.5); // 300 ms of noise
    const l = t.session.level();
    expect(l.maxDb).toBeCloseTo(-6, 0);
    expect(l.maxAboveMs).toBe(300);
    expect(l.thresholdDb).toBe(-30);
  });

  it('an incident opening calls the speak-and-show hook once', async () => {
    const t = setup();
    await t.session.start();
    t.feed(11, 0.001);
    t.session.setArmed(true);
    t.feed(1, 0.5);
    t.feed(3, 0.5);
    expect(t.onIncidentOpen).toHaveBeenCalledTimes(1);
  });

  it('while Sentinel speaks it is deaf to its own voice, and hears again one second after', async () => {
    const t = setup();
    await t.session.start();
    t.feed(11, 0.001);
    t.session.setArmed(true);
    t.session.setQuiet(true);
    t.feed(3, 0.5); // its own voice
    await t.session.flush();
    expect(t.reports).toEqual([]);
    t.session.setQuiet(false);
    t.feed(0.5, 0.001); // the deaf second runs out
    t.feed(0.5, 0.001);
    t.feed(1, 0.5); // a real noise
    await t.session.flush();
    expect(t.reports).toHaveLength(1);
  });

  it('the report carries the photos taken for it, and no note when there is one', async () => {
    const t = setup();
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 1]);
    (t.session as unknown as { deps: { collectPhotos: () => Promise<Uint8Array[]> } }).deps.collectPhotos = async () => [jpeg, jpeg, jpeg];
    await t.session.start();
    t.feed(11, 0.001);
    t.session.setArmed(true);
    t.feed(1, 0.5);
    t.feed(16, 0.001);
    await t.session.flush();
    expect(t.reports[0]?.photos).toEqual([jpeg, jpeg]);
    expect(t.reports[0]?.photoNote).toBeNull();
  });

  it('while deaf, the clock still runs: the report leaves 15 s after the noise, not after the app\'s sound', async () => {
    const t = setup();
    await t.session.start();
    t.feed(11, 0.001);
    t.session.setArmed(true);
    t.feed(1, 0.5); // the noise opens the incident
    t.session.setQuiet(true); // Sentinel speaks, and never reports the end
    t.feed(16, 0.001);
    expect(t.reports).toHaveLength(0); // the report is chained, not yet delivered
    await new Promise(r => setTimeout(r, 0));
    expect(t.reports).toHaveLength(1);
  });

  it('the track ending on its own is a lost mic; a stop is not', async () => {
    const t = setup();
    await t.session.start();
    t.ended();
    expect(t.onMicLost).toHaveBeenCalledTimes(1);
    t.session.stop();
    expect(t.stop).toHaveBeenCalled();
    t.ended();
    expect(t.onMicLost).toHaveBeenCalledTimes(1);
  });
});
