// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The Sentinel screen (doc 152 §21.2, §21.4): when it shows, and what a
 * reaction does to it. The face's WebGL scene is a stub here (jsdom has no
 * WebGL); what is held is the screen around it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, fireEvent } from '@testing-library/react';

const stageProps: { cue: unknown; lookRef?: { current: unknown } }[] = [];
vi.mock('../../widgets/avatarStudio/AvatarStage', () => ({
  AvatarStage: (p: { cue: unknown; lookRef?: { current: unknown } }) => { stageProps.push(p); return <div data-testid="stage" />; },
}));
const disarm = vi.fn(async (_cause: string) => true);
vi.mock('../../../lib/guard/guardState', async orig => ({
  ...(await orig<typeof import('../../../lib/guard/guardState')>()),
  requestDisarm: (c: string) => disarm(c),
}));

import SentinelOverlay from './SentinelOverlay';
import { screenShown } from '../../../lib/guard/guardScreenRule';
import { publishReaction, resetGuardReactionForTests, EFFECT_MS, PREVIEW_REACT_MS } from '../../../lib/guard/guardReaction';

const SETTINGS: GuardSettings = {
  calibration: { floorDb: -60, peakDb: -55, at: '2026-10-14T00:00:00Z', device: null },
  marginDb: 15, minAboveMs: 200, exitDelayS: 30,
  announce: true, announcePreset: 'serious', announceText: '',
  alertModal: true, alertPreset: 'serious', alertTitle: '', alertText: '',
  retentionDays: 7,
  avatarId: null, screen: true, effect: 'alarm', expression: 'anger', siren: false,
  lock: false, entryDelayS: 30, video: false, motionSensitivity: 'medium', videoClipS: 10, allScreens: true,
};
const ARMED: GuardState = {
  phase: 'armed', rehearsal: false, since: '2026-10-14T00:00:00Z', exitEndsAt: null,
  telegram: 'ready', cameraAllowed: true, lastSend: null, incidents: 2, appAudible: false,
  locked: false, earless: false, unlockBlockedUntil: null,
};

