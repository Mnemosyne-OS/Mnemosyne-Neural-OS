// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * cartridgeMic.test — the rules of the microphone a cartridge records with
 * (doc 249 §18), against a fake device and a fake graph: jsdom has no Web Audio.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  createCartridgeMic, captureConstraints, levelOf, MAX_TAKE_SECONDS, type MicGraphOptions,
} from './cartridgeMic';

function fakeStream() {
  const track = { readyState: 'live' as 'live' | 'ended', stop: vi.fn(() => { track.readyState = 'ended'; }) };
  return { track, stream: { getTracks: () => [track] } as unknown as MediaStream };
}

function setup(rate = 1000, channels = 2) {
  let clock = 0;
  const { track, stream } = fakeStream();
  const graph = { opts: null as MicGraphOptions | null, setMonitor: vi.fn(), close: vi.fn(async () => {}) };
  const openMic = vi.fn(async () => stream);
  const mic = createCartridgeMic({
    openMic,
    openGraph: (_s, opts) => { graph.opts = opts; return { sampleRate: rate, channels, setMonitor: graph.setMonitor, close: graph.close }; },
    listDevices: async () => [{ deviceId: 'd1', label: 'USB' }],
    now: () => (clock += 100),
  });
  const chunks: string[] = [];
  const send = (t: string) => { chunks.push(t); };
  const feed = (frames: number, value = 0.5) => graph.opts!.onBuffer(Array.from({ length: channels }, () => new Float32Array(frames).fill(value)));
  return { mic, track, graph, openMic, chunks, send, feed };
}

describe('cartridgeMic', () => {
  it('opens the device with no voice treatment and the chosen device', async () => {
    const s = setup();
    void s.mic.arm('app', { deviceId: 'd1' }, s.send);
    await Promise.resolve();
    expect(s.openMic).toHaveBeenCalledWith(expect.stringContaining('app'), captureConstraints('d1'));
    expect(captureConstraints('d1')).toEqual({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, deviceId: { exact: 'd1' } } });
  });

  it('announces the measured format, then streams levels', async () => {
    const s = setup(48_000, 1);
    void s.mic.arm('app', {}, s.send);
    await Promise.resolve();
    expect(JSON.parse(s.chunks[0]!)).toEqual({ type: 'armed', sampleRate: 48_000, channels: 1 });
    s.feed(256);
    const level = JSON.parse(s.chunks[1]!);
    expect(level.type).toBe('level');
    expect(level.peak).toBe(0.5);
    expect(level.wave.length).toBe(128);
  });

  it('refuses a second cartridge while one holds the microphone', async () => {
    const s = setup();
    void s.mic.arm('a', {}, s.send);
    await Promise.resolve();
    await expect(s.mic.arm('b', {}, s.send)).rejects.toThrow(/MIC_BUSY/);
  });

  it('releases the device when the stream is aborted (frame closed)', async () => {
    const s = setup();
    const ctrl = new AbortController();
    const ended = s.mic.arm('app', {}, s.send, ctrl.signal);
    await Promise.resolve();
    ctrl.abort();
    await expect(ended).resolves.toEqual({ reason: 'aborted' });
    expect(s.track.stop).toHaveBeenCalled();
    expect(s.graph.close).toHaveBeenCalled();
    expect(s.mic.active()).toBeNull();
  });

  it('disarm ends the stream and frees the slot for another cartridge', async () => {
    const s = setup();
    const ended = s.mic.arm('a', {}, s.send);
    await Promise.resolve();
    expect(s.mic.disarm('b')).toEqual({ disarmed: false });
    expect(s.mic.disarm('a')).toEqual({ disarmed: true });
    await expect(ended).resolves.toEqual({ reason: 'disarmed' });
    expect(s.mic.active()).toBeNull();
  });

  it('closes with "ended" when the tracks die under it (the cut-all lever)', async () => {
    const s = setup();
    const ended = s.mic.arm('app', {}, s.send);
    await Promise.resolve();
    s.track.readyState = 'ended';
    s.feed(64);
    await expect(ended).resolves.toEqual({ reason: 'ended' });
  });

  it('records a take as planar channels at the device rate', async () => {
    const s = setup(1000, 2);
    void s.mic.arm('app', {}, s.send);
    await Promise.resolve();
    s.feed(100); // before recordStart: not kept
    s.mic.recordStart('app');
    s.feed(300, 0.25);
    s.feed(200, 0.75);
    const take = s.mic.recordStop('app');
    expect(take.channels.length).toBe(2);
    expect(take.channels[0]!.length).toBe(500);
    expect(take.channels[0]![0]).toBe(0.25);
    expect(take.channels[1]![499]).toBe(0.75);
    expect(take).toMatchObject({ sampleRate: 1000, seconds: 0.5, ceilingHit: false });
  });

  it('names what is wrong: not armed, not recording, already recording, no sound', async () => {
    const s = setup();
    expect(() => s.mic.recordStart('app')).toThrow(/NOT_ARMED/);
    void s.mic.arm('app', {}, s.send);
    await Promise.resolve();
    expect(() => s.mic.recordStart('other')).toThrow(/NOT_ARMED/);
    expect(() => s.mic.recordStop('app')).toThrow(/NOT_RECORDING/);
    s.mic.recordStart('app');
    expect(() => s.mic.recordStart('app')).toThrow(/ALREADY_RECORDING/);
    s.feed(10);
    expect(() => s.mic.recordStop('app')).toThrow(/NO_SOUND/);
  });

  it('stops a take at the ceiling and keeps what came before it', async () => {
    const rate = 10;
    const s = setup(rate, 1);
    void s.mic.arm('app', {}, s.send);
    await Promise.resolve();
    s.mic.recordStart('app');
    const max = MAX_TAKE_SECONDS * rate;
    s.feed(max - 5);
    s.feed(20);
    expect(s.mic.status().recording).toBe(false);
    expect(s.chunks.some((c) => JSON.parse(c).type === 'ceiling')).toBe(true);
    s.feed(50); // after the ceiling: not kept
    const take = s.mic.recordStop('app');
    expect(take.channels[0]!.length).toBe(max);
    expect(take.ceilingHit).toBe(true);
  });

  it('routes monitoring to the graph, for the owner only', async () => {
    const s = setup();
    void s.mic.arm('app', { monitor: true }, s.send);
    await Promise.resolve();
    expect(s.graph.opts!.monitor).toBe(true);
    expect(s.mic.setMonitor('app', false)).toEqual({ monitor: false });
    expect(s.graph.setMonitor).toHaveBeenCalledWith(false);
    expect(() => s.mic.setMonitor('other', true)).toThrow(/NOT_ARMED/);
  });

  it('closes a device opened for a stream already cancelled', async () => {
    const s = setup();
    const ctrl = new AbortController();
    const p = s.mic.arm('app', {}, s.send, ctrl.signal);
    ctrl.abort(); // during the await on openMic
    await expect(p).resolves.toEqual({ reason: 'aborted' });
    expect(s.track.stop).toHaveBeenCalled();
    expect(s.mic.active()).toBeNull();
  });
});

describe('levelOf', () => {
  it('keeps the sample of largest magnitude in each slice', () => {
    const ch = new Float32Array(8);
    ch[3] = -0.9;
    expect(levelOf([ch], 2).wave).toEqual([-0.9, 0]);
  });
  it('is empty and never NaN for an empty buffer', () => {
    expect(levelOf([new Float32Array(0)])).toEqual({ peak: 0, rms: 0, wave: [] });
  });
});
