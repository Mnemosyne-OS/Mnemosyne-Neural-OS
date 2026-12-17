// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SpatialCanvas's board opener (`onBoard`), pinned before it is split (CONVENTIONS §4.3).
 *
 * The real canvas is mounted; the desktops hook is the real one, wrapped so its
 * switches and creations are journaled (and, for the two refusals, made to refuse);
 * the viewport is set per scenario and the camera framing is journaled. Frames are
 * run by hand. Each scenario is a sequence of board and leave requests: a board on
 * its own desktop (new, existing, the one already shown), twin desktop names, a full
 * pager and a license wall, a board HERE with and without `replace`, fills with and
 * without a measured view, a locked canvas, and the way back. Recorded after each
 * request: the outcome, the launch it sent, what the desktops were asked, the
 * console lines, the framing asked, and the plugin windows on the board.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, afterEach } from 'vitest';
import { join } from 'node:path';
import { render, cleanup, act } from '@testing-library/react';
import { checkGolden, playTwice } from '../../testing/goldenKit';

const h = vi.hoisted(() => ({
  journal: [] as unknown[][],
  view: { w: 0, h: 0 },
  refuse: null as null | 'license' | 'full',
  twins: false,
}));

vi.mock('./canvasPan', async (importOriginal) => {
  const real = await importOriginal<typeof import('./canvasPan')>();
  return {
    ...real,
    getCanvasViewport: () => ({ ...h.view }),
    getCanvasPan: () => ({ x: 40, y: -20 }),
    getCanvasZoom: () => 0.8,
    frameWindows: (...a: Parameters<typeof real.frameWindows>) => {
      const cam = real.frameWindows(...a);
      h.journal.push(['frameWindows', a[0].map((w) => [(w as { id?: string }).id, w.x, w.y, w.w, w.h]), a[1], a[2], cam]);
      return cam;
    },
  };
});

vi.mock('./desktops/useDesktops', async (importOriginal) => {
  const real = await importOriginal<typeof import('./desktops/useDesktops')>();
  const React = await import('react');
  return {
    ...real,
    useDesktops: (opts: Parameters<typeof real.useDesktops>[0]) => {
      const api = real.useDesktops(opts);
      const apiRef = React.useRef(api);
      apiRef.current = api;
      const switchTo = React.useCallback((id: string) => { h.journal.push(['switchTo', id]); apiRef.current.switchTo(id); }, []);
      const createNew = React.useCallback((name?: string) => {
        if (h.refuse) { h.journal.push(['createNew', name, 'refused']); return false; }
        const made = apiRef.current.createNew(name);
        h.journal.push(['createNew', name, made]);
        return made;
      }, []);
      const desktops = h.twins
        ? [...api.desktops, { ...api.desktops[0]!, id: 'twin-1', name: 'Twin' }, { ...api.desktops[0]!, id: 'twin-2', name: 'Twin' }]
        : api.desktops;
      return { ...api, desktops, switchTo, createNew, addVerdict: h.refuse ?? api.addVerdict };
    },
  };
});

import SpatialCanvas from './SpatialCanvas';
import { CARTRIDGE_BOARD_EVENT, CARTRIDGE_BOARD_LEAVE_EVENT, type CartridgeBoardDetail, type CartridgeLeaveDetail } from '../../lib/cartridgeBoard';

const PLUGIN = '@x/board-app';
const MANIFEST = {
  name: 'board-app', displayName: 'Board App', renderer: 'index.html',
  widgets: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }],
};
const WINDOWS = [{ id: 'a', x: 100, y: 80, w: 400, h: 300 }, { id: 'b', x: 520, y: 80, w: 300, h: 300 }];
const SHARES = [{ id: 'a', x: 0, y: 0, w: 0.5, h: 1 }, { id: 'b', x: 0.5, y: 0, w: 0.5, h: 1 }];

type Step =
  | { board: Partial<CartridgeBoardDetail> }
  | { leave: string }
  | { launch: string[] };

interface Scenario {
  name: string;
  steps: Step[];
  view?: { w: number; h: number };
  refuse?: 'license' | 'full';
  twins?: boolean;
  locked?: boolean;
}

const board = (extra: Partial<CartridgeBoardDetail>): Step => ({ board: extra });

const SCENARIOS: Scenario[] = [
  { name: 'a new desktop, then back', steps: [board({ desktopName: 'Studio' }), { leave: PLUGIN }, { leave: PLUGIN }] },
  { name: 'the desktop already shown', steps: [board({ desktopName: '' })] },
  { name: 'pressed twice: one way back', steps: [board({ desktopName: 'Studio' }), board({ desktopName: 'Studio' }), { leave: PLUGIN }] },
  { name: 'twin names open none', twins: true, steps: [board({ desktopName: 'Twin' })] },
  { name: 'the pager is full', refuse: 'full', steps: [board({ desktopName: 'Studio' }), { leave: PLUGIN }] },
  { name: 'the license wall', refuse: 'license', steps: [board({ desktopName: 'Studio' })] },
  { name: 'fill on a measured view', view: { w: 1600, h: 900 }, steps: [board({ desktopName: 'Wide', fill: { zoom: 1.2 }, windows: SHARES })] },
  { name: 'fill on an unmeasured view', steps: [board({ desktopName: 'Wide', fill: { zoom: 1.2 }, windows: SHARES })] },
  { name: 'here, centred on the view', view: { w: 1280, h: 720 }, steps: [board({ here: true, desktopName: 'ignored' }), { leave: PLUGIN }] },
  { name: 'here, the view not measured', steps: [board({ here: true, desktopName: 'ignored' })] },
  { name: 'here with replace closes the others', view: { w: 1280, h: 720 }, steps: [{ launch: ['c'] }, board({ here: true, replace: true }), { leave: PLUGIN }] },
  { name: 'here without replace keeps them', view: { w: 1280, h: 720 }, steps: [{ launch: ['c'] }, board({ here: true })] },
  { name: 'here fill on a measured view', view: { w: 1600, h: 900 }, steps: [board({ here: true, fill: { zoom: 0.4 }, windows: SHARES })] },
  { name: 'a locked canvas frames nothing', locked: true, view: { w: 1600, h: 900 }, steps: [board({ desktopName: 'Locked' })] },
  { name: 'zero zoom is not a measure', view: { w: 1600, h: 0 }, steps: [board({ here: true })] },
  { name: 'nothing to go back to', steps: [{ leave: PLUGIN }] },
];

