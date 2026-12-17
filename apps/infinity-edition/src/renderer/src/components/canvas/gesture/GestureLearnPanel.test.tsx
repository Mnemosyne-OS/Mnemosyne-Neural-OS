// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureLearnPanel.test.tsx — the menu says which actions have a taught
 * pose, teaching chains three repetitions on its own, a refused repetition
 * says why and is asked again, a conflict is said before anything is
 * written, and Validate writes the pose.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import GestureLearnPanel from './GestureLearnPanel';
import { publishGestureDebugFrame } from './gestureDebugStatus';
import { setLang } from '../../../i18n/useI18n';
import en from '../../../i18n/locales/en.json';
import {
  DEFAULT_GESTURE_ASSIGNMENTS, learnedFromSamples, type LearnedGestures,
} from '../../../../../shared/gesture/gestureSettingsModel';

/** The pinky raised alone: no reserved pose reads it. */
const FIST = [0.9, 0.9, 0.9, 1.5, 0.5, 0.8, 0.8, 0.8, 0.8, 0.2, 0.2, 0.2];
/** The V: the engine scrolls with it. */
const V = [1.5, 1.5, 0.9, 0.9, 0.5, 0.8, 0.8, 0.8, 0.8, 0.2, 0.2, 0.2];

const frame = (shape: number[], x = 0.5) =>
  publishGestureDebugFrame({ t: 0, pinchClose: 0.045, pinchOpen: 0.075, hands: [{ x, y: 0.5, confidence: 0.9, pinch: 0.2, shape }] });

/** Wait out one countdown, hold the pose for `n` frames, let the capture end. */
function repetition(shape: number[], n = 10, moveBy = 0) {
  act(() => { vi.advanceTimersByTime(3000); });
  act(() => { for (let i = 0; i < n; i++) frame(shape, 0.5 + (i === n - 1 ? moveBy : 0)); });
  act(() => { vi.advanceTimersByTime(900); });
}

function mount(learned: LearnedGestures = {}, onSave = vi.fn(async (_next: LearnedGestures): Promise<boolean> => true)) {
  render(<GestureLearnPanel assignments={DEFAULT_GESTURE_ASSIGNMENTS} learned={learned} pinchOpen={0.075} onSave={onSave} />);
  return onSave;
}

