// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CanvasWidgets.crash.test.tsx — one window's failure is one window's failure.
 *
 * Field 2026-09-12: opening Notes in dev threw `Failed to fetch dynamically
 * imported module` from its lazy chunk and the WHOLE canvas was replaced by a
 * single crash screen — every window, the plane, the dock. The bug report put
 * the cause beyond doubt: `<LazyRetry(NotesWidget)>` at the top of the stack,
 * `ErrorBoundary` around `SpatialCanvas` at the bottom, and nothing in
 * between. The chunk itself was fine; the server answered 200 for it and for
 * all 107 modules of its graph a minute later.
 *
 * Written at the LAYER, not at the pieces: the boundary had tests, the
 * fallback had tests, the lazy wrapper had tests, and the desktop still went
 * black because nobody had exercised the wiring (doc 96 §11, verbatim).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act, waitFor } from '@testing-library/react';
import { createRef } from 'react';
import CanvasWidgets, { type WidgetState } from './CanvasWidgets';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { ON_TOP_Z_BASE } from './canvasZOrder';
import { setLang } from '../../i18n/useI18n';

// The chunk that never arrives. A factory that throws is how vitest spells "the
// import rejects", which is what the browser did.
// The chunk that never arrives: an import that rejects, which is what the
// browser did.
//
// ⚠️ The harness owns the WORDING, not us: vitest replaces the error of a
// throwing or rejecting `vi.mock` factory with its own "[vitest] There was an
// error when mocking a module" (checked both forms). So this file proves
// CONTAINMENT and geometry, and says nothing about which buttons the card
// carries — that rule keys off the browser's message and is proven where the
// message can be spelled exactly: ErrorBoundary.test.tsx for the screen, and
// lazyWithRetry.test.tsx for every engine's wording.
vi.mock('../widgets/NotesWidget', () =>
  Promise.reject(new TypeError('Failed to fetch dynamically imported module: NotesWidget.tsx')));

const TODO: WidgetState = { id: 'todo', x: 10, y: 10, w: 350, h: 460, visible: true, zIndex: 1 };
const NOTES: WidgetState = { id: 'notes', x: 180, y: 80, w: 750, h: 550, visible: true, zIndex: 14 };

function mount(widgets: WidgetState[]) {
  const props = {
    widgets,
    deferredMounts: new Set<string>() as ReadonlySet<string>,
    activeWidgetId: null as string | null,
    soloWidgetId: null as string | null,
    canvasRef: createRef<HTMLDivElement>(),
    onReset: vi.fn(),
    spawnChat: vi.fn(),
    bringToFront: vi.fn(),
    closeWidget: vi.fn(),
    clearFocusedNode: vi.fn(),
    updatePosition: vi.fn(),
    updateSize: vi.fn(),
    showGuides: vi.fn(),
    onWidgetModeChange: vi.fn(),
    getOthers: vi.fn(() => []),
    worldKey: 'main',
  };
  // The canvas-wide boundary the crash used to reach. It stays in the tree on
  // purpose: the test is that it is never the one that catches.
  return render(
    <ErrorBoundary fallbackLabel="Spatial Canvas" surface="canvas">
      <CanvasWidgets {...props} />
    </ErrorBoundary>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem('mnemo_lang', 'en');
  setLang('en');
  // React reports the throw and the boundary logs it; the test is about the
  // screen, not the noise.
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
  document.body.innerHTML = '';
});

describe('a widget chunk that never arrives', () => {
  it('🚨 takes down its own window and leaves the board standing', async () => {
    await act(async () => { mount([TODO, NOTES]); });
    // The rejection arrives a microtask after the mount: until then the
    // Suspense fallback is still on screen, which is the loader, not a crash.
    await waitFor(() => expect(document.querySelector('[data-widget-crash]')).toBeTruthy());

    // The window that failed says so, named by the only thing known about a
    // window whose code never arrived: its id.
    const card = document.querySelector('[data-error-boundary="notes"]');
    expect(card).toBeTruthy();

    // And the canvas-wide boundary above it never fired. This is the assertion
    // the field bug was missing.
    expect(document.querySelector('[data-error-boundary="Spatial Canvas"]')).toBeNull();

    // The neighbour is still mounted and usable, not a black screen.
    expect(document.querySelector('[data-widget-id="todo"]')).toBeTruthy();
  });

  it('draws the card in the failed window’s own rectangle', async () => {
    await act(async () => { mount([TODO, NOTES]); });
    await waitFor(() => expect(document.querySelector('[data-widget-crash]')).toBeTruthy());
    const frame = document.querySelector('[data-widget-crash]') as HTMLElement | null;
    expect(frame).toBeTruthy();
    // Same geometry as the loader it replaces, so the failure reads as "this
    // window" and not as something that happened to the desktop.
    expect(frame!.style.left).toBe(`${NOTES.x}px`);
    expect(frame!.style.top).toBe(`${NOTES.y}px`);
    expect(frame!.style.width).toBe(`${NOTES.w}px`);
    expect(frame!.style.height).toBe(`${NOTES.h}px`);
    expect(frame!.querySelector('[data-error-boundary="notes"]')).toBeTruthy();
  });

  it('gives the crashed window a way out of its own', async () => {
    // Reload is the one that works for a chunk that never arrived — the
    // document's module map keeps the failed url, so nothing re-rendered ever
    // asks for it again (measured, lib/lazyWithRetry header). Whether Retry is
    // drawn beside it depends on the browser's wording, which this harness
    // does not let us spell (see the mock above).
    await act(async () => { mount([NOTES]); });
    expect(await screen.findByTestId('error-boundary-reload')).toBeTruthy();
  });

  it('leaves a board with no failing window untouched', async () => {
    // The guard on the guard: no crash card, and no positioned frame over a
    // healthy desktop.
    await act(async () => { mount([TODO]); });
    expect(document.querySelector('[data-widget-crash]')).toBeNull();
    expect(document.querySelector('[data-error-boundary]')).toBeNull();
    expect(document.querySelector('[data-widget-id="todo"]')).toBeTruthy();
  });
});

describe('a window kept on top (doc 156 lot 2)', () => {
  it('is DRAWN above a window with a higher z, and so is its crash card', async () => {
    await act(async () => { mount([{ ...TODO, onTop: true }, { ...NOTES, onTop: true, zIndex: 30 }, { ...NOTES, id: 'notes-plain', zIndex: 900, visible: false }]); });
    const todo = document.querySelector('[data-widget-id="todo"]') as HTMLElement;
    expect(Number(todo.style.zIndex)).toBe(ON_TOP_Z_BASE);
    await waitFor(() => expect(document.querySelector('[data-widget-crash]')).toBeTruthy());
    const frame = document.querySelector('[data-widget-crash]') as HTMLElement;
    expect(Number(frame.style.zIndex)).toBe(ON_TOP_Z_BASE + 1);
  });

  it('is drawn at its own z when not kept on top', async () => {
    await act(async () => { mount([TODO]); });
    const todo = document.querySelector('[data-widget-id="todo"]') as HTMLElement;
    expect(Number(todo.style.zIndex)).toBe(1);
  });
});
