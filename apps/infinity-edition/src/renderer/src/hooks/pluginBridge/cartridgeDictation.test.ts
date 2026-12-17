// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The host-held microphone a cartridge dictates into: one at a time, released
 * on every exit, refused by NAME, and ended by a ceiling nobody has to
 * remember (doc 123, 2026-09-23).
 */
import { describe, it, expect, vi } from 'vitest';
import { createDictation, clipRms, MAX_LISTEN_MS, type DictationDeps, type DictationRecorder } from './cartridgeDictation';

function fakeStream() {
  const track = { stop: vi.fn() };
  return { stream: { getTracks: () => [track] } as unknown as MediaStream, track };
}

/** A recorder whose bytes the test hands over. */
type FakeRecorder = DictationRecorder & { started: boolean; stopped: number };

function fakeRecorder(blob: Blob | null = new Blob(['x'])): FakeRecorder {
  let cb: ((b: Blob | null) => void) | null = null;
  const rec: FakeRecorder = {
    started: false, stopped: 0,
    start: () => { rec.started = true; },
    stop: () => { rec.stopped++; cb?.(blob); },
    onData: (fn) => { cb = fn; },
  };
  return rec;
}

function speech(seconds = 1, amp = 0.2): Float32Array {
  const pcm = new Float32Array(Math.round(seconds * 16_000));
  for (let i = 0; i < pcm.length; i++) pcm[i] = (i % 2 ? amp : -amp);
  return pcm;
}

function deps(over: Partial<DictationDeps> & { rec?: FakeRecorder } = {}) {
  const { stream, track } = fakeStream();
  const rec = over.rec ?? fakeRecorder();
  const timers: Array<{ fn: () => void; ms: number }> = [];
  const d: DictationDeps = {
    openMic: vi.fn(async () => stream),
    makeRecorder: () => rec,
    decode: vi.fn(async () => speech()),
    availability: vi.fn(async () => ({ localReady: true, cloudReady: false })),
    chosenLocal: () => true,
    isGpuModel: () => false,
    model: () => 'Xenova/whisper-small',
    transcribeLocal: vi.fn(async () => ({ success: true, text: ' hello  there ' })),
    transcribeCloud: vi.fn(async () => ({ success: true, text: 'cloud' })),
    clean: (t) => t.trim().replace(/\s+/g, ' '),
    now: () => 1_000,
    setTimer: ((fn: () => void, ms: number) => { timers.push({ fn, ms }); return timers.length as unknown as ReturnType<typeof setTimeout>; }) as typeof setTimeout,
    clearTimer: vi.fn() as unknown as typeof clearTimeout,
    ...over,
  };
  return { d, rec, track, timers };
}

