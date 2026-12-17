// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('../widgets/launchApp', () => ({ launchAppById: vi.fn() }));
const cam = vi.hoisted(() => ({ view: { w: 0, h: 0 }, pan: { x: 0, y: 0 }, zoom: 1 }));
vi.mock('./canvasPan', async (orig) => ({
  ...(await orig<typeof import('./canvasPan')>()),
  getCanvasViewport: () => cam.view, getCanvasPan: () => cam.pan, getCanvasZoom: () => cam.zoom,
}));

import { launchAppById } from '../widgets/launchApp';
import { BOARD_ACTION_IDS, BOARD_MANIFEST } from '../../../../shared/plugins/boardAgentActions';
import { agentActionsFromManifest, checkAgentArgs } from '../../../../shared/plugins/cartridgeAgentActions';
import { BOARD_HANDLERS, PAN_BY_COMMIT_MS, ZOOM_STEP_FACTOR, zoomAtDistance, type BoardAgentProps } from './boardAgentHandlers';
import { findDesktop, findWindow, freeSpot, listDesktops, listWindows } from './boardAgent';
import { readOrnaments } from './ornaments/useOrnaments';
import { CANVAS_DESKTOP_STEP_EVENT, CANVAS_NUDGE_EVENT, CANVAS_ZOOM_NUDGE_EVENT, WIDGET_FOCUS_EVENT, ZOOM_MIN } from './canvasPan';
import type { WidgetState } from './CanvasWidgets';
import type { Desktop } from './desktops/desktopModel';

const win = (id: string, z: number, extra: Partial<WidgetState> = {}): WidgetState =>
  ({ id, x: 0, y: 0, w: 100, h: 100, visible: true, zIndex: z, ...extra });
const desk = (id: string, name: string, widgets: Array<{ visible: boolean }> = []) => ({ id, name, widgets }) as unknown as Desktop;

function props(over: Partial<BoardAgentProps> = {}): BoardAgentProps {
  return {
    widgets: [win('notes', 2), win('todo', 5), win('plugin-@x/crm-main', 1, { isPlugin: true, pluginId: '@x/crm', pluginName: 'MnemoCRM' })],
    maximizedId: null,
    desktops: { desktops: [desk('d1', 'Pro'), desk('d2', '', [{ visible: true }])], activeId: 'd1', switchTo: vi.fn(), createNew: vi.fn(() => 'd3'), rename: vi.fn() },
    unlocked: true,
    openWidget: vi.fn(), closeWidget: vi.fn(), organizeGrid: vi.fn(), fitAll: vi.fn(),
    ...over,
  };
}

const run = async (action: string, args: Record<string, unknown>, p: BoardAgentProps) => BOARD_HANDLERS[action]!(args, p);

beforeEach(() => vi.mocked(launchAppById).mockReset());

describe('the board declaration', () => {
  it('passes the cartridge check, and every declared action has a handler and back', () => {
    const declared = agentActionsFromManifest(BOARD_MANIFEST);
    expect(declared.ok).toBe(true);
    expect([...BOARD_ACTION_IDS].sort()).toEqual(Object.keys(BOARD_HANDLERS).sort());
  });

  it('declares panBy and zoomBy as writes with closed bounds, which the door applies before the board sees them', () => {
    const declared = agentActionsFromManifest(BOARD_MANIFEST);
    if (!declared.ok) throw new Error(declared.error);
    const action = (id: string) => declared.value.find(a => a.id === id)!;
    expect(action('panBy').effect).toBe('write');
    expect(action('zoomBy').effect).toBe('write');
    expect(checkAgentArgs(action('panBy'), { x: 1, y: -1 })).toMatchObject({ ok: true });
    expect(checkAgentArgs(action('panBy'), { x: 1.01 })).toMatchObject({ ok: false, error: expect.stringMatching(/^BAD_ARG/) });
    expect(checkAgentArgs(action('panBy'), { y: -1.01 })).toMatchObject({ ok: false, error: expect.stringMatching(/^BAD_ARG/) });
    expect(checkAgentArgs(action('zoomBy'), { factor: 0.49 })).toMatchObject({ ok: false, error: expect.stringMatching(/^BAD_ARG/) });
    expect(checkAgentArgs(action('zoomBy'), { factor: 2.01 })).toMatchObject({ ok: false, error: expect.stringMatching(/^BAD_ARG/) });
    expect(checkAgentArgs(action('zoomBy'), {})).toMatchObject({ ok: false, error: expect.stringMatching(/^MISSING_ARG/) });
  });
});

