// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CockpitPlaneLayer.test.tsx — the WIRING between an unplaced pin and the
 * camera: a card that arrives with no place is not drawn until the plane is
 * lookable, is placed against THAT camera at that moment, and "tidy
 * everything" lays the board out again.
 *
 * The first test at the level of the layer for this feature (doc 96 §11's
 * lesson: every piece was green, nobody had exercised the coupling). The
 * camera is driven through the real store — `attachCanvasElement` for the
 * viewport, `setCanvasPan`/`setCanvasZoom` for the view — never through spies
 * on the module's own exports, which `planeLookable` would not go through.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, act, cleanup } from '@testing-library/react';
import CockpitPlaneLayer from './CockpitPlaneLayer';
import {
  publishCards, pinCard, patchPin, getCockpitState, resetCockpitForTests, COCKPIT_ARRANGE_EVENT,
} from './cockpitStore';
import { cardKey, nextPlanePosition, HUD_STACK_H, PLANE_GAP } from './cockpitModel';
import {
  attachCanvasElement, setCanvasPan, setCanvasZoom, setCanvasNeutralized,
  markCanvasBootSettled, resetPlaneLookableForTests,
} from '../canvasPan';
import { resetCockpitFieldsForTests } from './useCockpitFields';
import { resetCockpitPaletteForTests } from './useCockpitPalette';

const SRC = 'agent:test';
const VP = { w: 1200, h: 800 };
const canvasEl = { clientWidth: VP.w, clientHeight: VP.h } as unknown as HTMLElement;

/**
 * The cards the source has published so far. A publish is a module's FULL
 * snapshot and replaces the previous one, so seeding one card at a time would
 * drop the last card each time: the list is cumulative, as a real module's is.
 */
let published: Array<{ id: string; title: string; seenAt: string; lines: string[]; tone: 'live' }> = [];

function seed(id: string, title: string) {
  published = [...published, { id, title, seenAt: new Date().toISOString(), lines: ['3 files'], tone: 'live' }];
  publishCards(SRC, published, Date.now());
}

/** An agent's arrival: pinned on the plane with no place, as the door does. */
function arrive(id: string, title = id) {
  seed(id, title);
  pinCard(SRC, id, { level: 'plane', unlessDismissed: true });
}

function pinOf(id: string) {
  return getCockpitState().pins[cardKey(SRC, id)]!;
}

beforeEach(() => {
  published = [];
  resetCockpitForTests();
  resetCockpitFieldsForTests();
  resetCockpitPaletteForTests();
  resetPlaneLookableForTests();
  setCanvasNeutralized(false);
  attachCanvasElement(null);
  setCanvasPan(0, 0);
  setCanvasZoom(1);
  localStorage.setItem('mnemo_lang', 'en');
});
afterEach(() => {
  cleanup();
  resetPlaneLookableForTests();
  setCanvasNeutralized(false);
  attachCanvasElement(null);
  vi.restoreAllMocks();
});

describe('a card that arrives with no place', () => {
  it('is not drawn, and stays unplaced, while the boot has not restored the camera', () => {
    attachCanvasElement(canvasEl);
    arrive('a', 'Session A');
    render(<CockpitPlaneLayer showCards />);
    expect(screen.queryByText('Session A')).toBeNull();
    expect(pinOf('a').unplaced).toBe(true);
  });

  it('is placed top-right of the camera the moment the boot settles, and drawn there', () => {
    attachCanvasElement(canvasEl);
    setCanvasPan(-3000, -1200);
    setCanvasZoom(0.5);
    arrive('a', 'Session A');
    render(<CockpitPlaneLayer showCards />);
    act(() => { markCanvasBootSettled(); });
    const pin = pinOf('a');
    expect('unplaced' in pin).toBe(false);
    expect({ x: pin.x, y: pin.y }).toEqual(nextPlanePosition([], { x: -3000, y: -1200 }, 0.5, VP));
    expect(screen.getByText('Session A')).toBeTruthy();
  });

  it('waits behind a maximized window and is placed in the view that reappears', () => {
    attachCanvasElement(canvasEl);
    markCanvasBootSettled();
    setCanvasNeutralized(true, 'chat');
    arrive('a', 'Session A');
    render(<CockpitPlaneLayer showCards />);
    // 🚨 Not placed against the neutralized `0 / 1` the store answers with.
    expect(pinOf('a').unplaced).toBe(true);
    setCanvasPan(-500, -300);
    act(() => { setCanvasNeutralized(false); });
    const pin = pinOf('a');
    expect({ x: pin.x, y: pin.y }).toEqual(nextPlanePosition([], { x: -500, y: -300 }, 1, VP));
  });

  it('stacks below the card already drawn, in one write for a batch', () => {
    attachCanvasElement(canvasEl);
    markCanvasBootSettled();
    arrive('a', 'Session A');
    render(<CockpitPlaneLayer showCards />);
    const first = pinOf('a');
    act(() => { arrive('b', 'Session B'); });
    const second = pinOf('b');
    expect(second.x).toBe(first.x);
    // jsdom lays nothing out, so the drawn card measures 0 and the step is the
    // estimate — the measured path is pinned in planeColumn.test.ts.
    expect(second.y).toBe(first.y + HUD_STACK_H + PLANE_GAP);
    expect(screen.getByText('Session B')).toBeTruthy();
  });

  it('is placed even when no card is drawn yet (the keeper mounts on pending alone)', () => {
    attachCanvasElement(canvasEl);
    markCanvasBootSettled();
    arrive('only', 'Only one');
    render(<CockpitPlaneLayer showCards />);
    expect('unplaced' in pinOf('only')).toBe(false);
    expect(screen.getByText('Only one')).toBeTruthy();
  });
});

