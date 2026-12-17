// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cartridgeBoard.test.ts — the rules of a cartridge's own board that need no
 * canvas: which windows a request may name, which a plain launch opens, the
 * desktop's name, and the throttle.
 */
import { describe, it, expect, vi } from 'vitest';
import { boardClosedWith, boardDesktopName, boardName, openDeclaredBoard, readBoards, centreGroup, fillLayout, makeBoardThrottle, parseBoardRequest, widgetsOpenedOnLaunch } from './cartridgeBoard';

const DECLARED = [{ id: 'main' }, { id: 'map', openOnLaunch: false }, { id: 'timeline', openOnLaunch: false }];
const win = (id: string, extra: Record<string, unknown> = {}) => ({ id, x: 0, y: 0, w: 800, h: 600, ...extra });

describe('parseBoardRequest', () => {
  it('accepts declared windows, secondary ones included', () => {
    const r = parseBoardRequest({ windows: [win('map'), win('timeline', { x: 820 })] }, DECLARED);
    expect(r).toEqual({ ok: true, windows: [win('map'), win('timeline', { x: 820 })] });
  });

  it('refuses the WHOLE request when one id is not declared', () => {
    const r = parseBoardRequest({ windows: [win('map'), win('chat')] }, DECLARED);
    expect(r).toEqual({ ok: false, error: 'UNKNOWN_WIDGET', detail: 'chat' });
  });

  it('refuses an empty request, a missing list, and a flood', () => {
    expect(parseBoardRequest({ windows: [] }, DECLARED)).toMatchObject({ ok: false, error: 'NO_WINDOWS' });
    expect(parseBoardRequest(null, DECLARED)).toMatchObject({ ok: false, error: 'NO_WINDOWS' });
    const many = Array.from({ length: 13 }, () => win('map'));
    expect(parseBoardRequest({ windows: many }, DECLARED)).toMatchObject({ ok: false, error: 'TOO_MANY_WINDOWS' });
  });

  it('refuses a window named twice', () => {
    expect(parseBoardRequest({ windows: [win('map'), win('map')] }, DECLARED)).toMatchObject({ ok: false, error: 'BAD_WINDOW' });
  });

  it('refuses a number that is not finite, never places it', () => {
    expect(parseBoardRequest({ windows: [win('map', { x: Number.NaN })] }, DECLARED)).toMatchObject({ ok: false, error: 'BAD_WINDOW', detail: 'map' });
    expect(parseBoardRequest({ windows: [win('map', { w: '800' })] }, DECLARED)).toMatchObject({ ok: false, error: 'BAD_WINDOW' });
  });

  it('clamps a finite size or offset that is out of range', () => {
    const r = parseBoardRequest({ windows: [win('map', { x: -1e9, w: 10, h: 1e6 })] }, DECLARED);
    expect(r).toEqual({ ok: true, windows: [{ id: 'map', x: -20000, y: 0, w: 200, h: 4000 }] });
  });
});

describe('widgetsOpenedOnLaunch', () => {
  it('leaves out the widgets declared openOnLaunch: false', () => {
    expect(widgetsOpenedOnLaunch(DECLARED).map(w => w.id)).toEqual(['main']);
  });

  it('opens every widget when all are secondary: a launch never opens nothing', () => {
    const all = [{ id: 'a', openOnLaunch: false }, { id: 'b', openOnLaunch: false }];
    expect(widgetsOpenedOnLaunch(all).map(w => w.id)).toEqual(['a', 'b']);
  });

  it('opens a widget that says nothing', () => {
    expect(widgetsOpenedOnLaunch([{ id: 'a' }, { id: 'b', openOnLaunch: true }]).map(w => w.id)).toEqual(['a', 'b']);
  });
});

describe('boardDesktopName', () => {
  it('is the display name, then the name, then the id', () => {
    expect(boardDesktopName({ displayName: ' MnemoClio ', name: '@x/clio' }, 'id')).toBe('MnemoClio');
    expect(boardDesktopName({ displayName: '  ', name: '@x/clio' }, 'id')).toBe('@x/clio');
    expect(boardDesktopName({}, '@x/clio')).toBe('@x/clio');
  });
});

describe('makeBoardThrottle', () => {
  it('refuses a second request inside the gap, per cartridge', () => {
    const ok = makeBoardThrottle(2000);
    expect(ok('a', 1000)).toBe(true);
    expect(ok('a', 2999)).toBe(false);
    expect(ok('b', 2999)).toBe(true);
    expect(ok('a', 3000)).toBe(true);
  });
});

describe('centreGroup', () => {
  it('moves the group so its centre is the point, keeping the windows where they are to each other', () => {
    const out = centreGroup([win('map', { x: 0, y: 0, w: 800, h: 600 }), win('timeline', { x: 820, y: 0, w: 400, h: 600 })], 5000, 3000);
    expect(out.map(w => [w.x, w.y])).toEqual([[5000 - 610, 3000 - 300], [5000 - 610 + 820, 3000 - 300]]);
  });
  it('leaves the group alone on a point that is not a number', () => {
    expect(centreGroup([win('map')], Number.NaN, 0)).toEqual([win('map')]);
  });
});