describe('naming and finding', () => {
  it('lists open windows front first, a cartridge by its app', () => {
    const list = listWindows(props().widgets, 'todo');
    expect(list.map(w => w.id)).toEqual(['todo', 'notes', 'plugin-@x/crm-main']);
    expect(list[0]).toMatchObject({ fullscreen: true });
    expect(list[2]).toMatchObject({ label: 'MnemoCRM', cartridgeId: '@x/crm' });
  });

  it('finds a window by id, cartridge id or name, and refuses two by the same name', () => {
    const ws = props().widgets;
    expect(findWindow(ws, '@x/crm')).toMatchObject({ ok: true, value: { id: 'plugin-@x/crm-main' } });
    expect(findWindow(ws, 'mnemocrm')).toMatchObject({ ok: true });
    expect(findWindow(ws, 'crm')).toMatchObject({ ok: true });
    const two = [...ws, win('plugin-@x/crm-side', 3, { isPlugin: true, pluginId: '@x/crm', pluginName: 'MnemoCRM' })];
    expect(findWindow(two, 'MnemoCRM')).toMatchObject({ ok: false, error: expect.stringMatching(/^AMBIGUOUS/) });
    expect(findWindow(ws, 'nope')).toMatchObject({ ok: false, error: expect.stringMatching(/^NOT_OPEN.*notes/) });
    // A closed window is not found: closing it twice is said, never done.
    expect(findWindow([win('notes', 1, { visible: false })], 'notes')).toMatchObject({ ok: false });
  });

  it('counts the live windows of the desktop on screen and names an unnamed one by its number', () => {
    const ds = [desk('d1', 'Pro', [{ visible: true }, { visible: true }, { visible: true }]), desk('d2', '', [{ visible: true }])];
    expect(listDesktops(ds, 'd1', 1)).toEqual([
      { id: 'd1', name: 'Pro', active: true, windows: 1 },
      { id: 'd2', name: '#2', active: false, windows: 1 },
    ]);
    expect(findDesktop(ds, '#2')).toMatchObject({ ok: true, value: { id: 'd2' } });
    expect(findDesktop([desk('a', 'X'), desk('b', 'x')], 'X')).toMatchObject({ ok: false, error: expect.stringMatching(/^AMBIGUOUS/) });
  });
});

describe('showNote', () => {
  it('shows a note file in its own reading window, and refuses what is not a full path to a note', async () => {
    const seen: unknown[] = [];
    const listen = (e: Event) => seen.push((e as CustomEvent).detail);
    window.addEventListener('mnemo:preview-note', listen);
    const r = await run('showNote', { path: 'C:\\docs\\TESTS-VOIX.md' }, props());
    window.removeEventListener('mnemo:preview-note', listen);
    expect(r).toMatchObject({ ok: true });
    expect(seen).toEqual([{ path: 'C:\\docs\\TESTS-VOIX.md', title: 'TESTS-VOIX.md' }]);
    expect(await run('showNote', { path: 'docs/x.md' }, props())).toMatchObject({ ok: false });
    expect(await run('showNote', { path: 'C:\\x\\run.exe' }, props())).toMatchObject({ ok: false });
  });
});

describe('sortByProperties (doc 213 lot 4)', () => {
  it('opens « sort for me » on the vault named, files nothing, and names the vaults when none matches', async () => {
    const w = window as unknown as { mnemo: { conversation: Record<string, unknown> } };
    w.mnemo.conversation.listVaults = vi.fn().mockResolvedValue({ success: true, vaults: [
      { id: 'ws-books', name: 'Livres', state: 'ACTIVE' },
      { id: 'ws-notes', name: 'Notes', state: 'ACTIVE' },
      { id: 'ws-notes-old', name: 'Notes archive', state: 'ACTIVE' },
      { id: 'ws-off', name: 'Off', state: 'SUSPENDED' },
    ] });
    const { peekSettingsDeepLink, consumeSettingsDeepLink } = await import('../../lib/settingsDeepLink');
    consumeSettingsDeepLink();
    expect(await run('sortByProperties', { vault: 'livres' }, props())).toEqual({ ok: true, result: { vaultId: 'ws-books', vault: 'Livres', opened: true } });
    expect(peekSettingsDeepLink()).toEqual({ page: 'spineStudio', vaultId: 'ws-books' });
    consumeSettingsDeepLink();
    // An exact name wins over a longer one that contains it.
    expect(await run('sortByProperties', { vault: 'Notes' }, props())).toMatchObject({ ok: true, result: { vaultId: 'ws-notes' } });
    consumeSettingsDeepLink();
    expect(await run('sortByProperties', { vault: 'not' }, props())).toMatchObject({ ok: false, error: expect.stringMatching(/^AMBIGUOUS/) });
    expect(await run('sortByProperties', { vault: 'off' }, props())).toMatchObject({ ok: false, error: 'NO_VAULT: Livres, Notes, Notes archive' });
    expect(peekSettingsDeepLink()).toBeNull();
  });
});

