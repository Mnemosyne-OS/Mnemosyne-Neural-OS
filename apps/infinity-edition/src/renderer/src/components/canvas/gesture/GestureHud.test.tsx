// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureHud.test.tsx — the corner cheat-sheet (doc 106 §13). Promoted from
 * the verifier pass of 2026-09-30. Rules: absent exactly when the
 * switch is off (`idle` renders nothing); present and naming the failure when
 * the engine is in error; a one-shot action is acknowledged by a toast.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, act, cleanup, fireEvent, waitFor } from '@testing-library/react';
import GestureHud from './GestureHud';
import { setGestureEngineStatus, announceGestureAction, setGestureHandsInView } from './gestureEngineStatus';
import { setCanvasNeutralized } from '../canvasPan';
import { registerGestureClient } from './gestureClients';
import { setLang } from '../../../i18n/useI18n';
import en from '../../../i18n/locales/en.json';

beforeEach(() => { cleanup(); setLang('en'); setGestureEngineStatus({ kind: 'idle' }); vi.useRealTimers(); });

describe('the cheat-sheet is absent exactly when there is nothing to cheat-sheet', () => {
  it('renders nothing while idle', () => {
    render(<GestureHud />);
    expect(screen.queryByText(en.gestures.hud.title)).toBeNull();
  });

  it('appears once the engine tracks, and names a camera failure', async () => {
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    expect(screen.getByText(en.gestures.hud.title)).toBeTruthy();
    expect(screen.getByText(en.gestures.hud.pan)).toBeTruthy();
    act(() => setGestureEngineStatus({ kind: 'camera-error', message: 'gestures.camera.errBusy' }));
    expect(screen.getByText(en.gestures.engine.cameraError)).toBeTruthy();
    act(() => setGestureEngineStatus({ kind: 'idle' }));
    expect(screen.queryByText(en.gestures.hud.title)).toBeNull();
  });

  it('acknowledges a one-shot action with a toast', () => {
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    act(() => announceGestureAction({ kind: 'recenter', applied: true }));
    expect(screen.getByText(new RegExp(en.gestures.hud.didRecenter))).toBeTruthy();
  });
});

describe('the rows follow the pose remap', () => {
  type Fn = ReturnType<typeof vi.fn>;
  const gesture = () => (window as unknown as { mnemo: { gesture: { onSettingsChanged: Fn } } }).mnemo.gesture;
  let pushed: ((s: unknown) => void) | null = null;
  beforeEach(() => {
    gesture().onSettingsChanged.mockImplementation((cb: (s: unknown) => void) => { pushed = cb; return () => { pushed = null; }; });
  });
  afterEach(() => { gesture().onSettingsChanged.mockReturnValue(() => {}); pushed = null; });

  it('names a one-hand recentre once the remap is pushed', () => {
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    expect(screen.getByText(en.gestures.hud.recenter)).toBeTruthy();
    act(() => pushed?.({
      enabled: true, cameraId: null, sensitivity: 1, calibration: null,
      assignments: { recenter: 'oneHand', desktopSwitch: 'oneHand', select: 'openHand' },
    }));
    expect(screen.queryByText(en.gestures.hud.recenter)).toBeNull();
    expect(screen.getByText(en.gestures.hud.recenterOne)).toBeTruthy();
    expect(screen.getByText(en.gestures.hud.desktopOne)).toBeTruthy();
    expect(screen.getByText(en.gestures.hud.selectOpen)).toBeTruthy();
  });
});

