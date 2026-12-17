// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * One decision, pinned: a cartridge window's entrypoint URL is RECOMPUTED from
 * the manifest every time the cartridge is launched, never carried over from
 * the window that is already on the canvas.
 *
 * The test exists because the obvious-looking code is the broken one, and it
 * shipped. `entrypointUrl` is derived from the manifest but persisted with the
 * window in the layout file, so a stored URL outlives the manifest that
 * produced it. Two behaviours then close every exit:
 *
 *   - closing a window sets `visible: false`; it stays in the list;
 *   - relaunching finds it and takes the reuse branch, which used to spread
 *     `{...w}` and keep the old URL. The branch that builds a fresh URL is
 *     skipped for a window that already exists.
 *
 * So there was no gesture anywhere in the app that could refresh it, and no
 * amount of restarting helped: main re-read the corrected manifest at every
 * boot while the window kept loading a port nobody listens on. Measured on the
 * Atlas cartridge, 2026-09-08 — it stayed on `localhost:5218` across two app
 * restarts after its manifest had moved to `index.html`.
 *
 * This is not an Atlas problem. It is what happens to EVERY cartridge the day
 * it stops being served by its dev server, which is the day it is published.
 */
import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { WidgetState, CustomPluginDetail } from './CanvasWidgets';
import { useCanvasOpenEvents } from './useCanvasOpenEvents';
import { cartridgeOrigin } from '../../../../shared/plugins/cartridgeOrigin';
import { OPEN_AGENDA_DAY_EVENT } from '../../lib/plannerDeepLink';

const WIDGET_ID = 'plugin-@mnemosyne-plugins/mnemo-atlas-mnemo-atlas-main';

/** A window already on the canvas, carrying the URL it was born with. */
const storedWindow = (entrypointUrl: string): WidgetState => ({
  id: WIDGET_ID,
  x: 200,
  y: 100,
  w: 1180,
  h: 840,
  visible: false, // closed, which is all "closing" ever does
  zIndex: 3,
  isPlugin: true,
  pluginId: '@mnemosyne-plugins/mnemo-atlas',
  pluginName: 'Atlas',
  widgetName: 'Atlas',
  entrypointUrl,
});

const launch = (renderer: string): CustomPluginDetail => ({
  id: '@mnemosyne-plugins/mnemo-atlas',
  manifest: {
    name: '@mnemosyne-plugins/mnemo-atlas',
    displayName: 'Atlas',
    entrypoints: { renderer },
    widgets: [{ id: 'mnemo-atlas-main', name: 'Atlas', defaultWidth: 1180, defaultHeight: 840 }],
  },
});

/**
 * Mounts the hook and returns the widget list the launch event produces.
 * `setWidgets` is called with an updater, so the fixture list goes in and the
 * list the canvas would have rendered comes out.
 */
function launchOnto(existing: WidgetState[], detail: CustomPluginDetail): WidgetState[] {
  let list = existing;
  const setWidgets = ((updater: unknown) => {
    list = typeof updater === 'function'
      ? (updater as (prev: WidgetState[]) => WidgetState[])(list)
      : (updater as WidgetState[]);
  }) as React.Dispatch<React.SetStateAction<WidgetState[]>>;

  renderHook(() => useCanvasOpenEvents({ setWidgets, spawnChat: () => {} }));
  window.dispatchEvent(new CustomEvent('mnemo:launch-cartridge', { detail }));
  return list;
}