let frames: FrameRequestCallback[] = [];

async function flush(): Promise<void> {
  for (let i = 0; i < 4; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

/** Runs the frames asked so far, then the ones they ask, twice (the board waits two frames). */
async function runFrames(): Promise<void> {
  for (let round = 0; round < 2; round++) {
    const now = frames;
    frames = [];
    await act(async () => { for (const f of now) f(16); });
  }
}

function windowsNow(): string {
  return JSON.stringify([...document.querySelectorAll('[data-widget-id^="plugin-"]')].map((el) => el.getAttribute('data-widget-id')));
}

/**
 * The plugin windows on the board once they stop changing. A window mounts through a lazy
 * chunk whose load time follows the machine's load: the list is read when it has held still
 * for half a second (three seconds at most), never at a fixed tick.
 */
async function pluginWindows(): Promise<unknown[]> {
  let last = windowsNow();
  let still = 0;
  for (let i = 0; i < 60 && still < 10; i++) {
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    const now = windowsNow();
    still = now === last ? still + 1 : 0;
    last = now;
  }
  return JSON.parse(last) as unknown[];
}

async function play(s: Scenario): Promise<unknown> {
  cleanup();
  document.body.innerHTML = '';
  localStorage.clear();
  sessionStorage.clear();
  if (s.locked) localStorage.setItem('mnemo_canvas_unlocked', 'off');
  h.journal = [];
  h.view = s.view ?? { w: 0, h: 0 };
  h.refuse = s.refuse ?? null;
  h.twins = s.twins === true;
  frames = [];
  const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => { frames.push(cb); return frames.length; });
  const info = vi.spyOn(console, 'info').mockImplementation((...a: unknown[]) => { if (String(a[0]).includes('[CANVAS]')) h.journal.push(['info', String(a[0])]); });
  const warn = vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { if (String(a[0]).includes('[CANVAS]')) h.journal.push(['warn', String(a[0])]); });
  const onLaunch = (e: Event) => { h.journal.push(['launch', (e as CustomEvent).detail]); };
  window.addEventListener('mnemo:launch-cartridge', onLaunch);
  try {
    render(<SpatialCanvas onReset={() => {}} />);
    await flush();
    frames = [];
    const out: unknown[] = [];
    for (const step of s.steps) {
      h.journal = [];
      let outcome: unknown;
      if ('board' in step) {
        const d: CartridgeBoardDetail = { pluginId: PLUGIN, manifest: MANIFEST, desktopName: 'Studio', windows: WINDOWS, ...step.board };
        await act(async () => { window.dispatchEvent(new CustomEvent(CARTRIDGE_BOARD_EVENT, { detail: d })); });
        outcome = d.outcome;
      } else if ('leave' in step) {
        const d: CartridgeLeaveDetail = { pluginId: step.leave };
        await act(async () => { window.dispatchEvent(new CustomEvent(CARTRIDGE_BOARD_LEAVE_EVENT, { detail: d })); });
        outcome = d.outcome;
      } else {
        const manifest = { ...MANIFEST, widgets: MANIFEST.widgets.filter((w) => step.launch.includes(w.id)) };
        await act(async () => { window.dispatchEvent(new CustomEvent('mnemo:launch-cartridge', { detail: { id: PLUGIN, manifest, quiet: true } })); });
      }
      await flush();
      await runFrames();
      await flush();
      out.push({ step: Object.keys(step)[0], outcome, journal: h.journal, windows: await pluginWindows() });
    }
    // A new desktop's id carries the clock and a random part: named in order of appearance instead.
    const ids = new Map<string, string>();
    return JSON.parse(JSON.stringify(out).replace(/desk-[a-z0-9]+-[a-z0-9]+/g, (id) => {
      if (!ids.has(id)) ids.set(id, `desk#${ids.size + 1}`);
      return ids.get(id) ?? id;
    })) as unknown;
  } finally {
    window.removeEventListener('mnemo:launch-cartridge', onLaunch);
    raf.mockRestore();
    info.mockRestore();
    warn.mockRestore();
  }
}

const GOLDEN = join(__dirname, 'SpatialCanvas.onBoard.golden.json');

afterEach(() => { cleanup(); document.body.innerHTML = ''; });

describe('SpatialCanvas onBoard, pinned (golden)', () => {
  it('every board request ends exactly as before the split', async () => {
    // The canvas's lazy pieces load on the first mount: one pass first, so every recorded pass finds them loaded.
    for (const s of SCENARIOS) await play(s);
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  }, 300_000);
});