describe('what the plane can do right now (doc 106 §28.3)', () => {
  afterEach(() => { localStorage.removeItem('mnemo_canvas_unlocked'); });

  it('a locked canvas dims pan and zoom, never lights them, and says why', () => {
    localStorage.setItem('mnemo_canvas_unlocked', 'off');
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'grabbing' }));
    expect(screen.getByText(en.gestures.hud.planeLocked)).toBeTruthy();
    const pan = screen.getByText(en.gestures.hud.pan).parentElement as HTMLElement;
    expect(pan.style.fontWeight).toBe('400');
    expect(pan.style.opacity).toBe('0.45');
  });

  it('an endless canvas lights the gesture being made and says nothing more', () => {
    localStorage.setItem('mnemo_canvas_unlocked', 'on');
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'grabbing' }));
    expect(screen.queryByText(en.gestures.hud.planeLocked)).toBeNull();
    const pan = screen.getByText(en.gestures.hud.pan).parentElement as HTMLElement;
    expect(pan.style.fontWeight).toBe('600');
  });
});

describe('how many hands the camera reads', () => {
  afterEach(() => { act(() => setGestureHandsInView(null)); });

  it('follows the count the engine publishes', () => {
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    act(() => setGestureHandsInView(0));
    expect(screen.getByTestId('gesture-hud-hands').textContent).toBe(en.gestures.hud.hands0);
    act(() => setGestureHandsInView(2));
    expect(screen.getByTestId('gesture-hud-hands').textContent).toBe(en.gestures.hud.hands2);
  });

  it('says nothing about hands while the camera has failed', () => {
    render(<GestureHud />);
    act(() => setGestureHandsInView(1));
    act(() => setGestureEngineStatus({ kind: 'camera-error', message: 'gestures.camera.errEnded' }));
    expect(screen.queryByTestId('gesture-hud-hands')).toBeNull();
  });
});

describe('a fullscreen window reaches the cheat-sheet (verifier probe, promoted)', () => {
  afterEach(() => {
    act(() => setCanvasNeutralized(false));
    localStorage.removeItem('mnemo_canvas_unlocked');
  });

  it('dims pan and names the fullscreen window once canvasPan says the plane is neutralised', () => {
    localStorage.setItem('mnemo_canvas_unlocked', 'on');
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'grabbing' }));
    expect(screen.queryByText(en.gestures.hud.planeFullscreen)).toBeNull();
    act(() => setCanvasNeutralized(true, 'notes'));
    expect(screen.getByText(en.gestures.hud.planeFullscreen)).toBeTruthy();
    const pan = screen.getByText(en.gestures.hud.pan).parentElement as HTMLElement;
    expect(pan.style.opacity).toBe('0.45');
  });
});

describe('a gesture recognised but without effect says so (doc 106 §28.7)', () => {
  it('a recentre the canvas refused is not « Recentred »', () => {
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    act(() => announceGestureAction({ kind: 'recenter', applied: false }));
    expect(screen.queryByText(new RegExp(en.gestures.hud.didRecenter + '$'))).toBeNull();
    expect(screen.getByText(new RegExp(en.gestures.hud.didRecenterBlocked))).toBeTruthy();
  });

  it('a swipe with a single desktop is not « Next desktop »', () => {
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    act(() => announceGestureAction({ kind: 'desktop-step', direction: 1, applied: false }));
    expect(screen.queryByText(new RegExp(en.gestures.hud.didDesktopNext))).toBeNull();
    expect(screen.getByText(new RegExp(en.gestures.hud.didDesktopNone))).toBeTruthy();
  });

  it('a swipe that did step says which way', () => {
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    act(() => announceGestureAction({ kind: 'desktop-step', direction: -1, applied: true }));
    expect(screen.getByText(new RegExp(en.gestures.hud.didDesktopPrev))).toBeTruthy();
  });
});

