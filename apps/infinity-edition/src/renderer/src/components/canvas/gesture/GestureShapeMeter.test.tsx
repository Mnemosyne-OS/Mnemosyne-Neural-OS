// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureShapeMeter.test.tsx — a held pose becomes a capture, a moving or
 * barely seen hand is refused and says why, and the measurements copy out.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import GestureShapeMeter from './GestureShapeMeter';
import { publishGestureDebugFrame } from './gestureDebugStatus';
import { SHAPE_LENGTH } from './shapeVector';
import { setLang } from '../../../i18n/useI18n';
import en from '../../../i18n/locales/en.json';

const shape = (v: number) => new Array(SHAPE_LENGTH).fill(v);
const frame = (s: number[] | null, x = 0.5) =>
  publishGestureDebugFrame({ t: 0, pinchClose: 0.045, pinchOpen: 0.075, hands: [{ x, y: 0.5, confidence: 0.9, pinch: 0.2, shape: s }] });

/** Press capture, wait out the 3 s countdown, feed `n` frames, let the 0.8 s run out. */
function captureWith(n: number, s: number[] | null, moveBy = 0) {
  fireEvent.click(screen.getByTestId('gesture-meter-capture'));
  act(() => { vi.advanceTimersByTime(3000); });
  act(() => { for (let i = 0; i < n; i++) frame(s, 0.5 + (i === n - 1 ? moveBy : 0)); });
  act(() => { vi.advanceTimersByTime(900); });
}

beforeEach(() => { cleanup(); setLang('en'); vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('GestureShapeMeter', () => {
  it('prints the live shape, or says no hand is readable', () => {
    render(<GestureShapeMeter />);
    expect(screen.getByTestId('gesture-meter-live').textContent).toContain(en.gestures.meter.noShape);
    act(() => frame(shape(1.5)));
    expect(screen.getByTestId('gesture-meter-live').textContent).toContain('1.50');
  });

  it('a held pose becomes a named capture, with its distance to the live pose', () => {
    render(<GestureShapeMeter />);
    captureWith(10, shape(1));
    expect(screen.getByDisplayValue('Pose 1')).toBeTruthy();
    act(() => frame(shape(1)));
    expect(screen.getByTestId('gesture-meter-table').textContent).toContain('0.000');
  });

  it('two captures show the distance between them', () => {
    render(<GestureShapeMeter />);
    captureWith(10, shape(1));
    captureWith(10, shape(2));
    // sqrt(12 * 1²) = 3.464
    expect(screen.getByTestId('gesture-meter-table').textContent).toContain('3.464');
  });

  it('too few frames: refused, and it says so', () => {
    render(<GestureShapeMeter />);
    captureWith(2, shape(1));
    expect(screen.queryByTestId('gesture-meter-table')).toBeNull();
    expect(screen.getByTestId('gesture-meter-notice').textContent).toBe(en.gestures.meter.tooFewFrames);
  });

  it('a hand that moved: refused, and it says so', () => {
    render(<GestureShapeMeter />);
    captureWith(10, shape(1), 0.2);
    expect(screen.queryByTestId('gesture-meter-table')).toBeNull();
    expect(screen.getByTestId('gesture-meter-notice').textContent).toBe(en.gestures.meter.moved);
  });

  it('copies the captures and their distances as JSON', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    render(<GestureShapeMeter />);
    captureWith(10, shape(1));
    await act(async () => { fireEvent.click(screen.getByTestId('gesture-meter-copy')); });
    const json = JSON.parse(writeText.mock.calls[0]![0] as string);
    expect(json.space).toBe('shape-v1');
    expect(json.captures[0].label).toBe('Pose 1');
    expect(json.distances).toEqual([[0]]);
    expect(screen.getByTestId('gesture-meter-notice').textContent).toBe(en.gestures.meter.copied);
  });

  it('counts down before capturing, and frames during the countdown are not the capture', () => {
    render(<GestureShapeMeter />);
    fireEvent.click(screen.getByTestId('gesture-meter-capture'));
    expect(screen.getByTestId('gesture-meter-capture').textContent).toBe('Pose in 3…');
    // A hand still on its way to the pose, during the countdown.
    act(() => { for (let i = 0; i < 10; i++) frame(shape(5)); });
    act(() => { vi.advanceTimersByTime(1000); });
    expect(screen.getByTestId('gesture-meter-capture').textContent).toBe('Pose in 2…');
    act(() => { vi.advanceTimersByTime(2000); });
    act(() => { for (let i = 0; i < 10; i++) frame(shape(1)); });
    act(() => { vi.advanceTimersByTime(900); });
    act(() => frame(shape(1)));
    // The capture is the pose held AFTER the countdown (distance 0 to it).
    expect(screen.getByTestId('gesture-meter-table').textContent).toContain('0.000');
  });
});