beforeEach(() => {
  vi.useFakeTimers();
  resetGuardReactionForTests();
  stageProps.length = 0;
  disarm.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('when the screen shows', () => {
  const base = { phase: 'armed' as const, settings: { screen: true }, folded: false, previewUntil: 0, now: 1_000 };
  it('armed or leaving, screen on, not folded', () => {
    expect(screenShown(base)).toBe(true);
    expect(screenShown({ ...base, phase: 'exit' })).toBe(true);
    expect(screenShown({ ...base, phase: 'disarmed' })).toBe(false);
    expect(screenShown({ ...base, settings: { screen: false } })).toBe(false);
    expect(screenShown({ ...base, settings: null })).toBe(false);
    expect(screenShown({ ...base, folded: true })).toBe(false);
  });
  it('the test shows it whatever the Guard does, until it ends', () => {
    expect(screenShown({ ...base, phase: 'disarmed', previewUntil: 2_000 })).toBe(true);
    expect(screenShown({ ...base, phase: 'disarmed', previewUntil: 1_000 })).toBe(false);
  });
});

describe('the screen', () => {
  it('a reaction plays the chosen effect for 5 s, the move, and its alert as the banner', () => {
    const view = render(<SentinelOverlay state={ARMED} settings={SETTINGS} preview={false} onFold={vi.fn()} onClosePreview={vi.fn()} />);
    expect(view.getByTestId('sentinel-screen').getAttribute('data-fx')).toBe('none');
    act(() => {
      publishReaction({ kind: 'open', source: 'sound', effect: 'alarm', expression: 'anger', look: { x: -0.5, y: 0 }, alert: { title: 'STOP', text: 'Recorded.' }, at: Date.now() });
    });
    expect(view.getByTestId('sentinel-screen').getAttribute('data-fx')).toBe('alarm');
    expect(view.getByTestId('sentinel-banner').textContent).toContain('STOP');
    expect((stageProps.at(-1)?.cue as { id?: string } | null)?.id).toBe('anger');
    expect(stageProps.at(-1)?.lookRef?.current).toEqual({ x: -0.5, y: 0 });
    act(() => { vi.advanceTimersByTime(EFFECT_MS + 10); });
    expect(view.getByTestId('sentinel-screen').getAttribute('data-fx')).toBe('none');
    view.unmount();
  });

  it('a reaction already played before the screen opened is not replayed', () => {
    publishReaction({ kind: 'open', source: 'sound', effect: 'alarm', expression: 'anger', look: null, alert: null, at: Date.now() });
    const view = render(<SentinelOverlay state={ARMED} settings={SETTINGS} preview={false} onFold={vi.fn()} onClosePreview={vi.fn()} />);
    expect(view.getByTestId('sentinel-screen').getAttribute('data-fx')).toBe('none');
    view.unmount();
  });

  it('a reaction that arrives more than 3 s after it happened (a late relay) is not played', () => {
    const view = render(<SentinelOverlay state={ARMED} settings={SETTINGS} preview={false} onFold={vi.fn()} onClosePreview={vi.fn()} />);
    act(() => {
      publishReaction({ kind: 'open', source: 'sound', effect: 'alarm', expression: 'anger', look: null, alert: { title: 'OLD', text: '' }, at: Date.now() - 10_000 });
    });
    expect(view.getByTestId('sentinel-screen').getAttribute('data-fx')).toBe('none');
    expect(view.queryByTestId('sentinel-banner')).toBeNull();
    view.unmount();
  });

  it('across screens the reaction comes in a wave: this one, second from the left, a step later', () => {
    const state = { ...ARMED, screens: [{ x: -1920, width: 1920 }, { x: 0, width: 4000 }] };
    const view = render(<SentinelOverlay state={state} settings={SETTINGS} preview={false} onFold={vi.fn()} onClosePreview={vi.fn()} />);
    act(() => {
      publishReaction({ kind: 'open', source: 'sound', effect: 'alarm', expression: 'anger', look: null, alert: null, at: Date.now() });
    });
    expect(view.getByTestId('sentinel-screen').getAttribute('data-fx')).toBe('none');
    act(() => { vi.advanceTimersByTime(150); });
    expect(view.getByTestId('sentinel-screen').getAttribute('data-fx')).toBe('alarm');
    view.unmount();
  });

  it('watching, the avatar looks around now and then, 9 to 16 s apart (M114)', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const view = render(<SentinelOverlay state={ARMED} settings={SETTINGS} preview={false} onFold={vi.fn()} onClosePreview={vi.fn()} />);
    act(() => { vi.advanceTimersByTime(8_900); });
    expect((stageProps.at(-1)?.cue as { id?: string } | null)?.id).toBeUndefined();
    act(() => { vi.advanceTimersByTime(200); });
    expect((stageProps.at(-1)?.cue as { id?: string } | null)?.id).toBe('lookAround');
    view.unmount();
    vi.restoreAllMocks();
  });

  it('the test plays the reaction by itself, with no disarm button', () => {
    const close = vi.fn();
    const view = render(<SentinelOverlay state={null} settings={SETTINGS} preview onFold={vi.fn()} onClosePreview={close} />);
    expect(view.queryByTestId('sentinel-disarm')).toBeNull();
    act(() => { vi.advanceTimersByTime(PREVIEW_REACT_MS + 10); });
    expect(view.getByTestId('sentinel-screen').getAttribute('data-fx')).toBe('alarm');
    fireEvent.click(view.getByTestId('sentinel-close-preview'));
    expect(close).toHaveBeenCalled();
    view.unmount();
  });

  it('a Sentinel window of another screen has no board behind it: no « Back to the board »', () => {
    window.history.pushState({}, '', '/?sentinel=1&display=2');
    try {
      const view = render(<SentinelOverlay state={ARMED} settings={SETTINGS} preview={false} onFold={vi.fn()} onClosePreview={vi.fn()} />);
      expect(view.queryByTestId('sentinel-fold')).toBeNull();
      expect(view.getByTestId('sentinel-disarm')).toBeTruthy();
      view.unmount();
    } finally {
      window.history.pushState({}, '', '/');
    }
  });

  it('armed: Disarm pulls the shared lever, Back to the board folds without disarming', () => {
    const fold = vi.fn();
    const view = render(<SentinelOverlay state={ARMED} settings={SETTINGS} preview={false} onFold={fold} onClosePreview={vi.fn()} />);
    fireEvent.click(view.getByTestId('sentinel-fold'));
    expect(fold).toHaveBeenCalled();
    expect(disarm).not.toHaveBeenCalled();
    fireEvent.click(view.getByTestId('sentinel-disarm'));
    expect(disarm).toHaveBeenCalledWith('click');
    view.unmount();
  });
});
