// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * gestureClients.test.ts — the contract (doc 106 §32): only the app in front
 * receives, only what it declared, and a declaration is checked.
 */
import { describe, it, expect, afterEach } from 'vitest';
import {
  registerGestureClient, gestureClientFor, frontGestureClient, frontTakes, sendGesture, sendDrag,
  validateTakes, type GestureMessage,
} from './gestureClients';
import { setCanvasNeutralized } from '../canvasPan';

const offs: Array<() => void> = [];
afterEach(() => {
  while (offs.length) offs.pop()?.();
  setCanvasNeutralized(false);
});

function client(takes: Parameters<typeof registerGestureClient>[1]['takes'], answer = true) {
  const seen: GestureMessage[] = [];
  const c = { takes, receive: (m: GestureMessage) => { seen.push(m); return answer; } };
  return { c, seen };
}

describe('only the app in front receives (rule 2)', () => {
  it('a registered app that is not in front receives nothing; the board takes the step', () => {
    const { c, seen } = client(['orbit', 'zoom']);
    offs.push(registerGestureClient('body-atlas', c));
    expect(frontGestureClient()).toBeNull();
    expect(sendGesture({ kind: 'zoom', factor: 2 })).toBeNull();
    expect(sendDrag(3, 4)).toBeNull();
    expect(seen).toEqual([]);
  });
  it('in front (fullscreen), it receives what it declared', () => {
    const { c, seen } = client(['orbit', 'zoom']);
    offs.push(registerGestureClient('body-atlas', c));
    setCanvasNeutralized(true, 'body-atlas');
    expect(sendGesture({ kind: 'zoom', factor: 2 })).toBe(true);
    expect(seen).toEqual([{ kind: 'zoom', factor: 2 }]);
  });
});

describe('the declaration decides (rule 6)', () => {
  it('an undeclared gesture is never sent: null, the board takes it', () => {
    const { c, seen } = client(['zoom']);
    offs.push(registerGestureClient('app', c));
    setCanvasNeutralized(true, 'app');
    expect(sendGesture({ kind: 'depth', factor: 1.1 })).toBeNull();
    expect(frontTakes('depth')).toBe(false);
    expect(frontTakes('zoom')).toBe(true);
    expect(seen).toEqual([]);
  });
  it('a declared gesture the app could not apply reports false, never null', () => {
    const { c } = client(['recenter'], false);
    offs.push(registerGestureClient('app', c));
    setCanvasNeutralized(true, 'app');
    expect(sendGesture({ kind: 'recenter' })).toBe(false);
  });
  it('a drag is a turn for an app that takes orbit, a move for one that takes pan', () => {
    const turn = client(['orbit']);
    offs.push(registerGestureClient('a', turn.c));
    setCanvasNeutralized(true, 'a');
    sendDrag(5, 6);
    expect(turn.seen).toEqual([{ kind: 'orbit', dx: 5, dy: 6 }]);
    const move = client(['pan']);
    offs.push(registerGestureClient('b', move.c));
    setCanvasNeutralized(true, 'b');
    sendDrag(7, 8);
    expect(move.seen).toEqual([{ kind: 'pan', dx: 7, dy: 8 }]);
  });
});

describe('registration', () => {
  it('the last registration wins, and an old unregister never removes the new one', () => {
    const first = client(['zoom']);
    const second = client(['pan']);
    const offFirst = registerGestureClient('neural', first.c);
    offs.push(registerGestureClient('neural', second.c));
    offFirst();
    expect(gestureClientFor('neural')).toBe(second.c);
  });
});

describe('validateTakes (a manifest, lot 1)', () => {
  it('keeps known names, once each', () => {
    expect(validateTakes(['orbit', 'depth', 'orbit'])).toEqual({ ok: true, takes: ['orbit', 'depth'] });
  });
  it('refuses an unknown name instead of dropping it', () => {
    const r = validateTakes(['orbit', 'fly']);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain('fly');
  });
  it('refuses orbit and pan together: one hand move, one meaning', () => {
    expect(validateTakes(['orbit', 'pan']).ok).toBe(false);
  });
  it('refuses what is not a list, and the OS gestures are not in the list', () => {
    expect(validateTakes('orbit').ok).toBe(false);
    expect(validateTakes(['close']).ok).toBe(false);
    expect(validateTakes(['fullscreen']).ok).toBe(false);
  });
});
