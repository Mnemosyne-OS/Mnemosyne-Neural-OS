// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * windowGrip.test.ts — the corner a hand may take a window by, and the ring
 * that says so.
 */
import { describe, it, expect } from 'vitest';
import {
  gripAt, windowCorners, setWindowGrip, clearWindowGrip, WINDOW_GRIP_EVENT, GRIP_RADIUS,
  stepGripOffer, GRIP_KEEP_RADIUS, GRIP_GRACE_MS,
} from './windowGrip';

describe('gripAt', () => {
  const corners = [{ id: 'notes', x: 100, y: 100 }, { id: 'chat', x: 130, y: 100 }];
  it('the nearest corner within the radius', () => {
    expect(gripAt(125, 102, corners)?.id).toBe('chat');
    expect(gripAt(100, 100 + GRIP_RADIUS, corners)?.id).toBe('notes');
  });
  it('nothing past the radius, nothing for a point it cannot read', () => {
    expect(gripAt(100, 100 + GRIP_RADIUS + 1, [{ id: 'notes', x: 100, y: 100 }])).toBeNull();
    expect(gripAt(NaN, 100, corners)).toBeNull();
  });
});

describe('windowCorners', () => {
  it('reads every visible window, skips hidden and unmeasured ones', () => {
    document.body.innerHTML = '';
    const mk = (id: string, left: number, top: number, w = 300, hidden = false) => {
      const el = document.createElement('div');
      el.setAttribute('data-widget-id', id);
      if (hidden) el.style.display = 'none';
      el.getBoundingClientRect = () => ({ left, top, width: w, height: 200, right: left + w, bottom: top + 200, x: left, y: top, toJSON: () => ({}) });
      document.body.appendChild(el);
    };
    mk('notes', 10, 20); mk('chat', 400, 50, 300, true); mk('ghost', 0, 0, 0);
    expect(windowCorners()).toEqual([{ id: 'notes', x: 10, y: 20 }]);
  });
});

describe('the ring', () => {
  it('is sent once per change, never repeated', () => {
    const seen: unknown[] = [];
    const on = (e: Event) => seen.push((e as CustomEvent).detail);
    window.addEventListener(WINDOW_GRIP_EVENT, on);
    try {
      setWindowGrip({ id: 'notes', x: 1, y: 2, locked: false });
      setWindowGrip({ id: 'notes', x: 1, y: 2, locked: false });
      setWindowGrip({ id: 'notes', x: 1, y: 2, locked: true });
      clearWindowGrip();
    } finally {
      window.removeEventListener(WINDOW_GRIP_EVENT, on);
    }
    expect(seen).toHaveLength(3);
  });
});


describe('stepGripOffer (field report: « la prise des coins marche pas très bien »)', () => {
  const notes = { id: 'notes', x: 100, y: 100 };
  const offered = () => stepGripOffer(null, 100, 100, [notes], 0);
  it('offers a corner only close to it', () => {
    expect(offered()?.corner.id).toBe('notes');
    expect(stepGripOffer(null, 100, 100 + GRIP_RADIUS + 1, [notes], 0)).toBeNull();
  });
  it('keeps the offer while the pinch closing pulls the aim away, within the keep radius', () => {
    const kept = stepGripOffer(offered(), 100, 100 + GRIP_KEEP_RADIUS, [notes], 5000);
    expect(kept?.corner.id).toBe('notes');
    expect(kept?.seenT).toBe(5000);
  });
  it('past the keep radius, a short grace, then nothing', () => {
    const far = 100 + GRIP_KEEP_RADIUS + 1;
    expect(stepGripOffer(offered(), 100, far, [notes], GRIP_GRACE_MS)?.corner.id).toBe('notes');
    expect(stepGripOffer(offered(), 100, far, [notes], GRIP_GRACE_MS + 1)).toBeNull();
  });
  it('a grace frame does not refresh the time it was last held', () => {
    const graced = stepGripOffer(offered(), 100, 900, [notes], 300);
    expect(graced?.seenT).toBe(0);
  });
  it('follows a window that moved, drops one that closed', () => {
    expect(stepGripOffer(offered(), 160, 100, [{ id: 'notes', x: 150, y: 100 }], 10)?.corner.x).toBe(150);
    expect(stepGripOffer(offered(), 100, 100 + GRIP_RADIUS + 5, [], 10)).toBeNull();
  });
  it('a new corner close by wins over the one kept', () => {
    const chat = { id: 'chat', x: 100, y: 180 };
    expect(stepGripOffer(offered(), 100, 180, [notes, chat], 10)?.corner.id).toBe('chat');
  });
});
