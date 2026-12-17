// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * `canvas.openBoard` — a cartridge lays out its own windows on its own desktop.
 * Ungated, so the refusals ARE the safety: no gesture, an undeclared window,
 * a second request too soon, and a board that did not open all say so.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cartridgeActions } from './pluginCartridgeActions';
import { CARTRIDGE_BOARD_EVENT, type CartridgeBoardDetail } from '../../lib/cartridgeBoard';

const handler = cartridgeActions['canvas.openBoard']!.handler;
const installed = (id: string) => vi.mocked(window.mnemo.plugins.getInstalled).mockResolvedValue({
  success: true,
  plugins: [{ id, manifest: { name: id, displayName: 'MnemoClio', widgets: [{ id: 'main' }, { id: 'map', openOnLaunch: false }] } }],
} as never);
const payload = { windows: [{ id: 'map', x: 0, y: 0, w: 900, h: 700 }] };

/** Answers the board event the way the canvas does. */
function canvasAnswers(outcome: CartridgeBoardDetail['outcome']) {
  const seen: CartridgeBoardDetail[] = [];
  const on = (e: Event) => { const d = (e as CustomEvent<CartridgeBoardDetail>).detail; seen.push(d); d.outcome = outcome; };
  window.addEventListener(CARTRIDGE_BOARD_EVENT, on);
  return { seen, stop: () => window.removeEventListener(CARTRIDGE_BOARD_EVENT, on) };
}

let stop: (() => void) | null = null;
afterEach(() => { stop?.(); stop = null; });

describe('canvas.openBoard', () => {
  it('refuses a request that did not follow a gesture in the frame', async () => {
    installed('p1');
    await expect(handler({ pluginId: 'p1', payload })).rejects.toThrow('NOT_FROM_A_GESTURE');
  });

  it('sends the canvas the declared windows and the desktop named after the cartridge', async () => {
    installed('p2');
    const c = canvasAnswers('opened'); stop = c.stop;
    await expect(handler({ pluginId: 'p2', payload, fromFocusedFrame: true })).resolves.toEqual({ opened: true, desktop: 'MnemoClio' });
    expect(c.seen[0]).toMatchObject({ pluginId: 'p2', desktopName: 'MnemoClio', windows: payload.windows });
  });

  it('refuses a window the manifest does not declare, before the canvas hears anything', async () => {
    installed('p3');
    const c = canvasAnswers('opened'); stop = c.stop;
    await expect(handler({ pluginId: 'p3', payload: { windows: [{ id: 'chat', x: 0, y: 0, w: 500, h: 500 }] }, fromFocusedFrame: true }))
      .rejects.toThrow('UNKNOWN_WIDGET: chat');
    expect(c.seen).toHaveLength(0);
  });

  it('refuses a second request inside two seconds', async () => {
    installed('p4');
    const c = canvasAnswers('opened'); stop = c.stop;
    await handler({ pluginId: 'p4', payload, fromFocusedFrame: true });
    await expect(handler({ pluginId: 'p4', payload, fromFocusedFrame: true })).rejects.toThrow('TOO_SOON');
  });

  it('says what the board did when it did not open', async () => {
    installed('p5');
    const c = canvasAnswers('ambiguous'); stop = c.stop;
    await expect(handler({ pluginId: 'p5', payload, fromFocusedFrame: true })).rejects.toThrow('BOARD_AMBIGUOUS');
    installed('p6');
    c.stop();
    stop = null;
    await expect(handler({ pluginId: 'p6', payload, fromFocusedFrame: true })).rejects.toThrow('BOARD_UNHEARD');
  });

  it('carries « here » to the canvas, and says it opened here', async () => {
    installed('p8');
    const c = canvasAnswers('opened'); stop = c.stop;
    await expect(handler({ pluginId: 'p8', payload: { ...payload, here: true }, fromFocusedFrame: true })).resolves.toEqual({ opened: true, here: true });
    expect(c.seen[0]?.here).toBe(true);
  });

  it('refuses a cartridge that is not installed', async () => {
    installed('someone-else');
    await expect(handler({ pluginId: 'p7', payload, fromFocusedFrame: true })).rejects.toThrow('NOT_INSTALLED');
  });
});

describe('canvas.leaveBoard', () => {
  const leave = cartridgeActions['canvas.leaveBoard']!.handler;
  it('refuses without a gesture, and says when there is nowhere to go back to', async () => {
    await expect(leave({ pluginId: 'l1', payload: undefined })).rejects.toThrow('NOT_FROM_A_GESTURE');
    const on = (e: Event) => { (e as CustomEvent<{ outcome?: string }>).detail.outcome = 'nowhere'; };
    window.addEventListener('mnemo:leave-cartridge-board', on);
    await expect(leave({ pluginId: 'l2', payload: undefined, fromFocusedFrame: true })).rejects.toThrow('BOARD_NOWHERE');
    window.removeEventListener('mnemo:leave-cartridge-board', on);
  });

  it('goes back when the canvas did', async () => {
    const on = (e: Event) => { (e as CustomEvent<{ outcome?: string }>).detail.outcome = 'returned'; };
    window.addEventListener('mnemo:leave-cartridge-board', on);
    await expect(leave({ pluginId: 'l3', payload: undefined, fromFocusedFrame: true })).resolves.toEqual({ returned: true });
    window.removeEventListener('mnemo:leave-cartridge-board', on);
  });
});