describe('the fullscreen neural map takes the gestures (doc 106 §29.4)', () => {
  afterEach(() => {
    act(() => setCanvasNeutralized(false));
    localStorage.removeItem('mnemo_canvas_unlocked');
  });

  it('says so, and neither the lock nor the fullscreen window dims pan and zoom', () => {
    localStorage.setItem('mnemo_canvas_unlocked', 'off');
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'grabbing' }));
    act(() => setCanvasNeutralized(true, 'neural'));
    expect(screen.getByTestId('gesture-hud-map').textContent).toBe(en.gestures.hud.mapOwns);
    expect(screen.queryByText(en.gestures.hud.planeLocked)).toBeNull();
    expect(screen.queryByText(en.gestures.hud.planeFullscreen)).toBeNull();
    const pan = screen.getByText(en.gestures.hud.pan).parentElement as HTMLElement;
    expect(pan.style.opacity).toBe('1');
    expect(pan.style.fontWeight).toBe('600');
  });

  it('another fullscreen window does not', () => {
    localStorage.setItem('mnemo_canvas_unlocked', 'on');
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    act(() => setCanvasNeutralized(true, 'notes'));
    expect(screen.queryByTestId('gesture-hud-map')).toBeNull();
    expect(screen.getByText(en.gestures.hud.planeFullscreen)).toBeTruthy();
  });

  it('names the scroll and the pad among the gestures', () => {
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'scrolling' }));
    const scroll = screen.getByText(en.gestures.hud.scroll).parentElement as HTMLElement;
    expect(scroll.style.fontWeight).toBe('600');
    expect(screen.getByText(en.gestures.hud.pad)).toBeTruthy();
  });
});

describe('the scroll row and the toasts tell what happened', () => {
  it('the scroll row is lit only while scrolling', () => {
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    const row = () => screen.getByText(en.gestures.hud.scroll).parentElement as HTMLElement;
    expect(row().style.fontWeight).toBe('400');
    act(() => setGestureEngineStatus({ kind: 'scrolling' }));
    expect(row().style.fontWeight).toBe('600');
  });

  it('a scroll that moved nothing says so, without a success check', () => {
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    act(() => announceGestureAction({ kind: 'scroll', applied: false }));
    const toast = screen.getByTestId('gesture-hud-toast');
    expect(toast.textContent).toBe(en.gestures.hud.didScrollNone);
  });

  it('a scroll that moved the content needs no words', () => {
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    act(() => announceGestureAction({ kind: 'scroll', applied: true }));
    expect(screen.queryByTestId('gesture-hud-toast')).toBeNull();
  });

  it('a gesture recognised without effect never wears the success check', () => {
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    act(() => announceGestureAction({ kind: 'recenter', applied: false }));
    expect(screen.getByTestId('gesture-hud-toast').textContent?.startsWith('✓')).toBe(false);
    act(() => announceGestureAction({ kind: 'recenter', applied: true }));
    expect(screen.getByTestId('gesture-hud-toast').textContent?.startsWith('✓')).toBe(true);
  });
});

