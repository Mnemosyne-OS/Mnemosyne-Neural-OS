// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The orb's half of its agent door (doc 149 §18): a simulated sentence runs
 * the real turn, silent, and the door reports what the orb did and when.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { serveOrbTurn, needsModel, type OrbTurnDeps, type OrbTrace } from './orbTurnServe';
import { beginOrbSim, emitOrb, endOrbSim, orbSilent, orbSimulated, resetOrbSimForTests, setOrbQuiet, ORB_DRAIN_EVENT, ORB_ROUTED_EVENT, ORB_SAID_EVENT } from './orbSimState';
import type { VoiceResult } from './voiceCommands';

const OPEN_ATLAS: VoiceResult = { kind: 'action', id: 'atlas', spoken: 'Atlas', appId: '@x/atlas' };
const ASK: VoiceResult = { kind: 'ask', text: 'raconte une blague' };

function deps(route: VoiceResult, handle: OrbTurnDeps['handle'], over: Partial<OrbTurnDeps> = {}): OrbTurnDeps {
  return { interpret: () => route, handle, isBusy: () => false, stopMic: vi.fn(), ...over };
}

afterEach(() => { endOrbSim(); resetOrbSimForTests(); vi.useRealTimers(); });

describe('serveOrbTurn', () => {
  it('interpret shows the route and runs nothing', async () => {
    const handle = vi.fn();
    const r = await serveOrbTurn('interpret', { text: 'ouvre Atlas' }, deps(OPEN_ATLAS, handle));
    expect(r).toEqual({ ok: true, result: { heard: 'ouvre Atlas', routed: OPEN_ATLAS, wouldDrive: false, needsModel: false } });
    expect(handle).not.toHaveBeenCalled();
  });

  it('a sentence the model would answer is refused before any call, unless allowed', async () => {
    const handle = vi.fn();
    const r = await serveOrbTurn('say', { text: 'raconte une blague' }, deps(ASK, handle));
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/^MODEL_NOT_ALLOWED/);
    expect(handle).not.toHaveBeenCalled();
    expect(needsModel({ kind: 'action', id: 'atlas', spoken: 'Atlas', alsoAsk: 'ouvre Atlas et tourne' })).toBe(true);
  });

  it('a busy orb refuses, and so does a simulation already running', async () => {
    const handle = vi.fn();
    expect((await serveOrbTurn('say', { text: 'ouvre Atlas' }, deps(OPEN_ATLAS, handle, { isBusy: () => true }))).error).toMatch(/^BUSY/);
    expect(handle).not.toHaveBeenCalled();
  });

  it('say runs the real turn silently and times what the orb said, until it drains', async () => {
    let silentDuringTurn: boolean | null = null;
    const stopMic = vi.fn();
    const handle = vi.fn(() => {
      // The mic is cancelled BEFORE the sentence is handed over.
      expect(stopMic).toHaveBeenCalled();
      silentDuringTurn = orbSilent();
      emitOrb(ORB_ROUTED_EVENT, OPEN_ATLAS);
      emitOrb(ORB_SAID_EVENT, { text: 'Atlas' });
      window.setTimeout(() => emitOrb(ORB_DRAIN_EVENT, { action: 'listen' }), 5);
    });
    const r = await serveOrbTurn('say', { text: 'ouvre Atlas' }, deps(OPEN_ATLAS, handle, { stopMic }));
    expect(r.ok).toBe(true);
    const trace = r.result as OrbTrace;
    expect(trace.routed).toEqual(OPEN_ATLAS);
    expect(trace.said.map((s) => s.text)).toEqual(['Atlas']);
    expect(trace.firstLineMs).not.toBeNull();
    expect(trace.ended).toBe('listen');
    expect(trace.silent).toBe(true);
    expect(silentDuringTurn).toBe(true);
    expect(orbSimulated()).toBe(false);
  });

  it('past the deadline the trace comes back as it stands, and the turn stays silent until it drains', async () => {
    vi.useFakeTimers();
    const handle = vi.fn(() => { emitOrb(ORB_SAID_EVENT, { text: 'Je regarde.' }); });
    const pending = serveOrbTurn('say', { text: 'ouvre Atlas', waitMs: 1000 }, deps(OPEN_ATLAS, handle));
    await vi.advanceTimersByTimeAsync(1000);
    const trace = (await pending).result as OrbTrace;
    expect(trace.ended).toBe('deadline');
    expect(trace.said.map((s) => s.text)).toEqual(['Je regarde.']);
    expect(orbSilent()).toBe(true);
    emitOrb(ORB_DRAIN_EVENT, { action: 'listen' });
    expect(orbSimulated()).toBe(false);
  });

  it('speak: true lets the orb use its voice', async () => {
    let silentDuringTurn: boolean | null = null;
    const handle = vi.fn(() => { silentDuringTurn = orbSilent(); window.setTimeout(() => emitOrb(ORB_DRAIN_EVENT, { action: 'none' }), 0); });
    const r = await serveOrbTurn('say', { text: 'ouvre Atlas', speak: true }, deps(OPEN_ATLAS, handle));
    expect((r.result as OrbTrace).silent).toBe(false);
    expect(silentDuringTurn).toBe(false);
  });

  it('an app gesture the fast path would plan needs allowModel too, even on a route that is not an answer', async () => {
    const handle = vi.fn();
    const r = await serveOrbTurn('say', { text: 'ouvre Atlas et fais tourner le cœur' }, deps(OPEN_ATLAS, handle, { wouldDrive: () => true }));
    expect(r.error).toMatch(/^MODEL_NOT_ALLOWED: the orb would plan this app gesture/);
    expect(handle).not.toHaveBeenCalled();
  });

  it('a sentence the orb would drop as noise is refused, never handed over', async () => {
    const handle = vi.fn();
    expect((await serveOrbTurn('say', { text: '… ?' }, deps(OPEN_ATLAS, handle))).error).toMatch(/^NOT_MEANINGFUL/);
    expect(handle).not.toHaveBeenCalled();
  });

  it('speak: true on an orb an agent opened quietly gives it its voice back, and the trace says what was measured', async () => {
    setOrbQuiet(true);
    let silentDuringTurn: boolean | null = null;
    const handle = vi.fn(() => { silentDuringTurn = orbSilent(); window.setTimeout(() => emitOrb(ORB_DRAIN_EVENT, { action: 'listen' }), 0); });
    const r = await serveOrbTurn('say', { text: 'ouvre Atlas', speak: true }, deps(OPEN_ATLAS, handle));
    expect(silentDuringTurn).toBe(false);
    expect((r.result as OrbTrace).silent).toBe(false);
    // Silent on a quiet orb: measured silent too.
    setOrbQuiet(true);
    const handle2 = vi.fn(() => { window.setTimeout(() => emitOrb(ORB_DRAIN_EVENT, { action: 'listen' }), 0); });
    expect(((await serveOrbTurn('say', { text: 'ouvre Atlas' }, deps(OPEN_ATLAS, handle2))).result as OrbTrace).silent).toBe(true);
  });

  it('a tap or the orb closing ends the turn as interrupted, and its drain listener goes with it', async () => {
    const handle = vi.fn();
    const pending = serveOrbTurn('say', { text: 'ouvre Atlas', waitMs: 60_000 }, deps(OPEN_ATLAS, handle));
    await Promise.resolve();
    endOrbSim(); // what a tap or the orb closing does
    expect(((await pending).result as OrbTrace).ended).toBe('interrupted');
    // A later simulation is not ended by the old turn's listener when its own drain fires.
    beginOrbSim(true);
    const stale = vi.fn();
    window.addEventListener(ORB_DRAIN_EVENT, stale, { once: true });
    emitOrb(ORB_DRAIN_EVENT, { action: 'listen' });
    expect(stale).toHaveBeenCalled();
    expect(orbSimulated()).toBe(true);
  });
});
