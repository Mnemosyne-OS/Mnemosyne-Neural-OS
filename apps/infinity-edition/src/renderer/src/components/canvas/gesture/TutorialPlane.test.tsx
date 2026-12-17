// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TutorialPlane.test.tsx — the practice board follows what the engine sends
 * the studio: it pans, zooms around the screen centre, recentres, and slides
 * between three desktops (2026-10-01: « un widget qui se déplace sur le
 * plan »).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, act, cleanup } from '@testing-library/react';
import TutorialPlane from './TutorialPlane';
import { sendToStudioPlane } from './gestureStudioStatus';
import { setGestureCursor, hideGestureCursor } from './gestureCursorStatus';
import { setGestureEngineStatus } from './gestureEngineStatus';
import { stepPlane, INITIAL_PLANE, PLANE_SCALE_MAX, PLANE_SCALE_MIN, PLANE_SCROLL_MAX, PLANE_CARDS } from './tutorialPlaneModel';
import { setLang } from '../../../i18n/useI18n';

beforeEach(() => { cleanup(); setLang('en'); hideGestureCursor(); });

/** Put the aim on (or off) the big note: jsdom lays nothing out. */
function aimAtNote(on: boolean) {
  const note = screen.getByTestId('gesture-tutorial-big-note');
  note.getBoundingClientRect = () => ({ left: 100, right: 500, top: 100, bottom: 400, width: 400, height: 300, x: 100, y: 100, toJSON: () => ({}) });
  act(() => setGestureCursor({ visible: true, screenX: on ? 300 : 700, screenY: 200, hoverTargetId: null, holdProgress: 0 }));
}

describe('stepPlane', () => {
  it('pans by the hand, frame by frame', () => {
    const v = stepPlane(stepPlane(INITIAL_PLANE, { kind: 'pan', dx: 10, dy: -4 }), { kind: 'pan', dx: 5, dy: 0 });
    expect(v).toMatchObject({ x: 15, y: -4, glide: false });
  });

  it('zooms around the screen centre, within bounds', () => {
    const v = stepPlane({ ...INITIAL_PLANE, x: 100, y: -50 }, { kind: 'zoom', factor: 2 });
    expect(v).toMatchObject({ scale: 2, x: 200, y: -100 });
    expect(stepPlane(INITIAL_PLANE, { kind: 'zoom', factor: 100 }).scale).toBe(PLANE_SCALE_MAX);
    expect(stepPlane(INITIAL_PLANE, { kind: 'zoom', factor: 0.001 }).scale).toBe(PLANE_SCALE_MIN);
  });

  it('a clamped zoom moves the offset only as far as the scale moved', () => {
    const v = stepPlane({ ...INITIAL_PLANE, scale: 2, x: 100, y: 0 }, { kind: 'zoom', factor: 10 });
    expect(v.scale).toBe(PLANE_SCALE_MAX);
    expect(v.x).toBeCloseTo(100 * (PLANE_SCALE_MAX / 2), 6);
  });

  it('recentres with a glide', () => {
    expect(stepPlane({ ...INITIAL_PLANE, x: 40, y: 9, scale: 2 }, { kind: 'recenter' }))
      .toMatchObject({ x: 0, y: 0, scale: 1, glide: true });
  });

  it('desktops wrap both ways', () => {
    expect(stepPlane(INITIAL_PLANE, { kind: 'desktop', direction: -1 }).desk).toBe(2);
    expect(stepPlane({ ...INITIAL_PLANE, desk: 2 }, { kind: 'desktop', direction: 1 }).desk).toBe(0);
  });

  it('the V scrolls the note within its length', () => {
    expect(stepPlane(INITIAL_PLANE, { kind: 'scroll', dy: 60 }).scroll).toBe(60);
    expect(stepPlane(INITIAL_PLANE, { kind: 'scroll', dy: -60 }).scroll).toBe(0);
    expect(stepPlane(INITIAL_PLANE, { kind: 'scroll', dy: 1e6 }).scroll).toBe(PLANE_SCROLL_MAX);
  });

  it('a snap closes the front window of the desktop in front; recentring brings them back', () => {
    let v = stepPlane({ ...INITIAL_PLANE, desk: 1 }, { kind: 'close' });
    expect(v.closed).toEqual([0, 1, 0]);
    for (let i = 0; i < 5; i++) v = stepPlane(v, { kind: 'close' });
    expect(v.closed[1]).toBe(PLANE_CARDS);
    expect(stepPlane(v, { kind: 'recenter' }).closed).toEqual([0, 0, 0]);
  });

  it('three fingers toggle the pad, and a snap closes the pad before any window', () => {
    const open = stepPlane(INITIAL_PLANE, { kind: 'pad' });
    expect(open.padOpen).toBe(true);
    const snapped = stepPlane(open, { kind: 'close' });
    expect(snapped).toMatchObject({ padOpen: false, closed: [0, 0, 0] });
    expect(stepPlane(open, { kind: 'pad' }).padOpen).toBe(false);
  });

  it('a spread puts the front window full screen and back; a fist or a recentre takes it down', () => {
    const full = stepPlane(INITIAL_PLANE, { kind: 'fullscreen' });
    expect(full.full).toBe(true);
    expect(stepPlane(full, { kind: 'fullscreen' }).full).toBe(false);
    expect(stepPlane(full, { kind: 'close' })).toMatchObject({ full: false, closed: [0, 0, 0] });
    expect(stepPlane(full, { kind: 'recenter' }).full).toBe(false);
  });

  it('a number it cannot read changes nothing', () => {
    expect(stepPlane(INITIAL_PLANE, { kind: 'pan', dx: NaN, dy: 1 })).toBe(INITIAL_PLANE);
    expect(stepPlane(INITIAL_PLANE, { kind: 'zoom', factor: 0 })).toBe(INITIAL_PLANE);
  });
});

