// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PluginWidget.reopen.test.tsx — a cartridge window that is closed and opened
 * again loads its files again, even when it comes back before its close ended.
 *
 * Field, 2026-11-24 (MnemoDeck, a cartridge linked from its own folder): after
 * each `npm run build`, an agent ran `closeWindow` then `openWindow` on the
 * board, 9 ms and 16 ms apart, and the window kept running the build before
 * until the app restarted. The canvas draws its windows under framer-motion's
 * AnimatePresence, which keeps a closed window mounted for its 0.22 s exit
 * (WidgetShell). A window that comes back inside that time gets the SAME
 * instance back, and its iframe never loaded the new `dist/index.html`.
 *
 * 🚨 The REAL framer-motion here, not setup.ts's pass-through: the defect
 * lives in AnimatePresence itself, and the pass-through has no exit at all.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, cleanup, waitFor } from '@testing-library/react';
import { createRef } from 'react';
import { AnimatePresence } from 'framer-motion';
import { PluginWidget } from './PluginWidget';
import { __resetAgentClients } from './cartridgeAgentClients';
import { mockMnemo } from '../../../../test/setup';

vi.unmock('framer-motion');

const REOPEN_LINE = expect.stringContaining('@scratch/deck reopened during its close');

const canvasRef = createRef<HTMLDivElement>();

/** The canvas' shape: one cartridge window, drawn only while it is open. */
function Board({ open }: { open: boolean }) {
  return (
    <AnimatePresence>
      {open && (
        <PluginWidget
          key="plugin-@scratch/deck-main"
          id={'plugin-@scratch/deck-main' as never}
          pluginId="@scratch/deck" pluginName="Deck" widgetName="main"
          entrypointUrl="mnemo-plugin://app/@scratch/deck/index.html?widget=main"
          initialX={0} initialY={0} zIndex={1}
          canvasRef={canvasRef} others={[]}
          onClose={vi.fn()} onFocus={vi.fn()} onDragEnd={vi.fn()} onResizeEnd={vi.fn()} onGuide={vi.fn()}
        />
      )}
    </AnimatePresence>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockMnemo.plugins.startDevServer.mockResolvedValue({ success: true, portReady: true });
});
afterEach(() => {
  cleanup();
  __resetAgentClients();
  mockMnemo.plugins.getInstalled.mockResolvedValue({ success: true, plugins: [] });
});

async function openBoard() {
  let view: ReturnType<typeof render> | undefined;
  await act(async () => { view = render(<Board open />); });
  const frame = await screen.findByTitle('Deck');
  return { rerender: view!.rerender, frame };
}

describe('PluginWidget — a window reopened before its close ended', () => {
  it('comes back with a NEW frame, so it loads the files now on disk', async () => {
    const { rerender, frame: before } = await openBoard();

    // closeWindow: the window leaves, AnimatePresence keeps it for its exit.
    await act(async () => { rerender(<Board open={false} />); });
    // Guard: the close is still running, so the next step IS the field's case
    // (a reopen inside the exit) and not a plain mount.
    expect(screen.getByTitle('Deck')).toBe(before);

    // openWindow, inside the 0.22 s.
    await act(async () => { rerender(<Board open />); });

    const after = await screen.findByTitle('Deck');
    expect(after).not.toBe(before);
    // Asked main again what to serve, exactly as a fresh window does.
    expect(mockMnemo.plugins.startDevServer).toHaveBeenCalledTimes(2);
    // And the main log can tell this reload from a stale frame.
    expect(mockMnemo.logs.note).toHaveBeenCalledWith(REOPEN_LINE);
  });

  it('keeps its frame while it stays open (a re-render is not a reopen)', async () => {
    const { rerender, frame: before } = await openBoard();
    await act(async () => { rerender(<Board open />); });
    expect(screen.getByTitle('Deck')).toBe(before);
    expect(mockMnemo.plugins.startDevServer).toHaveBeenCalledTimes(1);
    expect(mockMnemo.logs.note).not.toHaveBeenCalledWith(REOPEN_LINE);
  });

  it('loads nothing on its way out when it stays closed', async () => {
    const { rerender } = await openBoard();
    await act(async () => { rerender(<Board open={false} />); });
    await waitFor(() => expect(screen.queryByTitle('Deck')).toBeNull());
    expect(mockMnemo.plugins.startDevServer).toHaveBeenCalledTimes(1);
    expect(mockMnemo.logs.note).not.toHaveBeenCalledWith(REOPEN_LINE);
  });
});

/**
 * The field's third call: 70 ms after `openWindow`, before the window was
 * even drawn again, a call reached the window still closing, and its frame
 * (the build before) answered. A closing window serves no agent.
 */
describe('PluginWidget — a closing window answers no agent', () => {
  it('withdraws its actions when the close STARTS, while the window is still on screen', async () => {
    mockMnemo.plugins.getInstalled.mockResolvedValue({
      success: true,
      plugins: [{ id: '@scratch/deck', manifest: { agentActions: [{ id: 'lastReport', summary: 'Read the report', effect: 'read' }] } }],
    });
    const { rerender, frame } = await openBoard();
    const frameWindow = (frame as HTMLIFrameElement).contentWindow!;
    vi.spyOn(frameWindow, 'postMessage').mockImplementation(() => {});
    // The cartridge document loads, then its SDK subscribes.
    await act(async () => { frame.dispatchEvent(new Event('load')); await new Promise((r) => setTimeout(r, 10)); });
    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', {
        data: { type: 'MNEMO_AGENT_SUBSCRIBE', pluginId: '@scratch/deck', requestId: 'r1', actions: ['lastReport'] },
        source: frameWindow,
      }));
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(mockMnemo.cartridgeAgent.serve).toHaveBeenLastCalledWith({ cartridgeId: '@scratch/deck', actions: ['lastReport'] });

    await act(async () => { rerender(<Board open={false} />); });
    // Still drawn (its exit runs), already silent for agents.
    expect(screen.getByTitle('Deck')).toBe(frame);
    expect(mockMnemo.cartridgeAgent.serve).toHaveBeenLastCalledWith({ cartridgeId: '@scratch/deck', actions: [] });

    // Its document subscribing again during the exit is not served either.
    const servedBefore = mockMnemo.cartridgeAgent.serve.mock.calls.length;
    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', {
        data: { type: 'MNEMO_AGENT_SUBSCRIBE', pluginId: '@scratch/deck', requestId: 'r2', actions: ['lastReport'] },
        source: frameWindow,
      }));
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(mockMnemo.cartridgeAgent.serve.mock.calls.length).toBe(servedBefore);
  });
});