beforeEach(() => { cleanup(); setLang('en'); vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('GestureLearnPanel', () => {
  it('lists every gesture, worded for the poses in force (« tous les gestes »)', () => {
    render(<GestureLearnPanel
      assignments={{ ...DEFAULT_GESTURE_ASSIGNMENTS, recenter: 'oneHand' }}
      learned={{}} pinchOpen={0.075} onSave={vi.fn(async () => true)}
    />);
    const ids = ['window', 'full', 'pan', 'zoom', 'recenter', 'desktop', 'select', 'scroll', 'pad', 'close'];
    for (const id of ids) expect(screen.getByTestId(`gesture-learn-all-${id}`)).toBeTruthy();
    expect(screen.getByTestId('gesture-learn-all-full').textContent).toContain(en.gestures.hud.full);
    expect(screen.getByTestId('gesture-learn-all-recenter').textContent).toContain(en.gestures.hud.recenterOne);
  });

  it('the menu names the default gesture, or says a pose is taught', () => {
    const g = learnedFromSamples([FIST, FIST, FIST], null);
    mount(g ? { close: g } : {});
    expect(screen.getByTestId('gesture-learn-status-pad').textContent).toBe('Default: 3 fingers');
    expect(screen.getByTestId('gesture-learn-status-close').textContent).toBe(en.gestures.learn.status.learned);
    expect(screen.getByTestId('gesture-learn-forget-close')).toBeTruthy();
    expect(screen.queryByTestId('gesture-learn-forget-pad')).toBeNull();
  });

  it('three held repetitions, then Validate writes the pose for that action', async () => {
    const onSave = mount();
    fireEvent.click(screen.getByTestId('gesture-learn-tile-close'));
    expect(screen.getByText('Show the gesture for Close the window')).toBeTruthy();
    repetition(FIST);
    repetition(FIST);
    expect(screen.queryByTestId('gesture-learn-validate')).toBeNull();
    repetition(FIST);
    expect(screen.getByTestId('gesture-learn-ready')).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByTestId('gesture-learn-validate')); });
    expect(onSave).toHaveBeenCalledTimes(1);
    const written = onSave.mock.calls[0]?.[0] ?? {};
    expect(Object.keys(written)).toEqual(['close']);
    expect(written.close?.samples).toHaveLength(3);
    expect(screen.getByTestId('gesture-learn-flash').textContent).toBe('Pose saved for Close the window.');
  });

  it('a hand that moved: the repetition is refused, said, and asked again', () => {
    mount();
    fireEvent.click(screen.getByTestId('gesture-learn-tile-pad'));
    repetition(FIST, 10, 0.2);
    expect(screen.getByTestId('gesture-learn-refusal').textContent).toBe(en.gestures.meter.moved);
    // Nothing counted: three more good ones are still needed.
    repetition(FIST);
    repetition(FIST);
    expect(screen.queryByTestId('gesture-learn-ready')).toBeNull();
    repetition(FIST);
    expect(screen.getByTestId('gesture-learn-ready')).toBeTruthy();
  });

  it('a reserved pose is refused before anything is written, with no Validate', () => {
    const onSave = mount();
    fireEvent.click(screen.getByTestId('gesture-learn-tile-close'));
    repetition(V); repetition(V); repetition(V);
    expect(screen.getByTestId('gesture-learn-verdict').textContent).toBe(en.gestures.learn.reserved.twoFingers);
    expect(screen.queryByTestId('gesture-learn-validate')).toBeNull();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('too close to another taught pose: names the action it collides with', () => {
    const g = learnedFromSamples([FIST, FIST, FIST], null);
    mount(g ? { close: g } : {});
    fireEvent.click(screen.getByTestId('gesture-learn-tile-recenter'));
    repetition(FIST); repetition(FIST); repetition(FIST);
    expect(screen.getByTestId('gesture-learn-verdict').textContent).toBe('Too close to the pose learned for Close the window. Pick another pose.');
  });

  it('a refused write stays on screen and keeps the pose to retry', async () => {
    mount({}, vi.fn(async (_next: LearnedGestures): Promise<boolean> => false));
    fireEvent.click(screen.getByTestId('gesture-learn-tile-close'));
    repetition(FIST); repetition(FIST); repetition(FIST);
    await act(async () => { fireEvent.click(screen.getByTestId('gesture-learn-validate')); });
    expect(screen.getByTestId('gesture-learn-error').textContent).toContain(en.gestures.learn.saveRefused);
    expect(screen.getByTestId('gesture-learn-validate')).toBeTruthy();
  });

  it('Forget writes the set without that action', async () => {
    const g = learnedFromSamples([FIST, FIST, FIST], null);
    const onSave = mount(g ? { close: g, pad: g } : {});
    await act(async () => { fireEvent.click(screen.getByTestId('gesture-learn-forget-close')); });
    expect(Object.keys(onSave.mock.calls[0]?.[0] ?? {})).toEqual(['pad']);
  });

  it('Back then another tile: one countdown, regular, never two racing', () => {
    mount();
    fireEvent.click(screen.getByTestId('gesture-learn-tile-close'));
    act(() => { vi.advanceTimersByTime(500); });
    fireEvent.click(screen.getByTestId('gesture-learn-back'));
    fireEvent.click(screen.getByTestId('gesture-learn-tile-pad'));
    act(() => { vi.advanceTimersByTime(600); });
    // The old interval would have fired at 1 000 ms from its own start.
    expect(screen.getByTestId('gesture-learn-step').textContent).toBe('Get into the pose… 3');
    act(() => { vi.advanceTimersByTime(400); });
    expect(screen.getByTestId('gesture-learn-step').textContent).toBe('Get into the pose… 2');
  });

  it('Back during the countdown stops the chain: no capture runs after it', () => {
    const onSave = mount();
    fireEvent.click(screen.getByTestId('gesture-learn-tile-close'));
    fireEvent.click(screen.getByTestId('gesture-learn-back'));
    repetition(FIST); repetition(FIST); repetition(FIST);
    expect(screen.getByTestId('gesture-learn-menu')).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe("an app's own actions (doc 106 §32, lot 2)", () => {
  type Fn = ReturnType<typeof vi.fn<(...args: unknown[]) => Promise<unknown>>>;
  const plugins = () => (window as unknown as { mnemo: { plugins: { getInstalled: Fn } } }).mnemo.plugins;
  const ATLAS = {
    id: '@mnemosyne-plugins/body-atlas',
    manifest: {
      displayName: 'Body Atlas', permissions: ['gesture:receive'],
      gestures: { takes: ['orbit'], actions: [{ id: 'explode', label: { en: 'Exploded view', fr: 'Vue éclatée' } }] },
    },
  };
  const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

  it('an installed app with actions gets its tiles under its name; a pose is saved under its key', async () => {
    plugins().getInstalled = vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ success: true, plugins: [ATLAS, { id: 'plain', manifest: {} }] }));
    const onSave = mount();
    await flush();
    expect(screen.getByTestId('gesture-learn-apps').textContent).toContain('Body Atlas');
    const tileId = 'gesture-learn-tile-app-@mnemosyne-plugins/body-atlas-explode';
    expect(screen.getByTestId(tileId).textContent).toContain('Exploded view');
    expect(screen.getByTestId('gesture-learn-status-app-@mnemosyne-plugins/body-atlas-explode').textContent).toBe(en.gestures.learn.status.noPose);
    fireEvent.click(screen.getByTestId(tileId));
    expect(screen.getByText('Show the gesture for Exploded view')).toBeTruthy();
    repetition(FIST);
    repetition(FIST);
    repetition(FIST);
    await act(async () => { fireEvent.click(screen.getByTestId('gesture-learn-validate')); });
    expect(Object.keys(onSave.mock.calls[0]?.[0] ?? {})).toEqual(['app:@mnemosyne-plugins/body-atlas#explode']);
  });

  it('no app with actions: no section; an unreadable list says so', async () => {
    plugins().getInstalled = vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ success: true, plugins: [{ id: 'plain', manifest: {} }] }));
    mount();
    await flush();
    expect(screen.queryByTestId('gesture-learn-apps')).toBeNull();
    expect(screen.queryByTestId('gesture-learn-apps-loading')).toBeNull();
    cleanup();
    plugins().getInstalled = vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ success: false, error: 'disk' }));
    mount();
    await flush();
    expect(screen.getByTestId('gesture-learn-apps-error').textContent).toContain('disk');
  });
});