describe('media', () => {
  // The listing is loaded on the first call (it stays out of the boot graph):
  // the handler must still reach it and answer with its own refusals.
  it('reaches the lazily loaded listing', async () => {
    expect(await run('media', { kind: 'spreadsheet' }, props())).toMatchObject({ ok: false, error: expect.stringMatching(/^BAD_ARG: kind is one of /) });
  });
});

describe('showMedia', () => {
  it('a picture or a video with an upper-case extension opens a viewer, a dotless name is refused', async () => {
    expect(await run('showMedia', { path: 'C:\\out\\CLIP.MP4' }, props())).toMatchObject({ ok: true, result: { viewer: 'video' } });
    expect(await run('showMedia', { path: 'C:\\out\\png' }, props())).toMatchObject({ ok: false });
  });

  it('a picture or a video opens a viewer, a PDF the PDF reader, anything else is refused', async () => {
    const media: unknown[] = [];
    const pdf: unknown[] = [];
    const onMedia = (e: Event) => media.push((e as CustomEvent).detail);
    const onPdf = (e: Event) => pdf.push((e as CustomEvent).detail);
    window.addEventListener('mnemo:view-media', onMedia);
    window.addEventListener('mnemo:open-file-note', onPdf);
    try {
      expect(await run('showMedia', { path: 'C:\\out\\clip.mp4' }, props())).toMatchObject({ ok: true, result: { viewer: 'video' } });
      expect(await run('showMedia', { path: '/home/x/pic.png', title: 'Pic' }, props())).toMatchObject({ ok: true, result: { viewer: 'image' } });
      expect(await run('showMedia', { path: 'C:\\out\\deck.pdf' }, props())).toMatchObject({ ok: true, result: { viewer: 'pdf' } });
      expect(await run('showMedia', { path: 'C:\\out\\run.exe' }, props())).toMatchObject({ ok: false });
      expect(await run('showMedia', { path: 'out/clip.mp4' }, props())).toMatchObject({ ok: false });
    } finally {
      window.removeEventListener('mnemo:view-media', onMedia);
      window.removeEventListener('mnemo:open-file-note', onPdf);
    }
    expect(media).toEqual([{ path: 'C:\\out\\clip.mp4', title: 'clip.mp4' }, { path: '/home/x/pic.png', title: 'Pic' }]);
    expect(pdf).toEqual([{ path: 'C:\\out\\deck.pdf', name: 'deck.pdf' }]);
  });
});

