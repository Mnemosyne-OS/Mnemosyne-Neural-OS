// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * forgeAudio.test.ts — the waveform the stage draws is the take's own samples
 * (doc 181 §10): read from the WAV, scaled to the loudest, empty when there is
 * no audio.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { ForgePlayer, wavPcm16, wavPeaks } from './forgeAudio';

/** A mono 16-bit WAV whose first half is silent and second half loud. */
function wavB64(frames: number, rate = 24_000, channels = 1): string {
  const data = Buffer.alloc(frames * 2 * channels);
  for (let i = frames / 2; i < frames; i++) data.writeInt16LE(i % 2 ? 12_000 : -12_000, i * 2 * channels);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'ascii'); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8, 'ascii');
  h.write('fmt ', 12, 'ascii'); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2 * channels, 28); h.writeUInt16LE(2 * channels, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36, 'ascii'); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]).toString('base64');
}

describe('the waveform of a take', () => {
  it('follows the samples: silent where the take is silent, full where it is loudest', () => {
    const p = wavPeaks(wavB64(1000), 10);
    expect(p).toHaveLength(10);
    expect(Array.from(p.slice(0, 5))).toEqual([0, 0, 0, 0, 0]);
    expect(Array.from(p.slice(5))).toEqual([1, 1, 1, 1, 1]);
  });

  it('reads the first channel of a stereo take', () => {
    const pcm = wavPcm16(Buffer.from(wavB64(100, 24_000, 2), 'base64'));
    expect(pcm).toMatchObject({ rate: 24_000, channels: 2 });
    expect(pcm!.samples).toHaveLength(100);
  });

  it('is empty when there is no audio, never invented', () => {
    expect(Array.from(wavPeaks('', 4))).toEqual([0, 0, 0, 0]);
    expect(Array.from(wavPeaks(Buffer.from('not a wav at all').toString('base64'), 3))).toEqual([0, 0, 0]);
    expect(wavPcm16(Buffer.from('RIFF....WAVEdata'))).toBeNull();
  });
});

// jsdom has no Web Audio: a fake context whose decodes the test resolves by hand.
describe('the player', () => {
  const started: string[] = [];
  const decodes: Array<(b: { duration: number }) => void> = [];
  let contexts = 0;
  class FakeCtx {
    state = 'running'; currentTime = 0; destination = {};
    constructor() { contexts += 1; }
    resume = async () => {};
    close = async () => {};
    decodeAudioData = () => new Promise<{ duration: number }>((r) => decodes.push(r));
    createAnalyser = () => ({ connect: () => {} });
    createBufferSource = () => {
      const src: { buffer: unknown; onended: null | (() => void); connect: () => void; start: () => void; stop: () => void } = {
        buffer: null, onended: null, connect: () => {}, start: () => { started.push(String((src.buffer as { tag?: string })?.tag)); }, stop: () => {},
      };
      return src;
    };
  }
  const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
  afterEach(() => { started.length = 0; decodes.length = 0; contexts = 0; vi.unstubAllGlobals(); });

  it('only the last play asked starts, a play still decoding is dropped', async () => {
    vi.stubGlobal('AudioContext', FakeCtx);
    const p = new ForgePlayer(() => {});
    void p.play('a', wavB64(10)); await flush();
    void p.play('b', wavB64(10)); await flush();
    decodes[0]?.({ duration: 1, tag: 'a' } as never); decodes[1]?.({ duration: 1, tag: 'b' } as never); await flush();
    expect(started).toEqual(['b']);
  });

  it('nothing plays after the owner is gone, and a remount plays again', async () => {
    vi.stubGlobal('AudioContext', FakeCtx);
    const p = new ForgePlayer(() => {});
    void p.play('a', wavB64(10)); await flush();
    p.dispose();
    decodes[0]?.({ duration: 1, tag: 'a' } as never); await flush();
    await p.play('late', wavB64(10));
    expect(started).toEqual([]);
    expect(contexts).toBe(1);
    p.revive();
    void p.play('c', wavB64(10)); await flush();
    decodes[1]?.({ duration: 1, tag: 'c' } as never); await flush();
    expect(started).toEqual(['c']);
  });
});