describe('createDictation', () => {
  it('records, transcribes with the chosen local engine, cleans, measures, and releases the device', async () => {
    const { d, rec, track } = deps();
    const dict = createDictation(d);
    const started = await dict.start('cart-a');
    expect(started).toEqual({ startedAt: 1_000, maxMs: MAX_LISTEN_MS });
    expect(rec.started).toBe(true);
    expect(dict.active()).toEqual({ pluginId: 'cart-a' });
    const r = await dict.stop('cart-a', 'fr');
    expect(r).toEqual({ text: 'hello there', seconds: 1, engine: 'local', ceilingHit: false });
    expect(d.transcribeLocal).toHaveBeenCalledWith(expect.any(Float32Array), 'fr', 'Xenova/whisper-small');
    expect(d.transcribeCloud).not.toHaveBeenCalled();
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(dict.active()).toBeNull();
  });

  it('goes to the cloud when that is what Settings resolves to', async () => {
    const { d } = deps({ availability: async () => ({ localReady: false, cloudReady: true }), chosenLocal: () => false });
    const dict = createDictation(d);
    await dict.start('c');
    const r = await dict.stop('c');
    expect(r.engine).toBe('cloud');
    expect(r.text).toBe('cloud');
    expect(d.transcribeLocal).not.toHaveBeenCalled();
  });

  it('refuses to open the mic when no engine can answer — no light for no one', async () => {
    const { d } = deps({ availability: async () => ({ localReady: false, cloudReady: false }) });
    const dict = createDictation(d);
    await expect(dict.start('c')).rejects.toThrow(/^NO_ENGINE/);
    expect(d.openMic).not.toHaveBeenCalled();
  });

  it('one recording for the whole host: a second cartridge is told MIC_BUSY, the first keeps the mic', async () => {
    const { d, track } = deps();
    const dict = createDictation(d);
    await dict.start('first');
    await expect(dict.start('second')).rejects.toThrow(/^MIC_BUSY/);
    await expect(dict.start('first')).rejects.toThrow(/^MIC_BUSY/);
    expect(track.stop).not.toHaveBeenCalled();
    expect(dict.active()).toEqual({ pluginId: 'first' });
  });

  it('a stop from a cartridge that is not listening is NOT_LISTENING, and never ends the other one', async () => {
    const { d } = deps();
    const dict = createDictation(d);
    await dict.start('a');
    await expect(dict.stop('b')).rejects.toThrow(/^NOT_LISTENING/);
    expect(dict.active()).toEqual({ pluginId: 'a' });
    const dict2 = createDictation(deps().d);
    await expect(dict2.stop('a')).rejects.toThrow(/^NOT_LISTENING/);
  });

  it('a click is not speech: too short or too quiet is NO_SPEECH and costs no transcription', async () => {
    for (const pcm of [speech(0.2), speech(2, 0.001)]) {
      const { d } = deps({ decode: async () => pcm });
      const dict = createDictation(d);
      await dict.start('c');
      await expect(dict.stop('c')).rejects.toThrow(/^NO_SPEECH/);
      expect(d.transcribeLocal).not.toHaveBeenCalled();
    }
  });

  it('a transcript that cleans to nothing is NO_SPEECH; a failed engine is TRANSCRIPTION_FAILED with its reason', async () => {
    const a = deps({ transcribeLocal: async () => ({ success: true, text: '   ' }) });
    const dict = createDictation(a.d);
    await dict.start('c');
    await expect(dict.stop('c')).rejects.toThrow(/^NO_SPEECH/);
    const b = deps({ transcribeLocal: async () => ({ success: false, error: 'worker died' }) });
    const dict2 = createDictation(b.d);
    await dict2.start('c');
    await expect(dict2.stop('c')).rejects.toThrow('TRANSCRIPTION_FAILED: worker died');
    expect(dict2.active()).toBeNull();
  });

  it('a mic the OS refuses is MIC_FAILED with the reason, and nothing stays active', async () => {
    const { d } = deps({ openMic: async () => { throw new Error('NotAllowedError'); } });
    const dict = createDictation(d);
    await expect(dict.start('c')).rejects.toThrow('MIC_FAILED: NotAllowedError');
    expect(dict.active()).toBeNull();
  });

  it('cancel drops the bytes, releases the device, and a later stop is NOT_LISTENING', async () => {
    const { d, track } = deps();
    const dict = createDictation(d);
    await dict.start('c');
    expect(dict.cancel('c')).toEqual({ cancelled: true });
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(dict.cancel('c')).toEqual({ cancelled: false });
    await expect(dict.stop('c')).rejects.toThrow(/^NOT_LISTENING/);
    expect(d.transcribeLocal).not.toHaveBeenCalled();
  });

  it('the ceiling releases the device on its own; the words still wait for the stop, which says the ceiling hit', async () => {
    const { d, rec, track, timers } = deps();
    const dict = createDictation(d);
    await dict.start('c');
    expect(timers[0]?.ms).toBe(MAX_LISTEN_MS);
    timers[0]!.fn();
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(rec.stopped).toBe(1);
    const r = await dict.stop('c');
    expect(r.ceilingHit).toBe(true);
    expect(r.text).toBe('hello there');
    // The recorder was stopped ONCE — the stop reused the ceiling's bytes.
    expect(rec.stopped).toBe(1);
  });

  it('🚨 words the ceiling ended never hold the slot: the next start, from anyone, listens (verifier pass, doc 123)', async () => {
    const { d, timers } = deps();
    const dict = createDictation(d);
    await dict.start('closed-window');
    timers[0]!.fn();
    expect((await dict.status()).busy).toBe(false);
    await dict.start('reopened');
    expect(dict.active()).toEqual({ pluginId: 'reopened' });
    // A live recording still holds it: only the ceiling's leftovers are evicted.
    await expect(dict.start('third')).rejects.toThrow(/MIC_BUSY/);
    await expect(dict.stop('closed-window')).rejects.toThrow(/NOT_LISTENING/);
  });

  it('a normal stop clears the ceiling timer (no timer left running after the words are out)', async () => {
    const { d } = deps();
    const dict = createDictation(d);
    await dict.start('c');
    await dict.stop('c');
    expect(d.clearTimer).toHaveBeenCalled();
  });

  it('status names the engine and whether the mic is held', async () => {
    const { d } = deps();
    const dict = createDictation(d);
    expect(await dict.status()).toEqual({ available: true, engine: 'local', busy: false });
    await dict.start('c');
    expect(await dict.status()).toEqual({ available: true, engine: 'local', busy: true });
  });

  it('two starts racing across the mic await: the loser closes the device it opened and says MIC_BUSY', async () => {
    const resolvers: Array<(s: MediaStream) => void> = [];
    const { stream, track } = fakeStream();
    const { d } = deps({ openMic: () => new Promise<MediaStream>((res) => { resolvers.push(res); }) });
    const dict = createDictation(d);
    const p1 = dict.start('a');
    // The second caller finds nothing active yet (the first is still awaiting the mic).
    const p2 = dict.start('a');
    await vi.waitFor(() => expect(resolvers).toHaveLength(2));
    for (const res of resolvers) res(stream);
    const settled = await Promise.allSettled([p1, p2]);
    const ok = settled.filter((s) => s.status === 'fulfilled');
    const ko = settled.filter((s) => s.status === 'rejected');
    expect(ok).toHaveLength(1);
    expect(ko).toHaveLength(1);
    expect((ko[0] as PromiseRejectedResult).reason.message).toMatch(/^MIC_BUSY/);
    // The loser stopped the tracks of the stream it was handed; the winner's stay open.
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(dict.active()).toEqual({ pluginId: 'a' });
  });
});

describe('clipRms', () => {
  it('is 0 on silence and the amplitude on a square wave', () => {
    expect(clipRms(new Float32Array(100))).toBe(0);
    expect(clipRms(speech(0.1, 0.5))).toBeCloseTo(0.5, 5);
  });
});
