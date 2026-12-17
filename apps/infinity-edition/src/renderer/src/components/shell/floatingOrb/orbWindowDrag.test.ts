// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbWindowDrag — moving the floating orb's window with the pointer (doc 156).
 * Pinned: the travel is measured from the press on the screen; at most one
 * move per frame, the latest; the release sends the last position then `end`
 * exactly once; a press that is not the main button starts nothing.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { startOrbWindowDrag, type OrbDragPress } from './orbWindowDrag';

let frames: Array<() => void> = [];

beforeEach(() => {
  frames = [];
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => { frames.push(cb); return frames.length; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames[id - 1] = () => {}; });
});
afterEach(() => { vi.unstubAllGlobals(); });

const press = (over: Partial<OrbDragPress> = {}): OrbDragPress => ({
  button: 0, pointerId: 1, screenX: 100, screenY: 200, currentTarget: null, preventDefault: () => {}, ...over,
});
const pointer = (type: string, screenX: number, screenY: number, pointerId = 1) =>
  window.dispatchEvent(Object.assign(new Event(type), { screenX, screenY, pointerId }));
const runFrames = () => { const f = frames; frames = []; f.forEach(cb => cb()); };

describe('startOrbWindowDrag', () => {
  it('sends one move per frame, the latest, measured from the press', () => {
    const send = vi.fn();
    startOrbWindowDrag(press(), send);
    expect(send).toHaveBeenLastCalledWith({ phase: 'start' });
    pointer('pointermove', 110, 200);
    pointer('pointermove', 130, 190);
    expect(send).toHaveBeenCalledTimes(1);
    runFrames();
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenLastCalledWith({ phase: 'move', dx: 30, dy: -10 });
  });

  it('the release places it where the pointer let go, then ends once', () => {
    const send = vi.fn();
    const stop = startOrbWindowDrag(press(), send);
    pointer('pointermove', 105, 205);
    pointer('pointerup', 150, 250);
    expect(send.mock.calls.slice(-2)).toEqual([[{ phase: 'move', dx: 50, dy: 50 }], [{ phase: 'end' }]]);
    stop();
    pointer('pointermove', 400, 400);
    runFrames();
    expect(send.mock.calls.filter(([s]) => s.phase === 'end')).toHaveLength(1);
    expect(send).toHaveBeenLastCalledWith({ phase: 'end' });
  });

  it('ignores another pointer, and a press that is not the main button', () => {
    const send = vi.fn();
    startOrbWindowDrag(press({ button: 2 }), send);
    expect(send).not.toHaveBeenCalled();
    startOrbWindowDrag(press(), send);
    pointer('pointermove', 300, 300, 7);
    runFrames();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('ended early (unmount), it still ends, so the place is saved', () => {
    const send = vi.fn();
    const stop = startOrbWindowDrag(press(), send);
    pointer('pointermove', 120, 200);
    stop();
    expect(send.mock.calls.slice(-2)).toEqual([[{ phase: 'move', dx: 20, dy: 0 }], [{ phase: 'end' }]]);
  });
});