describe('relaunching a cartridge that is already on the canvas', () => {
  it('rebuilds the entrypoint from the manifest instead of reusing the stored one', () => {
    const after = launchOnto(
      [storedWindow('http://localhost:5218/index.html?widget=mnemo-atlas-main')],
      launch('index.html'),
    );

    // Still ONE window: the reuse branch is the one that ran.
    expect(after).toHaveLength(1);
    expect(after[0]?.visible).toBe(true);
    // And it points where the manifest says NOW.
    expect(after[0]?.entrypointUrl).toBe(
      `${cartridgeOrigin('@mnemosyne-plugins/mnemo-atlas')}/index.html?widget=mnemo-atlas-main`,
    );
  });

  it('moves a window back onto a dev server when the manifest goes the other way', () => {
    // The reverse direction matters as much: a cartridge you start developing
    // again must not stay pinned to its built copy. A fix that only handled
    // "localhost → protocol" would be a patch for one incident, not a rule.
    const after = launchOnto(
      [storedWindow('mnemo-plugin://app/@mnemosyne-plugins/mnemo-atlas/index.html?widget=mnemo-atlas-main')],
      launch('http://localhost:5218/index.html'),
    );

    expect(after[0]?.entrypointUrl).toBe('http://localhost:5218/index.html?widget=mnemo-atlas-main');
  });

  it('still creates the window when none exists, with the same URL', () => {
    const after = launchOnto([], launch('index.html'));

    expect(after).toHaveLength(1);
    expect(after[0]?.id).toBe(WIDGET_ID);
    // The two branches must not drift apart: whichever one runs, the URL is
    // the same function of the same manifest.
    expect(after[0]?.entrypointUrl).toBe(
      `${cartridgeOrigin('@mnemosyne-plugins/mnemo-atlas')}/index.html?widget=mnemo-atlas-main`,
    );
  });
});

/**
 * Field report, Tony, 2026-09-26: opening an app recentres the far view, but
 * launching one that is ALREADY open (from the Hub, after panning around the
 * board) did not move the camera — the window grazed the view or sat far away,
 * so the launch looked like it did nothing.
 */
describe('launching a cartridge that is already open brings the camera to it', () => {
  function focusAfterLaunch(existing: WidgetState[], quiet = false): { seen: string[]; list: WidgetState[] } {
    const seen: string[] = [];
    const onFocus = (e: Event) => {
      const id = (e as CustomEvent).detail?.id;
      if (typeof id === 'string') seen.push(id);
    };
    window.addEventListener('mnemo:focus-widget', onFocus);
    const list = launchOnto(existing, { ...launch('index.html'), ...(quiet ? { quiet: true } : {}) });
    window.removeEventListener('mnemo:focus-widget', onFocus);
    return { seen, list };
  }

  it('flies to an open window and leaves it where the human put it', () => {
    const open = { ...storedWindow('index.html'), x: 4000, y: 3000, visible: true };
    const { seen, list } = focusAfterLaunch([open]);
    expect(seen).toEqual([WIDGET_ID]);
    expect(list[0]?.x).toBe(4000);
    expect(list[0]?.y).toBe(3000);
  });

  it('⛔ a QUIET launch (the Dev desktop opening its apps) never moves the camera, and still fronts the window', () => {
    const open = { ...storedWindow('index.html'), x: 4000, y: 3000, visible: true, zIndex: 1 };
    const { seen, list } = focusAfterLaunch([open], true);
    expect(seen).toEqual([]);
    expect(list[0]?.visible).toBe(true);
  });

  // Field report 2026-10-01 (launching from the gesture pad): a window
  // revealed or created in the view, without the camera coming to it, still
  // read as "nothing opened" from the far view.
  it('flies to a closed window it reveals', () => {
    const { seen, list } = focusAfterLaunch([storedWindow('index.html')]);
    expect(seen).toEqual([WIDGET_ID]);
    expect(list[0]?.visible).toBe(true);
  });

  it('flies to a window it creates', () => {
    const { seen, list } = focusAfterLaunch([]);
    expect(list).toHaveLength(1);
    expect(seen).toEqual([WIDGET_ID]);
  });

  it('a QUIET launch of a new window does not move the camera either', () => {
    const { seen } = focusAfterLaunch([], true);
    expect(seen).toEqual([]);
  });
});