describe('the actions', () => {
  it('opens a built-in window and brings the view to it; an open one is not opened twice', async () => {
    const p = props();
    const focus = vi.fn();
    window.addEventListener(WIDGET_FOCUS_EVENT, focus);
    expect(await run('openWindow', { id: 'agenda' }, p)).toMatchObject({ ok: true, result: { id: 'agenda', opened: true } });
    expect(p.openWidget).toHaveBeenCalledWith('agenda');
    expect(await run('openWindow', { id: 'notes' }, p)).toMatchObject({ ok: true, result: { already: true } });
    expect(focus).toHaveBeenCalledTimes(2);
    window.removeEventListener(WIDGET_FOCUS_EVENT, focus);
    expect(launchAppById).not.toHaveBeenCalled();
  });

  it('an agent opens the Code graph window by its id (doc 208 §5.12), never as a cartridge', async () => {
    const p = props();
    expect(await run('openWindow', { id: 'code-graph' }, p)).toMatchObject({ ok: true, result: { id: 'code-graph', opened: true } });
    expect(p.openWidget).toHaveBeenCalledWith('code-graph');
    expect(launchAppById).not.toHaveBeenCalled();
  });

  it('opens a cartridge the way the dock does, and names an unknown id', async () => {
    vi.mocked(launchAppById).mockResolvedValueOnce({ success: true });
    expect(await run('openWindow', { id: 'cartridge:@x/law' }, props())).toMatchObject({ ok: true, result: { cartridgeId: '@x/law' } });
    expect(launchAppById).toHaveBeenCalledWith('@x/law', { byAgent: true });
    vi.mocked(launchAppById).mockResolvedValueOnce({ success: false, error: 'NOT_INSTALLED' });
    expect(await run('openWindow', { id: 'zzz' }, props())).toMatchObject({ ok: false, error: expect.stringMatching(/^NO_WINDOW/) });
    vi.mocked(launchAppById).mockResolvedValueOnce({ success: false, error: 'LICENSE_REQUIRED' });
    expect(await run('openWindow', { id: '@x/pro' }, props())).toMatchObject({ ok: false, error: expect.stringMatching(/^OPEN_REFUSED: LICENSE_REQUIRED/) });
  });

  it('closes, arranges and frames through the canvas calls, and refuses what it cannot do', async () => {
    const p = props();
    expect(await run('closeWindow', { id: 'todo' }, p)).toMatchObject({ ok: true });
    expect(p.closeWidget).toHaveBeenCalledWith('todo');
    expect(await run('arrange', {}, p)).toMatchObject({ ok: true, result: { arranged: 3 } });
    expect(await run('arrange', {}, props({ widgets: [] }))).toMatchObject({ ok: false, error: expect.stringMatching(/^EMPTY/) });
    const locked = props({ unlocked: false });
    expect(await run('fitAll', {}, locked)).toMatchObject({ ok: false, error: expect.stringMatching(/^CANVAS_LOCKED/) });
    expect(locked.fitAll).not.toHaveBeenCalled();
  });

  it('moves the view a quarter screen per step the way asked, zooms by the step of the + and - buttons, and leaves a locked or covered board still', async () => {
    cam.view = { w: 800, h: 400 };
    const nudges: unknown[] = [];
    const zooms: number[] = [];
    const onNudge = (e: Event) => nudges.push((e as CustomEvent).detail);
    const onZoom = (e: Event) => zooms.push((e as CustomEvent<number>).detail);
    window.addEventListener(CANVAS_NUDGE_EVENT, onNudge);
    window.addEventListener(CANVAS_ZOOM_NUDGE_EVENT, onZoom);
    try {
      // right shows what is right of the screen: the plane slides left, then the move is ended so the view is kept
      expect(await run('pan', { direction: 'right' }, props())).toMatchObject({ ok: true, result: { direction: 'right', steps: 1 } });
      expect(nudges).toEqual([{ phase: 'move', dx: -200, dy: 0 }, { phase: 'end' }]);
      nudges.length = 0;
      expect(await run('pan', { direction: 'up', steps: 9 }, props())).toMatchObject({ ok: true, result: { steps: 4 } });
      expect(nudges[0]).toEqual({ phase: 'move', dx: 0, dy: 400 });
      nudges.length = 0;
      expect(await run('zoom', { direction: 'out', steps: 2 }, props())).toMatchObject({ ok: true });
      expect(zooms[0]).toBeCloseTo(1 / (ZOOM_STEP_FACTOR * ZOOM_STEP_FACTOR));
      zooms.length = 0;
      expect(await run('pan', { direction: 'sideways' }, props())).toMatchObject({ ok: false, error: expect.stringMatching(/^BAD_DIRECTION/) });
      expect(await run('zoom', { direction: 'up' }, props())).toMatchObject({ ok: false, error: expect.stringMatching(/^BAD_DIRECTION/) });
      expect(await run('pan', { direction: 'left' }, props({ unlocked: false }))).toMatchObject({ ok: false, error: expect.stringMatching(/^CANVAS_LOCKED/) });
      expect(await run('zoom', { direction: 'in' }, props({ maximizedId: 'todo' }))).toMatchObject({ ok: false, error: expect.stringMatching(/^WINDOW_FULLSCREEN/) });
      expect(nudges).toEqual([]);
      expect(zooms).toEqual([]);
    } finally {
      window.removeEventListener(CANVAS_NUDGE_EVENT, onNudge);
      window.removeEventListener(CANVAS_ZOOM_NUDGE_EVENT, onZoom);
      cam.view = { w: 0, h: 0 };
    }
  });

  it('follows a finger: panBy moves by a share of the screen and keeps the view once the moves stop, zoomBy zooms by its factor', async () => {
    vi.useFakeTimers();
    cam.view = { w: 800, h: 400 };
    const nudges: unknown[] = [];
    const zooms: number[] = [];
    const onNudge = (e: Event) => nudges.push((e as CustomEvent).detail);
    const onZoom = (e: Event) => zooms.push((e as CustomEvent<number>).detail);
    window.addEventListener(CANVAS_NUDGE_EVENT, onNudge);
    window.addEventListener(CANVAS_ZOOM_NUDGE_EVENT, onZoom);
    try {
      // the plane goes with the finger: a tenth right, a quarter up
      expect(await run('panBy', { x: 0.1, y: -0.25 }, props())).toMatchObject({ ok: true, result: { x: 0.1, y: -0.25 } });
      expect(await run('panBy', { x: 0.05 }, props())).toMatchObject({ ok: true, result: { x: 0.05, y: 0 } });
      expect(nudges).toEqual([{ phase: 'move', dx: 80, dy: -100 }, { phase: 'move', dx: 40, dy: 0 }]);
      // one commit for the whole run of moves, once they stop
      vi.advanceTimersByTime(PAN_BY_COMMIT_MS - 1);
      expect(nudges).toHaveLength(2);
      vi.advanceTimersByTime(1);
      expect(nudges[2]).toEqual({ phase: 'end' });
      nudges.length = 0;
      expect(await run('zoomBy', { factor: 1.1 }, props())).toMatchObject({ ok: true, result: { factor: 1.1 } });
      expect(zooms).toEqual([1.1]);
      zooms.length = 0;
      // a number out of range is refused, never clamped into a move the caller did not ask for
      expect(await run('panBy', { x: 3 }, props())).toMatchObject({ ok: false, error: expect.stringMatching(/^BAD_SHARE/) });
      expect(await run('panBy', { x: '0.1' }, props())).toMatchObject({ ok: false, error: expect.stringMatching(/^BAD_SHARE/) });
      expect(await run('zoomBy', { factor: 5 }, props())).toMatchObject({ ok: false, error: expect.stringMatching(/^BAD_FACTOR/) });
      expect(await run('zoomBy', {}, props())).toMatchObject({ ok: false, error: expect.stringMatching(/^BAD_FACTOR/) });
      expect(await run('panBy', { x: 0.1 }, props({ unlocked: false }))).toMatchObject({ ok: false, error: expect.stringMatching(/^CANVAS_LOCKED/) });
      expect(await run('zoomBy', { factor: 1.1 }, props({ maximizedId: 'todo' }))).toMatchObject({ ok: false, error: expect.stringMatching(/^WINDOW_FULLSCREEN/) });
      expect(await run('panBy', { x: 0.1, y: 2 }, props())).toMatchObject({ ok: false, error: expect.stringMatching(/^BAD_SHARE/) });
      expect(await run('panBy', { x: 0.1, y: Number.NaN }, props())).toMatchObject({ ok: false, error: expect.stringMatching(/^BAD_SHARE/) });
      expect(await run('zoomBy', { factor: 0.4 }, props())).toMatchObject({ ok: false, error: expect.stringMatching(/^BAD_FACTOR/) });
      expect(nudges).toEqual([]);
      expect(zooms).toEqual([]);
      // a gesture of many moves, each sooner than the commit delay after the last, commits once, after the last
      for (let i = 0; i < 10; i++) {
        expect(await run('panBy', { x: 0.01 }, props())).toMatchObject({ ok: true });
        vi.advanceTimersByTime(PAN_BY_COMMIT_MS - 50);
      }
      expect(nudges.filter(n => (n as { phase: string }).phase === 'end')).toHaveLength(0);
      vi.advanceTimersByTime(50);
      expect(nudges.filter(n => (n as { phase: string }).phase === 'end')).toHaveLength(1);
      nudges.length = 0;
      // nothing to move: no move and no commit
      expect(await run('panBy', {}, props())).toMatchObject({ ok: true, result: { x: 0, y: 0 } });
      vi.advanceTimersByTime(PAN_BY_COMMIT_MS);
      expect(nudges).toEqual([]);
      // a board not measured yet moves nothing and says so
      cam.view = { w: 0, h: 0 };
      expect(await run('panBy', { x: 0.1 }, props())).toMatchObject({ ok: false, error: expect.stringMatching(/^NOT_READY/) });
    } finally {
      window.removeEventListener(CANVAS_NUDGE_EVENT, onNudge);
      window.removeEventListener(CANVAS_ZOOM_NUDGE_EVENT, onZoom);
      cam.view = { w: 0, h: 0 };
      vi.useRealTimers();
    }
  });

  it('puts a closed app full screen by opening it first, and steps to the next or previous desktop', async () => {
    vi.mocked(launchAppById).mockResolvedValue({ success: true });
    const base = props();
    let current = base;
    // the app's window reaches the board a little after the launch, as the dock's would
    setTimeout(() => {
      current = props({ widgets: [...base.widgets, win('plugin-@x/atlas-main', 9, { isPlugin: true, pluginId: '@x/atlas', pluginName: 'Atlas' })] });
      const el = document.createElement('div');
      el.setAttribute('data-widget-id', 'plugin-@x/atlas-main');
      document.body.appendChild(el);
    }, 150);
    const modes: unknown[] = [];
    const onMode = (e: Event) => modes.push((e as CustomEvent).detail);
    window.addEventListener('mnemo:widget-mode', onMode);
    try {
      const r = await BOARD_HANDLERS.setWindowMode!({ id: '@x/atlas', mode: 'fullscreen' }, base, () => current);
      expect(r).toMatchObject({ ok: true, result: { id: 'plugin-@x/atlas-main', mode: 'fullscreen', opened: true } });
      expect(launchAppById).toHaveBeenCalledWith('@x/atlas', { byAgent: true });
      expect(modes).toEqual([{ id: 'plugin-@x/atlas-main', mode: 'max' }]);
      // back to its size: an app that is not open is not opened for that
      vi.mocked(launchAppById).mockClear();
      expect(await run('setWindowMode', { id: '@x/other', mode: 'normal' }, props())).toMatchObject({ ok: false, error: expect.stringMatching(/^NOT_OPEN/) });
      expect(launchAppById).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('mnemo:widget-mode', onMode);
      document.querySelectorAll('[data-widget-id]').forEach(n => n.remove());
    }

    const steps: number[] = [];
    const onStep = (e: Event) => { const d = (e as CustomEvent<{ dir: number; handled: boolean }>).detail; steps.push(d.dir); d.handled = true; };
    window.addEventListener(CANVAS_DESKTOP_STEP_EVENT, onStep);
    try {
      expect(await run('stepDesktop', { direction: 'next' }, props())).toMatchObject({ ok: true, result: { direction: 'next' } });
      expect(await run('stepDesktop', { direction: 'previous' }, props())).toMatchObject({ ok: true });
      expect(steps).toEqual([1, -1]);
      expect(await run('stepDesktop', { direction: 'up' }, props())).toMatchObject({ ok: false, error: expect.stringMatching(/^BAD_DIRECTION/) });
    } finally {
      window.removeEventListener(CANVAS_DESKTOP_STEP_EVENT, onStep);
    }
    // a single desktop: nothing answers, nothing moved
    expect(await run('stepDesktop', { direction: 'next' }, props())).toMatchObject({ ok: false, error: expect.stringMatching(/^NO_DESKTOP/) });
  });

  it('sets the view at a distance on an even scale: 0 is 1:1, 100 the farthest, from whatever zoom it stands at', async () => {
    const zooms: number[] = [];
    const onZoom = (e: Event) => zooms.push((e as CustomEvent<number>).detail);
    window.addEventListener(CANVAS_ZOOM_NUDGE_EVENT, onZoom);
    try {
      expect(zoomAtDistance(0)).toBeCloseTo(1);
      expect(zoomAtDistance(100)).toBeCloseTo(ZOOM_MIN);
      expect(zoomAtDistance(50)).toBeCloseTo(Math.sqrt(ZOOM_MIN));
      expect(zoomAtDistance(250)).toBeCloseTo(ZOOM_MIN);
      cam.zoom = 0.5;
      expect(await run('distance', { distance: 0 }, props())).toMatchObject({ ok: true, result: { distance: 0 } });
      expect(zooms[0]).toBeCloseTo(2);
      cam.zoom = 1;
      expect(await run('distance', { distance: 100 }, props())).toMatchObject({ ok: true });
      expect(zooms[1]).toBeCloseTo(ZOOM_MIN);
      expect(await run('distance', { distance: 'far' }, props())).toMatchObject({ ok: false, error: expect.stringMatching(/^BAD_DISTANCE/) });
      expect(await run('distance', { distance: 50 }, props({ unlocked: false }))).toMatchObject({ ok: false, error: expect.stringMatching(/^CANVAS_LOCKED/) });
      expect(zooms).toHaveLength(2);
    } finally {
      window.removeEventListener(CANVAS_ZOOM_NUDGE_EVENT, onZoom);
      cam.zoom = 1;
    }
  });

  it('creates a named desktop, never a second of the same name, and says when the pager is full', async () => {
    const p = props();
    expect(await run('createDesktop', { name: 'Atelier' }, p)).toMatchObject({ ok: true, result: { id: 'd3' } });
    expect(p.desktops.createNew).toHaveBeenCalledWith('Atelier');
    expect(await run('createDesktop', { name: ' pro ' }, p)).toMatchObject({ ok: false, error: expect.stringMatching(/^NAME_TAKEN/) });
    const full = props();
    full.desktops.createNew = vi.fn(() => null);
    expect(await run('createDesktop', { name: 'Neuf' }, full)).toMatchObject({ ok: false, error: expect.stringMatching(/^DESKTOP_LIMIT/) });
    // Past the free cap without a license: said as such, and the person's screen gets no wall from an agent's call.
    const capped = props();
    capped.desktops.addVerdict = 'license';
    expect(await run('createDesktop', { name: 'Neuf' }, capped)).toMatchObject({ ok: false, error: expect.stringMatching(/^LICENSE_REQUIRED/) });
    expect(capped.desktops.createNew).not.toHaveBeenCalled();
  });

  it('switches to a desktop by name and does nothing for the one on screen', async () => {
    const p = props();
    expect(await run('switchDesktop', { desktop: 'pro' }, p)).toMatchObject({ ok: true, result: { already: true } });
    expect(await run('switchDesktop', { desktop: '#2' }, p)).toMatchObject({ ok: true, result: { switched: true } });
    expect(p.desktops.switchTo).toHaveBeenCalledTimes(1);
    expect(p.desktops.switchTo).toHaveBeenCalledWith('d2');
  });
});

