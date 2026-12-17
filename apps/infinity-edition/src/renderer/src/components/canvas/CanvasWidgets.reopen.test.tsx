// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CanvasWidgets.reopen.test.tsx — the canvas layer, not the window alone: a
 * cartridge window hidden and shown again inside its exit loads a new frame.
 *
 * PluginWidget.reopen.test.tsx proves the window under a bare AnimatePresence.
 * This one runs the canvas that really draws it (its AnimatePresence, the key
 * `${worldKey}:${id}`, the Suspense of the lazy PluginWidget chunk, the
 * per-window ErrorBoundary), so the fix is proven through the wiring the
 * field went through (doc 39 §9): `closeWindow` = the row goes `visible:
 * false`, `openWindow` = it comes back, 9 ms later.
 *
 * 🚨 The REAL framer-motion: setup.ts's pass-through has no exit.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act } from '@testing-library/react';
import { createRef } from 'react';
import CanvasWidgets, { type WidgetState } from './CanvasWidgets';
import { mockMnemo } from '../../../../test/setup';

vi.unmock('framer-motion');

const ROW: WidgetState = {
  id: 'plugin-@scratch/deck-main', x: 10, y: 10, w: 800, h: 600, visible: true, zIndex: 1,
  isPlugin: true, pluginId: '@scratch/deck', pluginName: 'Deck', widgetName: 'main',
  entrypointUrl: 'mnemo-plugin://app/@scratch/deck/index.html?widget=main',
};

function board(widgets: WidgetState[]) {
  return (
    <CanvasWidgets
      widgets={widgets}
      worldKey="main"
      deferredMounts={new Set<string>()}
      activeWidgetId={null}
      soloWidgetId={null}
      canvasRef={createRef<HTMLDivElement>()}
      onReset={vi.fn()}
      spawnChat={vi.fn()}
      bringToFront={vi.fn()}
      closeWidget={vi.fn()}
      clearFocusedNode={vi.fn()}
      updatePosition={vi.fn()}
      updateSize={vi.fn()}
      showGuides={vi.fn()}
      onWidgetModeChange={vi.fn()}
      getOthers={() => []}
    />
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockMnemo.plugins.startDevServer.mockResolvedValue({ success: true, portReady: true });
});
afterEach(() => {
  cleanup();
});

describe('the canvas — a cartridge window shown again inside its exit', () => {
  it('draws a NEW frame, so the window loads the files on disk', async () => {
    const view = render(board([ROW]));
    const before = await screen.findByTitle('Deck', {}, { timeout: 10_000 }); // the frame is lazy: past 1 s under load

    await act(async () => { view.rerender(board([{ ...ROW, visible: false }])); });
    // Guard: still drawn, its exit runs. The next step is the field's case.
    expect(screen.getByTitle('Deck')).toBe(before);

    await act(async () => { view.rerender(board([{ ...ROW, visible: true, zIndex: 2 }])); });
    const after = await screen.findByTitle('Deck', {}, { timeout: 10_000 });
    expect(after).not.toBe(before);
  });
});
