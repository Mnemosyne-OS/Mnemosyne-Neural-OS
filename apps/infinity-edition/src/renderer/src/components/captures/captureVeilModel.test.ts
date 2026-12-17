// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  MARK_COLORS,
  arrowHead,
  resizeRegion,
  rescaleBox,
  rescaleMarks,
  frameAge,
  toBase,
  zoomAt,
  VIEW_1,
  ZOOM_MAX,
  ZOOM_MIN,
  shiftMarks,
  boxFrom,
  drawMarks,
  keyAction,
  markFromGesture,
  marksForSave,
  penSizes,
  toImageBox,
  toRegionPoint,
  type KeyLike,
  type Pen,
  type VeilMark,
} from './captureVeilModel';

const key = (k: string, over: Partial<KeyLike> = {}): KeyLike => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...over });

describe('geometry', () => {
  it('a drag in any direction is the same box', () => {
    expect(boxFrom(10, 20, 4, 2)).toEqual({ x: 4, y: 2, w: 6, h: 18 });
  });
  it('CSS pixels become picture pixels at the screen scale, kept inside the picture', () => {
    const two = { x: 2, y: 2 };
    expect(toImageBox({ x: 10, y: 10, w: 100, h: 50 }, two, 1000, 1000)).toEqual({ x: 20, y: 20, w: 200, h: 100 });
    expect(toImageBox({ x: 450, y: 0, w: 100, h: 10 }, two, 1000, 1000)).toEqual({ x: 900, y: 0, w: 100, h: 20 });
  });
  it('each axis has its own scale: a veil shorter than the screen does not shift marks vertically', () => {
    // A 2000×1200 picture on a 1000×500 veil: 2 across, 2.4 down.
    const s = { x: 2, y: 2.4 };
    expect(toImageBox({ x: 0, y: 250, w: 100, h: 250 }, s, 2000, 1200)).toEqual({ x: 0, y: 600, w: 200, h: 600 });
    expect(toRegionPoint(10, 250, s, { x: 0, y: 600, w: 200, h: 600 })).toEqual({ x: 20, y: 0 });
  });
  it('a point of the screen is a point of the region, clamped to it', () => {
    const region = { x: 200, y: 100, w: 400, h: 300 };
    const two = { x: 2, y: 2 };
    expect(toRegionPoint(150, 100, two, region)).toEqual({ x: 100, y: 100 });
    expect(toRegionPoint(0, 0, two, region)).toEqual({ x: 0, y: 0 });
    expect(toRegionPoint(9999, 9999, two, region)).toEqual({ x: 400, y: 300 });
  });
  it('the arrow head is one geometry, symmetric around the shaft', () => {
    const [a, b] = arrowHead(0, 0, 100, 0, 14);
    expect(a.x).toBeCloseTo(b.x);
    expect(a.y).toBeCloseTo(-b.y);
    expect(a.x).toBeLessThan(100);
  });
});

describe('zoom and pan', () => {
  it('the point under the cursor stays under it, and the zoom has bounds', () => {
    const v = zoomAt(VIEW_1, 400, 300, -500);
    expect(v.zoom).toBeGreaterThan(1);
    const before = toBase(VIEW_1, 400, 300);
    const after = toBase(v, 400, 300);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
    let out = VIEW_1;
    for (let i = 0; i < 50; i += 1) out = zoomAt(out, 0, 0, 1000);
    expect(out.zoom).toBe(ZOOM_MIN);
    let inn = VIEW_1;
    for (let i = 0; i < 50; i += 1) inn = zoomAt(inn, 0, 0, -1000);
    expect(inn.zoom).toBe(ZOOM_MAX);
  });
  it('a point of the veil goes back to the unzoomed screen', () => {
    expect(toBase({ zoom: 2, ox: -100, oy: 50 }, 300, 250)).toEqual({ x: 200, y: 100 });
  });
  it('0 resets the view, even before a region and on AZERTY', () => {
    expect(keyAction(key('0'), false, false)).toEqual({ type: 'resetView' });
    expect(keyAction(key('à', { code: 'Digit0' }), false, true)).toEqual({ type: 'resetView' });
    expect(keyAction(key('0'), true, true)).toBeNull();
  });
});

