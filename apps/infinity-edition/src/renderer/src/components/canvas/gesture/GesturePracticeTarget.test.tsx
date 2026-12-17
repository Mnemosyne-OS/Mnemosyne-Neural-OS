// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GesturePracticeTarget.test.tsx — the target is reachable by the engine's
 * aim, and its ring is the engine's own hold progress.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, act, cleanup } from '@testing-library/react';
import GesturePracticeTarget from './GesturePracticeTarget';
import { setGestureCursor, hideGestureCursor } from './gestureCursorStatus';
import { hitTestDockItem, PRACTICE_TARGET_ID } from './dockHitTest';
import { setLang } from '../../../i18n/useI18n';

beforeEach(() => { cleanup(); setLang('en'); hideGestureCursor(); });

const ring = () => document.querySelector('[data-testid="gesture-practice-target"] circle') as SVGCircleElement;
const offset = () => Number(ring().getAttribute('stroke-dashoffset'));
const full = () => Number(ring().getAttribute('stroke-dasharray'));

describe('the practice target', () => {
  it('is what the engine finds under the finger', () => {
    render(<GesturePracticeTarget done={false} />);
    const el = screen.getByTestId('gesture-practice-target');
    // pointer-events must stay on: elementFromPoint skips an element without them.
    expect(el.style.pointerEvents).not.toBe('none');
    document.elementFromPoint = () => el;
    try {
      expect(hitTestDockItem(0, 0)).toBe(PRACTICE_TARGET_ID);
    } finally {
      delete (document as unknown as { elementFromPoint?: unknown }).elementFromPoint;
    }
  });

  it('fills its ring with the hold progress while aimed at', () => {
    render(<GesturePracticeTarget done={false} />);
    expect(offset()).toBeCloseTo(full());
    act(() => setGestureCursor({ visible: true, screenX: 0, screenY: 0, hoverTargetId: PRACTICE_TARGET_ID, holdProgress: 0.5 }));
    expect(screen.getByTestId('gesture-practice-target').getAttribute('data-aimed')).toBe('true');
    expect(offset()).toBeCloseTo(full() / 2);
  });

  it('ignores a hold on something else', () => {
    render(<GesturePracticeTarget done={false} />);
    act(() => setGestureCursor({ visible: true, screenX: 0, screenY: 0, hoverTargetId: 'notes', holdProgress: 0.8 }));
    expect(offset()).toBeCloseTo(full());
  });

  it('stays full once the step is done', () => {
    render(<GesturePracticeTarget done />);
    expect(offset()).toBeCloseTo(0);
  });
});
