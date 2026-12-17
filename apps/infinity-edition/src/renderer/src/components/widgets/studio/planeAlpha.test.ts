// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * planeAlpha.test.ts — the answer comes from the file's own header.
 *
 * The fixtures are REAL PNG headers, built byte by byte: the 8-byte signature,
 * a 13-byte IHDR length, the chunk type, then width, height, bit depth and the
 * colour type this test is about. A hand-written base64 string that merely
 * looked plausible would pass whatever the reader did.
 */
import { describe, it, expect } from 'vitest';
import { canCarryAlpha } from './planeAlpha';

/** A genuine PNG header with the given colour type, as a data URL. */
function pngHeader(colourType: number): string {
  const bytes = [
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, // signature
    0x00, 0x00, 0x00, 0x0d,                         // IHDR length: 13
    0x49, 0x48, 0x44, 0x52,                         // "IHDR"
    0x00, 0x00, 0x00, 0x08,                         // width 8
    0x00, 0x00, 0x00, 0x08,                         // height 8
    0x08,                                           // bit depth
    colourType,                                     // ← the byte under test
    0x00, 0x00, 0x00,                               // compression, filter, interlace
  ];
  const b64 = Buffer.from(bytes).toString('base64');
  return `data:image/png;base64,${b64}`;
}

describe('a picture that can be layered', () => {
  it('says yes for the two colour types that carry an alpha channel', () => {
    expect(canCarryAlpha(pngHeader(6))).toBe(true); // truecolour + alpha
    expect(canCarryAlpha(pngHeader(4))).toBe(true); // greyscale + alpha
  });

  it('says no for the opaque colour types', () => {
    expect(canCarryAlpha(pngHeader(0))).toBe(false); // greyscale
    expect(canCarryAlpha(pngHeader(2))).toBe(false); // truecolour
    // Palette CAN carry a tRNS chunk, which is not in the header. Answering no
    // keeps its plate, and a plate nobody needed is the harmless mistake.
    expect(canCarryAlpha(pngHeader(3))).toBe(false);
  });

  it('says no to anything that is not a PNG data URL', () => {
    expect(canCarryAlpha('data:image/jpeg;base64,/9j/4AAQ')).toBe(false);
    expect(canCarryAlpha('https://example.com/a.png')).toBe(false);
    expect(canCarryAlpha('')).toBe(false);
    expect(canCarryAlpha(undefined)).toBe(false);
  });

  it('says no rather than throwing on a truncated or broken file', () => {
    // A plane whose bytes arrive half-read must cost a border, never a crash.
    expect(canCarryAlpha('data:image/png;base64,iVBORw0K')).toBe(false);
    expect(canCarryAlpha('data:image/png;base64,!!!!not base64!!!!')).toBe(false);
  });

  it('rejects a file that claims PNG in its URL but not in its bytes', () => {
    const liar = `data:image/png;base64,${Buffer.from(new Array(40).fill(0x41)).toString('base64')}`;
    expect(canCarryAlpha(liar)).toBe(false);
  });
});
