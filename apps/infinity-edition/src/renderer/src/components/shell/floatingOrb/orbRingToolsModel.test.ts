// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import {
  ringToolSlots, ringRowArea, RING_TOOL_GAP, RING_TOOLS_ROOM_ABOVE, coerceDetachTarget, readOrbDetachTarget, writeOrbDetachTarget, useOrbDetachTarget,
} from './orbRingToolsModel';

describe('ringToolSlots', () => {
  it('one icon sits straight OVER the ring, just outside its edge (Tony: « je les veux au-dessus »)', () => {
    const [s] = ringToolSlots(1, 168);
    expect(s?.dx).toBeCloseTo(0, 5);
    expect(s?.dy).toBeCloseTo(-(168 / 2 + RING_TOOL_GAP), 5);
  });

  it('the row is left to right, symmetric around the highest point, all over the centre', () => {
    const slots = ringToolSlots(3, 168);
    expect(slots.map(s => Math.sign(Math.round(s.dx)) || 0)).toEqual([-1, 0, 1]);
    expect(slots[0]!.dx).toBeCloseTo(-slots[2]!.dx, 5);
    expect(slots[0]!.dy).toBeCloseTo(slots[2]!.dy, 5);
    for (const s of slots) expect(s.dy).toBeLessThan(0);
  });

  it('a resting orb keeps the row’s room at the top of its area', () => {
    expect(ringRowArea({ x: 0, y: 40, width: 800, height: 600 })).toEqual({ x: 0, y: 40 + RING_TOOLS_ROOM_ABOVE, width: 800, height: 600 - RING_TOOLS_ROOM_ABOVE });
    expect(ringRowArea({ x: 0, y: 0, width: 10, height: 10 }).height).toBe(0);
  });

  it('every icon is on the same circle: the arc follows the ring', () => {
    const r = 168 / 2 + RING_TOOL_GAP;
    for (const s of ringToolSlots(5, 168)) expect(Math.hypot(s.dx, s.dy)).toBeCloseTo(r, 1);
  });

  it('neighbours never overlap at five icons', () => {
    const slots = ringToolSlots(5, 168);
    for (let i = 1; i < slots.length; i++) {
      const d = Math.hypot(slots[i]!.dx - slots[i - 1]!.dx, slots[i]!.dy - slots[i - 1]!.dy);
      expect(d).toBeGreaterThan(26);
    }
  });
});

describe('the detach choice', () => {
  beforeEach(() => { localStorage.clear(); });

  it('absent, garbage or a place no longer offered reads as above every app', () => {
    expect(readOrbDetachTarget()).toBe('desktop');
    expect(coerceDetachTarget('elsewhere')).toBe('desktop');
    expect(coerceDetachTarget(null)).toBe('desktop');
    localStorage.setItem('mnemo:orb_detach_target', '{"x":1}');
    expect(readOrbDetachTarget()).toBe('desktop');
  });

  it('a choice is kept across reads', () => {
    writeOrbDetachTarget('screen');
    expect(readOrbDetachTarget()).toBe('screen');
  });

  it('every orb of the window follows a choice made in another', () => {
    const a = renderHook(() => useOrbDetachTarget());
    const b = renderHook(() => useOrbDetachTarget());
    act(() => { a.result.current.setTarget('screen'); });
    expect(b.result.current.target).toBe('screen');
  });
});
