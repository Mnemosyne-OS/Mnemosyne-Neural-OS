// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureQuickButton.refusal.test.tsx — promoted from a verifier probe of
 * 2026-10-01 (mutant X07).
 *
 * The other suite's refusal case hands main's "state in force" back EQUAL to the
 * state before the press (enabled false → refused → data enabled false), so a
 * button that ignored `data` on a refusal would pass it. Doc 106 §5.3 / M06:
 * the camera can OPEN while the save fails. The button must then draw ON.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import GestureQuickButton from './GestureQuickButton';

const BASE = {
  enabled: false, cameraId: null, sensitivity: 1,
  assignments: { recenter: 'twoHand', desktopSwitch: 'twoHand', select: 'pinch' },
  calibration: null, quickButton: true, hud: true, padHoldMs: 1400, padHidden: [], handOverlay: false, handOverlayOpacity: 0.35, handOverlayScale: 1, learned: {},
} as GestureSettings;

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(window.mnemo.gesture.set).mockClear();
  vi.mocked(window.mnemo.gesture.get).mockResolvedValue({ success: true, data: { ...BASE } as GestureSettings });
});

describe('a refused save whose camera DID open', () => {
  it('draws ON (what main says is in force), and still says it was not saved', async () => {
    vi.mocked(window.mnemo.gesture.set).mockResolvedValue({
      success: false, error: 'disk', data: { ...BASE, enabled: true } as GestureSettings,
    });
    render(<GestureQuickButton />);
    const btn = await screen.findByTestId('gesture-quick-button');
    fireEvent.click(btn);
    await screen.findByTestId('gesture-quick-failed');
    await waitFor(() => expect(btn.getAttribute('aria-checked')).toBe('true'));
  });
});