describe('the decor (doc 119 store, doc 149 §11)', () => {
  beforeEach(() => { localStorage.clear(); });

  it('pins a shortcut, a sticker and a clock, and lists them with their ids', async () => {
    const p = props();
    expect(await run('addLink', { url: 'https://mnemosyne-os.io', label: 'Site' }, p)).toMatchObject({ ok: true });
    expect(await run('addImage', { path: 'C:/Users/x/vase.png' }, p)).toMatchObject({ ok: true, result: { kind: 'sticker' } });
    expect(await run('addClock', { timezone: 'America/New_York' }, p)).toMatchObject({ ok: true });
    const listed = await run('decor', {}, p) as { result: { links: unknown[]; stickers: Array<{ id: string }>; clocks: Array<{ label: string }> } };
    expect(listed.result.links).toHaveLength(1);
    expect(listed.result.stickers).toHaveLength(1);
    expect(listed.result.clocks[0]!.label).toBe('New York');
  });

  it('refuses what the plane cannot draw or open', async () => {
    const p = props();
    expect(await run('addLink', { url: 'javascript:alert(1)' }, p)).toMatchObject({ ok: false, error: expect.stringMatching(/^BAD_URL/) });
    expect(await run('addImage', { path: 'C:/Users/x/notes.txt' }, p)).toMatchObject({ ok: false, error: expect.stringMatching(/^BAD_PATH/) });
    expect(await run('addImage', { path: 'vase.png' }, p)).toMatchObject({ ok: false, error: expect.stringMatching(/^BAD_PATH/) });
    expect(await run('addClock', { timezone: 'Mars/Olympus' }, p)).toMatchObject({ ok: false, error: expect.stringMatching(/^BAD_TIMEZONE/) });
  });

  it('removes an item by id, never a frozen one', async () => {
    const p = props();
    const added = await run('addImage', { path: 'C:/x/a.png', kind: 'photo' }, p) as { result: { id: string } };
    const { setOrnamentItemLocked } = await import('./ornaments/useOrnaments');
    setOrnamentItemLocked('photos', added.result.id, true);
    expect(await run('removeDecor', { id: added.result.id }, p)).toMatchObject({ ok: false, error: expect.stringMatching(/^LOCKED/) });
    setOrnamentItemLocked('photos', added.result.id, false);
    expect(await run('removeDecor', { id: added.result.id }, p)).toMatchObject({ ok: true });
    expect(await run('removeDecor', { id: added.result.id }, p)).toMatchObject({ ok: false, error: expect.stringMatching(/^NOT_FOUND/) });
  });
});