/**
 * The deep links raised from the SHELL — settings, wallet, MnemoHub. They open
 * a window the sender cannot see, from a surface that is not the plateau, so
 * they are the ones where revealing without moving the camera reads as a dead
 * button. Field report, Tony, 2026-09-11, on the sibling control: « ça
 * fonctionne pas », on a window that was already open and already in view.
 */
describe('a deep link from the shell brings the camera, not just the window', () => {
  /** Mounts the hook, fires the event, and returns the ids the camera was sent to. */
  function focusAfter(event: string, existing: WidgetState[] = []): string[] {
    const seen: string[] = [];
    const onFocus = (e: Event) => {
      const id = (e as CustomEvent).detail?.id;
      if (typeof id === 'string') seen.push(id);
    };
    window.addEventListener('mnemo:focus-widget', onFocus);
    let list = existing;
    const setWidgets = ((updater: unknown) => {
      list = typeof updater === 'function'
        ? (updater as (prev: WidgetState[]) => WidgetState[])(list)
        : (updater as WidgetState[]);
    }) as React.Dispatch<React.SetStateAction<WidgetState[]>>;
    renderHook(() => useCanvasOpenEvents({ setWidgets, spawnChat: () => {} }));
    window.dispatchEvent(new CustomEvent(event));
    window.removeEventListener('mnemo:focus-widget', onFocus);
    return seen;
  }

  const parked = (id: string): WidgetState => ({
    id, x: 4000, y: 3000, w: 780, h: 580, visible: true, zIndex: 2,
  } as WidgetState);

  it.each([
    ['mnemo:open-settings', 'settings'],
    ['mnemo:open-wallet',   'wallet'],
    ['mnemo:open-hub',      'mnemohub'],
  ])('%s asks the camera for %s', (event, id) => {
    expect(focusAfter(event)).toContain(id);
  });

  it('asks for it even when the window is ALREADY open — that is the whole case', () => {
    // Revealing something visible changes nothing on screen. The camera is the
    // only half that can still do something here.
    expect(focusAfter('mnemo:open-wallet', [parked('wallet')])).toContain('wallet');
  });

  it('never sends the camera somewhere the event did not ask for', () => {
    expect(focusAfter('mnemo:open-wallet')).not.toContain('settings');
    expect(focusAfter('mnemo:open-hub')).not.toContain('wallet');
  });
});

describe('opening one day of the calendar in its own window', () => {
  function openDayOnto(existing: WidgetState[], detail: unknown): WidgetState[] {
    let list = existing;
    const setWidgets = ((updater: unknown) => {
      list = typeof updater === 'function'
        ? (updater as (prev: WidgetState[]) => WidgetState[])(list)
        : (updater as WidgetState[]);
    }) as React.Dispatch<React.SetStateAction<WidgetState[]>>;
    renderHook(() => useCanvasOpenEvents({ setWidgets, spawnChat: () => {} }));
    window.dispatchEvent(new CustomEvent(OPEN_AGENDA_DAY_EVENT, { detail }));
    return list;
  }

  it('creates a window whose id IS the day', () => {
    const after = openDayOnto([], { dayKey: '2026-10-16' });
    expect(after).toHaveLength(1);
    expect(after[0]?.id).toBe('agendaday-2026-10-16');
    expect(after[0]?.visible).toBe(true);
  });

  it('fronts the window a day already has instead of opening a second one', () => {
    const closed: WidgetState = { id: 'agendaday-2026-10-16', x: 10, y: 10, w: 340, h: 420, visible: false, zIndex: 2 };
    const after = openDayOnto([closed], { dayKey: '2026-10-16' });
    expect(after).toHaveLength(1);
    expect(after[0]?.visible).toBe(true);
    expect(after[0]?.zIndex).toBeGreaterThan(2);
  });

  it('ignores a request that does not carry a day', () => {
    expect(openDayOnto([], { dayKey: 'tomorrow' })).toHaveLength(0);
    expect(openDayOnto([], null)).toHaveLength(0);
  });
});