describe('which cards this board draws', () => {
  /**
   * 🚨 A null active id is "unknown", as the prop says: nothing is filtered
   * out. Deriving from it emptied the board and the pending placements with
   * it (sweep 2026-09-23) — and until the verifier pass no test passed the
   * desktops with a null id, so the rule was held by nothing.
   */
  it('an unknown active desktop filters nothing: every card is drawn, anchored or not', () => {
    attachCanvasElement(canvasEl);
    markCanvasBootSettled();
    seed('a', 'Session A');
    pinCard(SRC, 'a', { level: 'plane', at: { x: 10, y: 10 } });
    patchPin(cardKey(SRC, 'a'), { desktopId: 'd2' });
    seed('b', 'Session B');
    pinCard(SRC, 'b', { level: 'plane', at: { x: 10, y: 300 } });
    const desktops = [{ id: 'd1', name: 'Dev', project: 'p1' }, { id: 'd2', name: 'SEO', project: 'p2' }];
    render(<CockpitPlaneLayer showCards desktops={desktops} activeDesktopId={null} />);
    expect(screen.getByText('Session A')).toBeTruthy();
    expect(screen.getByText('Session B')).toBeTruthy();
    cleanup();
    // With a KNOWN active desktop, the card anchored elsewhere is not drawn here.
    render(<CockpitPlaneLayer showCards desktops={desktops} activeDesktopId="d1" />);
    expect(screen.queryByText('Session A')).toBeNull();
    expect(screen.getByText('Session B')).toBeTruthy();
  });
});

describe('tidy everything', () => {
  it('lays the drawn cards out again in the column of the CURRENT camera, and leaves a frozen one', () => {
    attachCanvasElement(canvasEl);
    markCanvasBootSettled();
    seed('a', 'Session A'); pinCard(SRC, 'a', { level: 'plane', at: { x: 5000, y: 5000 } });
    seed('b', 'Session B'); pinCard(SRC, 'b', { level: 'plane', at: { x: -900, y: 40 } });
    seed('ice', 'Frozen'); pinCard(SRC, 'ice', { level: 'plane', at: { x: 77, y: 88 } });
    patchPin(cardKey(SRC, 'ice'), { locked: true });
    render(<CockpitPlaneLayer showCards />);
    setCanvasPan(-2000, -400);
    act(() => { window.dispatchEvent(new Event(COCKPIT_ARRANGE_EVENT)); });
    const top = nextPlanePosition([], { x: -2000, y: -400 }, 1, VP);
    const a = pinOf('a');
    const b = pinOf('b');
    expect({ x: a.x, y: a.y }).toEqual(top);
    expect(b.x).toBe(top.x);
    expect(b.y).toBeGreaterThan(a.y);
    expect({ x: pinOf('ice').x, y: pinOf('ice').y }).toEqual({ x: 77, y: 88 });
  });

  it('does nothing behind a maximized window', () => {
    attachCanvasElement(canvasEl);
    markCanvasBootSettled();
    seed('a', 'Session A'); pinCard(SRC, 'a', { level: 'plane', at: { x: 5000, y: 5000 } });
    render(<CockpitPlaneLayer showCards />);
    setCanvasNeutralized(true, 'chat');
    act(() => { window.dispatchEvent(new Event(COCKPIT_ARRANGE_EVENT)); });
    expect({ x: pinOf('a').x, y: pinOf('a').y }).toEqual({ x: 5000, y: 5000 });
  });

  it('stops listening once unmounted', () => {
    attachCanvasElement(canvasEl);
    markCanvasBootSettled();
    seed('a', 'Session A'); pinCard(SRC, 'a', { level: 'plane', at: { x: 5000, y: 5000 } });
    const view = render(<CockpitPlaneLayer showCards />);
    view.unmount();
    act(() => { window.dispatchEvent(new Event(COCKPIT_ARRANGE_EVENT)); });
    expect({ x: pinOf('a').x, y: pinOf('a').y }).toEqual({ x: 5000, y: 5000 });
  });
});
