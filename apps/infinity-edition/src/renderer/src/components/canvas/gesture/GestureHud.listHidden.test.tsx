// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureHud.listHidden.test.tsx — promoted from a verifier probe of
 * 2026-10-01 (finding T2).
 *
 * The cross hides the LIST. GestureHud is also the only surface on the board
 * that prints a camera failure and the « recognised, but nothing happened »
 * answers, so with `hud: false` those two still appear.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, cleanup, waitFor } from '@testing-library/react';
import GestureHud from './GestureHud';
import { setGestureEngineStatus, announceGestureAction } from './gestureEngineStatus';
import en from '../../../i18n/locales/en.json';

const BASE = {
  enabled: true, cameraId: null, sensitivity: 1, calibration: null, quickButton: false, hud: false,
  assignments: { recenter: 'twoHand', desktopSwitch: 'twoHand', select: 'pinch' }, padHoldMs: 1400, padHidden: [], handOverlay: false, handOverlayOpacity: 0.35, handOverlayScale: 1, learned: {},
} as GestureSettings;

beforeEach(() => {
  vi.mocked(window.mnemo.gesture.get).mockResolvedValue({ success: true, data: { ...BASE } });
});
afterEach(() => { cleanup(); setGestureEngineStatus({ kind: 'idle' }); });

describe('the list closed by its cross still says what no other surface says (T2)', () => {
  it('a camera error is still printed', async () => {
    render(<GestureHud />);
    await waitFor(() => expect(window.mnemo.gesture.get).toHaveBeenCalled());
    act(() => setGestureEngineStatus({ kind: 'camera-error', reason: 'NotReadableError' } as never));
    await new Promise(r => setTimeout(r, 30));
    expect(screen.queryByText(en.gestures.engine.cameraError)).not.toBeNull();
    // The list itself stays hidden.
    expect(screen.queryByText(en.gestures.hud.pan)).toBeNull();
  });

  it('a snap that closed nothing is still answered', async () => {
    render(<GestureHud />);
    await waitFor(() => expect(window.mnemo.gesture.get).toHaveBeenCalled());
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    act(() => announceGestureAction({ kind: 'close', applied: false }));
    await new Promise(r => setTimeout(r, 30));
    expect(screen.queryByText(en.gestures.hud.didCloseNone)).not.toBeNull();
    expect(screen.queryByText(en.gestures.hud.pan)).toBeNull();
  });

  it('with nothing to say, nothing is drawn', async () => {
    render(<GestureHud />);
    await waitFor(() => expect(window.mnemo.gesture.get).toHaveBeenCalled());
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    await new Promise(r => setTimeout(r, 30));
    expect(screen.queryByText(en.gestures.hud.title)).toBeNull();
  });
});
