// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { createArcadeSound, EXPLOSION_GAP_MS } from './arcadeSound';

/** A Web Audio stand-in that counts what the player builds. */
function fakeAudio() {
  const made = { osc: 0, noise: 0, closed: 0, contexts: 0 };
  const param = () => ({ value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() });
  const node = () => ({ connect: vi.fn(), gain: param(), frequency: param(), type: '' });
  class Ctx {
    currentTime = 0;
    sampleRate = 8000;
    destination = {};
    constructor() { made.contexts++; }
    createGain() { return node(); }
    createOscillator() { made.osc++; return { ...node(), start: vi.fn(), stop: vi.fn() }; }
    createBiquadFilter() { return node(); }
    createBuffer(_c: number, n: number) { return { getChannelData: () => new Float32Array(n) }; }
    createBufferSource() { made.noise++; return { ...node(), buffer: null, start: vi.fn(), stop: vi.fn() }; }
    close() { made.closed++; return Promise.resolve(); }
  }
  return { Ctor: Ctx as unknown as new () => AudioContext, made };
}

describe('arcadeSound', () => {
  it('a shot is a tone, an explosion is noise, and the context is made once, on the first sound', () => {
    const { Ctor, made } = fakeAudio();
    const s = createArcadeSound(Ctor, () => 0);
    expect(made.contexts).toBe(0);
    s.shot();
    s.shot();
    s.explosion();
    expect(made).toMatchObject({ contexts: 1, osc: 2, noise: 1 });
  });

  it('explosions closer than the gap play as one', () => {
    const { Ctor, made } = fakeAudio();
    let t = 0;
    const s = createArcadeSound(Ctor, () => t);
    s.explosion();
    t = EXPLOSION_GAP_MS - 1;
    s.explosion();
    expect(made.noise).toBe(1);
    t = 2 * EXPLOSION_GAP_MS;
    s.explosion();
    expect(made.noise).toBe(2);
  });

  it('is silent, and harmless, where Web Audio does not exist', () => {
    const s = createArcadeSound(undefined);
    expect(() => { s.shot(); s.explosion(); s.dispose(); }).not.toThrow();
  });

  it('a context that fails to start is said once, then the game goes on silent', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let tries = 0;
    const Broken = class { constructor() { tries++; throw new Error('no device'); } } as unknown as new () => AudioContext;
    const s = createArcadeSound(Broken);
    s.shot();
    s.shot();
    expect(tries).toBe(1);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('dispose closes the context', () => {
    const { Ctor, made } = fakeAudio();
    const s = createArcadeSound(Ctor);
    s.shot();
    s.dispose();
    expect(made.closed).toBe(1);
  });
});

describe('arcadeSound — the fight', () => {
  it('an enemy shot and a hit are tones, a pick-up three notes, the bomb a long noise', () => {
    const { Ctor, made } = fakeAudio();
    const s = createArcadeSound(Ctor, () => 0);
    s.enemyShot();
    expect(made.osc).toBe(1);
    s.pickup();
    expect(made.osc).toBe(4);
    s.hurt();
    expect(made).toMatchObject({ osc: 5, noise: 1 });
    s.bomb();
    expect(made.noise).toBe(2);
  });
});

describe('arcadeSound — the vortex', () => {
  it('is a rising whoosh of two tones', () => {
    const { Ctor, made } = fakeAudio();
    createArcadeSound(Ctor, () => 0).vortex();
    expect(made.osc).toBe(2);
  });
});

describe('arcadeSound — the boss', () => {
  it('comes in with a low growl of two tones', () => {
    const { Ctor, made } = fakeAudio();
    createArcadeSound(Ctor, () => 0).boss();
    expect(made.osc).toBe(2);
  });
});
