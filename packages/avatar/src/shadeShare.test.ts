import { describe, expect, it } from 'vitest';
import { FACE_PARTS } from './faceShapes';
import { SHADE_SHARE_MIN_SKIN, SKIN_BRIGHT_FLOOR, shadeShareByLightness } from './portraitFigure';

/** A skin point's brightness at photo lightness d (portraitFigure's law). */
const skinBright = (d: number) => SKIN_BRIGHT_FLOOR + (1 - SKIN_BRIGHT_FLOOR) * d;

type P = { part: number; bright: number };
const many = (n: number, p: P): P[] => Array.from({ length: n }, () => p);
function cloud(points: P[]): { part: Float32Array; bright: Float32Array } {
  return { part: Float32Array.from(points.map(p => p.part)), bright: Float32Array.from(points.map(p => p.bright)) };
}
/** The middle of bin k of 8, as a lightness. */
const mid = (k: number) => (k + 0.5) / 8;

describe('shadeShareByLightness (doc 180 §21: a dark place counted once on a light ground)', () => {
  it('is zero everywhere for a face without shade points', () => {
    const c = cloud(Array.from({ length: 40 }, (_, i) => ({ part: 0, bright: skinBright(i / 40) })));
    expect(shadeShareByLightness(c.part, c.bright, 8)).toEqual(new Array(8).fill(0));
  });

  it('places a skin point by its lightness, not its brightness', () => {
    // Lightness 0.1 (bin 0 of 8): 10 skin points and 30 shade points; nothing in the bins around.
    // A skin point's brightness (0.28) is not its lightness: read as such it would land in bin 2,
    // and bin 0 would read 30 shade points over none.
    const c = cloud([...many(10, { part: 0, bright: skinBright(0.1) }), ...many(30, { part: FACE_PARTS.SHADE, bright: 0.1 })]);
    const share = shadeShareByLightness(c.part, c.bright, 8);
    expect(share[0]).toBeCloseTo(3);
    expect(share[4]).toBe(0);
  });

  it('keeps a well-filled bin\'s own ratio, whatever crowds the bin next to it', () => {
    // Bin 3: 100 skin, 50 shade. Bin 4: 100 skin, 500 shade (a crowded darkest bin, two of Tony's
    // faces). Smoothed over three bins, bin 3 would read (50 + 500) / 200 = 2.75.
    const n = Math.max(SHADE_SHARE_MIN_SKIN, 100);
    const c = cloud([
      ...many(n, { part: 0, bright: skinBright(mid(3)) }), ...many(50, { part: FACE_PARTS.SHADE, bright: mid(3) }),
      ...many(n, { part: 0, bright: skinBright(mid(4)) }), ...many(500, { part: FACE_PARTS.SHADE, bright: mid(4) }),
    ]);
    const share = shadeShareByLightness(c.part, c.bright, 8);
    expect(share[3]).toBeCloseTo(50 / n);
    expect(share[4]).toBeCloseTo(500 / n);
  });

  it('lets a bin with few skin points count itself and its neighbours together', () => {
    // Bin 6: 5 skin, 20 shade; bin 7: 100 skin, no shade; bin 5: empty. Alone, bin 6 would read 4.
    const c = cloud([
      ...many(5, { part: 0, bright: skinBright(mid(6)) }), ...many(20, { part: FACE_PARTS.SHADE, bright: mid(6) }),
      ...many(100, { part: 0, bright: skinBright(mid(7)) }),
    ]);
    expect(shadeShareByLightness(c.part, c.bright, 8)[6]).toBeCloseTo(20 / 105);
  });

  it('counts only untagged skin under the shade, never the hair, the eyes or the lids', () => {
    // Bin 2: 50 skin and 30 shade, plus 50 hair, 50 iris and 50 lid points at the same brightness
    // as the skin: counted as skin they would make the share 30 / 200.
    const at = skinBright(mid(2));
    const c = cloud([
      ...many(50, { part: 0, bright: at }), ...many(30, { part: FACE_PARTS.SHADE, bright: mid(2) }),
      ...many(50, { part: FACE_PARTS.HAIR, bright: at }), ...many(50, { part: FACE_PARTS.IRIS_L, bright: at }),
      ...many(50, { part: FACE_PARTS.LID_R, bright: at }),
    ]);
    expect(shadeShareByLightness(c.part, c.bright, 8)[2]).toBeCloseTo(30 / 50);
  });
});