describe('TutorialPlane', () => {
  it('moves its widgets with what the engine sends', () => {
    render(<TutorialPlane />);
    act(() => sendToStudioPlane({ kind: 'pan', dx: 30, dy: 12 }));
    expect(screen.getByTestId('gesture-tutorial-world').style.transform).toBe('translate(30px, 12px) scale(1)');
  });

  it('says which desktop is in front, and switches', () => {
    render(<TutorialPlane />);
    expect(screen.getByTestId('gesture-tutorial-desk-label').textContent).toBe('Desktop 1 of 3');
    act(() => sendToStudioPlane({ kind: 'desktop', direction: 1 }));
    expect(screen.getByTestId('gesture-tutorial-desk-label').textContent).toBe('Desktop 2 of 3');
  });

  it('the big note scrolls with the V, readable lines and a moving thumb', () => {
    render(<TutorialPlane bigNote />);
    aimAtNote(true);
    expect(screen.getByText('Line 1')).toBeTruthy();
    const thumbTop = () => screen.getByTestId('gesture-tutorial-big-note-thumb').style.top;
    const before = thumbTop();
    act(() => sendToStudioPlane({ kind: 'scroll', dy: 200 }));
    expect(screen.getByTestId('gesture-tutorial-big-note-text').style.transform).toBe('translateY(-200px)');
    expect(thumbTop()).not.toBe(before);
  });

  it('a V pushing against the top of the note scrolls nothing and ticks nothing', () => {
    let ticks = 0;
    render(<TutorialPlane bigNote onScrolled={() => { ticks++; }} />);
    aimAtNote(true);
    act(() => sendToStudioPlane({ kind: 'scroll', dy: -80 }));
    expect(ticks).toBe(0);
    act(() => sendToStudioPlane({ kind: 'scroll', dy: 80 }));
    expect(ticks).toBe(1);
  });

  it('the finger off the note: the V scrolls nothing', () => {
    render(<TutorialPlane bigNote />);
    aimAtNote(false);
    act(() => sendToStudioPlane({ kind: 'scroll', dy: 200 }));
    expect(screen.getByTestId('gesture-tutorial-big-note-text').style.transform).toBe('translateY(0px)');
  });

  it('on the scroll step the widgets behind stay put, whatever else arrives', () => {
    render(<TutorialPlane bigNote />);
    aimAtNote(true);
    act(() => sendToStudioPlane({ kind: 'pan', dx: 50, dy: 50 }));
    act(() => sendToStudioPlane({ kind: 'close' }));
    expect(screen.getByTestId('gesture-tutorial-world').style.transform).toBe('translate(0px, 0px) scale(1)');
    expect(screen.getByTestId('gesture-tutorial-card-notes')).toBeTruthy();
  });

  it('the mock pad lives on the pad step only, and closes when the step changes', () => {
    const { rerender } = render(<TutorialPlane />);
    act(() => sendToStudioPlane({ kind: 'pad' }));
    expect(screen.queryByTestId('gesture-tutorial-pad')).toBeNull();
    rerender(<TutorialPlane padStep />);
    act(() => sendToStudioPlane({ kind: 'pad' }));
    expect(screen.getByTestId('gesture-tutorial-pad')).toBeTruthy();
    rerender(<TutorialPlane />);
    expect(screen.queryByTestId('gesture-tutorial-pad')).toBeNull();
    // The first snap on the next step closes a window, not a pad.
    act(() => sendToStudioPlane({ kind: 'close' }));
    expect(screen.queryByTestId('gesture-tutorial-card-notes')).toBeNull();
  });

  it('the pad tiles are named, aimable, and a press opens the app and closes the pad', () => {
    render(<TutorialPlane padStep />);
    act(() => sendToStudioPlane({ kind: 'pad' }));
    const tile = screen.getByTestId('gesture-tutorial-pad-app-3');
    expect(tile.textContent).toBe('App 3');
    expect(tile.getAttribute('data-gesture-button')).toBe('tutorial-pad-app-3');
    act(() => { tile.click(); });
    expect(screen.queryByTestId('gesture-tutorial-pad')).toBeNull();
    expect(screen.getByTestId('gesture-tutorial-opened').textContent).toBe('App 3 opened');
  });

  it('the aim near a card corner offers a grip; a pinch carries the card, not the board', () => {
    let moved = 0;
    render(<TutorialPlane onWindowMoved={() => { moved++; }} />);
    const card = screen.getByTestId('gesture-tutorial-card-notes');
    card.getBoundingClientRect = () => ({ left: 200, top: 300, right: 430, bottom: 496, width: 230, height: 196, x: 200, y: 300, toJSON: () => ({}) });
    act(() => setGestureCursor({ visible: true, screenX: 210, screenY: 305, hoverTargetId: null, holdProgress: 0 }));
    expect(screen.getByTestId('gesture-tutorial-grip').hasAttribute('data-locked')).toBe(false);
    act(() => setGestureEngineStatus({ kind: 'grabbing' }));
    expect(screen.getByTestId('gesture-tutorial-grip').hasAttribute('data-locked')).toBe(true);
    const before = card.style.left;
    act(() => sendToStudioPlane({ kind: 'pan', dx: 60, dy: 0 }));
    expect(screen.getByTestId('gesture-tutorial-card-notes').style.left).not.toBe(before);
    expect(screen.getByTestId('gesture-tutorial-world').style.transform).toBe('translate(0px, 0px) scale(1)');
    expect(moved).toBe(1);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    act(() => sendToStudioPlane({ kind: 'pan', dx: 30, dy: 0 }));
    expect(screen.getByTestId('gesture-tutorial-world').style.transform).toBe('translate(30px, 0px) scale(1)');
  });

  it('far from any corner: no grip, and a pinch pans the board', () => {
    render(<TutorialPlane />);
    act(() => setGestureCursor({ visible: true, screenX: 5000, screenY: 5000, hoverTargetId: null, holdProgress: 0 }));
    expect(screen.queryByTestId('gesture-tutorial-grip')).toBeNull();
    act(() => setGestureEngineStatus({ kind: 'grabbing' }));
    act(() => sendToStudioPlane({ kind: 'pan', dx: 20, dy: 0 }));
    expect(screen.getByTestId('gesture-tutorial-world').style.transform).toBe('translate(20px, 0px) scale(1)');
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
  });

  it('no big note outside the scroll step', () => {
    render(<TutorialPlane />);
    expect(screen.queryByTestId('gesture-tutorial-big-note')).toBeNull();
  });

  it('a snap takes the front window off the board', () => {
    render(<TutorialPlane />);
    expect(screen.getByTestId('gesture-tutorial-card-notes')).toBeTruthy();
    act(() => sendToStudioPlane({ kind: 'close' }));
    expect(screen.queryByTestId('gesture-tutorial-card-notes')).toBeNull();
  });
});
