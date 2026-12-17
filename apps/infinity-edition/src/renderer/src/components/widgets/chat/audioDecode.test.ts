// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * audioDecode.test — the buffer that crosses the bridge carries THIS view.
 *
 * 🪤 Four call sites sent `pcm.buffer` to `stt.transcribeLocal` /
 * `stt.streamChunk`, and a fifth cast it (`pcm.buffer as ArrayBuffer`) on the
 * recorder's chunk channel. That expression is wrong in two ways that arrive
 * together: it is typed `ArrayBufferLike`, so it may be a `SharedArrayBuffer`
 * that the bridge and `postMessage`'s transfer list both refuse, and it
 * ignores the view's `byteOffset`/`byteLength`. The reader on the far side
 * does `new Float32Array(buf)` over the WHOLE buffer, so a `subarray` of a
 * longer recording would be transcribed — or written into a track's wav —
 * whole, quietly, and plausibly.
 *
 * ⚠️ Every caller passes a tight view TODAY. That is exactly why this needs a
 * test rather than a comment: the property being kept is "it does not matter
 * what the caller passes", and nothing in the callers enforces it.
 */
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { pcmBuffer } from './audioDecode';

describe('pcmBuffer', () => {
  it('carries exactly the samples of the view, not its whole buffer', () => {
    const whole = new Float32Array([0, 0, 0.25, -0.5, 0.75, 0, 0]);
    const slice = whole.subarray(2, 5);
    const buf = pcmBuffer(slice);
    // 3 samples × 4 bytes, never the 7 the underlying buffer holds.
    expect(buf.byteLength).toBe(12);
    expect(Array.from(new Float32Array(buf))).toEqual([0.25, -0.5, 0.75]);
  });

  it('answers a plain ArrayBuffer, which is what the bridge and a transfer list take', () => {
    const buf = pcmBuffer(new Float32Array([1, 2]));
    expect(buf).toBeInstanceOf(ArrayBuffer);
    // A structured-clone transfer list rejects anything else; this is the
    // runtime half of the compile-time refusal.
    expect(ArrayBuffer.isView(buf)).toBe(false);
  });

  it('is a COPY — the caller may reuse its own buffer afterwards', () => {
    // `pcmCapture` hands out arrays it goes on to refill, and the recorder
    // transfers what it sends: a buffer shared with the caller would be
    // detached under it, or rewritten before the far side read it.
    const pcm = new Float32Array([0.5, 0.5]);
    const buf = pcmBuffer(pcm);
    pcm[0] = -1;
    expect(new Float32Array(buf)[0]).toBe(0.5);
    expect(buf).not.toBe(pcm.buffer);
  });

  it('keeps the bytes identical for a whole array, which is every caller today', () => {
    const pcm = new Float32Array([0, 0.1, -0.1, 0.9999]);
    expect(Array.from(new Float32Array(pcmBuffer(pcm)))).toEqual(Array.from(pcm));
  });

  it('answers an empty buffer for an empty view rather than throwing', () => {
    expect(pcmBuffer(new Float32Array(0)).byteLength).toBe(0);
  });
});