describe('the rewind frames', () => {
  it('a frame of another size keeps the region and the marks on the same part of the screen', () => {
    const now = { width: 2560, height: 1440 };
    const small = { width: 1280, height: 720 };
    expect(rescaleBox({ x: 200, y: 100, w: 400, h: 300 }, now, small)).toEqual({ x: 100, y: 50, w: 200, h: 150 });
    expect(rescaleMarks([{ x: 10, y: 20, w: 40, h: 60 }, { x: 0, y: 0, x2: 100, y2: 50 }], now, small)).toEqual([
      { x: 5, y: 10, w: 20, h: 30 },
      { x: 0, y: 0, x2: 50, y2: 25 },
    ]);
    expect(rescaleMarks([{ x: 1, y: 1 }], now, now)).toEqual([{ x: 1, y: 1 }]);
  });
  it('says how long before now, to the tenth of a second', () => {
    expect(frameAge(10_000, 13_240)).toBe(3.2);
    expect(frameAge(14_000, 13_000)).toBe(0);
  });
  it('← → walk one frame, Shift five; a field keeps its arrows', () => {
    expect(keyAction(key('ArrowLeft'), false, false)).toEqual({ type: 'frame', step: -1 });
    expect(keyAction(key('ArrowRight', { shiftKey: true }), false, true)).toEqual({ type: 'frame', step: 5 });
    expect(keyAction(key('ArrowLeft'), true, true)).toBeNull();
  });
});

describe('recropping', () => {
  const start = { x: 100, y: 100, w: 200, h: 100 };
  it('a corner moves only its two sides; the box stays in the picture and above the minimum', () => {
    expect(resizeRegion(start, 'se', 50, 20, 1000, 1000)).toEqual({ x: 100, y: 100, w: 250, h: 120 });
    expect(resizeRegion(start, 'nw', -30, -40, 1000, 1000)).toEqual({ x: 70, y: 60, w: 230, h: 140 });
    expect(resizeRegion(start, 'w', -500, 0, 1000, 1000)).toEqual({ x: 0, y: 100, w: 300, h: 100 });
    expect(resizeRegion(start, 'e', 5000, 0, 1000, 1000)).toEqual({ x: 100, y: 100, w: 900, h: 100 });
    expect(resizeRegion(start, 'n', 0, 500, 1000, 1000)).toEqual({ x: 100, y: 184, w: 200, h: 16 });
  });
  it('the marks stay on the same spot of the picture when the region moves', () => {
    const marks = [{ x: 10, y: 20 }, { x: 0, y: 0, x2: 50, y2: 60 }];
    const to = resizeRegion(start, 'nw', -30, -40, 1000, 1000);
    expect(shiftMarks(marks, start, to)).toEqual([{ x: 40, y: 60 }, { x: 30, y: 40, x2: 80, y2: 100 }]);
    // Growing to the south-east keeps the origin: nothing moves.
    expect(shiftMarks(marks, start, resizeRegion(start, 'se', 9, 9, 1000, 1000))).toEqual(marks);
  });
});

describe('markFromGesture', () => {
  it('a box or an arrow needs a real drag; a pin or a note is a click', () => {
    expect(markFromGesture('rect', { x: 0, y: 0 }, { x: 4, y: 4 }, 2, '#ff3b30')).toBeNull();
    expect(markFromGesture('rect', { x: 30, y: 30 }, { x: 0, y: 10 }, 2, '#ff3b30')).toMatchObject({ kind: 'rect', x: 0, y: 10, w: 30, h: 20 });
    expect(markFromGesture('arrow', { x: 0, y: 0 }, { x: 40, y: 0 }, 1, '#ff3b30')).toMatchObject({ kind: 'arrow', x: 0, y: 0, x2: 40, y2: 0 });
    expect(markFromGesture('pin', { x: 0, y: 0 }, { x: 5, y: 6 }, 1, '#ff3b30')).toMatchObject({ kind: 'pin', x: 5, y: 6, comment: '' });
  });
});