describe('the decor answers with the item it made', () => {
  beforeEach(() => { localStorage.clear(); });
  it('the id of the NEW picture, not of one already there', async () => {
    const p = props();
    const first = await run('addImage', { path: 'C:/x/a.png' }, p) as { result: { id: string } };
    const second = await run('addImage', { path: 'C:/x/b.png' }, p) as { result: { id: string; path: string } };
    expect(second.result.id).not.toBe(first.result.id);
    const listed = await run('decor', {}, p) as { result: { stickers: Array<{ id: string; path: string }> } };
    expect(listed.result.stickers.find(s => s.id === second.result.id)?.path).toBe('C:/x/b.png');
  });
});

describe('the agent puts decor on a FREE spot of the view (field: the clock landed behind the notes)', () => {
  beforeEach(() => { localStorage.clear(); cam.view = { w: 0, h: 0 }; cam.pan = { x: 0, y: 0 }; cam.zoom = 1; });

  it('freeSpot scans from the top-left and steps around what is there', () => {
    const view = { x: 0, y: 0, w: 1000, h: 600 };
    expect(freeSpot(view, [], 170, 70)).toEqual({ x: 24, y: 24 });
    const win = { x: 0, y: 0, w: 500, h: 600 };
    const spot = freeSpot(view, [win], 170, 70)!;
    expect(spot.x).toBeGreaterThanOrEqual(508);
    expect(freeSpot(view, [{ x: 0, y: 0, w: 1000, h: 600 }], 170, 70)).toBeNull();
    expect(freeSpot({ x: 0, y: 0, w: 0, h: 0 }, [], 10, 10)).toBeNull();
  });

  it('a clock, a shortcut and a sticker land beside the window, never under it, in world px', async () => {
    // Panned and zoomed: the view shows world x 1000..2000, y 500..1100.
    cam.view = { w: 500, h: 300 }; cam.pan = { x: -500, y: -250 }; cam.zoom = 0.5;
    const notes = win('notes', 1, { x: 1000, y: 500, w: 600, h: 600 });
    const p = props({ widgets: [notes] });
    await run('addClock', { timezone: 'Asia/Tokyo' }, p);
    await run('addLink', { url: 'https://example.com' }, p);
    await run('addImage', { path: 'C:/x/s.png' }, p);
    const o = readOrnaments();
    const placed = [
      { ...o.tzClocks[0]!, w: 170, h: 70 }, { ...o.links[0]!, w: 150, h: 44 }, { ...o.stickers[0]!, h: 120 },
    ];
    for (const it of placed) {
      expect(it.x).toBeGreaterThanOrEqual(1600);
      expect(it.x + it.w).toBeLessThanOrEqual(2000);
      expect(it.y).toBeGreaterThanOrEqual(500);
    }
    // Three items, three places: none on another.
    expect(new Set(placed.map(i => `${i.x},${i.y}`)).size).toBe(3);
  });

  it('a canvas not measured falls back to the store own spot', async () => {
    expect(await run('addClock', { timezone: 'Asia/Tokyo' }, props())).toMatchObject({ ok: true });
  });
});

describe('the second item of a kind lands on its free spot too', () => {
  beforeEach(() => { localStorage.clear(); cam.view = { w: 1000, h: 600 }; cam.pan = { x: 0, y: 0 }; cam.zoom = 1; });
  it('the store stagger is taken back: the second clock sits exactly where freeSpot said', async () => {
    const p = props({ widgets: [] });
    await run('addClock', { timezone: 'Asia/Tokyo' }, p);
    const first = readOrnaments().tzClocks[0]!;
    const expected = freeSpot({ x: 0, y: 0, w: 1000, h: 600 }, [{ x: first.x, y: first.y, w: 170, h: 70 }], 170, 70)!;
    await run('addClock', { timezone: 'Europe/Paris' }, p);
    const second = readOrnaments().tzClocks[1]!;
    expect({ x: second.x, y: second.y }).toEqual(expected);
  });
});
