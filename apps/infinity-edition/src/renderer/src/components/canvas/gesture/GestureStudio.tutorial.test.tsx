// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureStudio.tutorial.test.tsx — the tutorial tab of the gesture studio
 * (was GestureImmersiveTutorial.test.tsx until 2026-10-01): the select step
 * can be completed.
 *
 * 🚨 The walkthrough covers the dock, so its select step used to wait for a
 * hold on an icon that could not be reached (doc 106 §27.3). It now offers a
 * practice target and ticks on the engine's practice confirm (§28.1).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import GestureStudio from './GestureStudio';
import { announceGestureAction, setGestureEngineStatus } from './gestureEngineStatus';
import { sendToStudioPlane } from './gestureStudioStatus';
import { setGestureCursor, hideGestureCursor } from './gestureCursorStatus';
import { buildSteps } from './gestureTutorialSteps';
import { DEFAULT_GESTURE_ASSIGNMENTS } from '../../../../../shared/gesture/gestureSettingsModel';
import { setLang } from '../../../i18n/useI18n';
import en from '../../../i18n/locales/en.json';

beforeEach(() => { cleanup(); setLang('en'); setGestureEngineStatus({ kind: 'tracking' }); });

/** The studio opened on its tutorial tab, as Settings opens it. */
function TutorialTab() {
  return (
    <GestureStudio
      assignments={DEFAULT_GESTURE_ASSIGNMENTS}
      learned={{}}
      onSaveLearned={async () => true}
      pinchOpen={0.075}
      initialMode="tutorial"
      onClose={() => {}}
    />
  );
}

/** Press Next until the step `id` is on screen. */
function goTo(id: string) {
  const n = buildSteps(DEFAULT_GESTURE_ASSIGNMENTS).findIndex(s => s.id === id);
  for (let i = 0; i < n; i++) fireEvent.click(screen.getByRole('button', { name: en.gestures.tutorial.next }));
}

function toSelectStep() {
  render(<TutorialTab />);
  goTo('select');
}

describe('the select step', () => {
  it('opens on it, with its practice target, and the target leaves with the step', () => {
    render(<TutorialTab />);
    expect(screen.getByTestId('gesture-practice-target')).toBeTruthy();
    expect(screen.getByText(en.gestures.tutorial.selectPinch)).toBeTruthy();
    goTo('pan');
    expect(screen.queryByTestId('gesture-practice-target')).toBeNull();
  });

  it('ticks when the engine confirms a practice, and not on a real launch', () => {
    toSelectStep();
    act(() => announceGestureAction({ kind: 'launch', id: 'notes' }));
    expect(screen.queryByText(en.gestures.tutorial.success)).toBeNull();
    act(() => announceGestureAction({ kind: 'practice' }));
    expect(screen.getByText(en.gestures.tutorial.success)).toBeTruthy();
  });
});

describe('the merged walkthrough (2026-10-01)', () => {
  it('the order asked: select, move the board, move a window, full screen (2026-10-01)', () => {
    expect(buildSteps(DEFAULT_GESTURE_ASSIGNMENTS).slice(0, 4).map(s => s.id))
      .toEqual(['select', 'pan', 'moveWindow', 'fullscreen']);
  });

  it('the full screen step ticks when the practice board receives the spread', () => {
    render(<TutorialTab />);
    goTo('fullscreen');
    expect(screen.getByText(en.gestures.tutorial.full)).toBeTruthy();
    // The move, drawn (« faut mettre une illustration du mouvement »).
    expect(screen.getByTestId('gesture-spread-illustration')).toBeTruthy();
    act(() => sendToStudioPlane({ kind: 'fullscreen' }));
    expect(screen.getByText(en.gestures.tutorial.success)).toBeTruthy();
    expect(screen.getByTestId('gesture-tutorial-full')).toBeTruthy();
  });

  it('the pad and close steps tick when the practice board receives them', () => {
    render(<TutorialTab />);
    goTo('pad');
    act(() => sendToStudioPlane({ kind: 'close' }));
    expect(screen.queryByText(en.gestures.tutorial.success)).toBeNull();
    act(() => sendToStudioPlane({ kind: 'pad' }));
    expect(screen.getByText(en.gestures.tutorial.success)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: en.gestures.tutorial.next }));
    act(() => sendToStudioPlane({ kind: 'close' }));
    expect(screen.getByText(en.gestures.tutorial.success)).toBeTruthy();
  });

  it('the scroll step ticks only when the V scrolls the note, the finger on it', () => {
    render(<TutorialTab />);
    goTo('scroll');
    const note = screen.getByTestId('gesture-tutorial-big-note');
    note.getBoundingClientRect = () => ({ left: 100, right: 500, top: 100, bottom: 400, width: 400, height: 300, x: 100, y: 100, toJSON: () => ({}) });
    act(() => setGestureEngineStatus({ kind: 'scrolling' } as never));
    act(() => setGestureCursor({ visible: true, screenX: 700, screenY: 200, hoverTargetId: null, holdProgress: 0 }));
    act(() => sendToStudioPlane({ kind: 'scroll', dy: 80 }));
    expect(screen.queryByText(en.gestures.tutorial.success)).toBeNull();
    act(() => setGestureCursor({ visible: true, screenX: 300, screenY: 200, hoverTargetId: null, holdProgress: 0 }));
    act(() => sendToStudioPlane({ kind: 'scroll', dy: 80 }));
    expect(screen.getByText(en.gestures.tutorial.success)).toBeTruthy();
    hideGestureCursor();
  });
});

describe('the step counter is filled in', () => {
  it('reads « Step 1 of 5 », never a placeholder left on screen', () => {
    render(<TutorialTab />);
    expect(screen.getByText(/^Step 1 of \d+$/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\{\{?\w+\}?\}/);
  });
});

describe('the studio has two tabs (2026-10-01: « fusionne tout »)', () => {
  const studio = (initialMode: 'tutorial' | 'learn', onClose = () => {}) => (
    <GestureStudio
      assignments={DEFAULT_GESTURE_ASSIGNMENTS}
      learned={{}}
      onSaveLearned={async () => true}
      pinchOpen={0.075}
      initialMode={initialMode}
      onClose={onClose}
    />
  );

  it('tutorial and my gestures, and the meter folded under my gestures', () => {
    render(studio('learn'));
    expect(screen.queryByTestId('gesture-studio-tab-measure')).toBeNull();
    expect(screen.queryByTestId('gesture-studio-tab-calibrate')).toBeNull();
    expect(screen.queryByTestId('gesture-shape-meter')).toBeNull();
    fireEvent.click(screen.getByTestId('gesture-learn-meter-toggle'));
    expect(screen.getByTestId('gesture-shape-meter')).toBeTruthy();
    fireEvent.click(screen.getByTestId('gesture-studio-tab-tutorial'));
    expect(screen.getByText(/^Step 1 of \d+$/)).toBeTruthy();
  });

  it('no camera view of its own: the stage draws the hands', () => {
    const { baseElement } = render(studio('tutorial'));
    // The stage's one <video> (hidden preview) is the only one.
    expect(baseElement.querySelectorAll('video')).toHaveLength(1);
  });

  it('Escape leaves', () => {
    let closed = 0;
    render(studio('learn', () => { closed++; }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(closed).toBe(1);
  });
});