describe('keyAction', () => {
  it('before a region: Enter = whole screen, Escape cancels, tools sleep', () => {
    expect(keyAction(key('Enter'), false, false)).toEqual({ type: 'wholeScreen' });
    expect(keyAction(key('Escape'), false, false)).toEqual({ type: 'escape' });
    expect(keyAction(key('r'), false, false)).toBeNull();
    expect(keyAction(key('?'), false, false)).toEqual({ type: 'help' });
  });
  it('with a region: tools, colours, save and save-next', () => {
    expect(keyAction(key('R'), false, true)).toEqual({ type: 'tool', tool: 'rect' });
    expect(keyAction(key('a'), false, true)).toEqual({ type: 'tool', tool: 'arrow' });
    expect(keyAction(key('n'), false, true)).toEqual({ type: 'tool', tool: 'pin' });
    expect(keyAction(key('t'), false, true)).toEqual({ type: 'tool', tool: 'text' });
    expect(keyAction(key('3'), false, true)).toEqual({ type: 'color', index: 2 });
    expect(keyAction(key('9'), false, true)).toBeNull();
    // AZERTY: the top row without Shift types « é », the physical key is still Digit2.
    expect(keyAction(key('é', { code: 'Digit2' }), false, true)).toEqual({ type: 'color', index: 1 });
    expect(keyAction(key('(', { code: 'Digit5' }), false, true)).toEqual({ type: 'color', index: 4 });
    expect(keyAction(key('Enter'), false, true)).toEqual({ type: 'save', again: false });
    expect(keyAction(key('Enter', { shiftKey: true }), false, true)).toEqual({ type: 'save', again: true });
    expect(keyAction(key('z', { ctrlKey: true }), false, true)).toEqual({ type: 'undo' });
    expect(keyAction(key('Delete'), false, true)).toEqual({ type: 'deleteSelected' });
    expect(keyAction(key('c', { ctrlKey: true }), false, true)).toEqual({ type: 'copy' });
    expect(keyAction(key('c', { ctrlKey: true }), false, false)).toBeNull();
    // In a comment field, Ctrl+C copies the selected text, never the picture.
    expect(keyAction(key('c', { ctrlKey: true }), true, true)).toBeNull();
  });
  it('while typing, letters and Enter are text; Ctrl+Enter and Escape still act', () => {
    expect(keyAction(key('r'), true, true)).toBeNull();
    expect(keyAction(key('Enter'), true, true)).toBeNull();
    expect(keyAction(key('Backspace'), true, true)).toBeNull();
    expect(keyAction(key('Enter', { ctrlKey: true }), true, true)).toEqual({ type: 'save', again: false });
    expect(keyAction(key('Enter', { ctrlKey: true, shiftKey: true }), true, true)).toEqual({ type: 'save', again: true });
    expect(keyAction(key('Escape'), true, true)).toEqual({ type: 'escape' });
  });
});

/** A pen that records what it was asked to draw. */
function recorder(): Pen & { calls: string[] } {
  const calls: string[] = [];
  const pen = {
    calls,
    strokeStyle: '', fillStyle: '', lineWidth: 0, lineCap: 'butt', lineJoin: 'miter', font: '', textAlign: 'start', textBaseline: 'alphabetic',
    beginPath: () => calls.push('begin'),
    moveTo: () => calls.push('moveTo'),
    lineTo: () => calls.push('lineTo'),
    closePath: () => calls.push('close'),
    stroke: () => calls.push('stroke'),
    fill: () => calls.push('fill'),
    strokeRect: (x: number, y: number, w: number, h: number) => calls.push(`rect ${x},${y},${w},${h}`),
    fillRect: () => calls.push('fillRect'),
    arc: (x: number, y: number) => calls.push(`arc ${x},${y}`),
    fillText: (s: string) => calls.push(`text ${s}`),
    measureText: (s: string) => ({ width: s.length * 7 }),
  };
  return pen as unknown as Pen & { calls: string[] };
}

describe('drawMarks', () => {
  it('numbers the marks 1..n in order, a badge on each, the box and the note drawn', () => {
    const marks: VeilMark[] = [
      { kind: 'rect', x: 5, y: 6, w: 20, h: 10, color: MARK_COLORS[0], comment: 'a' },
      { kind: 'pin', x: 50, y: 60, color: MARK_COLORS[1], comment: '' },
      { kind: 'text', x: 70, y: 80, color: MARK_COLORS[2], comment: 'trop petit\nseconde ligne' },
    ];
    const pen = recorder();
    drawMarks(pen, marks, 2);
    expect(pen.calls).toContain('rect 5,6,20,10');
    expect(pen.calls.filter((c) => c.startsWith('text ')).filter((c) => /^text \d$/.test(c))).toEqual(['text 1', 'text 2', 'text 3']);
    // Only the first line of a note is written on the picture.
    expect(pen.calls).toContain('text trop petit');
    expect(pen.calls).not.toContain('text seconde ligne');
  });
  it('scales the pen with the screen', () => {
    expect(penSizes(2).line).toBe(6);
    expect(penSizes(0.5).line).toBe(3);
  });
  it('comments are saved trimmed', () => {
    expect(marksForSave([{ kind: 'pin', x: 0, y: 0, color: '#000000', comment: '  ici \n' }])[0]?.comment).toBe('ici');
  });
});