describe('a layout in shares of the view', () => {
  const share = (id: string, x: number, y: number, w: number, h: number) => ({ id, x, y, w, h });
  it('takes shares as they are, and the zoom asked, clamped', () => {
    const r = parseBoardRequest({ fill: true, zoom: 9, windows: [share('map', 0.5, 0, 0.5, 0.6)] }, DECLARED);
    expect(r).toEqual({ ok: true, windows: [share('map', 0.5, 0, 0.5, 0.6)], fill: { zoom: 1.5 } });
    expect(parseBoardRequest({ fill: true, windows: [share('map', 0, 0, 1, 1)] }, DECLARED)).toMatchObject({ fill: { zoom: 1 } });
  });
  it('refuses a share outside the view, or a sliver', () => {
    expect(parseBoardRequest({ fill: true, windows: [share('map', 0.6, 0, 0.5, 1)] }, DECLARED)).toMatchObject({ ok: false, error: 'BAD_WINDOW' });
    expect(parseBoardRequest({ fill: true, windows: [share('map', 0, 0, 0.05, 1)] }, DECLARED)).toMatchObject({ ok: false, error: 'BAD_WINDOW' });
  });
  it('fills the view at the zoom: the left half full height, the camera centred on the point', () => {
    const { windows, camera } = fillLayout([share('timeline', 0, 0, 0.5, 1)], 2000, 1000, 100, 50, 0.5, 8);
    // the view at 50 % is 4000 × 2000 world px, its top-left at (100 - 2000, 50 - 1000)
    expect(windows[0]).toEqual({ id: 'timeline', x: -1900 + 16, y: -950 + 16, w: 2000 - 32, h: 2000 - 32 });
    expect(camera).toEqual({ x: 1000 - 50, y: 500 - 25, zoom: 0.5 });
    // and that camera puts the window's left edge 8 px from the screen's left edge
    expect(windows[0]!.x * camera.zoom + camera.x).toBeCloseTo(8, 6);
  });
});

describe('boardClosedWith', () => {
  const ids = ['a', 'b', 'c'];
  const m = (o: Record<string, boolean>) => new Map(Object.entries(o));
  it('closing one window of the board closes the others still open', () => {
    expect(boardClosedWith(ids, m({ a: true, b: true, c: true }), m({ a: false, b: true, c: true }))).toEqual(['b', 'c']);
  });
  it('nothing closed, nothing to do', () => {
    expect(boardClosedWith(ids, m({ a: true, b: true }), m({ a: true, b: true }))).toBeNull();
  });
  it('a desktop switch swaps the list: a window missing from it is not a close', () => {
    expect(boardClosedWith(ids, m({ a: true, b: true, c: true }), m({ other: true }))).toBeNull();
  });
});

describe('declared boards', () => {
  const widgets = [{ id: 'map', openOnLaunch: false }, { id: 'panel', openOnLaunch: false }];
  const good = { id: 'exploded', name: 'Exploded view', nameI18n: { fr: 'Vue éclatée', es: ' ' }, zoom: 0.8, windows: [{ id: 'map', x: 0, y: 0, w: 0.5, h: 1 }, { id: 'panel', x: 0.5, y: 0, w: 0.5, h: 1 }] };
  it('reads a board, its name per language, and drops an empty name', () => {
    const [b] = readBoards({ widgets, boards: [good] });
    expect(b).toMatchObject({ id: 'exploded', zoom: 0.8, nameI18n: { fr: 'Vue éclatée' } });
    expect(boardName(b!, 'fr')).toBe('Vue éclatée');
    expect(boardName(b!, 'es')).toBe('Exploded view');
    expect(boardName(b!, 'fr-CA')).toBe('Vue éclatée');
  });
  it('leaves out a board naming an undeclared window, never half of it', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const bad = { ...good, id: 'bad', windows: [...good.windows, { id: 'chat', x: 0, y: 0, w: 0.2, h: 0.2 }] };
    expect(readBoards({ widgets, boards: [bad, good] }).map(b => b.id)).toEqual(['exploded']);
    warn.mockRestore();
  });
  it('no boards, a bad id, a twice-declared id: nothing invented', () => {
    expect(readBoards({ widgets })).toEqual([]);
    expect(readBoards({ widgets, boards: [{ ...good, id: 'has space' }] })).toEqual([]);
    expect(readBoards({ widgets, boards: [good, good] })).toHaveLength(1);
  });
});

describe('openDeclaredBoard', () => {
  it('says why it could not ask: not installed, no such board', async () => {
    vi.mocked(window.mnemo.plugins.getInstalled).mockResolvedValue({ success: true, plugins: [{ id: 'x', manifest: { name: 'x', widgets: [{ id: 'map' }], boards: [] } }] } as never);
    await expect(openDeclaredBoard('y', 'b')).resolves.toBe('NOT_INSTALLED');
    await expect(openDeclaredBoard('x', 'b')).resolves.toBe('NO_BOARD');
  });
  it('a refused read is not « not installed »', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(window.mnemo.plugins.getInstalled).mockResolvedValue({ success: false, error: 'boom' } as never);
    await expect(openDeclaredBoard('x', 'b')).resolves.toBe('UNREADABLE');
    err.mockRestore();
  });
});
