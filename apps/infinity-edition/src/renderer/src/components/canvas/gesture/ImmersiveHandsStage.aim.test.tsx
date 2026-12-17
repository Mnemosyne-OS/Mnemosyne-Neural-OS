// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ImmersiveHandsStage.aim.test.tsx — the studio button the hand rests on is
 * marked and fills with the rest (2026-10-01: « faut l'indiquer »), and the
 * mark leaves when the hand does.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, act, cleanup } from '@testing-library/react';
import ImmersiveHandsStage from './ImmersiveHandsStage';
import { setGestureCursor, hideGestureCursor } from './gestureCursorStatus';
import { setLang } from '../../../i18n/useI18n';

beforeEach(() => { cleanup(); setLang('en'); hideGestureCursor(); });
afterEach(() => { cleanup(); hideGestureCursor(); });

function mount() {
  render(
    <ImmersiveHandsStage label="studio" title="studio" onClose={() => {}}>
      <button type="button" data-gesture-button="next">Next</button>
      <button type="button" data-gesture-button="previous">Previous</button>
    </ImmersiveHandsStage>,
  );
}

describe('the aimed studio button', () => {
  it('is marked, with the rest so far as its fill', () => {
    mount();
    act(() => setGestureCursor({ visible: true, screenX: 10, screenY: 10, hoverTargetId: 'next', holdProgress: 0.4 }));
    const next = screen.getByText('Next');
    expect(next.hasAttribute('data-gesture-aimed')).toBe(true);
    expect(next.style.getPropertyValue('--gesture-hold')).toBe('0.4');
    expect(screen.getByText('Previous').hasAttribute('data-gesture-aimed')).toBe(false);
  });

  it('moves with the hand, and leaves with it', () => {
    mount();
    act(() => setGestureCursor({ visible: true, screenX: 10, screenY: 10, hoverTargetId: 'next', holdProgress: 0.4 }));
    act(() => setGestureCursor({ visible: true, screenX: 10, screenY: 10, hoverTargetId: 'previous', holdProgress: 0.1 }));
    expect(screen.getByText('Next').hasAttribute('data-gesture-aimed')).toBe(false);
    expect(screen.getByText('Previous').hasAttribute('data-gesture-aimed')).toBe(true);
    act(() => hideGestureCursor());
    expect(screen.getByText('Previous').hasAttribute('data-gesture-aimed')).toBe(false);
    expect(screen.getByText('Previous').style.getPropertyValue('--gesture-hold')).toBe('');
  });
});