describe('the close cross', () => {
  const BASE = {
    enabled: true, cameraId: null, sensitivity: 1, calibration: null, quickButton: false, hud: true,
    assignments: { recenter: 'twoHand', desktopSwitch: 'twoHand', select: 'pinch' },
  } as GestureSettings;
  beforeEach(() => {
    vi.mocked(window.mnemo.gesture.get).mockResolvedValue({ success: true, data: { ...BASE } });
    vi.mocked(window.mnemo.gesture.set).mockClear();
    vi.mocked(window.mnemo.gesture.set).mockImplementation(async (s: GestureSettings) => ({ success: true, data: s }));
  });

  it('hides the panel and saves hud: false, keeping every other field', async () => {
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    const cross = await screen.findByTestId('gesture-hud-close');
    await waitFor(() => expect((cross as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(cross);
    await waitFor(() => expect(screen.queryByText(en.gestures.hud.title)).toBeNull());
    expect(window.mnemo.gesture.set).toHaveBeenCalledWith({ ...BASE, hud: false });
  });

  it('stays hidden while hud is false, even with the engine tracking', async () => {
    vi.mocked(window.mnemo.gesture.get).mockResolvedValue({ success: true, data: { ...BASE, hud: false } });
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    await waitFor(() => expect(window.mnemo.gesture.get).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText(en.gestures.hud.title)).toBeNull());
  });

  it('comes back when a refused save says the panel is still shown', async () => {
    vi.mocked(window.mnemo.gesture.set).mockResolvedValue({ success: false, error: 'disk', data: { ...BASE } });
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    const cross = await screen.findByTestId('gesture-hud-close');
    await waitFor(() => expect((cross as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(cross);
    await waitFor(() => expect(window.mnemo.gesture.set).toHaveBeenCalled());
    expect(await screen.findByText(en.gestures.hud.title)).toBeTruthy();
  });
});

describe('the panel stays off the nav rail', () => {
  afterEach(() => { window.localStorage.removeItem('mnemo_nav_side'); });

  const root = () => screen.getByText(en.gestures.hud.title).closest('div')?.parentElement as HTMLElement;

  it('sits above a rail docked at the bottom', () => {
    window.localStorage.setItem('mnemo_nav_side', 'bottom');
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    expect(root().style.bottom).toBe('76px');
    expect(root().style.left).toBe('24px');
  });

  it('sits right of a rail docked on the left', () => {
    window.localStorage.setItem('mnemo_nav_side', 'left');
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    expect(root().style.left).toBe('76px');
    expect(root().style.bottom).toBe('24px');
  });
});

describe('the answer to a snap (2026-10-01, mutant X44)', () => {
  it('names the window it closed, with a check', () => {
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    act(() => announceGestureAction({ kind: 'close', applied: true, label: 'Notes' }));
    const toast = screen.getByTestId('gesture-hud-toast');
    expect(toast.textContent).toContain('Notes');
    expect(toast.textContent?.startsWith('✓')).toBe(true);
  });

  it('says when nothing was open, never with a check', () => {
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    act(() => announceGestureAction({ kind: 'close', applied: false }));
    const toast = screen.getByTestId('gesture-hud-toast');
    expect(toast.textContent).toBe(en.gestures.hud.didCloseNone);
  });
});

describe('the answer to a spread (2026-10-01)', () => {
  it('says which window went full screen, or back to a window', () => {
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    act(() => announceGestureAction({ kind: 'fullscreen', applied: true, restored: false, label: 'Notes' }));
    expect(screen.getByTestId('gesture-hud-toast').textContent).toContain('Full screen: Notes');
    act(() => announceGestureAction({ kind: 'fullscreen', applied: true, restored: true, label: 'Notes' }));
    expect(screen.getByTestId('gesture-hud-toast').textContent).toContain('Notes back to a window');
  });

  it('says when no window was there', () => {
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    act(() => announceGestureAction({ kind: 'fullscreen', applied: false, restored: false }));
    expect(screen.getByTestId('gesture-hud-toast').textContent).toBe(en.gestures.hud.didFullNone);
  });
});

describe('the cross is named for what it does (T3)', () => {
  it('says it hides the list, never the snap row', async () => {
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    const cross = await screen.findByTestId('gesture-hud-close');
    expect(cross.getAttribute('aria-label')).toBe(en.gestures.hud.closeList);
    expect(cross.getAttribute('aria-label')).not.toBe(en.gestures.hud.close);
  });
});


describe("the front app's own gestures come first (doc 106 §32.5 rule 7)", () => {
  type G = { get: ReturnType<typeof vi.fn> };
  const gestureApi = () => (window as unknown as { mnemo: { gesture: G } }).mnemo.gesture;
  const ATLAS_ACTIONS = [{ id: 'explode', label: { en: 'Exploded view', fr: 'Vue éclatée' } }];
  const offs: Array<() => void> = [];
  afterEach(() => { while (offs.length) offs.pop()?.(); setCanvasNeutralized(false); });

  function atlas() {
    offs.push(registerGestureClient('atlas-win', {
      takes: ['orbit', 'depth'], appId: 'body-atlas', actions: ['explode'],
      describe: { name: 'Body Atlas', actions: ATLAS_ACTIONS },
      receive: () => true,
    }));
  }

  it('in full screen, the app section names it, lists what it takes, and says which action has no pose yet', async () => {
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    act(() => { atlas(); setCanvasNeutralized(true, 'atlas-win'); });
    const section = await screen.findByTestId('gesture-hud-app');
    expect(section.textContent).toContain('In Body Atlas');
    expect(screen.getByTestId('gesture-hud-app-orbit').textContent).toContain(en.gestures.hud.app.orbit);
    expect(screen.getByTestId('gesture-hud-app-depth')).toBeTruthy();
    expect(screen.queryByTestId('gesture-hud-app-zoom')).toBeNull();
    expect(screen.getByTestId('gesture-hud-app-action:explode').textContent).toBe('✋Exploded view: teach its pose in My gestures');
  });

  it('🚨 a gesture the app relabels says the APP\'s effect after the host\'s pose (§32.14)', async () => {
    // Field, 2026-10-02: the Atlas opens the body with both hands, and this
    // line said « zoom » under it while the Atlas's own sheet said « open ».
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    act(() => {
      offs.push(registerGestureClient('atlas-win', {
        takes: ['orbit', 'zoom'], appId: 'body-atlas', actions: [],
        describe: { name: 'Body Atlas', actions: [], labels: { zoom: { en: 'open the body' } } },
        receive: () => true,
      }));
      setCanvasNeutralized(true, 'atlas-win');
    });
    const zoom = await screen.findByTestId('gesture-hud-app-zoom');
    const pose = en.gestures.hud.app.zoom.slice(0, en.gestures.hud.app.zoom.indexOf('→') + 1);
    expect(zoom.textContent).toBe(`🤏🤏${pose} open the body`);
    expect(screen.getByTestId('gesture-hud-app-orbit').textContent).toContain(en.gestures.hud.app.orbit);
  });

  it('a taught pose reads as « Your pose → … »', async () => {
    const v = new Array(12).fill(1);
    gestureApi().get.mockResolvedValueOnce({ success: true, data: { learned: { 'app:body-atlas#explode': { space: 'shape-v1', samples: [v, v, v], center: v, radius: 0, createdAt: null } } } });
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    act(() => { atlas(); setCanvasNeutralized(true, 'atlas-win'); });
    await waitFor(() => expect(screen.getByTestId('gesture-hud-app-action:explode').textContent).toBe('✋Your pose → Exploded view'));
  });

  it('no app in front: no section; the app leaving takes it away', async () => {
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    expect(screen.queryByTestId('gesture-hud-app')).toBeNull();
    act(() => { atlas(); setCanvasNeutralized(true, 'atlas-win'); });
    expect(await screen.findByTestId('gesture-hud-app')).toBeTruthy();
    act(() => { offs.pop()?.(); });
    expect(screen.queryByTestId('gesture-hud-app')).toBeNull();
  });

  it('the action firing is acknowledged by the name the app gave it', () => {
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    act(() => { atlas(); setCanvasNeutralized(true, 'atlas-win'); });
    act(() => announceGestureAction({ kind: 'app-action', id: 'explode' }));
    expect(screen.getByTestId('gesture-hud-toast').textContent).toBe('✓ Exploded view');
  });
});

describe('aim, select and swipe rows for an app that takes them', () => {
  const off: Array<() => void> = [];
  afterEach(() => { while (off.length) off.pop()?.(); setCanvasNeutralized(false); });
  it('one row each, and one row for next and previous together', async () => {
    off.push(registerGestureClient('atlas-win', {
      takes: ['point', 'select', 'next', 'prev'], appId: 'body-atlas',
      describe: { name: 'Body Atlas', actions: [] }, receive: () => true,
    }));
    render(<GestureHud />);
    act(() => setGestureEngineStatus({ kind: 'tracking' }));
    act(() => setCanvasNeutralized(true, 'atlas-win'));
    expect((await screen.findByTestId('gesture-hud-app-point')).textContent).toContain(en.gestures.hud.app.point);
    expect(screen.getByTestId('gesture-hud-app-select').textContent).toContain(en.gestures.hud.app.select);
    expect(screen.getByTestId('gesture-hud-app-next').textContent).toContain(en.gestures.hud.app.next);
    expect(screen.queryByTestId('gesture-hud-app-prev')).toBeNull();
  });
});
