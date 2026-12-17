// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * A cartridge window on the board writes ONE [CARTRIDGE-LAUNCH] line in the
 * main log when it opens (lib/cartridgeLaunchTiming), and its frame is laid
 * out while it loads: a `display: none` frame runs in a process Chromium
 * demotes to the IDLE class (measured 2026-12-03). Same mount as
 * PluginWidget.originCopy.test.tsx.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, cleanup, fireEvent } from '@testing-library/react';
import { createRef, StrictMode } from 'react';
import { PluginWidget } from './PluginWidget';
import PluginStandaloneHost from '../canvas/PluginStandaloneHost';
import { resetDevServerLeasesForTests } from '../../lib/devServerLease';
import { __resetOriginCopy } from '../../lib/cartridgeOriginCopy';
import { requestCartridgeReload } from '../../lib/cartridgeReload';
import { mockMnemo } from '../../../../test/setup';
import { cartridgeOrigin } from '../../../../shared/plugins/cartridgeOrigin';

const startDevServer = vi.mocked(window.mnemo.plugins.startDevServer);
const getInstalled = vi.mocked(window.mnemo.plugins.getInstalled);

beforeEach(() => {
  resetDevServerLeasesForTests(); __resetOriginCopy(); mockMnemo.logs.note.mockClear();
  startDevServer.mockReset().mockResolvedValue({ success: true, portReady: true });
  mockMnemo.cartridgeOrigin.prepareCopy.mockReset().mockResolvedValue({ success: true, data: { needed: false } });
});
afterEach(() => { cleanup(); resetDevServerLeasesForTests(); });

const frameOf = (c: HTMLElement) => c.querySelector<HTMLIFrameElement>('iframe[data-mnemo-cartridge]');
const hello = (frame: HTMLIFrameElement) => {
  const e = new MessageEvent('message', { data: { type: 'MNEMO_PLUGIN_REQUEST' } });
  Object.defineProperty(e, 'source', { value: frame.contentWindow });
  window.dispatchEvent(e);
};

const mount = () => render(
  <PluginWidget
    id={'plugin-@x/deck-main' as never}
    pluginId="@x/deck" pluginName="Deck" widgetName="main"
    entrypointUrl={`${cartridgeOrigin('@x/deck')}/index.html`}
    initialX={0} initialY={0} zIndex={1}
    canvasRef={createRef<HTMLDivElement>()} others={[]}
    onClose={vi.fn()} onFocus={vi.fn()} onDragEnd={vi.fn()} onResizeEnd={vi.fn()} onGuide={vi.fn()}
  />,
);

const launchLines = (): string[] => (mockMnemo.logs.note.mock.calls as unknown[][])
  .map((c: unknown[]) => String(c[0]))
  .filter((l: string) => l.startsWith('[CARTRIDGE-LAUNCH]'));

describe('the launch line of a cartridge window', () => {
  it('is written once, after the frame loaded and the cartridge spoke', async () => {
    let view!: ReturnType<typeof mount>;
    await act(async () => { view = mount(); });
    const frame = view.container.querySelector<HTMLIFrameElement>('iframe[data-mnemo-cartridge]')!;
    // Laid out while it loads, transparent: never display:none.
    expect(frame.style.display).toBe('block');
    expect(frame.style.opacity).toBe('0');

    await act(async () => { fireEvent.load(frame); });
    expect(frame.style.opacity).toBe('1');
    expect(launchLines()).toEqual([]);

    const hello = new MessageEvent('message', { data: { type: 'MNEMO_PLUGIN_REQUEST' } });
    Object.defineProperty(hello, 'source', { value: frame.contentWindow });
    await act(async () => { window.dispatchEvent(hello); });

    const lines = launchLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^\[CARTRIDGE-LAUNCH\] @x\/deck total \d+ ms · server \d+ ms · storage \d+ ms \(none: queue \d+ · ask \d+\) · frame \d+ ms · bridge \d+ ms · served by protocol · widget$/);

    // Closing afterwards writes nothing more.
    view.unmount();
    expect(launchLines()).toHaveLength(1);
  });

  it('says why when the server never starts', async () => {
    startDevServer.mockResolvedValue({ success: false, portReady: false, error: 'Dev server startup timed out' });
    await act(async () => { mount(); });
    const lines = launchLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^\[CARTRIDGE-LAUNCH\] @x\/deck total \d+ ms · server - .*· widget · failed: Dev server startup timed out$/);
  });

  it('a Reload writes a second line marked reload, and its frame waits for the storage answer again', async () => {
    let view!: ReturnType<typeof mount>;
    await act(async () => { view = mount(); });
    let frame = frameOf(view.container)!;
    await act(async () => { fireEvent.load(frame); });
    await act(async () => { hello(frame); });

    const answers: Array<(v: unknown) => void> = [];
    mockMnemo.cartridgeOrigin.prepareCopy.mockImplementation(() => new Promise((r) => { answers.push(r); }));
    await act(async () => { requestCartridgeReload('@x/deck'); });
    expect(answers).toHaveLength(1);
    expect(frameOf(view.container)).toBeNull();

    await act(async () => { answers[0]!({ success: true, data: { needed: false } }); });
    frame = frameOf(view.container)!;
    await act(async () => { fireEvent.load(frame); });
    await act(async () => { hello(frame); });
    const lines = launchLines();
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatch(/· storage \d+ ms \(none: .*\) · frame \d+ ms · bridge \d+ ms · served by protocol · widget reload$/);
  });
});

describe('the launch line of a detached cartridge window', () => {
  const installed = (id: string) => ({ id, absolutePath: `C:/carts/${id}`, manifest: { name: id, displayName: 'Pheme', version: '1.0.0', permissions: [], updateStrategy: 'manual', entrypoints: { renderer: 'index.html' } } });

  it('lays its frame out while it loads, and writes one line ending in window', async () => {
    getInstalled.mockResolvedValue({ success: true, plugins: [installed('@acme/pheme')] } as never);
    let view!: ReturnType<typeof render>;
    await act(async () => { view = render(<StrictMode><PluginStandaloneHost pluginId="@acme/pheme" /></StrictMode>); });
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    const frame = frameOf(view.container)!;
    expect(frame.style.display).toBe('block');
    expect(frame.style.opacity).toBe('0');
    await act(async () => { fireEvent.load(frame); });
    expect(frame.style.opacity).toBe('1');
    await act(async () => { hello(frame); });
    const lines = launchLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^\[CARTRIDGE-LAUNCH\] @acme\/pheme total \d+ ms · server \d+ ms · storage \d+ ms .*· bridge \d+ ms · served by \w+ · window$/);
  });

  it('says why when the server refuses', async () => {
    getInstalled.mockResolvedValue({ success: true, plugins: [installed('@acme/pheme')] } as never);
    startDevServer.mockResolvedValue({ success: false, portReady: false, error: 'PORT_IN_USE' });
    await act(async () => { render(<PluginStandaloneHost pluginId="@acme/pheme" />); });
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(launchLines()).toEqual([expect.stringMatching(/· window · failed: .*PORT_IN_USE/)]);
  });
});
